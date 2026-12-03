'use client'

import { useEffect, useRef } from 'react'
import QrCode from '@/components/QrCode'

interface QrModalProps {
  value: string
  onClose: () => void
}

export default function QrModal({ value, onClose }: QrModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    const dialog = dialogRef.current
    dialog?.showModal()
    return () => dialog?.close()
  }, [])

  function closeDialog() {
    dialogRef.current?.close()
    onClose()
  }

  return (
    <dialog
      ref={dialogRef}
      className="w-[calc(100%_-_2rem)] max-w-xs rounded-lg border border-line bg-surface p-5 text-ink backdrop:bg-black/65"
      aria-label="QR code for this link"
      onCancel={(event) => {
        event.preventDefault()
        closeDialog()
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) closeDialog()
      }}
    >
      <div>
        <div className="mb-4 flex items-center justify-between gap-3">
          <p className="truncate font-mono text-sm">{value}</p>
          <button type="button" onClick={closeDialog} className="icon-button shrink-0" aria-label="Close QR code">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
              <path d="m6 6 12 12M18 6 6 18" />
            </svg>
          </button>
        </div>
        <QrCode value={value} />
      </div>
    </dialog>
  )
}
