import type { RefObject } from 'react'

import { formatIDR, type CartItem } from '../stores'

export interface FeedbackBanner {
  tone: 'ok' | 'error' | 'info'
  text: string
}

interface CartPanelProps {
  items: CartItem[]
  selectedProductId: number | null
  barcodeInput: string
  barcodeInputRef: RefObject<HTMLInputElement | null>
  qtyInputRef: RefObject<HTMLInputElement | null>
  editingQtyId: number | null
  qtyDraft: string
  feedback: FeedbackBanner | null
  onBarcodeChange: (value: string) => void
  onBarcodeSubmit: () => void
  onOpenSearch: () => void
  onSelectItem: (productId: number) => void
  onStartEditQty: (productId: number, currentQty: number) => void
  onQtyDraftChange: (value: string) => void
  onCommitQty: (productId: number) => void
  onCancelEditQty: () => void
  onUpdateQty: (productId: number, qty: number) => void
  onRemoveItem: (productId: number) => void
}

export function CartPanel({
  items,
  selectedProductId,
  barcodeInput,
  barcodeInputRef,
  qtyInputRef,
  editingQtyId,
  qtyDraft,
  feedback,
  onBarcodeChange,
  onBarcodeSubmit,
  onOpenSearch,
  onSelectItem,
  onStartEditQty,
  onQtyDraftChange,
  onCommitQty,
  onCancelEditQty,
  onUpdateQty,
  onRemoveItem,
}: CartPanelProps) {
  return (
    <section className="flex min-h-0 flex-col gap-3">
      {/* Scan Bar */}
      <div className="rounded-[24px] border border-md-outline-variant/60 bg-md-surface-container-lowest p-3.5 shadow-2xs">
        <form
          onSubmit={(e) => {
            e.preventDefault()
            onBarcodeSubmit()
          }}
          className="flex flex-col gap-2.5 sm:flex-row sm:items-center"
        >
          <div className="relative flex-1">
            <label htmlFor="barcode-input" className="sr-only">
              Scan barcode atau masukkan SKU
            </label>
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              className="pointer-events-none absolute top-1/2 left-4 h-5 w-5 -translate-y-1/2 text-md-on-surface-variant"
            >
              <path d="M3 5v14" />
              <path d="M8 5v14" />
              <path d="M12 5v14" />
              <path d="M17 5v14" />
              <path d="M21 5v14" />
            </svg>
            <input
              id="barcode-input"
              ref={barcodeInputRef}
              type="text"
              autoComplete="off"
              value={barcodeInput}
              onChange={(e) => onBarcodeChange(e.target.value)}
              placeholder="Scan barcode atau ketik SKU..."
              className="h-13 w-full rounded-full border border-md-outline bg-md-surface-container-low pr-4 pl-12 font-mono text-base text-md-on-surface placeholder:font-sans placeholder:text-md-on-surface-variant/70 transition-colors hover:border-md-on-surface focus:border-2 focus:border-md-primary focus:bg-md-surface-container-lowest focus:outline-none"
            />
          </div>
          <button
            type="button"
            onClick={onOpenSearch}
            className="flex h-13 shrink-0 items-center justify-center gap-2 rounded-full bg-md-secondary-container px-5 text-sm font-medium text-md-on-secondary-container transition-colors hover:brightness-95"
          >
            <span>Cari Produk</span>
            <kbd className="rounded-md bg-md-surface-container-lowest/80 px-1.5 py-0.5 font-mono text-xs font-semibold text-md-on-surface">
              F2
            </kbd>
          </button>
        </form>

        <div
          role="status"
          aria-live="polite"
          className={`mt-2.5 flex min-h-9 items-center rounded-xl px-3.5 py-1.5 text-xs font-medium ${
            feedback?.tone === 'ok'
              ? 'bg-md-primary-container/60 text-md-on-primary-container'
              : feedback?.tone === 'error'
                ? 'bg-md-error-container text-md-on-error-container'
                : 'bg-md-surface-container text-md-on-surface-variant'
          }`}
        >
          {feedback
            ? feedback.text
            : 'Scanner aktif. Scan barcode atau tekan F2.'}
        </div>
      </div>

      {/* Cart Items */}
      <div className="flex flex-1 flex-col overflow-hidden rounded-[24px] border border-md-outline-variant/60 bg-md-surface-container-lowest shadow-2xs">
        <div className="hidden grid-cols-[1fr_112px_132px_124px_48px] border-b border-md-outline-variant/60 bg-md-surface-container px-4 py-3 text-xs font-medium tracking-wide text-md-on-surface-variant sm:grid">
          <span>Produk</span>
          <span className="text-right">Harga</span>
          <span className="text-center">Qty (F4)</span>
          <span className="text-right">Subtotal</span>
          <span className="sr-only">Hapus</span>
        </div>

        {items.length === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-2 px-6 py-16 text-center">
            <div
              aria-hidden="true"
              className="flex h-14 w-14 items-center justify-center rounded-2xl bg-md-surface-container text-md-on-surface-variant"
            >
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.75"
                className="h-7 w-7"
              >
                <circle cx="9" cy="21" r="1" />
                <circle cx="20" cy="21" r="1" />
                <path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6" />
              </svg>
            </div>
            <p className="text-base font-medium text-md-on-surface">
              Keranjang kosong
            </p>
            <p className="max-w-sm text-sm text-md-on-surface-variant">
              Scan barcode atau tekan{' '}
              <kbd className="rounded bg-md-surface-container-high px-1.5 py-0.5 font-mono text-xs font-semibold text-md-on-surface">
                F2
              </kbd>{' '}
              untuk cari produk.
            </p>
          </div>
        ) : (
          <div className="flex-1 divide-y divide-md-outline-variant/40 overflow-y-auto">
            {items.map((item) => {
              const isSelected = item.productId === selectedProductId
              const isEditing = editingQtyId === item.productId
              const lineTotal = Math.max(
                item.price * item.quantity - item.discountAmount,
                0,
              )
              return (
                <div
                  key={item.productId}
                  onClick={() => onSelectItem(item.productId)}
                  className={`grid grid-cols-[1fr_auto] items-center gap-y-2 border-l-4 px-4 py-3.5 text-sm transition-colors sm:grid-cols-[1fr_112px_132px_124px_48px] sm:gap-y-0 ${
                    isSelected
                      ? 'border-md-primary bg-md-secondary-container/45'
                      : 'border-transparent hover:bg-md-surface-container-low'
                  }`}
                >
                  <div className="min-w-0 pr-3">
                    <p className="truncate text-sm font-medium text-md-on-surface">
                      {item.name}
                    </p>
                    <p className="mt-0.5 font-mono text-xs text-md-on-surface-variant">
                      {item.sku}
                      {item.isTaxable ? ' · PPN 11%' : ''}
                    </p>
                  </div>

                  <div className="hidden text-right font-mono text-xs text-md-on-surface-variant tabular-nums sm:block">
                    {formatIDR(item.price)}
                  </div>

                  <div className="flex items-center justify-start sm:justify-center">
                    {isEditing ? (
                      <input
                        ref={qtyInputRef}
                        type="number"
                        min={0}
                        value={qtyDraft}
                        onChange={(e) => onQtyDraftChange(e.target.value)}
                        onBlur={() => onCommitQty(item.productId)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault()
                            onCommitQty(item.productId)
                          } else if (e.key === 'Escape') {
                            e.preventDefault()
                            onCancelEditQty()
                          }
                        }}
                        aria-label={`Ubah jumlah ${item.name}`}
                        className="h-9 w-20 rounded-xl border-2 border-md-primary bg-md-surface-container-lowest px-2 text-center font-mono text-sm font-semibold text-md-on-surface tabular-nums focus:outline-none"
                      />
                    ) : (
                      <div className="inline-flex items-center gap-1 rounded-full bg-md-surface-container p-0.5">
                        <button
                          type="button"
                          aria-label={`Kurangi ${item.name}`}
                          onClick={(e) => {
                            e.stopPropagation()
                            onUpdateQty(item.productId, item.quantity - 1)
                          }}
                          className="flex h-8 w-8 items-center justify-center rounded-full text-base font-medium text-md-on-surface transition-colors hover:bg-md-surface-container-highest"
                        >
                          −
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation()
                            onStartEditQty(item.productId, item.quantity)
                          }}
                          className="min-w-9 rounded-full px-2 py-1 text-center font-mono text-sm font-semibold text-md-on-surface transition-colors hover:bg-md-surface-container-highest tabular-nums"
                        >
                          {item.quantity}
                        </button>
                        <button
                          type="button"
                          aria-label={`Tambah ${item.name}`}
                          onClick={(e) => {
                            e.stopPropagation()
                            onUpdateQty(item.productId, item.quantity + 1)
                          }}
                          className="flex h-8 w-8 items-center justify-center rounded-full text-base font-medium text-md-on-surface transition-colors hover:bg-md-surface-container-highest"
                        >
                          +
                        </button>
                      </div>
                    )}
                  </div>

                  <div className="text-right font-mono text-sm font-semibold text-md-on-surface tabular-nums">
                    {formatIDR(lineTotal)}
                    {item.discountAmount > 0 && (
                      <p className="text-[11px] font-medium text-md-primary">
                        −{formatIDR(item.discountAmount)}
                      </p>
                    )}
                  </div>

                  <div className="flex justify-end">
                    <button
                      type="button"
                      aria-label={`Hapus ${item.name}`}
                      onClick={(e) => {
                        e.stopPropagation()
                        onRemoveItem(item.productId)
                      }}
                      className="flex h-9 w-9 items-center justify-center rounded-full text-lg text-md-on-surface-variant transition-colors hover:bg-md-error-container hover:text-md-on-error-container"
                    >
                      ×
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>
    </section>
  )
}
