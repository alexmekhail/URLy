using System.Diagnostics;
using OpenTelemetry;

namespace UrlShortener.Services;

internal sealed class HttpTracePrivacyProcessor : BaseProcessor<Activity>
{
    public override void OnEnd(Activity activity)
    {
        if (activity.Kind != ActivityKind.Server)
            return;

        foreach (var tag in activity.TagObjects.ToArray())
        {
            if (tag.Key is not ("http.request.method" or "http.response.status_code" or "http.route"))
                activity.SetTag(tag.Key, null);
        }

        activity.DisplayName = activity.GetTagItem("http.route") as string ?? "HTTP request";
    }
}
