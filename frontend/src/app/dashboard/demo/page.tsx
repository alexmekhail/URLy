'use client'

import { Suspense, useEffect, useState, type FormEvent } from 'react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import LinksTable from '@/components/LinksTable'
import QrModal from '@/components/QrModal'
import { StatsHeading, StatsPanels, type StatsDays } from '@/components/StatsPanels'
import { getDemoStats, makeDemoLink, makeDemoLinks } from '@/lib/demo'
import type { UrlRecord } from '@/types'

const DEMO_PATH = '/dashboard/demo'

function DemoWorkspace() {
  const params = useSearchParams()
  const selected = params.get('link')
  const [now, setNow] = useState<Date | null>(null)
  const [links, setLinks] = useState<UrlRecord[]>([])
  const [query, setQuery] = useState('')
  const [alias, setAlias] = useState('')
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [qrUrl, setQrUrl] = useState<string | null>(null)
  const [days, setDays] = useState<StatsDays>(30)

  function resetDemo() {
    const date = new Date()
    setNow(date)
    setLinks(makeDemoLinks(date))
    setQuery('')
    setAlias('')
    setError('')
    setMessage('')
    setDays(30)
  }

  // Seed dates after hydration using the visitor's clock.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(resetDemo, [])

  function addLink(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const value = alias.trim()
    setMessage('')
    if (!/^[a-zA-Z0-9_-]{3,30}$/.test(value)) {
      setError('Use 3–30 letters, digits, hyphens, or underscores.')
      return
    }
    if (links.some((link) => link.urlId === value)) {
      setError('That alias is already in this demo workspace.')
      return
    }
    if (links.length >= 50) {
      setError('This workspace holds up to 50 links. Reset the demo to create more.')
      return
    }
    setLinks((previous) => [makeDemoLink(value, new Date()), ...previous])
    setAlias('')
    setQuery('')
    setError('')
    setMessage(`Created fictional link /${value}.`)
  }

  async function copyLink(url: string) {
    try {
      await navigator.clipboard.writeText(url)
      setMessage('Fictional link copied.')
    } catch {
      setMessage(`Clipboard unavailable. Copy this fictional link: ${url}`)
    }
  }

  const link = links.find((item) => item.urlId === selected)
  const search = query.trim().toLowerCase()
  const visible = links.filter((item) =>
    item.urlId.toLowerCase().includes(search) || item.originalUrl.toLowerCase().includes(search),
  )

  return (
    <div className={`mx-auto px-5 py-10 sm:px-8 sm:py-14 ${selected ? 'max-w-4xl' : 'max-w-6xl'}`}>
      <div className="mb-7 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-ink">Analytics Demo</h1>
          <p className="mt-2 text-sm text-muted">Demo mode · All links and analytics are fictional.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="button" onClick={() => {
            resetDemo()
            window.history.replaceState(null, '', DEMO_PATH)
            setMessage('Demo reset.')
          }}>Reset demo</button>
          <Link href="/" className="button">Exit demo<span className="sr-only"> and return to URL shortening</span></Link>
        </div>
      </div>

      {!now ? <p role="status" className="text-sm text-muted">Loading demo…</p> : selected ? (
        <>
          <Link href={DEMO_PATH} className="mb-4 inline-block text-sm text-muted hover:text-ink">← Back to demo dashboard</Link>
          {link ? (
            <>
              <StatsHeading slug={link.urlId} days={days} setDays={setDays} />
              <StatsPanels stats={getDemoStats(link, now, days)} days={days} slug={link.urlId} />
            </>
          ) : (
            <p role="alert" className="rounded-xl border border-line bg-surface p-4 text-sm text-muted">
              This fictional link is unavailable. Links created in the demo disappear when the workspace is reset or reloaded.
            </p>
          )}
        </>
      ) : (
        <>
          <p className="mb-5 text-sm text-muted">
            {links.length} fictional links <span aria-hidden="true">·</span>{' '}
            {links.reduce((total, item) => total + item.clickCount, 0).toLocaleString()} simulated clicks
          </p>
          <div className="mb-5 flex flex-wrap items-end gap-4">
            <div className="w-full sm:max-w-xs">
              <label htmlFor="demo-search" className="mb-1.5 block text-sm font-medium text-muted">Search links</label>
              <input id="demo-search" type="search" className="control w-full" value={query} onChange={(event) => setQuery(event.target.value)} />
            </div>
            <form className="w-full sm:max-w-sm" onSubmit={addLink} noValidate>
              <label htmlFor="demo-alias" className="mb-1.5 block text-sm font-medium text-muted">New fictional alias</label>
              <div className="flex gap-2">
                <input id="demo-alias" className="control min-w-0 flex-1" value={alias} maxLength={30}
                  aria-invalid={!!error} aria-describedby={error ? 'demo-alias-error' : undefined}
                  onChange={(event) => { setAlias(event.target.value); setError('') }} />
                <button type="submit" className="button shrink-0">Create link</button>
              </div>
            </form>
          </div>
          {error && <p id="demo-alias-error" role="alert" className="mb-3 text-sm text-danger">{error}</p>}
          <p className="mb-3 break-all text-sm text-muted empty:hidden" role="status">{message}</p>
          <LinksTable
            urls={visible}
            statsHref={(value) => `${DEMO_PATH}?link=${encodeURIComponent(value)}`}
            setQrModalUrl={setQrUrl}
            handleDeactivate={(value) => {
              setLinks((previous) => previous.map((item) => item.urlId === value ? { ...item, isActive: false } : item))
              setMessage(`Deactivated fictional link /${value}.`)
            }}
            copyLink={copyLink}
            showExpired
            emptyMessage="No fictional links match your search."
          />
          <p className="mt-3 text-xs text-muted">Copy and QR use fictional short URLs. Workspace changes last until you reload or leave the demo.</p>
        </>
      )}
      {qrUrl && <QrModal value={qrUrl} onClose={() => setQrUrl(null)} />}
    </div>
  )
}

export default function DemoPage() {
  return (
    <Suspense fallback={<p role="status" className="mx-auto max-w-6xl px-5 py-10 text-sm text-muted">Loading demo…</p>}>
      <DemoWorkspace />
    </Suspense>
  )
}
