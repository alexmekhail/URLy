'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { getUrls, deactivateUrl } from '@/lib/api'
import { ApiError } from '@/types'
import type { UrlRecord } from '@/types'
import Spinner from '@/components/Spinner'
import LinksTable from '@/components/LinksTable'
import QrModal from '@/components/QrModal'

const LS_KEY = 'urlshortener_apikey'

// ── Skeleton loader ───────────────────────────────────────────────────────────

function TableSkeleton() {
  return (
    <div className="space-y-2 py-4" aria-label="Loading URLs…">
      {[...Array(4)].map((_, i) => (
        <div key={i} className="h-10 animate-pulse rounded-md bg-field" />
      ))}
    </div>
  )
}

// ── Main page ─────────────────────────────────────────────────────────────────

export default function DashboardPage() {
  const [apiKey, setApiKey] = useState('')
  const [urls, setUrls] = useState<UrlRecord[]>([])
  // Don't show loading spinner until we actually have a key to fetch with.
  const [loading, setLoading] = useState(false)
  const [fetchError, setFetchError] = useState<string | null>(null)

  /** Per-row busy flags while a DELETE is in flight */
  const [deactivating, setDeactivating] = useState<Record<string, boolean>>({})
  /** Per-row error messages from failed DELETE requests */
  const [rowErrors, setRowErrors] = useState<Record<string, string>>({})
  /** The shortened URL whose QR modal is currently open, or null if none. */
  const [qrModalUrl, setQrModalUrl] = useState<string | null>(null)

  // Hydrate the API key from localStorage on first render (client-only).
  // Setting apiKey here causes fetchUrls (which depends on apiKey) to re-run
  // automatically via the effect below — no manual fetch call needed.
  useEffect(() => {
    const stored = localStorage.getItem(LS_KEY)
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Read the key only after browser hydration.
    if (stored) setApiKey(stored)
  }, [])

  const fetchUrls = useCallback(async () => {
    // Don't attempt a fetch without a key — it would always fail with 401.
    if (!apiKey) return
    setLoading(true)
    setFetchError(null)
    try {
      const data = await getUrls(apiKey)
      // API already returns newest-first, but sort client-side as a safety net.
      setUrls(data.slice().sort((a, b) => b.createdAt.localeCompare(a.createdAt)))
    } catch (err) {
      setFetchError(
        err instanceof ApiError ? err.message : 'Could not load URLs. Is the API running?',
      )
    } finally {
      setLoading(false)
    }
  }, [apiKey])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Show loading while synchronizing data for the API key.
    void fetchUrls()
  }, [fetchUrls])

  function handleApiKeyChange(value: string) {
    setApiKey(value)
    localStorage.setItem(LS_KEY, value)
  }

  async function handleDeactivate(urlId: string) {
    // Clear previous error for this row
    setRowErrors((prev) => {
      const next = { ...prev }
      delete next[urlId]
      return next
    })
    setDeactivating((prev) => ({ ...prev, [urlId]: true }))

    try {
      await deactivateUrl(urlId, apiKey)
      // Update the row in place — no full page reload
      setUrls((prev) =>
        prev.map((u) => (u.urlId === urlId ? { ...u, isActive: false } : u)),
      )
    } catch (err) {
      const msg =
        err instanceof ApiError ? err.message : 'Deactivation failed. Please try again.'
      setRowErrors((prev) => ({ ...prev, [urlId]: msg }))
    } finally {
      setDeactivating((prev) => {
        const next = { ...prev }
        delete next[urlId]
        return next
      })
    }
  }

  // ── Render ──────────────────────────────────────────────────────────────────

  return (
    <div className="mx-auto max-w-6xl px-5 py-10 sm:px-8 sm:py-14">
      <div className="mb-7">
        <h1 className="text-3xl font-bold tracking-tight text-ink">Admin Dashboard</h1>
        <p className="mt-2 text-sm text-muted">Manage links and see how they’re used.</p>
      </div>

      <div className="mb-5">
        <label htmlFor="api-key-input" className="mb-1.5 block text-sm font-medium text-muted">
          Admin API key
        </label>
        <div className="flex items-stretch gap-2">
          <input
            id="api-key-input"
            type="password"
            value={apiKey}
            onChange={(e) => handleApiKeyChange(e.target.value)}
            placeholder="Enter your API key"
            className="control w-full sm:max-w-sm"
          />
          <button
            type="button"
            onClick={() => void fetchUrls()}
            disabled={loading || !apiKey}
            className="button"
          >
            {loading && <Spinner className="h-3.5 w-3.5" />}
            {loading ? 'Loading…' : 'Refresh'}
          </button>
        </div>
      </div>

      {/* ── Table area ──────────────────────────────────────────────────────── */}
      {!apiKey ? (
        <p className="border-t border-line py-8 text-sm text-muted">Enter your API key to view your links.</p>
      ) : loading ? (
        <TableSkeleton />
      ) : fetchError ? (
        <div
          className="rounded-xl border border-danger/30 bg-danger/10 px-4 py-3 text-sm text-danger"
          role="alert"
        >
          <strong>Error:</strong> {fetchError}
        </div>
      ) : (
        <LinksTable
          urls={urls}
          statsHref={(alias) => `/dashboard/links/${encodeURIComponent(alias)}`}
          setQrModalUrl={setQrModalUrl}
          handleDeactivate={handleDeactivate}
          deactivating={deactivating}
          rowErrors={rowErrors}
          emptyMessage={<>No URLs yet. <Link href="/" className="text-ink underline">Shorten one on the home page!</Link></>}
        />
      )}

      {qrModalUrl && <QrModal value={qrModalUrl} onClose={() => setQrModalUrl(null)} />}
    </div>
  )
}
