import Link from 'next/link'
import ThemeToggle from '@/components/ThemeToggle'

function GridIcon({ className }: { className?: string }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.4"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden
    >
      <rect x="1" y="1" width="6" height="6" rx="1.2" />
      <rect x="9" y="1" width="6" height="6" rx="1.2" />
      <rect x="1" y="9" width="6" height="6" rx="1.2" />
      <rect x="9" y="9" width="6" height="6" rx="1.2" />
    </svg>
  )
}

export default function Header() {
  return (
    <header className="sticky top-0 z-30 border-b border-line bg-canvas/95 backdrop-blur-sm">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-5 sm:px-8">
        <Link href="/" className="font-mono text-xl font-semibold tracking-tight text-ink" aria-label="URLy home">
          url/<span className="text-accent">y</span>
        </Link>
        <nav aria-label="Main navigation" className="flex items-center gap-2 sm:gap-3">
          <Link href="/dashboard/demo" className="rounded-md px-2 py-2 text-sm font-semibold text-accent hover:underline">
            Explore Demo
          </Link>
          <Link href="/dashboard" className="flex items-center gap-2 rounded-md px-2 py-2 text-sm font-medium text-muted hover:text-ink">
            <GridIcon className="hidden h-3.5 w-3.5 sm:block" />
            Dashboard
          </Link>
          <ThemeToggle />
        </nav>
      </div>
    </header>
  )
}
