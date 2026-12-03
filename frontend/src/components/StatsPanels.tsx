import ClicksChart from '@/components/ClicksChart'
import BreakdownList from '@/components/BreakdownList'
import type { UrlStats } from '@/types'

const DAY_OPTIONS = [7, 30, 90] as const
export type StatsDays = (typeof DAY_OPTIONS)[number]

export function StatsHeading({ slug, days, setDays }: {
  slug: string
  days: StatsDays
  setDays: (days: StatsDays) => void
}) {
  return (
    <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
      <h1 className="min-w-0 break-all font-mono text-2xl font-bold text-ink">{slug}</h1>
      <div className="flex gap-1 rounded-lg border border-line bg-surface p-1">
        {DAY_OPTIONS.map((d) => (
          <button
            key={d}
            aria-label={`Last ${d} days`}
            aria-pressed={days === d}
            onClick={() => setDays(d)}
            className={`rounded-md px-3 py-1 text-xs font-medium transition ${
              days === d
                ? 'bg-accent text-on-accent'
                : 'text-muted hover:text-ink'
            }`}
          >
            {d}d
          </button>
        ))}
      </div>
    </div>
  )
}

export function StatsPanels({ stats, days, slug }: { stats: UrlStats; days: StatsDays; slug: string }) {
  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-line bg-surface p-5 shadow-glow-sm">
        <p className="mb-1 text-xs font-semibold uppercase tracking-widest text-muted">
          Total clicks (last {days} days)
        </p>
        <p className="mb-4 text-4xl font-extrabold text-ink">{stats.totalClicks}</p>
        <ClicksChart data={stats.clicksPerDay} label={`Clicks per day for ${slug}`} />
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <BreakdownList title="Top Referrers" items={stats.topReferrers} emptyLabel="No referrer data yet" />
        <BreakdownList title="Countries" items={stats.countries} emptyLabel="No country data yet" />
        <BreakdownList title="Devices" items={stats.devices} emptyLabel="No device data yet" />
        <BreakdownList title="Browsers" items={stats.browsers} emptyLabel="No browser data yet" />
      </div>
    </div>
  )
}
