using System.Net;
using System.Net.Http.Json;
using System.Net.Sockets;
using DotNet.Testcontainers.Builders;
using DotNet.Testcontainers.Containers;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using StackExchange.Redis;
using UrlShortener.Models;
using UrlShortener.Services;
using UrlShortener.Tests.Fakes;
using Xunit;

namespace UrlShortener.Tests;

public sealed class RedisFixture : IAsyncLifetime
{
    private readonly IContainer _container = new ContainerBuilder()
        .WithImage("redis:7.4-alpine")
        .WithPortBinding(6379, true)
        .WithWaitStrategy(Wait.ForUnixContainer().UntilPortIsAvailable(6379))
        .Build();

    public string Endpoint => $"{_container.Hostname}:{_container.GetMappedPublicPort(6379)}";
    public Task InitializeAsync() => _container.StartAsync();
    public Task DisposeAsync() => _container.DisposeAsync().AsTask();
}

public sealed class RedirectCacheTests(PostgresFixture postgres, RedisFixture redis)
    : IClassFixture<PostgresFixture>, IClassFixture<RedisFixture>
{
    private const string ApiKey = "cache-test-key";
    private const string Prefix = "urly:test:";
    private const string Destination = "https://destination.example/first";

    [Fact]
    public async Task MissPopulatesCacheAndEntryExpires()
    {
        await using var factory = CreateFactory(redis.Endpoint, ttl: 2);
        using var client = CreateClient(factory);
        using var connection = await ConnectionMultiplexer.ConnectAsync(redis.Endpoint);
        var db = connection.GetDatabase();
        const string slug = "cache-ttl";

        await ExpectRedirect(client, slug, "http://localhost/link-not-found");
        Assert.False(await db.KeyExistsAsync(Prefix + slug));
        await CreateLink(client, slug);

        var cached = await WarmCache(client, db, slug);
        Assert.Contains(Destination, cached.ToString());
        await ExpectRedirect(client, slug, Destination);
        Assert.Equal(cached, await db.StringGetAsync(Prefix + slug));

        await Eventually(async () => !await db.KeyExistsAsync(Prefix + slug));
        await WarmCache(client, db, slug);
    }

    [Fact]
    public async Task StaleFillsCannotReviveEditedExpiredOrDeletedLinks()
    {
        await using var factory = CreateFactory(redis.Endpoint);
        using var client = CreateClient(factory);
        using var connection = await ConnectionMultiplexer.ConnectAsync(redis.Endpoint);
        var cache = connection.GetDatabase();
        const string slug = "cache-mutation";
        const string newDestination = "https://destination.example/new";
        await CreateLink(client, slug);
        var stale = await WarmCache(client, cache, slug);

        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<UrlShortenerContext>();
        var row = await db.Urls.SingleAsync(u => u.UrlId == slug);
        row.OriginalUrl = newDestination;
        await db.SaveChangesAsync();
        await cache.StringSetAsync(Prefix + slug, stale, TimeSpan.FromMinutes(1));
        await ExpectRedirect(client, slug, newDestination);

        row.ExpiresAt = DateTime.UtcNow.AddSeconds(-1);
        await db.SaveChangesAsync();
        await cache.StringSetAsync(Prefix + slug, stale, TimeSpan.FromMinutes(1));
        await ExpectRedirect(client, slug, "http://localhost/link-expired");

        using var unauthorized = new HttpRequestMessage(HttpMethod.Delete, $"/api/urls/{slug}");
        Assert.Equal(HttpStatusCode.Unauthorized, (await client.SendAsync(unauthorized)).StatusCode);
        using var authorized = new HttpRequestMessage(HttpMethod.Delete, $"/api/urls/{slug}");
        authorized.Headers.Add("X-Api-Key", ApiKey);
        Assert.Equal(HttpStatusCode.OK, (await client.SendAsync(authorized)).StatusCode);
        Assert.False(await cache.KeyExistsAsync(Prefix + slug));

        await cache.StringSetAsync(Prefix + slug, stale, TimeSpan.FromMinutes(1));
        await ExpectRedirect(client, slug, "http://localhost/link-not-found");
    }

    [Fact]
    public async Task ConcurrentAliasesRespectPrimaryKeyAndConcurrentMissesRecordClicks()
    {
        await using var factory = CreateFactory(redis.Endpoint);
        using var client = CreateClient(factory);
        const string slug = "cache-concurrent";
        const int createsInFlight = 8;
        const int redirectsInFlight = 20;
        var creates = await Task.WhenAll(Enumerable.Range(0, createsInFlight)
            .Select(_ => client.PostAsJsonAsync("/api/urls", new { url = Destination, alias = slug })));
        Assert.Single(creates, response => response.StatusCode == HttpStatusCode.Created);
        Assert.Equal(createsInFlight - 1, creates.Count(response => response.StatusCode == HttpStatusCode.Conflict));

        await Task.WhenAll(Enumerable.Range(0, redirectsInFlight).Select(_ => ExpectRedirect(client, slug, Destination)));

        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<UrlShortenerContext>();
        Assert.Equal(1, await db.Urls.CountAsync(u => u.UrlId == slug));
        await Eventually(async () => await db.Clicks.CountAsync(c => c.UrlId == slug) == redirectsInFlight);
    }

    [Fact]
    public async Task UnavailableRedisFallsBackToPostgreSql()
    {
        using var reserved = new Socket(AddressFamily.InterNetwork, SocketType.Stream, ProtocolType.Tcp);
        reserved.Bind(new IPEndPoint(IPAddress.Loopback, 0));
        await using var factory = CreateFactory($"127.0.0.1:{((IPEndPoint)reserved.LocalEndPoint!).Port}");
        using var client = CreateClient(factory);
        await CreateLink(client, "cache-unavailable");
        await ExpectRedirect(client, "cache-unavailable", Destination);
    }

    [Fact]
    public async Task CachedDestinationStillRunsAnOverdueSafetyCheck()
    {
        var checker = new FakeUrlSafetyChecker();
        await using var factory = CreateFactory(redis.Endpoint, configure: services =>
        {
            services.RemoveAll<IUrlSafetyChecker>();
            services.AddSingleton<IUrlSafetyChecker>(checker);
        });
        using var client = CreateClient(factory);
        using var connection = await ConnectionMultiplexer.ConnectAsync(redis.Endpoint);
        const string slug = "cache-safety";

        await CreateLink(client, slug);
        await WarmCache(client, connection.GetDatabase(), slug);
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<UrlShortenerContext>();
        await db.Urls.Where(row => row.UrlId == slug)
            .ExecuteUpdateAsync(setters => setters.SetProperty(row => row.LastSafetyCheckAt, DateTime.UtcNow.AddHours(-25)));
        checker.IsSafe = false;

        await ExpectRedirect(client, slug, "http://localhost/link-unsafe");
        Assert.False(await connection.GetDatabase().KeyExistsAsync(Prefix + slug));
        await ExpectRedirect(client, slug, "http://localhost/link-not-found");
    }

    [Fact]
    public async Task GeneratedCodeCollisionRetriesAgainstTheUniqueConstraint()
    {
        await using var factory = CreateFactory(redis.Endpoint, configure: services =>
        {
            services.RemoveAll<ISlugGenerator>();
            services.AddSingleton<ISlugGenerator>(new CollidingGenerator());
        });
        using var client = CreateClient(factory);
        await CreateLink(client, "testAA");
        using var response = await client.PostAsJsonAsync("/api/urls",
            new { url = "https://destination.example/second" });
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        Assert.EndsWith("/testBB", (await response.Content.ReadAsStringAsync()).Trim('"'));
        await ExpectRedirect(client, "testAA", Destination);
        await ExpectRedirect(client, "testBB", "https://destination.example/second");
    }

    private sealed class CollidingGenerator : ISlugGenerator
    {
        private int _attempts;
        public string GenerateCandidate() => Interlocked.Increment(ref _attempts) == 1 ? "testAA" : "testBB";
    }

    private WebApplicationFactory<Program> CreateFactory(
        string redisEndpoint, int ttl = 300, Action<IServiceCollection>? configure = null) =>
        new WebApplicationFactory<Program>().WithWebHostBuilder(builder =>
        {
            builder.ConfigureAppConfiguration((_, config) =>
                config.AddInMemoryCollection(new Dictionary<string, string?>
                {
                    ["ConnectionStrings:Redis"] = redisEndpoint,
                    ["Auth:ApiKey"] = ApiKey,
                    ["App:SeedDemoData"] = "false",
                    ["RedirectCache:KeyPrefix"] = Prefix,
                    ["RedirectCache:TtlSeconds"] = ttl.ToString(),
                    ["GOOGLE_SAFE_BROWSING_API_KEY"] = "",
                }));
            builder.ConfigureServices(services =>
            {
                services.RemoveAll<DbContextOptions<UrlShortenerContext>>();
                services.AddDbContext<UrlShortenerContext>(options => options.UseNpgsql(postgres.ConnectionString));
                configure?.Invoke(services);
            });
        });

    private static HttpClient CreateClient(WebApplicationFactory<Program> factory) =>
        factory.CreateClient(new WebApplicationFactoryClientOptions { AllowAutoRedirect = false });

    private static async Task CreateLink(HttpClient client, string slug)
    {
        using var response = await client.PostAsJsonAsync("/api/urls", new { url = Destination, alias = slug });
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
    }

    private static async Task ExpectRedirect(HttpClient client, string slug, string destination)
    {
        using var response = await client.GetAsync($"/{slug}");
        Assert.Equal(HttpStatusCode.Found, response.StatusCode);
        Assert.Equal(destination, response.Headers.Location?.AbsoluteUri);
        Assert.True(response.Headers.CacheControl?.NoStore);
    }

    private static async Task<RedisValue> WarmCache(HttpClient client, IDatabase db, string slug)
    {
        RedisValue cached = default;
        await Eventually(async () =>
        {
            await ExpectRedirect(client, slug, Destination);
            cached = await db.StringGetAsync(Prefix + slug);
            return cached.HasValue;
        });
        return cached;
    }

    private static async Task Eventually(Func<Task<bool>> condition)
    {
        var deadline = DateTime.UtcNow.AddSeconds(10);
        while (!await condition())
        {
            Assert.True(DateTime.UtcNow < deadline, "Condition did not become true.");
            await Task.Delay(50);
        }
    }
}
