'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { getUrls, deactivateUrl } from '@/lib/api'
import { ApiError } from '@/types'
import type { UrlRecord } from '@/types'
import Spinner from '@/components/Spinner'
import QrModal from '@/components/QrModal'

const LS_KEY = 'urlshortener_apikey'

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  })
}

function formatExpiry(expiresAt: string | null): { label: string; expired: boolean } {
  if (!expiresAt) return { label: 'Never', expired: false }
  const expired = new Date(expiresAt).getTime() <= Date.now()
  return { label: expired ? `Expired ${formatDate(expiresAt)}` : formatDate(expiresAt), expired }
}

// ── Sub-components ────────────────────────────────────────────────────────────

function StatusBadge({ active }: { active: boolean }) {
  return (
    <span
      className={`inline-flex rounded-full px-2 py-0.5 text-xs font-semibold ${
        active
          ? 'bg-success/10 text-success ring-1 ring-inset ring-success/25'
          : 'bg-field text-muted ring-1 ring-inset ring-line'
      }`}
    >
      {active ? 'Active' : 'Inactive'}
    </span>
  )
}

interface DeactivateButtonProps {
  urlId: string
  busy: boolean
  error: string | undefined
  onDeactivate: (urlId: string) => void
}

function DeactivateButton({ urlId, busy, error, onDeactivate }: DeactivateButtonProps) {
  return (
    <div className="flex flex-col items-start gap-1">
      <button
        onClick={() => onDeactivate(urlId)}
        disabled={busy}
        className="flex items-center gap-1.5 rounded-md border border-danger/40 px-3 py-1
          text-xs font-medium text-danger transition
          hover:bg-danger/10 active:scale-95 disabled:cursor-not-allowed disabled:opacity-50"
        aria-label={`Deactivate ${urlId}`}
      >
        {busy && <Spinner className="h-3 w-3" />}
        {busy ? 'Deactivating…' : 'Deactivate'}
      </button>
      {error && (
        <span className="text-xs text-danger" role="alert">
          {error}
        </span>
      )}
    </div>
  )
}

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
        <div className="overflow-x-auto rounded-lg border border-line"
          tabIndex={0} role="region" aria-label="Short links table">
          <table className="w-full min-w-[600px] divide-y divide-line text-sm">
            <thead>
              <tr className="bg-field/55">
                {['Short link', 'Clicks', 'Expires', 'Status', 'Actions'].map(
                  (heading) => (
                    <th
                      key={heading}
                      scope="col"
                      className={`px-4 py-3 text-xs font-semibold text-muted ${heading === 'Clicks' ? 'text-right' : 'text-left'}`}
                    >
                      {heading}
                    </th>
                  ),
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {urls.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-12 text-center text-muted">
                    No URLs yet.{' '}
                    <a href="/" className="text-ink underline hover:text-ink">
                      Shorten one on the home page!
                    </a>
                  </td>
                </tr>
              ) : (
                urls.map((u) => (
                  <tr
                    key={u.urlId}
                    className={`transition-colors ${
                      u.isActive
                        ? 'hover:bg-field/55'
                        : 'bg-field/35 '
                    }`}
                  >
                    <td className="max-w-[18rem] px-4 py-3">
                      <Link
                        href={`/dashboard/links/${encodeURIComponent(u.urlId)}`}
                        className="break-all font-mono font-medium text-accent hover:underline"
                        aria-label={`View stats for ${u.urlId}`}
                      >
                        /{u.urlId}
                      </Link>
                      <p title={u.originalUrl} className="mt-1 truncate font-mono text-xs text-muted">
                        {u.originalUrl}
                      </p>
                      <p className="mt-1 text-xs text-muted">Created {formatDate(u.createdAt)}</p>
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums">{u.clickCount}</td>
                    <td className={`whitespace-nowrap px-4 py-3 ${formatExpiry(u.expiresAt).expired ? 'text-danger' : 'text-muted'}`}>
                      {formatExpiry(u.expiresAt).label}
                    </td>

                    {/* Status */}
                    <td className="px-4 py-3">
                      <StatusBadge active={u.isActive} />
                    </td>

                    {/* Action */}
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2">
                        <button
                          onClick={() => setQrModalUrl(u.shortenedUrl)}
                          className="button min-h-8 px-2 text-xs"
                          aria-label={`Show QR code for ${u.urlId}`}
                        >
                          QR
                        </button>
                        {u.isActive ? (
                          <DeactivateButton
                            urlId={u.urlId}
                            busy={!!deactivating[u.urlId]}
                            error={rowErrors[u.urlId]}
                            onDeactivate={handleDeactivate}
                          />
                        ) : (
                          <span className="text-xs text-muted">—</span>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {qrModalUrl && <QrModal value={qrModalUrl} onClose={() => setQrModalUrl(null)} />}
    </div>
  )
}
