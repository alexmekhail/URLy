# Redirect architecture

URLy uses ASP.NET Core and EF Core with Npgsql. The Next.js frontend calls the same
API routes and renders the same destination, expiry, and error flows. Production
routing is defined in the Vercel manifest. The local stack uses Compose.

## Consistency

1. The API reads the optional Redis entry by case-sensitive slug. The value contains
   the public destination and PostgreSQL row version.
2. PostgreSQL performs an indexed read using the slug primary key. In one statement,
   it provides activation, expiry, the last safety check, and the current row version.
   The SQL projection returns the destination only if the Redis version differs or
   is absent.
3. The API rejects inactive or expired links and runs a safety recheck when due.
   It queues analytics only for an eligible destination redirect.
4. A miss may populate Redis with a TTL capped by the next safety check and by
   link expiry. The API uses set-if-absent or a compare-and-set when replacing a
   version it previously observed. This admits one fill when multiple requests
   start from the same cache value and keeps a delayed fill from overwriting a
   different value. Delete and safety writes invalidate after PostgreSQL succeeds.

The PostgreSQL version check applies even when invalidation fails or an earlier
read repopulates Redis after a mutation. Reads that begin after a committed mutation
see the new database state. A request that already read the old snapshot can
complete concurrently with a later mutation. Safety rechecks use a conditional
update, and a flagged verdict can disable the same destination even when a
concurrent safe recheck refreshed its timestamp. Future APIs that edit the target
should also reset its safety timestamp so the new target gets checked.

Negative entries are omitted. A nonexistent slug still costs an indexed read,
but never occupies cache memory or hides a newly created alias. Every request
needs a PostgreSQL snapshot, so single-flight would not remove database traffic.
Concurrent misses may issue redundant Redis fill attempts, which Redis resolves
atomically. The local Redis service uses a 64 MiB cap and allkeys-LRU eviction.
Use a private Redis instance with a dedicated namespace per database, and rotate
the namespace on database restore or replacement. On Redis loss, the
multiplexer reconnects while API reads continue against PostgreSQL.

## Database and analytics

The measured redirect plan uses the existing slug primary key. The redirect query
projects only version, eligibility and the destination when needed. URL creation
now uses PostgreSQL's primary key as the uniqueness arbiter. Normal requests omit
the preflight slug existence lookup. Sequential non-expiring requests for the
same destination still reuse the existing link when no alias is specified.
Auth and the per-instance, per-IP create limiter continue to use the current
rules. No database migration is required.

The dashboard includes an unbounded list and in-process aggregation across a
bounded date range. Pagination and database-side aggregations would need
workload-specific measurements and coordination with the dashboard contract.
Connection pool limits should be sized against the database and replica count in
a deployed environment.

Click ingestion remains best-effort. A bounded process-local queue decouples
batch inserts from the redirect response. Persisted counts derive from click
rows, so simultaneous clicks do not depend on racing read-modify-write
increments. Queue saturation, insert failures, or abrupt instance termination can
lose events. A transactional outbox or acknowledged broker with idempotent
consumption would improve durability and add an acknowledged write or broker hop
to the request path. That change requires a separate architecture decision.

The cache saves destination transfer and application materialization for hits.
It adds one network hop and leaves PostgreSQL necessary for every redirect.
Making Redis the sole read path while requiring immediate deactivation across
instances would need stronger cross-service coordination or a revised
consistency contract. The local performance results guide whether to enable Redis.
