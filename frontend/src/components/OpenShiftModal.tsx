import { useEffect, useRef, useState } from 'react'

import { openShift, type CashierShift } from '../lib/shiftApi'
import { useAuthStore } from '../stores'

interface OpenShiftModalProps {
  onClose: () => void
  onOpened: (shift: CashierShift) => void
}

export function OpenShiftModal({ onClose, onOpened }: OpenShiftModalProps) {
  const token = useAuthStore((s) => s.token)
  const [openingCash, setOpeningCash] = useState('0')
  const [notes, setNotes] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const id = requestAnimationFrame(() => {
      inputRef.current?.focus()
      inputRef.current?.select()
    })
    return () => cancelAnimationFrame(id)
  }, [])

  useEffect(() => {
    function onWindowKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape' && !submitting) {
        e.preventDefault()
        onClose()
      }
    }
    window.addEventListener('keydown', onWindowKeyDown)
    return () => window.removeEventListener('keydown', onWindowKeyDown)
  }, [onClose, submitting])

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!token || submitting) return
    const parsedCash = Math.max(
      0,
      Number.parseInt(openingCash.replace(/\D/g, ''), 10) || 0,
    )
    setSubmitting(true)
    setError(null)
    try {
      const shift = await openShift(token, parsedCash, notes)
      onOpened(shift)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal membuka shift.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-md-scrim/45 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="open-shift-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !submitting) onClose()
      }}
    >
      <div className="w-full max-w-md overflow-hidden rounded-[28px] bg-md-surface-container-lowest shadow-xl">
        <div className="flex items-center justify-between border-b border-md-outline-variant/60 px-6 py-4">
          <h2
            id="open-shift-title"
            className="text-lg font-medium text-md-on-surface"
          >
            Buka Shift Kasir
          </h2>
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            className="rounded-full px-3 py-1.5 text-xs font-medium text-md-on-surface-variant transition-colors hover:bg-md-surface-container disabled:opacity-40"
          >
            Esc
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4 p-6">
          <p className="text-sm text-md-on-surface-variant">
            Shift kasir harus dibuka terlebih dahulu sebelum memproses transaksi
            pembayaran.
          </p>

          <div>
            <label
              htmlFor="opening-cash-input"
              className="mb-1.5 block text-xs font-medium tracking-wide text-md-on-surface-variant"
            >
              Modal Awal Laci Kas (Rp)
            </label>
            <input
              id="opening-cash-input"
              ref={inputRef}
              type="text"
              inputMode="numeric"
              disabled={submitting}
              value={openingCash}
              onChange={(e) =>
                setOpeningCash(e.target.value.replace(/\D/g, ''))
              }
              className="h-12 w-full rounded-xl border border-md-outline bg-transparent px-4 font-mono text-xl font-bold text-md-on-surface tabular-nums focus:border-2 focus:border-md-primary focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="shift-notes-input"
              className="mb-1.5 block text-xs font-medium tracking-wide text-md-on-surface-variant"
            >
              Catatan Shift (opsional)
            </label>
            <input
              id="shift-notes-input"
              type="text"
              disabled={submitting}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Contoh: Shift Pagi Kassa 1"
              className="h-11 w-full rounded-xl border border-md-outline-variant bg-transparent px-3.5 text-sm text-md-on-surface placeholder:text-md-on-surface-variant/70 focus:border-2 focus:border-md-primary focus:outline-none"
            />
          </div>

          {error && (
            <p
              role="alert"
              className="rounded-2xl bg-md-error-container px-4 py-3 text-xs font-medium text-md-on-error-container"
            >
              {error}
            </p>
          )}

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              disabled={submitting}
              onClick={onClose}
              className="h-11 rounded-full px-5 text-sm font-medium text-md-primary transition-colors hover:bg-md-primary/8 disabled:opacity-40"
            >
              Nanti (Esc)
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="h-11 rounded-full bg-md-primary px-6 text-sm font-medium text-md-on-primary transition-colors hover:bg-md-primary/92 disabled:opacity-50"
            >
              {submitting ? 'Membuka Shift...' : 'Buka Shift (Enter)'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
