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
  const listRef = useRef<HTMLDivElement>(null)

  const results = useMemo(() => searchCatalog(query, 30), [query])

  useEffect(() => {
    const id = requestAnimationFrame(() => inputRef.current?.focus())
    return () => cancelAnimationFrame(id)
  }, [])

  const boundedIndex =
    results.length === 0 ? 0 : Math.min(activeIndex, results.length - 1)

  useEffect(() => {
    const el = listRef.current?.querySelector<HTMLElement>(
      '[aria-selected="true"]',
    )
    el?.scrollIntoView({ block: 'nearest' })
  }, [boundedIndex, query])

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
      className="fixed inset-0 z-50 flex items-start justify-center bg-md-scrim/45 p-4 pt-12 sm:pt-16"
      role="dialog"
      aria-modal="true"
      aria-labelledby="search-modal-title"
      onKeyDown={handleKeyDown}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className="w-full max-w-2xl overflow-hidden rounded-[28px] bg-md-surface-container-lowest shadow-xl">
        <div className="flex items-center justify-between border-b border-md-outline-variant/60 px-6 py-4">
          <div className="flex items-center gap-2.5">
            <kbd className="rounded-md bg-md-surface-container-high px-2 py-0.5 font-mono text-xs font-semibold text-md-on-surface-variant">
              F2
            </kbd>
            <h2
              id="search-modal-title"
              className="text-base font-medium text-md-on-surface"
            >
              Cari Produk Katalog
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

        <div className="border-b border-md-outline-variant/50 p-4">
          <label htmlFor="product-search-input" className="sr-only">
            Cari nama produk, SKU, atau barcode
          </label>
          <input
            id="product-search-input"
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value)
              setActiveIndex(0)
            }}
            placeholder="Ketik nama produk, SKU, atau barcode..."
            className="h-12 w-full rounded-full border border-md-outline bg-md-surface-container-low px-5 text-sm text-md-on-surface placeholder:text-md-on-surface-variant/70 focus:border-2 focus:border-md-primary focus:bg-md-surface-container-lowest focus:outline-none"
          />
        </div>

        <div
          ref={listRef}
          role="listbox"
          aria-label="Hasil pencarian produk"
          className="max-h-96 divide-y divide-md-outline-variant/40 overflow-y-auto"
        >
          {results.length === 0 ? (
            <div className="px-6 py-12 text-center text-sm text-md-on-surface-variant">
              {query.trim()
                ? `Tidak ada produk cocok untuk "${query.trim()}".`
                : 'Katalog lokal kosong. Klik Sync Katalog.'}
            </div>
          ) : (
            results.map((product, idx) => {
              const isSelected = idx === boundedIndex
              return (
                <button
                  key={product.id}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={() => {
                    onSelect(product)
                    onClose()
                  }}
                  className={`flex w-full items-center justify-between px-6 py-3.5 text-left transition-colors ${
                    isSelected
                      ? 'bg-md-secondary-container text-md-on-secondary-container'
                      : 'bg-md-surface-container-lowest text-md-on-surface hover:bg-md-surface-container-low'
                  }`}
                >
                  <div className="min-w-0 pr-4">
                    <p className="truncate text-sm font-medium">
                      {product.name}
                    </p>
                    <p
                      className={`mt-0.5 font-mono text-xs ${
                        isSelected
                          ? 'text-md-on-secondary-container/80'
                          : 'text-md-on-surface-variant'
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

        <div className="flex items-center justify-between border-t border-md-outline-variant/60 bg-md-surface-container-low px-6 py-3 text-xs text-md-on-surface-variant">
          <span>↑/↓ pilih produk · Enter tambahkan ke keranjang</span>
          <span className="font-mono tabular-nums">{results.length} hasil</span>
        </div>
      </div>
    </div>
  )
}
