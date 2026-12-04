'use client'

import { useCallback, useEffect, useState } from 'react'
import { useParams } from 'next/navigation'
import Link from 'next/link'
import { getUrlStats } from '@/lib/api'
import { ApiError } from '@/types'
import type { UrlStats } from '@/types'
import Spinner from '@/components/Spinner'
import { StatsHeading, StatsPanels, type StatsDays } from '@/components/StatsPanels'

const LS_KEY = 'urlshortener_apikey'

export default function LinkStatsPage() {
  const params = useParams<{ slug: string }>()
  const slug = decodeURIComponent(params.slug)

  const [apiKey, setApiKey] = useState('')
  const [days, setDays] = useState<StatsDays>(30)
  const [stats, setStats] = useState<UrlStats | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const stored = localStorage.getItem(LS_KEY)
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Read the key only after browser hydration.
    if (stored) setApiKey(stored)
  }, [])

  const fetchStats = useCallback(async () => {
    if (!apiKey) return
    setLoading(true)
    setError(null)
    try {
      const data = await getUrlStats(slug, apiKey, days)
      setStats(data)
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'Could not load stats. Is the API running?',
      )
    } finally {
      setLoading(false)
    }
  }, [apiKey, slug, days])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Show loading while fetching the selected statistics.
    void fetchStats()
  }, [fetchStats])

  return (
    <div className="mx-auto max-w-4xl px-4 py-8">
      <Link
        href="/dashboard"
        className="mb-4 inline-block text-sm text-muted transition hover:text-ink"
      >
        ← Back to dashboard
      </Link>

      <StatsHeading slug={slug} days={days} setDays={setDays} />

      {!apiKey ? (
        <div className="rounded-xl border border-line bg-surface px-4 py-3 text-sm text-muted">
          Enter your admin API key on the{' '}
          <Link href="/dashboard" className="text-ink underline hover:text-ink">
            dashboard
          </Link>{' '}
          to view stats.
        </div>
      ) : loading ? (
        <div className="space-y-2 py-4" aria-label="Loading stats…">
          {[...Array(3)].map((_, i) => (
            <div key={i} className="h-10 animate-pulse rounded-md bg-field" />
          ))}
        </div>
      ) : error ? (
        <div
          className="rounded-xl border border-danger/30 bg-danger/10 px-4 py-3 text-sm text-danger"
          role="alert"
        >
          <strong>Error:</strong> {error}
        </div>
      ) : stats ? (
        <StatsPanels stats={stats} days={days} slug={slug} />
      ) : null}
    </div>
  )
}
