import { useEffect, useRef, useState } from 'react'

import {
  closeShift,
  getCurrentShiftCashMovements,
  type CashierShift,
  type CloseShiftResult,
  type ShiftCashMovementsSummary,
} from '../lib/shiftApi'
import { formatIDR, useAuthStore } from '../stores'

interface CloseShiftModalProps {
  shift: CashierShift
  onClose: () => void
  onClosed: (result: CloseShiftResult) => void
  onLogout: () => void
}

export function CloseShiftModal({
  shift,
  onClose,
  onClosed,
  onLogout,
}: CloseShiftModalProps) {
  const token = useAuthStore((s) => s.token)
  const [closingCash, setClosingCash] = useState(String(shift.opening_cash))
  const [notes, setNotes] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [summary, setSummary] = useState<CloseShiftResult | null>(null)
  const [cashSummary, setCashSummary] =
    useState<ShiftCashMovementsSummary | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!token) return
    let active = true
    void getCurrentShiftCashMovements(token)
      .then((data) => {
        if (active) setCashSummary(data)
      })
      .catch(() => {
        // Non-blocking preview; backend recalculates authoritative totals on close.
      })
    return () => {
      active = false
    }
  }, [token])

  useEffect(() => {
    const id = requestAnimationFrame(() => {
      inputRef.current?.focus()
      inputRef.current?.select()
    })
    return () => cancelAnimationFrame(id)
  }, [])

  useEffect(() => {
    function onWindowKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape' && !submitting && !summary) {
        e.preventDefault()
        onClose()
      }
    }
    window.addEventListener('keydown', onWindowKeyDown)
    return () => window.removeEventListener('keydown', onWindowKeyDown)
  }, [onClose, submitting, summary])

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!token || submitting) return
    const parsedCash = Math.max(
      0,
      Number.parseInt(closingCash.replace(/\D/g, ''), 10) || 0,
    )
    setSubmitting(true)
    setError(null)
    try {
      const res = await closeShift(token, parsedCash, notes)
      setSummary(res)
      onClosed(res)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menutup shift.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-md-scrim/45 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="close-shift-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !submitting && !summary) onClose()
      }}
    >
      <div className="w-full max-w-md overflow-hidden rounded-[28px] bg-md-surface-container-lowest shadow-xl">
        <div className="flex items-center justify-between border-b border-md-outline-variant/60 px-6 py-4">
          <h2
            id="close-shift-title"
            className="text-lg font-medium text-md-on-surface"
          >
            {summary ? `Shift #${summary.id} Ditutup` : `Selesai Shift #${shift.id}`}
          </h2>
          {!summary && (
            <button
              type="button"
              disabled={submitting}
              onClick={onClose}
              className="rounded-full px-3 py-1.5 text-xs font-medium text-md-on-surface-variant transition-colors hover:bg-md-surface-container disabled:opacity-40"
            >
              Esc
            </button>
          )}
        </div>

        {summary ? (
          <div className="space-y-5 p-6">
            <div
              className={`rounded-[20px] p-4 text-center ${
                summary.cash_variance === 0
                  ? 'bg-md-primary-container text-md-on-primary-container'
                  : 'bg-md-error-container text-md-on-error-container'
              }`}
            >
              <p className="text-xs font-medium tracking-wider uppercase opacity-80">
                Selisih Kas
              </p>
              <p className="mt-1 font-mono text-2xl font-bold tabular-nums">
                {summary.cash_variance > 0 ? '+' : ''}
                {formatIDR(summary.cash_variance)}
              </p>
              <p className="mt-1 text-xs opacity-85">
                {summary.transaction_count} transaksi selesai
              </p>
            </div>

            <dl className="space-y-2 rounded-2xl bg-md-surface-container-low p-4 text-sm">
              <div className="flex justify-between">
                <dt className="text-md-on-surface-variant">Modal Awal</dt>
                <dd className="font-mono text-md-on-surface tabular-nums">
                  {formatIDR(summary.opening_cash)}
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-md-on-surface-variant">Penjualan Tunai</dt>
                <dd className="font-mono text-md-on-surface tabular-nums">
                  {formatIDR(summary.cash_sales)}
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-md-on-surface-variant">Penjualan QRIS</dt>
                <dd className="font-mono text-md-on-surface tabular-nums">
                  {formatIDR(summary.qris_sales)}
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-md-on-surface-variant">Total Cash In</dt>
                <dd className="font-mono text-md-primary tabular-nums">
                  +{formatIDR(summary.total_cash_in)}
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-md-on-surface-variant">Total Cash Out</dt>
                <dd className="font-mono text-md-error tabular-nums">
                  −{formatIDR(summary.total_cash_out)}
                </dd>
              </div>
              <div className="flex justify-between border-t border-md-outline-variant/60 pt-2">
                <dt className="text-md-on-surface-variant">Ekspektasi Laci</dt>
                <dd className="font-mono font-medium text-md-on-surface tabular-nums">
                  {formatIDR(summary.expected_cash)}
                </dd>
              </div>
              <div className="flex justify-between font-semibold text-md-on-surface">
                <dt>Kas Fisik</dt>
                <dd className="font-mono tabular-nums">
                  {formatIDR(summary.closing_cash)}
                </dd>
              </div>
            </dl>

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={onClose}
                className="h-11 rounded-full px-5 text-sm font-medium text-md-primary transition-colors hover:bg-md-primary/8"
              >
                Tetap di Kasir
              </button>
              <button
                type="button"
                onClick={onLogout}
                className="h-11 rounded-full bg-md-primary px-6 text-sm font-medium text-md-on-primary transition-colors hover:bg-md-primary/92"
              >
                Keluar Akun
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4 p-6">
            <p className="text-sm text-md-on-surface-variant">
              Hitung uang tunai di laci lalu masukkan nominalnya untuk menutup
              shift.
            </p>

            {cashSummary && (
              <dl className="space-y-1.5 rounded-2xl bg-md-surface-container-low p-3.5 text-xs">
                <div className="flex justify-between">
                  <dt className="text-md-on-surface-variant">Modal Awal</dt>
                  <dd className="font-mono text-md-on-surface tabular-nums">
                    {formatIDR(shift.opening_cash)}
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-md-on-surface-variant">Total Cash In</dt>
                  <dd className="font-mono text-md-primary tabular-nums">
                    +{formatIDR(cashSummary.total_cash_in)}
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-md-on-surface-variant">Total Cash Out</dt>
                  <dd className="font-mono text-md-error tabular-nums">
                    −{formatIDR(cashSummary.total_cash_out)}
                  </dd>
                </div>
              </dl>
            )}

            <div>
              <label
                htmlFor="closing-cash-input"
                className="mb-1.5 block text-xs font-medium tracking-wide text-md-on-surface-variant"
              >
                Uang Tunai di Laci (Rp)
              </label>
              <input
                id="closing-cash-input"
                ref={inputRef}
                type="text"
                inputMode="numeric"
                disabled={submitting}
                value={closingCash}
                onChange={(e) =>
                  setClosingCash(e.target.value.replace(/\D/g, ''))
                }
                className="h-12 w-full rounded-xl border border-md-outline bg-transparent px-4 font-mono text-xl font-bold text-md-on-surface tabular-nums focus:border-2 focus:border-md-primary focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="close-shift-notes"
                className="mb-1.5 block text-xs font-medium tracking-wide text-md-on-surface-variant"
              >
                Catatan Penutupan (opsional)
              </label>
              <input
                id="close-shift-notes"
                type="text"
                disabled={submitting}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Mis. Setor ke brankas"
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
                Batal (Esc)
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="h-11 rounded-full bg-md-error px-6 text-sm font-medium text-md-on-error transition-colors hover:bg-md-error/92 disabled:opacity-50"
              >
                {submitting ? 'Menutup...' : 'Tutup Shift'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  )
}
