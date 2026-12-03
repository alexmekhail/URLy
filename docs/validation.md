# Local validation

The original revision was `3bf98c5e94430fa4c7d1584c23ccecd4b12c3290`.
The work uses local synthetic data. The comparison runs use native PostgreSQL and
Redis processes on the same Mac. The .NET tests and deployment smoke checks use
separate disposable Docker containers.

## Backend and integration

| Command or check | Result |
|---|---|
| `dotnet build urlshortener.sln -c Release -p:NuGetAudit=false --source "$HOME/.nuget/packages" --disable-build-servers` | Baseline restore and build passed using the local cache, with one pre-existing obsolete Npgsql option warning. |
| `dotnet build urlshortener.sln -c Release --disable-build-servers` | Updated dependencies restored and compiled after selecting the .NET 8-compatible OpenTelemetry version. |
| `dotnet build urlshortener.sln -c Release --no-restore --disable-build-servers` | Final build passed with zero warnings and errors. |
| `dotnet test urlshortener.sln -c Release --no-build --disable-build-servers` | 77 passed. Testcontainers used real PostgreSQL and Redis. |
| `docker compose --profile observability config --quiet` | Compose and the optional collector profile validated. |
| `docker compose -p urly-perf-verify --profile observability up --build --wait` | Built the ARM64 Release container and started the API, PostgreSQL, Redis and collector. The disposable project used isolated host ports and an internal OTLP endpoint. |
| `curl` against the Compose API plus `redis-cli EXISTS` | Created a synthetic alias, got the expected destination and verified a populated Redis key. Creation rate limiting returned HTTP 429. |
| `psql` query against `__EFMigrationsHistory` | All three existing EF migrations applied to the fresh Compose database. No schema update is required. |
| `docker compose -p urly-perf-verify stop redis` | Redirect returned HTTP 302 with the expected destination through database fallback. |
| `docker compose -p urly-perf-verify stop db` | Redirect and health returned HTTP 503. |
| `docker compose -p urly-perf-verify --profile observability logs --no-color collector` | Verified HTTP, redirect, cache, database, rate-limit and error signals. A synthetic slug and destination marker were absent from exports. |
| `docker compose -p urly-perf-verify --profile observability down -v` | Removed the disposable stack and database volume. |

Local troubleshooting included starting Docker Desktop after its daemon was
initially unavailable, rebuilding after a package target mismatch and correcting
the new tests' database registration to override developer-local configuration.
The first Compose outage smoke test returned HTTP 500 for a wrapped database
exception. The final run verified HTTP 503 after accounting for inner exceptions.

## Frontend

I validated a temporary Git archive with Node 20.20.2 and the repository lockfile.
The tracked frontend has no test script.

| Command | Result |
|---|---|
| `npm ci --no-audit --no-fund` | Installed 387 packages. The dependency tool warned about the pre-existing Next.js version. |
| `npm run lint` | Passed with zero ESLint warnings or errors. |
| `npx --no-install tsc --noEmit` | Passed. |
| `npm run build` | Production build passed. Browserslist reported stale dependency metadata. |

## Benchmarks and diff

[Benchmark commands, configuration and raw results](benchmarks.md) and
`git diff --check` accompany the change. Review included credential marker
checks across changed source, configuration, fixtures and measured output.
The recorded suite has 96 trials across baseline, Redis-enabled,
PostgreSQL-only and Redis-unavailable configurations with zero unexpected
responses. A shorter Redis smoke run also validated the final harness's
process-identity guard and cold warmup.
