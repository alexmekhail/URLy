using System.Data.Common;
using Microsoft.EntityFrameworkCore.Diagnostics;

namespace UrlShortener.Services;

internal sealed class DatabaseTelemetryInterceptor : DbCommandInterceptor
{
    private static void Record(CommandEndEventData data, string outcome) =>
        RedirectTelemetry.DatabaseDuration.Record(data.Duration.TotalMilliseconds,
            new KeyValuePair<string, object?>("outcome", outcome));

    public override ValueTask<DbDataReader> ReaderExecutedAsync(DbCommand command,
        CommandExecutedEventData eventData, DbDataReader result, CancellationToken cancellationToken = default)
    {
        Record(eventData, "success");
        return ValueTask.FromResult(result);
    }

    public override ValueTask<object?> ScalarExecutedAsync(DbCommand command,
        CommandExecutedEventData eventData, object? result, CancellationToken cancellationToken = default)
    {
        Record(eventData, "success");
        return ValueTask.FromResult(result);
    }

    public override ValueTask<int> NonQueryExecutedAsync(DbCommand command,
        CommandExecutedEventData eventData, int result, CancellationToken cancellationToken = default)
    {
        Record(eventData, "success");
        return ValueTask.FromResult(result);
    }

    public override Task CommandFailedAsync(DbCommand command,
        CommandErrorEventData eventData, CancellationToken cancellationToken = default)
    {
        Record(eventData, "error");
        return Task.CompletedTask;
    }
}
