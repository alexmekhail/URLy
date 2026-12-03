# Backend performance review

The Next.js App Router frontend uses relative API paths behind the Vercel rewrites.
Its public form creates links, and its dashboard uses an API key supplied by the
operator and stored in browser local storage. The ASP.NET Core API uses EF Core and
Npgsql with PostgreSQL. The repository includes a Vercel multi-service manifest, a
Dockerfile, Compose services for the API and database, and GitHub Actions for .NET
builds and PostgreSQL-backed Testcontainers tests. Public DNS delegates the domain to Cloudflare nameservers. Cloudflare rules and
provider-side project settings are outside the repository.

| Area | Existing behavior and implication |
|---|---|
| Redirect | An indexed lookup materializes and tracks the full row. The controller checks activation, expiration, and the 24-hour safety window before returning 302. Successful destination responses use private, no-store. |
| Link creation | HTTP(S), URL length, self-referral, Safe Browsing and alias checks precede insert. The rate limiter applies to creation and is partitioned by the API's observed remote IP, per instance. |
| Integrity | Generated codes and aliases share the case-sensitive primary key. Availability checks before insert can race with another writer. PostgreSQL rejects the duplicate, while the API currently lacks a collision-specific response or retry for that case. |
| Mutations | API-key authorization protects soft deletion, list and stats. Link safety may also deactivate a link. There is no destination-edit endpoint. Public redirects do not use the dashboard credential. |
| DB indexes | The URL primary key supports slug lookups. There is an index on destination and active status, plus a click index on slug and timestamp. Npgsql pooling is available through the existing provider. |
| Dashboard | The list is unbounded and uses two queries. Stats load all matching click entities and aggregate in process. Neither path issues one query per item. |
| Analytics | A per-process, bounded channel feeds a batch-insert worker. Redirects avoid waiting for the insert, but saturation, failed batches and process termination can lose events. The schema records one row per persisted click. |
| Operations | The health endpoint ignores a false result from `CanConnectAsync`. Startup migrations run in Development or with `RUN_MIGRATIONS=1`. Redirect caching and OpenTelemetry SDK configuration are absent. |
| Safety | Safe Browsing is configured server-side and fails open when unavailable. The outbound request currently carries the service key in the query string, which requires care when enabling HTTP telemetry. |

## Implementation sequence

1. Capture the baseline against synthetic PostgreSQL data and inspect the primary-key query plan.
2. Add optional Redis cache-aside for destinations. Validate a cached destination's version and redirect eligibility against PostgreSQL on use. Check expiration and safety independently of cache TTL. Compare the extra network hop against a narrower direct PostgreSQL query.
3. Use read-only projections, retain the existing slug index and handle uniqueness races at insert. Keep dashboard query changes compatible with the current API contract.
4. Instrument bounded-cardinality redirect, Redis, database and rate-limit outcomes. Keep telemetry delivery optional and redact request paths and destinations.
5. Exercise cache and mutation behavior against disposable PostgreSQL and Redis, rerun the workload, and compare measured throughput, latency and database calls.

Durable analytics would be a separate design approval. A PostgreSQL-backed outbox
would make event acceptance durable and allow retry with event-ID deduplication,
at the cost of a synchronous database write per accepted click and a consumer
lifecycle to operate. A durable external queue moves the extra round trip to a
broker and adds an infrastructure dependency. Measuring dropped events is useful
before committing to either design.
