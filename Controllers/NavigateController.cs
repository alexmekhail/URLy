using Microsoft.AspNetCore.Mvc;
using UrlShortener.Services;

namespace UrlShortener.Controllers;

[ApiController]
[Route("")]   // slugs live at the root: GET /{slug}
public class NavigateController : ControllerBase
{
    private static readonly TimeSpan SafetyRecheckInterval = TimeSpan.FromHours(24);

    private readonly RedirectLookup _lookup;
    private readonly RedirectCache _cache;
    private readonly IClickEventQueue _clickQueue;
    private readonly IUrlSafetyChecker _safetyChecker;

    public NavigateController(
        RedirectLookup lookup,
        RedirectCache cache,
        IClickEventQueue clickQueue,
        IUrlSafetyChecker safetyChecker)
    {
        _lookup = lookup;
        _cache = cache;
        _clickQueue = clickQueue;
        _safetyChecker = safetyChecker;
    }

    // Matches both generated 6-char slugs and custom aliases (3-30 chars, [A-Za-z0-9_-];
    // see AliasValidator). In production, vercel.json routes known frontend paths
    // (/dashboard, /_next/*, etc.) to the frontend before a request ever reaches this
    // route, so there's no runtime collision even though e.g. "dashboard" would
    // technically match this pattern — ReservedAliases additionally guarantees no
    // alias/slug is ever assigned one of those reserved words in the first place.
    [HttpGet("{slug:regex([[A-Za-z0-9_-]]{{3,30}})}")]
    public async Task<IActionResult> Navigate(string slug)
    {
        using var span = RedirectTelemetry.Activities.StartActivity("redirect");
        var ct = HttpContext.RequestAborted;
        try
        {
            var cached = _cache.Enabled ? await _cache.GetAsync(slug) : null;
            for (var attempt = 0; attempt < 3; attempt++)
            {
                var url = await _lookup.FindAsync(slug, cached?.Version, ct);
                var hit = cached != null && cached.Version == url?.Version;
                if (_cache.Enabled)
                    RedirectTelemetry.CacheLookups.Add(1, new KeyValuePair<string, object?>("outcome", (hit ? "hit" : "miss")));

                if (url == null || !url.IsActive)
                    return Complete("not_found", BuildFrontendUrl("/link-not-found"));

                var now = DateTime.UtcNow;
                if (url.ExpiresAt <= now)
                    return Complete("expired", BuildFrontendUrl("/link-expired"));

                var destination = hit ? cached!.Destination : url.Destination!;
                var nextSafetyCheck = url.LastSafetyCheckAt?.Add(SafetyRecheckInterval);
                if (nextSafetyCheck == null || nextSafetyCheck <= now)
                {
                    var isSafe = await _safetyChecker.IsSafeAsync(destination, ct);
                    var changed = await _lookup.SaveSafetyResultAsync(slug, url.Version, destination, isSafe, DateTime.UtcNow, ct);
                    await _cache.RemoveAsync(slug);
                    if (changed == 0)
                    {
                        cached = null;
                        continue;
                    }

                    if (!isSafe)
                        return Complete("unsafe", BuildFrontendUrl("/link-unsafe"));
                }
                else if (!hit && _cache.Enabled)
                {
                    var validUntil = url.ExpiresAt < nextSafetyCheck ? url.ExpiresAt.Value : nextSafetyCheck.Value;
                    var remaining = validUntil - DateTime.UtcNow;
                    if (remaining > TimeSpan.Zero)
                        await _cache.StoreAsync(slug, new CachedDestination(url.Version, destination), cached, remaining);
                }

                if (url.ExpiresAt <= DateTime.UtcNow)
                    return Complete("expired", BuildFrontendUrl("/link-expired"));

                EnqueueClick(slug);
                return Complete("success", destination);
            }

            RedirectTelemetry.Redirects.Add(1, new KeyValuePair<string, object?>("outcome", "conflict"));
            return StatusCode(StatusCodes.Status503ServiceUnavailable);
        }
        catch (Exception) when (!ct.IsCancellationRequested)
        {
            RedirectTelemetry.Redirects.Add(1, new KeyValuePair<string, object?>("outcome", "error"));
            span?.SetStatus(System.Diagnostics.ActivityStatusCode.Error);
            throw;
        }

        IActionResult Complete(string outcome, string location)
        {
            RedirectTelemetry.Redirects.Add(1, new KeyValuePair<string, object?>("outcome", outcome));
            span?.SetTag("outcome", outcome);
            Response.Headers.CacheControl = "private, no-store";
            return Redirect(location);
        }
    }

    // Deliberately uses the current request's own host rather than App:ShortUrlDomain:
    // that config value is shared across environments (e.g. Preview and Production both
    // point at the production domain), so using it here would bounce a Preview deployment's
    // not-found/expired/unsafe redirects over to production instead of keeping them on the
    // deployment that's actually serving the request. In production the two are identical.
    private string BuildFrontendUrl(string path) => $"{Request.Scheme}://{Request.Host}{path}";

    // Enqueues a best-effort analytics event; never blocks or slows the redirect.
    // Intentionally does not record the client's raw IP address.
    private void EnqueueClick(string slug)
    {
        var referrerHost = TryGetHost(Request.Headers["Referer"].ToString());
        var country = Request.Headers["x-vercel-ip-country"].FirstOrDefault();
        var (deviceType, browser) = UserAgentParser.Parse(Request.Headers["User-Agent"].ToString());

        _clickQueue.Enqueue(new ClickEvent(slug, DateTime.UtcNow, referrerHost, country, deviceType, browser));
    }

    private static string? TryGetHost(string? referrer) =>
        !string.IsNullOrWhiteSpace(referrer) && Uri.TryCreate(referrer, UriKind.Absolute, out var uri)
            ? uri.Host
            : null;
}
