# Local performance benchmarks

Run from the repository root with Python 3 and a PostgreSQL 16 installation that includes
`pg_stat_statements`. The runner starts a fresh PostgreSQL cluster on a private Unix socket,
sets an explicit database connection for a fresh API process, applies EF migrations, and
generates synthetic links. The HTTP generator targets loopback on a dynamically selected
port and inspects Location headers without following redirects.

```sh
dotnet build urlshortener.sln -c Release
python3 benchmarks/run.py --pg-bin "$(pg_config --bindir)" --output benchmarks/baseline.json
```

The default sweep uses 10,000 active links, 1, 8 and 32 concurrent clients, five seconds
per measured trial, and two repetitions. Each trial warms the application using the
popular link for one second. PostgreSQL statement counts cover both request processing
and click ingestion. A multi-row insert statement counts as one call. Each trial
allows a short interval for analytics to drain, then removes click rows and links
created by that trial. The client measures elapsed HTTP time including the response
body, reports nearest-rank percentiles and checks both the status code and exact
Location on redirects. For missing links, a 302 to the expected error page counts as
a correct response and contributes zero successful destination redirects.

| Scenario | Workload |
|---|---|
| Popular | One existing slug |
| Unique | Cycle through the whole synthetic dataset |
| Create | Distinct destinations with a one-hour expiry |
| Mixed | Approximately 90% popular redirects and 10% create |
| Missing | Distinct nonexistent slugs |

The runner raises the per-IP creation limit only in its own process so the
creation scenarios measure application work. Its isolated configuration omits
the Google Safe Browsing credential and seeds recently checked links. Measurements
share CPU and memory across PostgreSQL, the API, and the client. They describe
local workloads and exclude deployed proxy, database network, and Safe Browsing
latency. Repeated trials can differ due to JIT warmup, scheduling and host activity.

## Test environment

The measurements ran on an Apple M3 Pro Mac with 11 CPU cores and 18 GB RAM,
macOS 27.0 arm64, Python 3.13.7, .NET SDK 8.0.302 and .NET runtime 8.0.6.
PostgreSQL 16.15 used a private local Unix socket, 100 max connections,
128 MiB shared buffers, `fsync=on` and `synchronous_commit=on`. Redis 7.4.2
ran locally with persistence disabled, 64 MiB max memory and allkeys-LRU.
OTLP export was disabled for the timed runs. The benchmark's production
environment flag prevents local development secrets from loading. The script
supplies an explicit socket for the disposable database and enables migrations
only in that process.

The baseline used an unmodified Release build from `3bf98c5`; the optimized
build is the working tree at that base. The first baseline sweep overlapped
tool setup and frontend validation on the same Mac. Results include both
sweeps and should be read with that source of variation in mind.

## Reproduce the comparison

Build the original revision in a separate checkout and pass its Release DLL
with `--api-dll`. Build the optimized version in this checkout and use the
default DLL path for the remaining runs.

```sh
python3 benchmarks/run.py --pg-bin /path/to/postgresql-16/bin \
  --api-dll /path/to/original/bin/Release/net8.0/urlshortener.dll \
  --output benchmarks/baseline.json

python3 benchmarks/run.py --pg-bin /path/to/postgresql-16/bin \
  --redis-server /path/to/redis-server --projected-query \
  --output benchmarks/after-redis.json

python3 benchmarks/run.py --pg-bin /path/to/postgresql-16/bin \
  --projected-query --output benchmarks/after-postgresql.json

python3 benchmarks/run.py --pg-bin /path/to/postgresql-16/bin \
  --projected-query --redis-unavailable --scenarios popular \
  --output benchmarks/after-redis-unavailable.json
```

The outage run reserves a loopback port without accepting connections. It
measures fallback with Redis unavailable from startup. The separate Compose
check verifies fallback when Redis stops after the cache has been populated.
A sequential cold probe samples the first 100 reads of an empty cache after
warming the API. Redis INFO counters capture keyspace hits, misses and evictions
during each timed Redis trial. Keyspace hits measure Redis GET outcomes.
The API's own hit counter additionally requires a matching PostgreSQL version.

## Results

