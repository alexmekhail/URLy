'use client'

import { THEME_STORAGE_KEY } from '@/lib/theme'

export default function ThemeToggle() {
  function toggleTheme() {
    const root = document.documentElement
    const theme = root.dataset.theme === 'light' ? 'dark' : 'light'
    root.dataset.theme = theme
    try {
      localStorage.setItem(THEME_STORAGE_KEY, theme)
    } catch {
      // The current page can still switch themes when storage is unavailable.
    }
  }

  return (
    <button type="button" onClick={toggleTheme} className="icon-button theme-toggle">
      <span className="theme-sun">
        <span className="sr-only">Switch to light mode</span>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
          <circle cx="12" cy="12" r="4" />
          <path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19m0-14-1.5 1.5m-11 11L5 19" />
        </svg>
      </span>
      <span className="theme-moon">
        <span className="sr-only">Switch to dark mode</span>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
          <path d="M20.7 14.4A9 9 0 0 1 9.6 3.3a9.1 9.1 0 1 0 11.1 11.1Z" />
        </svg>
      </span>
    </button>
  )
}
