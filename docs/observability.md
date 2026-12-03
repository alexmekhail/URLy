# Observability

The API emits .NET metrics and uses OpenTelemetry to export metrics and
traces when `OTEL_EXPORTER_OTLP_ENDPOINT` is configured. With the setting
unset, the application runs without an exporter.

## Local collector

From the repository root, set the collector's internal Compose endpoint and
enable the optional profile.

```sh
OTEL_EXPORTER_OTLP_ENDPOINT=http://collector:4317 \
  docker compose --profile observability up --build
docker compose --profile observability logs -f collector
```

The collector prints metrics and traces for local inspection. Compose configures
a five-second metric export interval. Create a synthetic link and request it
twice to see a miss and then a hit. Trace children under the HTTP request include
the redirect outcome, Redis lookup, PostgreSQL lookup and cache population.

| Signal | Interpretation |
|---|---|
| `http.server.request.duration` | ASP.NET Core request duration, grouped by method, route template and status |
| `urly.redirect.requests` | Destination successes and non-success outcomes, including missing, expired, unsafe and error |
| `urly.redirect.cache.lookups` | Version-validated hits and misses. Hit ratio is hits divided by hits plus misses. |
| `urly.redis.failures` | Unavailable connections and Redis operation failures by low-cardinality operation |
| `urly.database.command.duration` | Async EF command duration in milliseconds, with success or error outcome |
| `urly.rate_limit.rejections` | Requests rejected by the existing link-creation policy |
| `urly.application.errors` | Unexpected or database request failures |
| `urly.analytics.dropped` | Click events discarded by queue saturation or failed persistence |

Application failure logs contain status, category or exception type as
applicable. The server span processor retains HTTP method, status and route
template. It removes raw path, query and host attributes. The application omits
destinations, slugs, user IDs and tokens from custom spans and metric dimensions.
Safe Browsing outbound HTTP logging is turned off because that service uses
a query-string API key. Trace and metric export is optional and uses the standard
OTLP endpoint configuration.
