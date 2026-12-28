import { useState } from 'react'

import type { CartPromoEvaluation } from '../lib/promoEngine'
import { formatIDR, type CartTotals } from '../stores'

interface OrderSummaryPanelProps {
  hasItems: boolean
  totals: CartTotals
  promoEval: CartPromoEvaluation
  couponCode: string
  heldCount: number
  onApplyCoupon: (code: string) => void
  onPay: () => void
  onOpenSearch: () => void
  onEditQty: () => void
  onOpenHold: () => void
  onClearCart: () => void
}

export function OrderSummaryPanel({
  hasItems,
  totals,
  promoEval,
  couponCode,
  heldCount,
  onApplyCoupon,
  onPay,
  onOpenSearch,
  onEditQty,
  onOpenHold,
  onClearCart,
}: OrderSummaryPanelProps) {
  const [couponDraft, setCouponDraft] = useState(couponCode)

  return (
    <aside className="flex flex-col justify-between gap-5 rounded-[24px] border border-md-outline-variant/60 bg-md-surface-container-lowest p-5 shadow-2xs">
      <div className="space-y-4">
        <div className="flex items-center justify-between border-b border-md-outline-variant/50 pb-3">
          <h2 className="text-base font-medium text-md-on-surface">
            Ringkasan
          </h2>
          <span className="rounded-full bg-md-secondary-container px-3 py-1 font-mono text-xs font-semibold text-md-on-secondary-container tabular-nums">
            {totals.itemCount} item
          </span>
        </div>

        <dl className="space-y-2.5 text-sm">
          <div className="flex justify-between">
            <dt className="text-md-on-surface-variant">Subtotal</dt>
            <dd className="font-mono font-medium text-md-on-surface tabular-nums">
              {formatIDR(totals.subtotal)}
            </dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-md-on-surface-variant">PPN 11%</dt>
            <dd className="font-mono font-medium text-md-on-surface tabular-nums">
              {formatIDR(totals.tax)}
            </dd>
          </div>
          {totals.discount > 0 && (
            <div className="flex justify-between text-md-primary">
              <dt>Diskon / Promo</dt>
              <dd className="font-mono font-medium tabular-nums">
                −{formatIDR(totals.discount)}
              </dd>
            </div>
          )}
        </dl>

        <form
          onSubmit={(e) => {
            e.preventDefault()
            onApplyCoupon(couponDraft)
          }}
          className="flex gap-2"
        >
          <input
            type="text"
            aria-label="Kode kupon"
            value={couponCode ? couponCode : couponDraft}
            onChange={(e) => setCouponDraft(e.target.value.toUpperCase())}
            placeholder="Kode kupon..."
            disabled={Boolean(couponCode)}
            className="h-10 min-w-0 flex-1 rounded-xl border border-md-outline-variant bg-transparent px-3 font-mono text-xs uppercase text-md-on-surface placeholder:font-sans placeholder:normal-case focus:border-2 focus:border-md-primary focus:outline-none disabled:opacity-70"
          />
          {couponCode ? (
            <button
              type="button"
              onClick={() => {
                onApplyCoupon('')
                setCouponDraft('')
              }}
              className="h-10 rounded-xl border border-md-outline-variant px-3 text-xs font-medium text-md-error hover:bg-md-error-container/60"
            >
              Hapus
            </button>
          ) : (
            <button
              type="submit"
              className="h-10 rounded-xl bg-md-secondary-container px-3 text-xs font-medium text-md-on-secondary-container hover:brightness-95"
            >
              Terapkan
            </button>
          )}
        </form>

        {promoEval.couponError && (
          <p className="text-xs font-medium text-md-error">
            {promoEval.couponError}
          </p>
        )}
        {promoEval.appliedPromos.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {promoEval.appliedPromos.map((ap, idx) => (
              <span
                key={`${ap.promotion_id}-${idx}`}
                className="rounded-full bg-md-secondary-container/70 px-2.5 py-1 text-[11px] font-medium text-md-on-secondary-container"
              >
                {ap.coupon_code ? `[${ap.coupon_code}] ` : ''}
                {ap.name} (−{formatIDR(ap.amount)})
              </span>
            ))}
          </div>
        )}

        <div className="rounded-[20px] bg-md-primary-container px-5 py-4 text-md-on-primary-container">
          <p className="text-xs font-medium tracking-wider uppercase opacity-80">
            Total Bayar
          </p>
          <p className="mt-1 font-mono text-3xl font-bold tracking-tight tabular-nums sm:text-[32px]">
            {formatIDR(totals.total)}
          </p>
        </div>
      </div>

      <div className="space-y-3">
        <button
          type="button"
          disabled={!hasItems}
          onClick={onPay}
          className="flex h-14 w-full items-center justify-between rounded-full bg-md-primary px-6 text-base font-medium text-md-on-primary shadow-xs transition-colors hover:bg-md-primary/92 active:scale-[0.99] disabled:cursor-not-allowed disabled:bg-md-on-surface/12 disabled:text-md-on-surface/38 disabled:shadow-none"
        >
          <span>Bayar</span>
          <kbd className="rounded-full bg-md-on-primary/18 px-2.5 py-0.5 font-mono text-xs font-semibold">
            F12
          </kbd>
        </button>

        <div className="grid grid-cols-3 gap-2">
          <button
            type="button"
            onClick={onOpenSearch}
            className="flex min-h-[60px] flex-col items-center justify-center gap-1 rounded-2xl bg-md-surface-container px-2 py-2.5 text-xs font-medium text-md-on-surface transition-colors hover:bg-md-secondary-container/70"
          >
            <kbd className="rounded-md bg-md-surface-container-lowest px-1.5 py-0.5 font-mono text-[11px] font-semibold text-md-on-surface-variant">
              F2
            </kbd>
            <span>Cari</span>
          </button>
          <button
            type="button"
            disabled={!hasItems}
            onClick={onEditQty}
            className="flex min-h-[60px] flex-col items-center justify-center gap-1 rounded-2xl bg-md-surface-container px-2 py-2.5 text-xs font-medium text-md-on-surface transition-colors hover:bg-md-secondary-container/70 disabled:opacity-40"
          >
            <kbd className="rounded-md bg-md-surface-container-lowest px-1.5 py-0.5 font-mono text-[11px] font-semibold text-md-on-surface-variant">
              F4
            </kbd>
            <span>Qty</span>
          </button>
          <button
            type="button"
            onClick={onOpenHold}
            className="relative flex min-h-[60px] flex-col items-center justify-center gap-1 rounded-2xl bg-md-surface-container px-2 py-2.5 text-xs font-medium text-md-on-surface transition-colors hover:bg-md-secondary-container/70"
          >
            <kbd className="rounded-md bg-md-surface-container-lowest px-1.5 py-0.5 font-mono text-[11px] font-semibold text-md-on-surface-variant">
              F8
            </kbd>
            <span>Hold</span>
            {heldCount > 0 && (
              <span className="absolute top-1.5 right-1.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-md-error px-1 font-mono text-[10px] font-bold text-md-on-error">
                {heldCount}
              </span>
            )}
          </button>
        </div>

        {hasItems && (
          <button
            type="button"
            onClick={onClearCart}
            className="h-10 w-full rounded-full text-xs font-medium text-md-error transition-colors hover:bg-md-error-container/60"
          >
            Kosongkan Keranjang
          </button>
        )}
      </div>
    </aside>
  )
}
