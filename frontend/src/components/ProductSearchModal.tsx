import { useEffect, useMemo, useRef, useState } from 'react'

import { searchCatalog } from '../db/catalogCache'
import type { CatalogProduct } from '../db/catalogDb'
import { formatIDR } from '../stores'

interface ProductSearchModalProps {
  onClose: () => void
  onSelect: (product: CatalogProduct) => void
}

export function ProductSearchModal({
  onClose,
  onSelect,
}: ProductSearchModalProps) {
  const [query, setQuery] = useState('')
  const [activeIndex, setActiveIndex] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)

  const results = useMemo(() => searchCatalog(query, 30), [query])

  useEffect(() => {
    const id = requestAnimationFrame(() => inputRef.current?.focus())
    return () => cancelAnimationFrame(id)
  }, [])

  const boundedIndex =
    results.length === 0 ? 0 : Math.min(activeIndex, results.length - 1)

  function handleKeyDown(e: React.KeyboardEvent) {
    if (e.key === 'Escape') {
      e.preventDefault()
      onClose()
      return
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setActiveIndex((i) => Math.min(i + 1, Math.max(results.length - 1, 0)))
      return
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault()
      setActiveIndex((i) => Math.max(i - 1, 0))
      return
    }
    if (e.key === 'Enter' && results[boundedIndex]) {
      e.preventDefault()
      onSelect(results[boundedIndex])
      onClose()
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-slate-950/50 p-4 pt-16"
      role="dialog"
      aria-modal="true"
      aria-labelledby="search-modal-title"
      onKeyDown={handleKeyDown}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className="w-full max-w-2xl overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
          <div className="flex items-center gap-2">
            <kbd className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-xs font-semibold text-slate-700">
              F2
            </kbd>
            <h2
              id="search-modal-title"
              className="text-sm font-semibold text-slate-900"
            >
              Cari Produk Katalog (Lokal 0ms)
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

        <div className="border-b border-slate-200 p-3">
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value)
              setActiveIndex(0)
            }}
            placeholder="Ketik nama produk, SKU, atau barcode..."
            className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
          />
        </div>

        <div className="max-h-96 overflow-y-auto divide-y divide-slate-100">
          {results.length === 0 ? (
            <div className="px-4 py-10 text-center text-sm text-slate-500">
              {query.trim()
                ? `Tidak ada produk yang cocok dengan "${query.trim()}".`
                : 'Cache katalog lokal masih kosong. Sinkronkan katalog terlebih dahulu.'}
            </div>
          ) : (
            results.map((product, idx) => {
              const isSelected = idx === boundedIndex
              return (
                <button
                  key={product.id}
                  type="button"
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={() => {
                    onSelect(product)
                    onClose()
                  }}
                  className={`flex w-full items-center justify-between px-4 py-3 text-left transition-colors ${
                    isSelected
                      ? 'bg-slate-900 text-white'
                      : 'bg-white text-slate-900 hover:bg-slate-50'
                  }`}
                >
                  <div className="min-w-0 pr-4">
                    <p className="truncate text-sm font-medium">
                      {product.name}
                    </p>
                    <p
                      className={`mt-0.5 font-mono text-xs ${
                        isSelected ? 'text-slate-300' : 'text-slate-500'
                      }`}
                    >
                      {product.sku}
                      {product.barcode ? ` · ${product.barcode}` : ''} · Stok:{' '}
                      {product.stock_qty} {product.unit}
                    </p>
                  </div>
                  <div className="shrink-0 text-right font-mono text-sm font-semibold tabular-nums">
                    {formatIDR(product.price)}
                  </div>
                </button>
              )
            })
          )}
        </div>

        <div className="flex items-center justify-between border-t border-slate-200 bg-slate-50 px-4 py-2 text-xs text-slate-500">
          <span>↑/↓ pilih produk · Enter tambahkan ke keranjang</span>
          <span>{results.length} hasil</span>
        </div>
      </div>
    </div>
  )
}