Each table reports the median of two trials. Percentile medians are medians of
the individual trial percentiles. PostgreSQL calls include analytics inserts.
The raw files contain both trials, latency averages and percentiles, response
counts, destination redirects per second, execution plans, and SQL statement counts.

| Run | Raw data | Trials | Unexpected responses |
|---|---|---:|---:|
| Original | [baseline.json](../benchmarks/baseline.json) | 30 | 0 |
| Updated with Redis | [after-redis.json](../benchmarks/after-redis.json) | 30 | 0 |
| Updated with PostgreSQL only | [after-postgresql.json](../benchmarks/after-postgresql.json) | 30 | 0 |
| Updated with Redis unavailable | [after-redis-unavailable.json](../benchmarks/after-redis-unavailable.json) | 6 | 0 |

### Popular slug at 32 concurrent clients

| Metric | Original | Updated with Redis | Change | Updated with PostgreSQL only | Change |
|---|---:|---:|---:|---:|---:|
| Requests per second | 12,666 | 12,947 | +2.2% | 13,552 | +7.0% |
| Destination redirects per second | 12,666 | 12,947 | +2.2% | 13,552 | +7.0% |
| Mean latency (ms) | 2.52 | 2.47 | -2.2% | 2.36 | -6.6% |
| p50 latency (ms) | 2.18 | 2.15 | -1.0% | 2.06 | -5.2% |
| p95 latency (ms) | 5.46 | 5.26 | -3.5% | 5.02 | -8.0% |
| p99 latency (ms) | 7.70 | 7.25 | -5.8% | 6.84 | -11.1% |
| PostgreSQL statements per request | 2.00 | 2.00 | +0.0% | 2.00 | +0.0% |
| Unexpected responses | 0.00% | 0.00% | +0.00 pp | 0.00% | +0.00 pp |

### Other workloads at 32 concurrent clients

| Workload | Original req/s | Redis req/s | PostgreSQL-only req/s | Original p95 | Redis p95 | PostgreSQL-only p95 |
|---|---:|---:|---:|---:|---:|---:|
| Unique | 12,657 | 12,870 | 13,606 | 5.42 ms | 5.34 ms | 5.00 ms |
| Create | 8,483 | 10,065 | 10,216 | 7.71 ms | 6.02 ms | 5.94 ms |
| Mixed | 11,287 | 12,328 | 12,714 | 6.39 ms | 5.63 ms | 5.41 ms |
| Missing | 13,958 | 13,352 | 13,953 | 4.90 ms | 5.13 ms | 4.92 ms |

### Concurrency, cold cache, and outage

| Popular clients | Original req/s | Redis req/s | PostgreSQL-only req/s | Redis unavailable req/s | Redis unavailable p95 |
|---|---:|---:|---:|---:|---:|
| 1 | 3,504 | 3,812 | 3,875 | 3,482 | 0.43 ms |
| 8 | 12,282 | 12,273 | 12,560 | 12,618 | 1.03 ms |
| 32 | 12,666 | 12,947 | 13,552 | 13,596 | 5.02 ms |

The 100 sequential cold redirects measured 0.56 ms p50, 0.58 ms p95 and 0.60 ms p99. The sustained one-client warm popular trial medians were 0.24, 0.35 and 0.54 ms respectively.
The warm popular workload at 32 clients had a 100.0% Redis keyspace hit ratio. The first unique sweep at one client saw 46.3% hits, and later unique trials reused entries warmed by earlier sweeps.

### Interpretation

- Concurrent creation increased from 8,483 to 10,216 req/s (+20.4%). The benchmark uses expiring links and isolates the eliminated slug preflight. PostgreSQL statement volume fell from 2.00 to 1.00 per create.
- The original and both optimized redirect projections used an index scan on `PK_Urls`. The warm redirect uses one version/eligibility lookup and one analytics INSERT statement per accepted click. Query batching can reduce client round trips while PostgreSQL still counts each INSERT.
- In this workload PostgreSQL alone returned 13,552 req/s at 32 clients, and adding Redis returned 12,947 req/s. Redis avoids returning destination bytes from PostgreSQL on a validated hit and still requires the authoritative lookup. A second local network hop and JSON serialization can outweigh that saving for short destinations.
- Keep PostgreSQL-only as the default. Redis measurements on a realistic network and with long destinations would clarify whether the cache helps a deployed workload.
