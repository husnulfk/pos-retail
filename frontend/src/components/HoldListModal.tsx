import { useEffect, useRef, useState } from 'react'

import { calcCartTotals, formatIDR, useCartStore } from '../stores'

interface HoldListModalProps {
  onClose: () => void
  onFeedback: (msg: string) => void
}

export function HoldListModal({ onClose, onFeedback }: HoldListModalProps) {
  const items = useCartStore((s) => s.items)
  const heldCarts = useCartStore((s) => s.heldCarts)
  const holdCurrentCart = useCartStore((s) => s.holdCurrentCart)
  const resumeHeldCart = useCartStore((s) => s.resumeHeldCart)
  const deleteHeldCart = useCartStore((s) => s.deleteHeldCart)

  const [label, setLabel] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const id = requestAnimationFrame(() => inputRef.current?.focus())
    return () => cancelAnimationFrame(id)
  }, [])

  function handlePark(e: React.FormEvent) {
    e.preventDefault()
    if (holdCurrentCart(label)) {
      onFeedback('Transaksi disimpan ke daftar Hold.')
      onClose()
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-md-scrim/45 p-4 pt-12 sm:pt-16"
      role="dialog"
      aria-modal="true"
      aria-labelledby="hold-modal-title"
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault()
          onClose()
        }
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className="w-full max-w-xl overflow-hidden rounded-[28px] bg-md-surface-container-lowest shadow-xl">
        <div className="flex items-center justify-between border-b border-md-outline-variant/60 px-6 py-4">
          <div className="flex items-center gap-2.5">
            <kbd className="rounded-md bg-md-surface-container-high px-2 py-0.5 font-mono text-xs font-semibold text-md-on-surface-variant">
              F8
            </kbd>
            <h2
              id="hold-modal-title"
              className="text-base font-medium text-md-on-surface"
            >
              Hold &amp; Antrian Transaksi
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full px-3 py-1.5 text-xs font-medium text-md-on-surface-variant transition-colors hover:bg-md-surface-container"
          >
            Esc
          </button>
        </div>

        {items.length > 0 && (
          <form
            onSubmit={handlePark}
            className="flex items-center gap-2.5 border-b border-md-outline-variant/50 bg-md-tertiary-container/45 p-4"
          >
            <label htmlFor="hold-label-input" className="sr-only">
              Catatan hold transaksi
            </label>
            <input
              id="hold-label-input"
              ref={inputRef}
              type="text"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="Catatan hold (opsional, mis. Ibu Sari)..."
              className="h-11 flex-1 rounded-xl border border-md-outline bg-md-surface-container-lowest px-3.5 text-sm text-md-on-surface placeholder:text-md-on-surface-variant/70 focus:border-2 focus:border-md-primary focus:outline-none"
            />
            <button
              type="submit"
              className="h-11 shrink-0 rounded-full bg-md-primary px-5 text-sm font-medium text-md-on-primary transition-colors hover:bg-md-primary/92"
            >
              Simpan Hold
            </button>
          </form>
        )}

        <div className="max-h-80 divide-y divide-md-outline-variant/40 overflow-y-auto">
          {heldCarts.length === 0 ? (
            <div className="px-6 py-12 text-center text-sm text-md-on-surface-variant">
              Belum ada transaksi yang ditahan (Hold).
            </div>
          ) : (
            heldCarts.map((held) => {
              const totals = calcCartTotals(held.items, held.discountAmount)
              const timeStr = new Date(held.heldAt).toLocaleTimeString(
                'id-ID',
                { hour: '2-digit', minute: '2-digit' },
              )
              return (
                <div
                  key={held.id}
                  className="flex items-center justify-between gap-3 px-6 py-3.5"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-md-on-surface">
                      {held.label}
                    </p>
                    <p className="mt-0.5 text-xs text-md-on-surface-variant">
                      {held.id} · {timeStr} · {totals.itemCount} item ·{' '}
                      <span className="font-mono font-semibold text-md-on-surface tabular-nums">
                        {formatIDR(totals.total)}
                      </span>
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        resumeHeldCart(held.id)
                        onFeedback(`Melanjutkan transaksi "${held.label}".`)
                        onClose()
                      }}
                      className="h-9 rounded-full bg-md-secondary-container px-4 text-xs font-medium text-md-on-secondary-container transition-colors hover:brightness-95"
                    >
                      Lanjutkan
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteHeldCart(held.id)}
                      className="h-9 rounded-full px-3 text-xs font-medium text-md-error transition-colors hover:bg-md-error-container/60"
                    >
                      Hapus
                    </button>
                  </div>
                </div>
              )
            })
          )}
        </div>
      </div>
    </div>
  )
}
