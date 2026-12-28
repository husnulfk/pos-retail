import { useEffect, useMemo, useRef, useState } from 'react'

import {
  submitCheckout,
  type CheckoutReceipt,
  type PaymentMethod,
} from '../lib/checkoutApi'
import type { Promotion } from '../lib/promoApi'
import { evaluateCartPromotions } from '../lib/promoEngine'
import type {
  PrintableReceipt,
  ReceiptPaperWidth,
  ReceiptPreferences,
} from '../lib/receipt'
import {
  calcCartTotals,
  formatIDR,
  useAuthStore,
  useCartStore,
} from '../stores'

interface PaymentModalProps {
  shiftId: number
  activePromos: Promotion[]
  receiptPrefs: ReceiptPreferences
  onChangeReceiptPrefs: (next: ReceiptPreferences) => void
  onPrintReceipt: (receipt: PrintableReceipt) => void
  onClose: () => void
  onCompleted: (
    receipt: CheckoutReceipt,
    method: PaymentMethod,
    printable: PrintableReceipt,
  ) => void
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
      className="h-44 w-44 rounded-2xl border border-md-outline-variant bg-md-surface-container-lowest p-2.5"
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
            fill="#161d1c"
          />
        )
      })}
    </svg>
  )
}

export function PaymentModal({
  shiftId,
  activePromos,
  receiptPrefs,
  onChangeReceiptPrefs,
  onPrintReceipt,
  onClose,
  onCompleted,
}: PaymentModalProps) {
  const items = useCartStore((s) => s.items)
  const discountAmount = useCartStore((s) => s.discountAmount)
  const couponCode = useCartStore((s) => s.couponCode)
  const clearCart = useCartStore((s) => s.clearCart)
  const token = useAuthStore((s) => s.token)
  const user = useAuthStore((s) => s.user)

  const promoEval = useMemo(
    () => evaluateCartPromotions(items, activePromos, couponCode),
    [activePromos, couponCode, items],
  )
  const totals = useMemo(
    () =>
      calcCartTotals(
        promoEval.items,
        Math.max(discountAmount, promoEval.totalOrderDiscount),
      ),
    [discountAmount, promoEval],
  )

  const [method, setMethod] = useState<PaymentMethod>('CASH')
  const [cashInput, setCashInput] = useState(() =>
    totals.total > 0 ? String(totals.total) : '',
  )
  const [notes, setNotes] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [receipt, setReceipt] = useState<CheckoutReceipt | null>(null)
  const [printableReceipt, setPrintableReceipt] =
    useState<PrintableReceipt | null>(null)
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
    if (!token) {
      setError('Sesi kasir berakhir. Silakan login kembali.')
      return
    }
    setSubmitting(true)
    setError(null)

    try {
      const result = await submitCheckout(token, idemKey, {
        shift_id: shiftId,
        payment_method: method,
        paid_amount: paidNumeric,
        discount_amount: totals.discount,
        coupon_code: promoEval.appliedCoupon || undefined,
        notes: notes.trim(),
        items: promoEval.items.map((item) => ({
          product_id: item.productId,
          qty: item.quantity,
          discount_amount: item.discountAmount,
        })),
      })

      const printable: PrintableReceipt = {
        receiptNo: result.receipt_no,
        createdAt: new Date().toISOString(),
        cashierName: user?.full_name ?? user?.username ?? 'Kasir',
        shiftId,
        status: 'COMPLETED',
        isReprint: false,
        items: promoEval.items.map((item) => ({
          name: item.name,
          qty: item.quantity,
          unitPrice: item.price,
          discountAmount: item.discountAmount,
          subtotal: Math.max(
            item.price * item.quantity - item.discountAmount,
            0,
          ),
        })),
        subtotalAmount: result.subtotal_amount,
        discountAmount: totals.discount,
        couponCode: promoEval.appliedCoupon || undefined,
        dppAmount: Math.max(result.subtotal_amount - totals.discount, 0),
        taxAmount: result.tax_amount,
        totalAmount: result.total_amount,
        paymentMethod: method,
        paidAmount: paidNumeric,
        changeAmount: result.change_amount,
      }

      setReceipt(result)
      setPrintableReceipt(printable)
      clearCart()
      onCompleted(result, method, printable)
      if (receiptPrefs.autoPrint) {
        onPrintReceipt(printable)
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memproses transaksi.')
    } finally {
      setSubmitting(false)
    }
  }

  const handleConfirmRef = useRef<() => void>(() => {})

  useEffect(() => {
    handleConfirmRef.current = () => {
      void handleConfirmPayment()
    }
  })

  // Listen on window so Alt+1/Alt+2, Esc, and Enter keep working even when cash input unmounts on QRIS tab.
  useEffect(() => {
    function onWindowKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape' && !submitting) {
        e.preventDefault()
        onClose()
        return
      }
      if (
        receipt &&
        printableReceipt &&
        (e.key === 'Enter' || e.key === 'p' || e.key === 'P')
      ) {
        e.preventDefault()
        onPrintReceipt(printableReceipt)
        return
      }
      if (!receipt && e.altKey && (e.key === '1' || e.code === 'Digit1')) {
        e.preventDefault()
        setMethod('CASH')
        requestAnimationFrame(() => {
          cashInputRef.current?.focus()
          cashInputRef.current?.select()
        })
        return
      }
      if (!receipt && e.altKey && (e.key === '2' || e.code === 'Digit2')) {
        e.preventDefault()
        setMethod('QRIS')
        return
      }
      if (!receipt && e.key === 'Enter' && canPay) {
        e.preventDefault()
        handleConfirmRef.current()
      }
    }

    window.addEventListener('keydown', onWindowKeyDown)
    return () => window.removeEventListener('keydown', onWindowKeyDown)
  }, [canPay, onClose, onPrintReceipt, printableReceipt, receipt, submitting])

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-md-scrim/45 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="payment-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !submitting) onClose()
      }}
    >
      <div className="w-full max-w-xl overflow-hidden rounded-[28px] bg-md-surface-container-lowest shadow-xl">
        <div className="flex items-center justify-between border-b border-md-outline-variant/60 px-6 py-4">
          <div className="flex items-center gap-2.5">
            <kbd className="rounded-md bg-md-surface-container-high px-2 py-0.5 font-mono text-xs font-semibold text-md-on-surface-variant">
              F12
            </kbd>
            <h2
              id="payment-modal-title"
              className="text-lg font-medium text-md-on-surface"
            >
              {receipt ? 'Transaksi Lunas' : 'Pembayaran'}
            </h2>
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

        {receipt ? (
          <div className="space-y-5 p-6">
            <div className="rounded-[20px] bg-md-primary-container p-5 text-center text-md-on-primary-container">
              <p className="font-mono text-xs font-semibold tracking-wider uppercase opacity-80">
                {receipt.receipt_no}
              </p>
              <p className="mt-1 font-mono text-2xl font-bold tabular-nums">
                Kembalian {formatIDR(receipt.change_amount)}
              </p>
              <p className="mt-1 text-xs opacity-85">
                Metode: {method === 'CASH' ? 'Tunai' : 'QRIS'} · Total{' '}
                {formatIDR(receipt.total_amount)}
              </p>
            </div>

            <dl className="space-y-2 rounded-2xl bg-md-surface-container-low p-4 text-sm">
              <div className="flex justify-between">
                <dt className="text-md-on-surface-variant">Subtotal</dt>
                <dd className="font-mono text-md-on-surface tabular-nums">
                  {formatIDR(receipt.subtotal_amount)}
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-md-on-surface-variant">PPN (11%)</dt>
                <dd className="font-mono text-md-on-surface tabular-nums">
                  {formatIDR(receipt.tax_amount)}
                </dd>
              </div>
              <div className="flex justify-between border-t border-md-outline-variant/60 pt-2 font-semibold text-md-on-surface">
                <dt>Total Tagihan</dt>
                <dd className="font-mono tabular-nums">
                  {formatIDR(receipt.total_amount)}
                </dd>
              </div>
            </dl>

            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-md-outline-variant/60 px-4 py-3 text-xs">
              <div className="flex items-center gap-2">
                <span className="text-md-on-surface-variant">Lebar Kertas</span>
                <div className="inline-flex rounded-full bg-md-surface-container p-0.5">
                  {(['58mm', '80mm'] as ReceiptPaperWidth[]).map((w) => (
                    <button
                      key={w}
                      type="button"
                      aria-pressed={receiptPrefs.paperWidth === w}
                      onClick={() =>
                        onChangeReceiptPrefs({
                          ...receiptPrefs,
                          paperWidth: w,
                        })
                      }
                      className={`rounded-full px-3 py-1 font-mono text-[11px] font-semibold transition-colors ${
                        receiptPrefs.paperWidth === w
                          ? 'bg-md-primary text-md-on-primary'
                          : 'text-md-on-surface-variant hover:text-md-on-surface'
                      }`}
                    >
                      {w}
                    </button>
                  ))}
                </div>
              </div>
              <label className="inline-flex cursor-pointer items-center gap-2 text-md-on-surface">
                <input
                  type="checkbox"
                  checked={receiptPrefs.autoPrint}
                  onChange={(e) =>
                    onChangeReceiptPrefs({
                      ...receiptPrefs,
                      autoPrint: e.target.checked,
                    })
                  }
                  className="h-4 w-4 accent-md-primary"
                />
                <span>Auto-print setelah bayar</span>
              </label>
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <button
                type="button"
                disabled={!printableReceipt}
                onClick={() => {
                  if (printableReceipt) onPrintReceipt(printableReceipt)
                }}
                className="h-12 w-full rounded-full bg-md-primary text-sm font-medium text-md-on-primary transition-colors hover:bg-md-primary/92 disabled:opacity-40"
              >
                Cetak Struk (Enter / P)
              </button>
              <button
                type="button"
                onClick={onClose}
                className="h-12 w-full rounded-full border border-md-outline-variant bg-md-surface-container-lowest text-sm font-medium text-md-on-surface transition-colors hover:bg-md-surface-container"
              >
                Transaksi Baru (Esc)
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-5 p-6">
            <div className="flex items-baseline justify-between rounded-[20px] bg-md-primary-container px-5 py-4 text-md-on-primary-container">
              <div>
                <p className="text-xs font-medium tracking-wider uppercase opacity-80">
                  Total Tagihan ({totals.itemCount} item)
                </p>
                <p className="text-xs opacity-75">
                  Termasuk PPN {formatIDR(totals.tax)}
                </p>
              </div>
              <p className="font-mono text-3xl font-bold tabular-nums">
                {formatIDR(totals.total)}
              </p>
            </div>

            {/* M3 Segmented Button */}
            <div
              className="grid grid-cols-2 overflow-hidden rounded-full border border-md-outline"
              role="tablist"
            >
              <button
                type="button"
                role="tab"
                aria-selected={method === 'CASH'}
                onClick={() => {
                  setMethod('CASH')
                  requestAnimationFrame(() => cashInputRef.current?.focus())
                }}
                className={`flex h-11 items-center justify-center gap-2 border-r border-md-outline text-sm font-medium transition-colors ${
                  method === 'CASH'
                    ? 'bg-md-secondary-container text-md-on-secondary-container'
                    : 'bg-transparent text-md-on-surface hover:bg-md-surface-container'
                }`}
              >
                {method === 'CASH' && <span aria-hidden="true">✓</span>}
                <span>Tunai</span>
                <span className="font-mono text-xs opacity-70">Alt+1</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={method === 'QRIS'}
                onClick={() => setMethod('QRIS')}
                className={`flex h-11 items-center justify-center gap-2 text-sm font-medium transition-colors ${
                  method === 'QRIS'
                    ? 'bg-md-secondary-container text-md-on-secondary-container'
                    : 'bg-transparent text-md-on-surface hover:bg-md-surface-container'
                }`}
              >
                {method === 'QRIS' && <span aria-hidden="true">✓</span>}
                <span>QRIS</span>
                <span className="font-mono text-xs opacity-70">Alt+2</span>
              </button>
            </div>

            {method === 'CASH' ? (
              <div className="space-y-4">
                <div>
                  <label
                    htmlFor="cash-received"
                    className="mb-1.5 block text-xs font-medium tracking-wide text-md-on-surface-variant"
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
                    className="h-14 w-full rounded-xl border border-md-outline bg-transparent px-4 font-mono text-2xl font-bold text-md-on-surface tabular-nums focus:border-2 focus:border-md-primary focus:outline-none"
                  />
                </div>

                {/* M3 Assist Chips */}
                <div className="space-y-2">
                  <div className="flex flex-wrap gap-2">
                    {quickCash.map((amt, idx) => (
                      <button
                        key={amt}
                        type="button"
                        onClick={() => setCashInput(String(amt))}
                        className="h-9 rounded-lg border border-md-outline-variant bg-md-surface-container-low px-3 font-mono text-xs font-medium text-md-on-surface transition-colors hover:bg-md-secondary-container/70 tabular-nums"
                      >
                        {idx === 0 ? 'Uang Pas' : formatIDR(amt)}
                      </button>
                    ))}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {CASH_INCREMENTS.map((inc) => (
                      <button
                        key={inc}
                        type="button"
                        onClick={() => setCashInput(String(paidNumeric + inc))}
                        className="h-8 rounded-lg border border-md-outline-variant/70 bg-transparent px-2.5 font-mono text-xs text-md-on-surface-variant transition-colors hover:bg-md-surface-container tabular-nums"
                      >
                        +{inc / 1000}rb
                      </button>
                    ))}
                  </div>
                </div>

                <div
                  className={`flex items-center justify-between rounded-2xl px-4 py-3.5 ${
                    changeAmount >= 0
                      ? 'bg-md-secondary-container/70 text-md-on-secondary-container'
                      : 'bg-md-error-container text-md-on-error-container'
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
              <div className="flex flex-col items-center gap-3 rounded-2xl bg-md-surface-container-low p-5 text-center">
                <QrisVisual seed={`${idemKey}:${totals.total}`} />
                <div>
                  <p className="text-sm font-medium text-md-on-surface">
                    QRIS Dinamis · {formatIDR(totals.total)}
                  </p>
                  <p className="mt-0.5 font-mono text-xs text-md-on-surface-variant">
                    Ref: {idemKey.slice(0, 12).toUpperCase()}
                  </p>
                  <p className="mt-1 text-xs text-md-on-surface-variant">
                    Pelanggan scan QR ini. Konfirmasi setelah dana masuk.
                  </p>
                </div>
              </div>
            )}

            <div>
              <label htmlFor="payment-notes" className="sr-only">
                Catatan transaksi
              </label>
              <input
                id="payment-notes"
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Catatan transaksi (opsional)..."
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
                type="button"
                disabled={!canPay}
                onClick={() => void handleConfirmPayment()}
                className="h-11 rounded-full bg-md-primary px-6 text-sm font-medium text-md-on-primary transition-colors hover:bg-md-primary/92 disabled:cursor-not-allowed disabled:bg-md-on-surface/12 disabled:text-md-on-surface/38"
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
