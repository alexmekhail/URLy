import Link from 'next/link'
import type { ReactNode } from 'react'
import Spinner from '@/components/Spinner'
import type { UrlRecord } from '@/types'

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

function StatusBadge({ active, expired }: { active: boolean; expired: boolean }) {
  return (
    <span
      className={`inline-flex rounded-full px-2 py-0.5 text-xs font-semibold ${
        active && !expired
          ? 'bg-success/10 text-success ring-1 ring-inset ring-success/25'
          : 'bg-field text-muted ring-1 ring-inset ring-line'
      }`}
    >
      {active ? (expired ? 'Expired' : 'Active') : 'Inactive'}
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

interface LinksTableProps {
  urls: UrlRecord[]
  statsHref: (alias: string) => string
  setQrModalUrl: (url: string) => void
  handleDeactivate: (alias: string) => void
  deactivating?: Record<string, boolean>
  rowErrors?: Record<string, string>
  copyLink?: (url: string) => void
  showExpired?: boolean
  emptyMessage: ReactNode
}

export default function LinksTable({
  urls, statsHref, setQrModalUrl, handleDeactivate, deactivating = {},
  rowErrors = {}, copyLink, showExpired = false, emptyMessage,
}: LinksTableProps) {
  return (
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
                {emptyMessage}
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
                    href={statsHref(u.urlId)}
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
                  <StatusBadge active={u.isActive} expired={showExpired && formatExpiry(u.expiresAt).expired} />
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
                    {copyLink && <button type="button" onClick={() => copyLink(u.shortenedUrl)} className="button min-h-8 px-2 text-xs" aria-label={`Copy link for ${u.urlId}`}>Copy</button>}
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
  )
}
