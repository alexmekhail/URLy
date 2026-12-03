using System.Diagnostics;
using System.Diagnostics.Metrics;

namespace UrlShortener.Services;

internal static class RedirectTelemetry
{
    public const string Name = "URLy";
    public static readonly ActivitySource Activities = new(Name);
    private static readonly Meter Meter = new(Name);

    public static readonly Counter<long> Redirects = Meter.CreateCounter<long>("urly.redirect.requests");
    public static readonly Counter<long> CacheLookups = Meter.CreateCounter<long>("urly.redirect.cache.lookups");
    public static readonly Counter<long> CacheFailures = Meter.CreateCounter<long>("urly.redis.failures");
    public static readonly Histogram<double> DatabaseDuration =
        Meter.CreateHistogram<double>("urly.database.command.duration", "ms");
    public static readonly Counter<long> RateLimits = Meter.CreateCounter<long>("urly.rate_limit.rejections");
    public static readonly Counter<long> Errors = Meter.CreateCounter<long>("urly.application.errors");
    public static readonly Counter<long> ClicksDropped = Meter.CreateCounter<long>("urly.analytics.dropped");
}
