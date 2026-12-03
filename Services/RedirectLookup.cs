using Microsoft.EntityFrameworkCore;
using UrlShortener.Models;

namespace UrlShortener.Services;

public sealed class RedirectRow
{
    public required string Version { get; init; }
    public string? Destination { get; init; }
    public bool IsActive { get; init; }
    public DateTime? ExpiresAt { get; init; }
    public DateTime? LastSafetyCheckAt { get; init; }
}

public sealed class RedirectLookup(UrlShortenerContext db)
{
    // The system column changes whenever a row is updated or replaced. The CASE
    // uses the same MVCC snapshot as the activation, expiry and safety metadata.
    public async Task<RedirectRow?> FindAsync(string slug, string? cachedVersion, CancellationToken ct)
    {
        using var span = RedirectTelemetry.Activities.StartActivity("redirect.postgresql.lookup");
        return await db.Database.SqlQuery<RedirectRow>($"""
            SELECT xmin::text AS "Version",
                   CASE WHEN xmin::text = {cachedVersion ?? string.Empty} THEN NULL ELSE "OriginalUrl" END AS "Destination",
                   "IsActive", "ExpiresAt", "LastSafetyCheckAt"
            FROM "Urls"
            WHERE "UrlId" = {slug}
            """).SingleOrDefaultAsync(ct);
    }

    public Task<int> SaveSafetyResultAsync(
        string slug, string version, string destination, bool isSafe, DateTime checkedAt, CancellationToken ct)
    {
        if (isSafe)
            return db.Database.ExecuteSqlInterpolatedAsync($"""
                UPDATE "Urls" SET "LastSafetyCheckAt" = {checkedAt}
                WHERE "UrlId" = {slug} AND xmin::text = {version} AND "IsActive"
                """, ct);

        // A concurrent successful recheck must not discard a flagged verdict for
        // the same destination. An edit to another destination requires re-evaluation.
        return db.Database.ExecuteSqlInterpolatedAsync($"""
            UPDATE "Urls" SET "IsActive" = false, "LastSafetyCheckAt" = {checkedAt}
            WHERE "UrlId" = {slug} AND "OriginalUrl" = {destination} AND "IsActive"
            """, ct);
    }
}
