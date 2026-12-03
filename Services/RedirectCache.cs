using System.Text.Json;
using StackExchange.Redis;

namespace UrlShortener.Services;

public sealed record CachedDestination(string Version, string Destination);

public sealed class RedirectCache(IConfiguration config, ILogger<RedirectCache> logger) : BackgroundService
{
    private readonly string? _connectionString = config.GetConnectionString("Redis");
    private readonly string _prefix = config["RedirectCache:KeyPrefix"] ?? "urly:redirect:v1:";
    private readonly TimeSpan _ttl = TimeSpan.FromSeconds(
        Math.Clamp(config.GetValue("RedirectCache:TtlSeconds", 300), 1, 3600));
    private volatile ConnectionMultiplexer? _connection;

    public bool Enabled => !string.IsNullOrWhiteSpace(_connectionString);

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        if (!Enabled)
            return;

        // Move initial connection setup off the application startup path.
        await Task.Yield();
        while (!stoppingToken.IsCancellationRequested)
        {
            try
            {
                var options = ConfigurationOptions.Parse(_connectionString!);
                options.AbortOnConnectFail = false;
                options.ConnectTimeout = 1000;
                options.ConnectRetry = 0;
                options.AsyncTimeout = 100;
                options.BacklogPolicy = BacklogPolicy.FailFast;
                using var connection = await ConnectionMultiplexer.ConnectAsync(options);
                connection.ConnectionFailed += (_, error) => RecordFailure("connection", error.Exception);
                _connection = connection;
                try
                {
                    await Task.Delay(Timeout.Infinite, stoppingToken);
                }
                finally
                {
                    _connection = null;
                }
            }
            catch (Exception ex) when (ex is RedisException or ArgumentException)
            {
                RecordFailure("connect", ex);
                await Task.Delay(TimeSpan.FromSeconds(5), stoppingToken);
            }
        }
    }

    public async Task<CachedDestination?> GetAsync(string slug)
    {
        using var span = RedirectTelemetry.Activities.StartActivity("redirect.redis.lookup");
        try
        {
            var db = _connection?.GetDatabase();
            if (db == null || !db.IsConnected(_prefix + slug))
            {
                RedirectTelemetry.CacheFailures.Add(1, new KeyValuePair<string, object?>("operation", "unavailable"));
                span?.SetTag("outcome", "unavailable");
                return null;
            }

            var value = await db.StringGetAsync(_prefix + slug);
            span?.SetTag("outcome", value.HasValue ? "found" : "miss");
            var entry = value.HasValue ? JsonSerializer.Deserialize<CachedDestination>(value.ToString()) : null;
            return string.IsNullOrEmpty(entry?.Version) || string.IsNullOrEmpty(entry.Destination) ? null : entry;
        }
        catch (Exception ex) when (ex is RedisException or JsonException or ObjectDisposedException)
        {
            RecordFailure("lookup", ex);
            span?.SetStatus(System.Diagnostics.ActivityStatusCode.Error);
            return null;
        }
    }

    public Task StoreAsync(string slug, CachedDestination entry, CachedDestination? previous, TimeSpan remaining) =>
        WriteAsync(slug, "populate", async (db, key) =>
        {
            var ttl = remaining < _ttl ? remaining : _ttl;
            var value = JsonSerializer.Serialize(entry);
            if (previous == null)
                return await db.StringSetAsync(key, value, ttl, When.NotExists);

            // Replace the value that this request read. A late fill cannot overwrite
            // a different entry written by another instance in the meantime.
            var result = await db.ScriptEvaluateAsync("""
                if redis.call('GET', KEYS[1]) == ARGV[1] then
                    redis.call('PSETEX', KEYS[1], ARGV[3], ARGV[2])
                    return 1
                end
                return 0
                """, [key], [JsonSerializer.Serialize(previous), value, Math.Max(1L, (long)ttl.TotalMilliseconds)]);
            return (int)result == 1;
        });

    public Task RemoveAsync(string slug) => WriteAsync(slug, "invalidate", (db, key) => db.KeyDeleteAsync(key));

    private async Task WriteAsync(string slug, string operation, Func<IDatabase, RedisKey, Task<bool>> write)
    {
        var db = _connection?.GetDatabase();
        var key = (RedisKey)(_prefix + slug);
        if (db == null || !db.IsConnected(key))
            return;

        using var span = RedirectTelemetry.Activities.StartActivity($"redirect.redis.{operation}");
        try
        {
            await write(db, key);
        }
        catch (Exception ex) when (ex is RedisException or ObjectDisposedException)
        {
            RecordFailure(operation, ex);
            span?.SetStatus(System.Diagnostics.ActivityStatusCode.Error);
        }
    }

    private void RecordFailure(string operation, Exception? ex)
    {
        RedirectTelemetry.CacheFailures.Add(1, new KeyValuePair<string, object?>("operation", operation));
        logger.LogWarning("Redis {Operation} failed with {ErrorType}.", operation, ex?.GetType().Name ?? "Unavailable");
    }
}
