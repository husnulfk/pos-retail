import { useEffect, useMemo, useRef, useState } from 'react'

import {
  submitCheckout,
  type CheckoutReceipt,
  type PaymentMethod,
} from '../lib/checkoutApi'
import {
  calcCartTotals,
  formatIDR,
  useAuthStore,
  useCartStore,
} from '../stores'

interface PaymentModalProps {
  shiftId: number
  onClose: () => void
  onCompleted: (receipt: CheckoutReceipt, method: PaymentMethod) => void
}

const CASH_INCREMENTS = [5000, 10000, 20000, 50000, 100000]

function buildQuickCashSuggestions(total: number): number[] {
  if (total <= 0) return []
  const candidates = new Set<number>([total])
  for (const step of [5000, 10000, 20000, 50000, 100000]) {
    const rounded = Math.ceil(total / step) * step
    if (rounded >= total) candidates.add(rounded)
  }
  return Array.from(candidates)
    .sort((a, b) => a - b)
    .slice(0, 5)
}

/** Deterministic local QR grid visual for QRIS checkout reference. */
function QrisVisual({ seed }: { seed: string }) {
  const size = 21
  const cells = useMemo(() => {
    let hash = 2166136261
    for (let i = 0; i < seed.length; i++) {
      hash ^= seed.charCodeAt(i)
      hash = Math.imul(hash, 16777619)
    }
    const grid: boolean[] = []
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        const inFinder =
          (r < 7 && c < 7) ||
          (r < 7 && c >= size - 7) ||
          (r >= size - 7 && c < 7)
        if (inFinder) {
          const lr = r >= size - 7 ? r - (size - 7) : r
          const lc = c >= size - 7 ? c - (size - 7) : c
          const border = lr === 0 || lr === 6 || lc === 0 || lc === 6
          const core = lr >= 2 && lr <= 4 && lc >= 2 && lc <= 4
          grid.push(border || core)
        } else {
          hash = Math.imul(hash ^ (r * 31 + c * 17), 16777619)
          grid.push((hash & 1) === 1)
        }
      }
    }
    return grid
  }, [seed])

  return (
    <svg
      viewBox={`0 0 ${size} ${size}`}
      className="h-44 w-44 rounded-lg border border-slate-200 bg-white p-2"
      role="img"
      aria-label={`Kode QRIS referensi ${seed}`}
    >
      {cells.map((filled, idx) => {
        if (!filled) return null
        const x = idx % size
        const y = Math.floor(idx / size)
        return (
          <rect
            key={idx}
            x={x}
            y={y}
            width={1}
            height={1}
            fill="#0f172a"
          />
        )
      })}
    </svg>
  )
}

