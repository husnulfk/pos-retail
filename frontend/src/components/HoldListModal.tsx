import { useEffect, useRef, useState } from 'react'

import { calcCartTotals, formatIDR, useCartStore } from '../stores'

interface HoldListModalProps {
  onClose: () => void
  onFeedback: (msg: string) => void
}

export function HoldListModal({
  onClose,
  onFeedback,
}: HoldListModalProps) {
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
      className="fixed inset-0 z-50 flex items-start justify-center bg-slate-950/50 p-4 pt-16"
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
      <div className="w-full max-w-xl overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
          <div className="flex items-center gap-2">
            <kbd className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-xs font-semibold text-slate-700">
              F8
            </kbd>
            <h2
              id="hold-modal-title"
              className="text-sm font-semibold text-slate-900"
            >
              Hold &amp; Antrian Transaksi
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded px-2 py-1 text-xs font-medium text-slate-500 hover:bg-slate-100 hover:text-slate-900"
          >
            Esc
          </button>
        </div>

        {items.length > 0 && (
          <form
            onSubmit={handlePark}
            className="flex items-center gap-2 border-b border-slate-200 bg-amber-50/70 p-3"
          >
            <input
              ref={inputRef}
              type="text"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="Catatan hold (opsional, mis. Ibu Sari)..."
              className="flex-1 rounded-lg border border-amber-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none"
            />
            <button
              type="submit"
              className="shrink-0 rounded-lg bg-slate-900 px-3.5 py-2 text-sm font-medium text-white hover:bg-slate-800"
            >
              Simpan Hold
            </button>
          </form>
        )}

        <div className="max-h-80 overflow-y-auto divide-y divide-slate-100">
          {heldCarts.length === 0 ? (
            <div className="px-4 py-10 text-center text-sm text-slate-500">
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
                  className="flex items-center justify-between gap-3 px-4 py-3"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-slate-900">
                      {held.label}
                    </p>
                    <p className="text-xs text-slate-500">
                      {held.id} · {timeStr} · {totals.itemCount} item ·{' '}
                      <span className="font-mono font-semibold text-slate-700 tabular-nums">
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
                      className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
                    >
                      Lanjutkan
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteHeldCart(held.id)}
                      className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-red-50 hover:text-red-700"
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
