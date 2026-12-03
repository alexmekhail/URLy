'use client'

import { useEffect, useRef, useState } from 'react'
import { shortenUrl } from '@/lib/api'
import { ApiError } from '@/types'
import Spinner from '@/components/Spinner'
import QrModal from '@/components/QrModal'
import { CheckIcon, WarningIcon } from '@/components/icons'

const EXPIRATION_LABELS: Record<string, string> = {
  '': 'Never expires',
  '1h': 'Expires in 1 hour',
  '1d': 'Expires in 1 day',
  '7d': 'Expires in 7 days',
  '30d': 'Expires in 30 days',
}

const ALIAS_PATTERN = /^[A-Za-z0-9_-]{3,30}$/

export default function HomePage() {
  const [inputUrl, setInputUrl] = useState('')
  const [expiresIn, setExpiresIn] = useState('')
  const [alias, setAlias] = useState('')
  const [qrOpen, setQrOpen] = useState(false)
  const [shortUrl, setShortUrl] = useState<string | null>(null)
  const [resultExpiresIn, setResultExpiresIn] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [copied, setCopied] = useState(false)
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const resultRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    resultRef.current?.scrollIntoView({ block: 'nearest' })
  }, [shortUrl])

  useEffect(() => () => {
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current)
  }, [])

  const aliasFormatError =
    alias && !ALIAS_PATTERN.test(alias)
      ? 'Alias must be 3–30 characters: letters, numbers, hyphens, underscores.'
      : null

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setError(null)
    setShortUrl(null)
    setCopied(false)
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current)

    if (aliasFormatError) {
      setError(aliasFormatError)
      return
    }

    setLoading(true)

    try {
      const result = await shortenUrl(inputUrl, expiresIn, alias || undefined)
      setShortUrl(result)
      setResultExpiresIn(expiresIn)
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : 'Something went wrong. Please try again.',
      )
    } finally {
      setLoading(false)
    }
  }

  async function handleCopy() {
    if (!shortUrl) return
    try {
      await navigator.clipboard.writeText(shortUrl)
      setCopied(true)
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current)
      copyTimerRef.current = setTimeout(() => setCopied(false), 2000)
    } catch {
      // Clipboard API unavailable (e.g. non-HTTPS) — fall back silently
    }
  }

  return (
    <div className="mx-auto flex min-h-[calc(100svh_-_4rem)] max-w-2xl flex-col justify-center px-5 py-12 sm:px-8">
      <div className="mb-8 text-center">
        <h1 className="text-4xl font-extrabold tracking-[-0.04em] text-ink sm:text-6xl">
          Shorten a link
        </h1>
        <p className="mt-3 text-sm text-muted sm:text-base">
          Create a short link with an optional alias and expiry.
        </p>
      </div>

      <form onSubmit={handleSubmit} noValidate aria-busy={loading}>
        <label htmlFor="url-input" className="mb-1.5 block text-sm font-medium text-muted">
          Destination URL
        </label>
        <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto]">
          <input
            id="url-input"
            type="url"
            value={inputUrl}
            onChange={(e) => setInputUrl(e.target.value)}
            placeholder="https://example.com/your-link"
            required
            disabled={loading}
            aria-invalid={!!error && !aliasFormatError}
            aria-describedby={error && !aliasFormatError ? 'url-error' : undefined}
            className="control w-full font-mono"
          />
          <button type="submit" className="button button-primary px-5" disabled={loading || !inputUrl.trim()}>
            {loading && <Spinner />}
            {loading ? 'Shortening…' : 'Shorten'}
          </button>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-3">
          <div className="min-w-0">
            <label htmlFor="alias-input" className="mb-1.5 block text-sm font-medium text-muted">Custom alias</label>
            <input
              id="alias-input"
              value={alias}
              onChange={(e) => setAlias(e.target.value)}
              placeholder="Optional"
              disabled={loading}
              aria-invalid={!!aliasFormatError}
              aria-describedby={aliasFormatError ? 'alias-error' : undefined}
              className="control w-full font-mono"
            />
          </div>
          <div className="min-w-0">
            <label htmlFor="expires-select" className="mb-1.5 block text-sm font-medium text-muted">Expires</label>
            <select
              id="expires-select"
              value={expiresIn}
              onChange={(e) => setExpiresIn(e.target.value)}
              disabled={loading}
              className="control w-full"
            >
              <option value="">Never</option>
              <option value="1h">1 hour</option>
              <option value="1d">1 day</option>
              <option value="7d">7 days</option>
              <option value="30d">30 days</option>
            </select>
          </div>
        </div>
        {aliasFormatError && <p id="alias-error" className="mt-2 text-sm text-danger">{aliasFormatError}</p>}
        {error && error !== aliasFormatError && (
          <p id="url-error" className="mt-3 flex items-start gap-2 text-sm text-danger" role="alert">
            <WarningIcon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
            {error}
          </p>
        )}
      </form>

      {shortUrl && (
        <div ref={resultRef} className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4" role="region" aria-label="Your short link">
          <div className="min-w-0">
            <p className="text-sm text-muted">Short link</p>
            <a href={shortUrl} target="_blank" rel="noopener noreferrer" className="break-all font-mono text-sm text-accent hover:underline">
              {shortUrl}
            </a>
            <p className="mt-1 text-xs text-muted">{EXPIRATION_LABELS[resultExpiresIn]}</p>
          </div>
          <div className="flex gap-2">
            <button type="button" onClick={handleCopy} className="button" aria-label={copied ? 'Link copied' : 'Copy short link'}>
              {copied && <CheckIcon className="h-4 w-4" aria-hidden />}
              {copied ? 'Copied' : 'Copy'}
            </button>
            <button type="button" onClick={() => setQrOpen(true)} className="button">QR code</button>
          </div>
        </div>
      )}
      {shortUrl && qrOpen && <QrModal value={shortUrl} onClose={() => setQrOpen(false)} />}
    </div>
  )
}