export function PaymentModal({
  shiftId,
  onClose,
  onCompleted,
}: PaymentModalProps) {
  const items = useCartStore((s) => s.items)
  const discountAmount = useCartStore((s) => s.discountAmount)
  const clearCart = useCartStore((s) => s.clearCart)
  const token = useAuthStore((s) => s.token)

  const totals = useMemo(
    () => calcCartTotals(items, discountAmount),
    [items, discountAmount],
  )

  const [method, setMethod] = useState<PaymentMethod>('CASH')
  const [cashInput, setCashInput] = useState(() =>
    totals.total > 0 ? String(totals.total) : '',
  )
  const [notes, setNotes] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [receipt, setReceipt] = useState<CheckoutReceipt | null>(null)
  const [idemKey] = useState(() =>
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : `POS-${Date.now()}`,
  )

  const cashInputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const id = requestAnimationFrame(() => {
      cashInputRef.current?.focus()
      cashInputRef.current?.select()
    })
    return () => cancelAnimationFrame(id)
  }, [])

  const paidNumeric =
    method === 'QRIS'
      ? totals.total
      : Math.max(0, Number.parseInt(cashInput.replace(/\D/g, ''), 10) || 0)
  const changeAmount = paidNumeric - totals.total
  const canPay =
    !submitting &&
    items.length > 0 &&
    (method === 'QRIS' || paidNumeric >= totals.total)

  const quickCash = buildQuickCashSuggestions(totals.total)

  async function handleConfirmPayment() {
    if (!canPay) return
    setSubmitting(true)
    setError(null)

    try {
      let result: CheckoutReceipt
      if (token) {
        result = await submitCheckout(token, idemKey, {
          shift_id: shiftId,
          payment_method: method,
          paid_amount: paidNumeric,
          discount_amount: discountAmount,
          notes: notes.trim(),
          items: items.map((item) => ({
            product_id: item.productId,
            qty: item.quantity,
            discount_amount: item.discountAmount,
          })),
        })
      } else {
        // shortcut: local preview receipt when cashier has not signed in to backend API; remove once login screen gates POS access.
        result = {
          id: Date.now(),
          receipt_no: `LOCAL-${Date.now().toString().slice(-6)}`,
          subtotal_amount: totals.subtotal,
          tax_amount: totals.tax,
          rounding_amount: totals.rounding,
          total_amount: totals.total,
          change_amount: Math.max(changeAmount, 0),
        }
      }

      setReceipt(result)
      clearCart()
      onCompleted(result, method)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memproses transaksi.')
    } finally {
      setSubmitting(false)
    }
  }

  function handleKeyDown(e: React.KeyboardEvent) {
    if (e.key === 'Escape') {
      e.preventDefault()
      onClose()
      return
    }
    if (receipt && e.key === 'Enter') {
      e.preventDefault()
      onClose()
      return
    }
    if (!receipt && e.altKey && e.key === '1') {
      e.preventDefault()
      setMethod('CASH')
      requestAnimationFrame(() => cashInputRef.current?.focus())
      return
    }
    if (!receipt && e.altKey && e.key === '2') {
      e.preventDefault()
      setMethod('QRIS')
      return
    }
    if (!receipt && e.key === 'Enter' && canPay) {
      e.preventDefault()
      void handleConfirmPayment()
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="payment-modal-title"
      onKeyDown={handleKeyDown}
      onClick={(e) => {
        if (e.target === e.currentTarget && !submitting) onClose()
      }}
    >
      <div className="w-full max-w-xl overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
          <div className="flex items-center gap-2">
            <kbd className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-xs font-semibold text-slate-700">
              F12
            </kbd>
            <h2
              id="payment-modal-title"
              className="text-base font-semibold text-slate-900"
            >
              {receipt ? 'Pembayaran Berhasil' : 'Pembayaran Transaksi'}
            </h2>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            className="rounded px-2 py-1 text-xs font-medium text-slate-500 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-40"
          >
            Esc
          </button>
        </div>

        {receipt ? (
          <div className="space-y-5 p-6">
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-center">
              <p className="text-xs font-semibold uppercase tracking-wider text-emerald-700">
                {receipt.receipt_no}
              </p>
              <p className="mt-1 text-2xl font-bold text-emerald-950 tabular-nums">
                Kembalian {formatIDR(receipt.change_amount)}
              </p>
              <p className="mt-1 text-xs text-emerald-800">
                Metode: {method === 'CASH' ? 'Tunai' : 'QRIS'} · Total{' '}
                {formatIDR(receipt.total_amount)}
              </p>
            </div>

            <dl className="space-y-2 rounded-lg border border-slate-200 p-4 text-sm">
              <div className="flex justify-between">
                <dt className="text-slate-500">Subtotal</dt>
                <dd className="font-mono tabular-nums">
                  {formatIDR(receipt.subtotal_amount)}
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-500">PPN (11%)</dt>
                <dd className="font-mono tabular-nums">
                  {formatIDR(receipt.tax_amount)}
                </dd>
              </div>
              <div className="flex justify-between border-t border-slate-200 pt-2 font-semibold text-slate-900">
                <dt>Total Tagihan</dt>
                <dd className="font-mono tabular-nums">
                  {formatIDR(receipt.total_amount)}
                </dd>
              </div>
            </dl>

            <button
              type="button"
              onClick={onClose}
              className="w-full rounded-lg bg-slate-900 py-3 text-sm font-semibold text-white hover:bg-slate-800"
            >
              Transaksi Baru (Enter)
            </button>
          </div>
        ) : (
          <div className="space-y-5 p-5">
            <div className="flex items-baseline justify-between rounded-xl bg-slate-900 px-5 py-4 text-white">
              <div>
                <p className="text-xs uppercase tracking-wider text-slate-400">
                  Total Tagihan ({totals.itemCount} item)
                </p>
                <p className="text-xs text-slate-400">
                  Termasuk PPN {formatIDR(totals.tax)}
                </p>
              </div>
              <p className="font-mono text-3xl font-bold tabular-nums">
                {formatIDR(totals.total)}
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={method === 'CASH'}
                onClick={() => {
                  setMethod('CASH')
                  requestAnimationFrame(() => cashInputRef.current?.focus())
                }}
                className={`rounded-lg border px-4 py-2.5 text-sm font-semibold transition-colors ${
                  method === 'CASH'
                    ? 'border-slate-900 bg-slate-900 text-white'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                Tunai <span className="ml-1 text-xs opacity-70">Alt+1</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={method === 'QRIS'}
                onClick={() => setMethod('QRIS')}
                className={`rounded-lg border px-4 py-2.5 text-sm font-semibold transition-colors ${
                  method === 'QRIS'
                    ? 'border-slate-900 bg-slate-900 text-white'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                QRIS <span className="ml-1 text-xs opacity-70">Alt+2</span>
              </button>
            </div>

            {method === 'CASH' ? (
              <div className="space-y-4">
                <div>
                  <label
                    htmlFor="cash-received"
                    className="block text-xs font-semibold uppercase tracking-wider text-slate-600"
                  >
                    Uang Diterima (Rp)
                  </label>
                  <input
                    id="cash-received"
                    ref={cashInputRef}
                    type="text"
                    inputMode="numeric"
                    value={cashInput}
                    onChange={(e) =>
                      setCashInput(e.target.value.replace(/\D/g, ''))
                    }
                    className="mt-1.5 w-full rounded-lg border border-slate-300 px-4 py-3 font-mono text-2xl font-bold text-slate-900 tabular-nums focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
                  />
                </div>

                <div className="space-y-2">
                  <div className="flex flex-wrap gap-1.5">
                    {quickCash.map((amt, idx) => (
                      <button
                        key={amt}
                        type="button"
                        onClick={() => setCashInput(String(amt))}
                        className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono text-xs font-semibold text-slate-800 hover:border-slate-900 hover:bg-slate-100 tabular-nums"
                      >
                        {idx === 0 ? `Uang Pas` : formatIDR(amt)}
                      </button>
                    ))}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {CASH_INCREMENTS.map((inc) => (
                      <button
                        key={inc}
                        type="button"
                        onClick={() => setCashInput(String(paidNumeric + inc))}
                        className="rounded-md border border-slate-200 bg-white px-2.5 py-1 font-mono text-xs text-slate-600 hover:bg-slate-100 tabular-nums"
                      >
                        +{inc / 1000}rb
                      </button>
                    ))}
                  </div>
                </div>

                <div
                  className={`flex items-center justify-between rounded-lg border px-4 py-3 ${
                    changeAmount >= 0
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                      : 'border-red-200 bg-red-50 text-red-900'
                  }`}
                >
                  <span className="text-sm font-medium">
                    {changeAmount >= 0 ? 'Kembalian' : 'Kurang Bayar'}
                  </span>
                  <span className="font-mono text-xl font-bold tabular-nums">
                    {formatIDR(Math.abs(changeAmount))}
                  </span>
                </div>
              </div>
            ) : (
              <div className="flex flex-col items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 p-5 text-center">
                <QrisVisual seed={`${idemKey}:${totals.total}`} />
                <div>
                  <p className="text-sm font-semibold text-slate-900">
                    QRIS Dinamis · {formatIDR(totals.total)}
                  </p>
                  <p className="mt-0.5 font-mono text-xs text-slate-500">
                    Ref: {idemKey.slice(0, 12).toUpperCase()}
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    Minta pelanggan memindai QR, lalu konfirmasi setelah dana
                    diterima.
                  </p>
                </div>
              </div>
            )}

            <div>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Catatan transaksi (opsional)..."
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-800 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none"
              />
            </div>

            {!token && (
              <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                Belum login ke API backend — konfirmasi akan membuat struk lokal
                (mode preview).
              </p>
            )}

            {error && (
              <p
                role="alert"
                className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700"
              >
                {error}
              </p>
            )}

            <div className="flex items-center justify-end gap-2 border-t border-slate-200 pt-3">
              <button
                type="button"
                disabled={submitting}
                onClick={onClose}
                className="rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Batal (Esc)
              </button>
              <button
                type="button"
                disabled={!canPay}
                onClick={() => void handleConfirmPayment()}
                className="rounded-lg bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:bg-slate-300"
              >
                {submitting
                  ? 'Memproses...'
                  : method === 'CASH'
                    ? 'Selesaikan Tunai (Enter)'
                    : 'Konfirmasi QRIS Lunas (Enter)'}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
