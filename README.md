# URLy

[Open the live URL shortener](https://www.url-y.net)

URLy turns long URLs into shareable links with custom aliases, expiry, and downloadable QR codes. Its redirect path validates link state against PostgreSQL, handles optional cache outages, and queues click analytics off the request path.

The **Explore Demo** analytics experience is included in this branch and available locally. It uses fictional links and traffic and requires no API key.

## Features

- Create and copy short links without an account. URLy generates case-sensitive, six-character base-62 codes or accepts a custom alias of 3–30 letters, digits, hyphens, or underscores.
- Set an optional expiration of 1 hour, 1 day, 7 days, or 30 days. Requests without an alias or expiry reuse an active, non-expiring link for the same URL.
- Use the Focus interface on desktop or mobile, with a light/dark preference saved in the browser. Download QR codes as PNG or SVG from the shortener or dashboard.
- Open `/dashboard` with an API key to list and deactivate links, see click totals, and inspect daily trends and referrer, country, device, and browser breakdowns.

## Walk through the analytics demo

1. On the homepage, enter a destination such as `https://example.com`. Optionally fill in **Custom alias** and choose an expiration, then select **Shorten**.
2. Copy the result or open **QR code** to download a PNG or SVG. This step creates a real link in the environment you are using.
3. Select **Explore Demo**. Search the fictional links, then open **studio-launch** to see a recent spike across 7-, 30-, or 90-day windows.
4. Explore referrer, country, device, and browser counts. Try creating or deactivating a fictional link and use **Reset demo** to restore the sample workspace.

## Screenshots

Captured on a disposable local stack with example destinations and fictional analytics.

![Analytics demo dashboard with six fictional links](docs/screenshots/analytics-demo.png)

[Dark homepage](docs/screenshots/homepage-dark.png) · [Light homepage](docs/screenshots/homepage-light.png) · [Shortening result](docs/screenshots/shortened-link.png) · [QR download](docs/screenshots/qr-download.png) · [Individual link analytics](docs/screenshots/demo-link-analytics.png) · [Mobile analytics](docs/screenshots/demo-mobile.png)

## Run locally

Requires Docker with Compose and Node.js 22 with npm. Start the API and its dependencies from the repository root.

```sh
docker compose up --build
```

In a second terminal, start the frontend.

```sh
cd frontend
npm ci
NEXT_PUBLIC_API_URL=http://localhost:5001 npm run dev
```

Open the [analytics demo](http://localhost:3000/dashboard/demo) after starting the frontend. The demo works with the frontend alone and has no environment variables. Start the API to exercise shortening and redirects.

Open the [frontend](http://localhost:3000) or [dashboard](http://localhost:3000/dashboard). The Compose dashboard key is `changeme-for-local-dev`. The API and short links use port 5001, and PostgreSQL is exposed on port 5433. Compose enables Redis by default. Start Compose with `URLY_REDIS_CONNECTION= docker compose up --build` to use PostgreSQL alone.

To run the API directly, install the .NET 8 SDK and start a PostgreSQL instance. Export `DATABASE_URL`, `AUTH__APIKEY`, and `APP__SHORTURLDOMAIN=http://localhost:5000`, then run:

```sh
ASPNETCORE_ENVIRONMENT=Development dotnet run --project urlshortener.csproj --no-launch-profile
```

Development mode applies EF Core migrations at startup. Point the frontend at port 5000 when running the API this way.

To export locally, run `OTEL_EXPORTER_OTLP_ENDPOINT=http://collector:4317 docker compose --profile observability up --build`. See [collector configuration and verification](docs/observability.md).

## API

Admin endpoints require the `X-Api-Key` request header.

| Method and path | Access | Behavior |
|---|---|---|
| `POST /api/urls` | Public | Create or reuse a short link |
| `GET /api/urls/{slug}` | Public | Fetch a link record by exact slug |
| `GET /api/urls` | Admin | List active links with click counts |
| `DELETE /api/urls/{slug}` | Admin | Deactivate a link |
| `GET /api/urls/{slug}/stats?days=30` | Admin | Get daily click totals and breakdowns, with a maximum window of 365 days |
| `GET /{slug}` | Public | Redirect to the destination or the missing, expired, or unsafe page |
| `GET /health` | Public | Check database connectivity |

```sh
curl -X POST http://localhost:5001/api/urls \
  -H 'Content-Type: application/json' \
  -d '{"url":"https://example.com","alias":"my-link","expiresIn":"7d"}'
```

New links return HTTP 201 with the short URL. A deduplicated request returns HTTP 200 with the existing short URL. Invalid or reserved aliases return 400, and a taken alias returns 409. Creation accepts HTTP and HTTPS URLs up to 2,000 characters, rejects the shortener's own domain, and defaults to 10 requests per IP per minute.

## Architecture

```mermaid
flowchart LR
    Browser --> Vercel["Vercel routing"]
    Vercel -->|"Pages and dashboard"| Frontend["Next.js frontend"]
    Vercel -->|"API, health, short codes"| API["ASP.NET Core API container"]
    Frontend -->|"Client-side fixture code"| Demo["Fictional demo workspace in browser memory"]
    API -->|"State, row version and destination"| DB[("PostgreSQL / Neon")]
    API <-->|"Optional destination cache"| Redis[("Redis")]
    API -->|"Check destinations"| Safety["Google Safe Browsing"]
    API -->|"Queue eligible clicks"| Worker["Background click ingestion"]
    Worker -->|"Batch inserts"| DB
    API -->|"Metrics and traces via OTLP"| OTel["OpenTelemetry Collector"]
```

The Next.js 14 App Router frontend uses React 18, TypeScript, and Tailwind CSS. The ASP.NET Core 8 API uses EF Core and Npgsql with PostgreSQL. Vercel routes API requests, health checks, and eligible slugs to the container service. Explicit frontend routes take priority over the slug rewrite. When adding a top-level frontend route, check its rewrite and update [ReservedAliases](Services/ReservedAliases.cs).

- **Redirects and caching.** PostgreSQL checks link state on every redirect using the slug primary key. Optional Redis via StackExchange.Redis stores destinations with PostgreSQL row versions. The indexed PostgreSQL projection validates version, active state, expiry, and the last safety check. A matching, eligible cache hit saves destination transfer. PostgreSQL supplies the destination on a cache miss, version mismatch, or Redis outage.
- **Analytics.** Redirects use `Cache-Control: private, no-store` so requests reach the API. Successful destination redirects enqueue click events for batch insertion. The bounded in-memory queue is best effort and can lose events during overflow, insert failures, or abrupt shutdown. Events include referrer host, country when provided by Vercel, and device and browser inferred from the user agent. The queue excludes raw IP addresses.
- **Link safety.** With a Google Safe Browsing key, the API checks destinations at creation and rechecks eligible links on redirect after 24 hours. Flagged links are rejected at creation or deactivated on recheck. A missing key or provider failure skips enforcement for that check.
- **Observability.** OpenTelemetry records redirect outcomes and duration, Redis operations, database query timing, and ingestion metrics. It correlates HTTP and database spans, omits SQL statement text and sensitive request data, and exports via OTLP when configured.
- **Demo isolation.** The demo generates deterministic samples for the current UTC date. Its actions use browser memory, reserved fictional URL hosts, and the existing chart and QR components. A reload or exit discards edits. The demo has no API integration, credentials, Redis keys, persistent data, or redirect records.
- **Creation.** PostgreSQL's slug primary key enforces uniqueness. The normal insert omits a slug preflight query and handles database conflicts.

## Local benchmarks

These are committed synthetic benchmarks measured at 32 concurrent clients. The runner starts a fresh PostgreSQL 16 cluster, seeds 10,000 links, and measures local HTTP against an ASP.NET Core Release build. The Apple M3 Pro host ran the load generator, API, and database. The measured trials omit network distance to a hosted database, deployed proxy overhead, and Safe Browsing calls.

| Metric | Original | Optimized PostgreSQL only | Change |
|---|---:|---:|---:|
| URL creation throughput | 8,483 req/s | 10,216 req/s | +20.4% |
| Popular-link redirect throughput | 12,666 req/s | 13,552 req/s | +7.0% |
| Redirect p95 latency | 5.46 ms | 5.02 ms | −8.0% |
| Redirect p99 latency | 7.70 ms | 6.84 ms | −11.1% |
| SQL statements per creation | 2 | 1 | −50% |

With Redis and PostgreSQL validation, popular redirects reached 12,947 req/s. PostgreSQL-only remains the production default. Redis can reduce destination bytes read from PostgreSQL at the cost of another lookup and serialization. These measurements describe local workloads and cannot establish production capacity.

[Full report and reproducible commands](docs/benchmarks.md) · [Benchmark runner](benchmarks/run.py) · [Original raw results](benchmarks/baseline.json) · [PostgreSQL-only raw results](benchmarks/after-postgresql.json) · [Redis raw results](benchmarks/after-redis.json) · [Redis outage raw results](benchmarks/after-redis-unavailable.json)

[Architecture details](docs/architecture.md) · [Benchmark results and reproduction](docs/benchmarks.md) · [OpenTelemetry setup](docs/observability.md)

## Deployment and configuration

[vercel.json](vercel.json) defines the frontend and API services on one domain. Set the following on the API service. Leave `NEXT_PUBLIC_API_URL` unset on the Vercel frontend so it uses same-origin requests.

| Variable | Purpose |
|---|---|
| `DATABASE_URL` | PostgreSQL connection string. Use the pooled connection URI for Neon. |
| `AUTH__APIKEY` | Secret for admin endpoints |
| `APP__SHORTURLDOMAIN` | Public base URL for generated links |
| `RUN_MIGRATIONS` | Set to `1` for a deployment that needs to apply EF Core migrations, then remove it |
| `GOOGLE_SAFE_BROWSING_API_KEY` | Optional Safe Browsing Lookup API v4 key |
| `ConnectionStrings__Redis` | Optional Redis connection string |
| `RedirectCache__TtlSeconds` | Optional cache TTL, 300 seconds by default |
| `RedirectCache__KeyPrefix` | Optional Redis key prefix, defaults to `urly:redirect:v1:` |
| `OTEL_EXPORTER_OTLP_ENDPOINT` | Optional OTLP endpoint for metrics and traces |
| `CORS__ALLOWEDORIGINS__0` | Optional frontend origin for a separate-domain deployment |
| `RATELIMIT__PERMITLIMIT` | Optional creation quota per IP per minute |

## Checks

The API suite uses Testcontainers for PostgreSQL and Redis. Start Docker before running it. Safe Browsing tests use a fake provider.

```sh
dotnet test urlshortener.sln
cd frontend
npm ci
npm run lint
npm run typecheck
npm run build
npx playwright install chromium
npm test
```

[Validation notes](docs/validation.md) · [Frontend design](DESIGN.md)

[GitHub Actions](.github/workflows/build.yml) runs the .NET build and integration tests, validates Compose, builds the API image, and runs the Next.js and Playwright checks. Browser tests exercise navigation, synthetic analytics, local edits, QR downloads, and mobile theme persistence, and reject API or external requests during the demo flow.

For the optional full-stack browser smoke test, start a disposable Compose stack with `CORS__ALLOWEDORIGINS__0=http://localhost:3187` in the API container. From `frontend`, run `URLY_TEST_API_ORIGIN=http://localhost:5001 npm test`. The test creates a real sample link in that stack, verifies anonymous admin requests return 401, and confirms that demo edits leave the real link and its click count intact.

## Limitations

- The demo models click history and local link management. Its fictional short URLs and QR payloads use `urly.example` and do not resolve to public redirects.
- Per-instance rate limiting does not aggregate across API replicas.
- Redis hits still require PostgreSQL validation. The in-memory click queue can lose events during abrupt shutdown or ingestion failures.
- Existing public redirects and exact-slug metadata are accessible to people who know a production slug. The demo supplies no production slugs.

See the [demo validation and dependency review](docs/demo-validation.md) for local results and the deployment checklist.
