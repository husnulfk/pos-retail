import { useCallback, useEffect, useRef, useState } from 'react'

import {
  getCurrentShiftCashMovements,
  recordShiftCashMovement,
  type CashMovementType,
  type CashierShift,
  type ShiftCashMovement,
  type ShiftCashMovementsSummary,
} from '../lib/shiftApi'
import { formatIDR, useAuthStore } from '../stores'

interface CashMovementModalProps {
  shift: CashierShift
  onClose: () => void
  onRecorded?: (movement: ShiftCashMovement) => void
}

function formatTime(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return d.toLocaleTimeString('id-ID', {
    hour: '2-digit',
    minute: '2-digit',
  })
}

export function CashMovementModal({
  shift,
  onClose,
  onRecorded,
}: CashMovementModalProps) {
  const token = useAuthStore((s) => s.token)
  const [movementType, setMovementType] = useState<CashMovementType>('CASH_IN')
  const [amount, setAmount] = useState('')
  const [reason, setReason] = useState('')
  const [summary, setSummary] = useState<ShiftCashMovementsSummary | null>(null)
  const [loading, setLoading] = useState(true)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const amountInputRef = useRef<HTMLInputElement>(null)

  const loadMovements = useCallback(async () => {
    if (!token) return
    try {
      const data = await getCurrentShiftCashMovements(token)
      setSummary(data)
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Gagal memuat riwayat kas laci.',
      )
    } finally {
      setLoading(false)
    }
  }, [token])

  useEffect(() => {
    if (!token) return
    let active = true
    void getCurrentShiftCashMovements(token)
      .then((data) => {
        if (active) setSummary(data)
      })
      .catch((err: unknown) => {
        if (active) {
          setError(
            err instanceof Error
              ? err.message
              : 'Gagal memuat riwayat kas laci.',
          )
        }
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [token])

  useEffect(() => {
    const id = requestAnimationFrame(() => {
      amountInputRef.current?.focus()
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

    const parsedAmount = Number.parseInt(amount.replace(/\D/g, ''), 10) || 0
    if (parsedAmount <= 0) {
      setError('Nominal kas harus lebih dari Rp 0.')
      amountInputRef.current?.focus()
      return
    }
    const trimmedReason = reason.trim()
    if (!trimmedReason) {
      setError('Alasan kas masuk/keluar wajib diisi.')
      return
    }

    setSubmitting(true)
    setError(null)
    try {
      const created = await recordShiftCashMovement(token, {
        movement_type: movementType,
        amount: parsedAmount,
        reason: trimmedReason,
      })
      setAmount('')
      setReason('')
      await loadMovements()
      onRecorded?.(created)
      requestAnimationFrame(() => {
        amountInputRef.current?.focus()
      })
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Gagal mencatat kas laci.',
      )
    } finally {
      setSubmitting(false)
    }
  }

  const totalIn = summary?.total_cash_in ?? 0
  const totalOut = summary?.total_cash_out ?? 0
  const netCash = summary?.net_cash ?? 0
  const movements = summary?.movements ?? []

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-md-scrim/45 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="cash-movement-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !submitting) onClose()
      }}
    >
      <div className="flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden rounded-[28px] bg-md-surface-container-lowest shadow-xl">
        <div className="flex items-center justify-between border-b border-md-outline-variant/60 px-6 py-4">
          <div>
            <h2
              id="cash-movement-title"
              className="text-lg font-medium text-md-on-surface"
            >
              Kas Laci · Shift #{shift.id}
            </h2>
            <p className="text-xs text-md-on-surface-variant">
              Catat kas masuk atau kas keluar non-penjualan
            </p>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            className="rounded-full px-3 py-1.5 text-xs font-medium text-md-on-surface-variant transition-colors hover:bg-md-surface-container disabled:opacity-40"
          >
            Esc
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto p-6">
          <div className="grid grid-cols-3 gap-2.5">
            <div className="rounded-2xl bg-md-primary-container/60 p-3">
              <p className="text-[11px] font-medium text-md-on-primary-container/80">
                Kas Masuk
              </p>
              <p className="mt-1 font-mono text-sm font-bold text-md-on-primary-container tabular-nums">
                +{formatIDR(totalIn)}
              </p>
            </div>
            <div className="rounded-2xl bg-md-error-container/70 p-3">
              <p className="text-[11px] font-medium text-md-on-error-container/80">
                Kas Keluar
              </p>
              <p className="mt-1 font-mono text-sm font-bold text-md-on-error-container tabular-nums">
                −{formatIDR(totalOut)}
              </p>
            </div>
            <div className="rounded-2xl bg-md-surface-container p-3">
              <p className="text-[11px] font-medium text-md-on-surface-variant">
                Selisih Kas
              </p>
              <p className="mt-1 font-mono text-sm font-bold text-md-on-surface tabular-nums">
                {netCash > 0 ? '+' : ''}
                {formatIDR(netCash)}
              </p>
            </div>
          </div>

          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
            <div
              role="group"
              aria-label="Jenis mutasi kas"
              className="grid grid-cols-2 gap-1.5 rounded-full bg-md-surface-container p-1"
            >
              <button
                type="button"
                disabled={submitting}
                aria-pressed={movementType === 'CASH_IN'}
                onClick={() => setMovementType('CASH_IN')}
                className={`h-10 rounded-full text-sm font-medium transition-colors ${
                  movementType === 'CASH_IN'
                    ? 'bg-md-primary text-md-on-primary shadow-xs'
                    : 'text-md-on-surface-variant hover:text-md-on-surface'
                }`}
              >
                Kas Masuk
              </button>
              <button
                type="button"
                disabled={submitting}
                aria-pressed={movementType === 'CASH_OUT'}
                onClick={() => setMovementType('CASH_OUT')}
                className={`h-10 rounded-full text-sm font-medium transition-colors ${
                  movementType === 'CASH_OUT'
                    ? 'bg-md-error text-md-on-error shadow-xs'
                    : 'text-md-on-surface-variant hover:text-md-on-surface'
                }`}
              >
                Kas Keluar
              </button>
            </div>

            <div>
              <label
                htmlFor="cash-movement-amount"
                className="mb-1.5 block text-xs font-medium tracking-wide text-md-on-surface-variant"
              >
                Nominal (Rp)
              </label>
              <input
                id="cash-movement-amount"
                ref={amountInputRef}
                type="text"
                inputMode="numeric"
                disabled={submitting}
                value={amount}
                onChange={(e) => setAmount(e.target.value.replace(/\D/g, ''))}
                placeholder="50000"
                className="h-12 w-full rounded-xl border border-md-outline bg-transparent px-4 font-mono text-xl font-bold text-md-on-surface tabular-nums focus:border-2 focus:border-md-primary focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="cash-movement-reason"
                className="mb-1.5 block text-xs font-medium tracking-wide text-md-on-surface-variant"
              >
                Alasan (wajib diisi)
              </label>
              <input
                id="cash-movement-reason"
                type="text"
                required
                maxLength={255}
                disabled={submitting}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder={
                  movementType === 'CASH_IN'
                    ? 'Mis. Tambah uang kembalian'
                    : 'Mis. Beli kantong plastik / setor tengah shift'
                }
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

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={submitting}
                onClick={onClose}
                className="h-11 rounded-full px-5 text-sm font-medium text-md-primary transition-colors hover:bg-md-primary/8 disabled:opacity-40"
              >
                Tutup
              </button>
              <button
                type="submit"
                disabled={submitting}
                className={`h-11 rounded-full px-6 text-sm font-medium transition-colors disabled:opacity-50 ${
                  movementType === 'CASH_IN'
                    ? 'bg-md-primary text-md-on-primary hover:bg-md-primary/92'
                    : 'bg-md-error text-md-on-error hover:bg-md-error/92'
                }`}
              >
                {submitting
                  ? 'Menyimpan...'
                  : movementType === 'CASH_IN'
                    ? 'Simpan Kas Masuk'
                    : 'Simpan Kas Keluar'}
              </button>
            </div>
          </form>

          <div className="border-t border-md-outline-variant/60 pt-4">
            <h3 className="mb-2.5 text-xs font-medium tracking-wide text-md-on-surface-variant uppercase">
              Riwayat Shift Ini ({movements.length})
            </h3>
            {loading && !summary ? (
              <p className="rounded-2xl bg-md-surface-container-low px-4 py-5 text-center text-xs text-md-on-surface-variant">
                Memuat riwayat kas laci...
              </p>
            ) : movements.length === 0 ? (
              <p className="rounded-2xl bg-md-surface-container-low px-4 py-5 text-center text-xs text-md-on-surface-variant">
                Belum ada catatan kas masuk atau keluar di shift ini.
              </p>
            ) : (
              <ul className="max-h-56 divide-y divide-md-outline-variant/40 overflow-y-auto rounded-2xl border border-md-outline-variant/50 bg-md-surface-container-low">
                {movements.map((m) => {
                  const isIn = m.movement_type === 'CASH_IN'
                  return (
                    <li
                      key={m.id}
                      className="flex items-center justify-between gap-3 px-4 py-3 text-sm"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ${
                              isIn
                                ? 'bg-md-primary-container text-md-on-primary-container'
                                : 'bg-md-error-container text-md-on-error-container'
                            }`}
                          >
                            {isIn ? 'Masuk' : 'Keluar'}
                          </span>
                          <span className="font-mono text-[11px] text-md-on-surface-variant">
                            {formatTime(m.created_at)}
                          </span>
                        </div>
                        <p className="mt-1 truncate text-xs text-md-on-surface">
                          {m.reason}
                        </p>
                      </div>
                      <span
                        className={`shrink-0 font-mono text-sm font-semibold tabular-nums ${
                          isIn ? 'text-md-primary' : 'text-md-error'
                        }`}
                      >
                        {isIn ? '+' : '−'}
                        {formatIDR(m.amount)}
                      </span>
                    </li>
                  )
                })}
              </ul>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
