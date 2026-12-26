import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { HoldListModal } from './components/HoldListModal'
import { PaymentModal } from './components/PaymentModal'
import { ProductSearchModal } from './components/ProductSearchModal'
import {
  findByBarcodeSync,
  hydrateCatalogIndex,
  syncCatalogFromApi,
  upsertCatalogProducts,
} from './db/catalogCache'
import type { CatalogProduct } from './db/catalogDb'
import {
  isEditableElement,
  useBarcodeScanner,
} from './hooks/useBarcodeScanner'
import {
  calcCartTotals,
  formatIDR,
  useAuthStore,
  useCartStore,
} from './stores'

// Explicit sample catalog for offline/dev testing when IndexedDB cache is empty.
const SAMPLE_CATALOG: CatalogProduct[] = [
  {
    id: 101,
    category_id: 1,
    sku: 'MKN-001',
    barcode: '8991002101015',
    alt_barcodes: ['8991002101016'],
    name: 'Indomie Goreng Original 85g',
    unit: 'PCS',
    cost_price: 2800,
    price: 3500,
    stock_qty: 120,
    min_stock_qty: 12,
    is_taxable: true,
    is_active: true,
    updated_at: '2026-12-26T00:00:00Z',
  },
  {
    id: 102,
    category_id: 2,
    sku: 'MNM-001',
    barcode: '8996001301012',
    alt_barcodes: [],
    name: 'Air Mineral 600ml',
    unit: 'BTL',
    cost_price: 2500,
    price: 4000,
    stock_qty: 96,
    min_stock_qty: 12,
    is_taxable: false,
    is_active: true,
    updated_at: '2026-12-26T00:00:00Z',
  },
  {
    id: 103,
    category_id: 2,
    sku: 'MNM-002',
    barcode: '8992761111212',
    alt_barcodes: [],
    name: 'Teh Botol Kotak 250ml',
    unit: 'PCS',
    cost_price: 3800,
    price: 5000,
    stock_qty: 60,
    min_stock_qty: 10,
    is_taxable: true,
    is_active: true,
    updated_at: '2026-12-26T00:00:00Z',
  },
  {
    id: 104,
    category_id: 3,
    sku: 'SNK-001',
    barcode: '8993175534210',
    alt_barcodes: [],
    name: 'Biskuit Cokelat 120g',
    unit: 'PCS',
    cost_price: 7500,
    price: 10000,
    stock_qty: 40,
    min_stock_qty: 5,
    is_taxable: true,
    is_active: true,
    updated_at: '2026-12-26T00:00:00Z',
  },
]

interface FeedbackBanner {
  tone: 'ok' | 'error' | 'info'
  text: string
}

export default function App() {
  const items = useCartStore((s) => s.items)
  const discountAmount = useCartStore((s) => s.discountAmount)
  const selectedProductId = useCartStore((s) => s.selectedProductId)
  const heldCarts = useCartStore((s) => s.heldCarts)
  const addItem = useCartStore((s) => s.addItem)
  const updateQuantity = useCartStore((s) => s.updateQuantity)
  const removeItem = useCartStore((s) => s.removeItem)
  const selectItem = useCartStore((s) => s.selectItem)
  const clearCart = useCartStore((s) => s.clearCart)

  const token = useAuthStore((s) => s.token)
  const user = useAuthStore((s) => s.user)

  const [barcodeInput, setBarcodeInput] = useState('')
  const [cachedCount, setCachedCount] = useState(0)
  const [syncing, setSyncing] = useState(false)
  const [feedback, setFeedback] = useState<FeedbackBanner | null>(null)

  const [searchOpen, setSearchOpen] = useState(false)
  const [holdOpen, setHoldOpen] = useState(false)
  const [paymentOpen, setPaymentOpen] = useState(false)

  const [editingQtyId, setEditingQtyId] = useState<number | null>(null)
  const [qtyDraft, setQtyDraft] = useState('')

  const barcodeInputRef = useRef<HTMLInputElement>(null)
  const qtyInputRef = useRef<HTMLInputElement>(null)

  const anyModalOpen = searchOpen || holdOpen || paymentOpen
  const totals = useMemo(
    () => calcCartTotals(items, discountAmount),
    [items, discountAmount],
  )

  const focusBarcodeInput = useCallback(() => {
    requestAnimationFrame(() => {
      barcodeInputRef.current?.focus()
    })
  }, [])

  // Hydrate IndexedDB -> in-memory 0ms barcode map on startup.
  useEffect(() => {
    let active = true
    void hydrateCatalogIndex().then((count) => {
      if (active) setCachedCount(count)
    })
    focusBarcodeInput()
    return () => {
      active = false
    }
  }, [focusBarcodeInput])

  // Keep barcode input focused whenever modals or inline qty editor close.
  useEffect(() => {
    if (!anyModalOpen && editingQtyId === null) {
      focusBarcodeInput()
    }
  }, [anyModalOpen, editingQtyId, focusBarcodeInput])

  const addProductToCart = useCallback(
    (product: CatalogProduct) => {
      addItem({
        productId: product.id,
        sku: product.sku,
        barcode: product.barcode,
        name: product.name,
        unit: product.unit,
        price: product.price,
        isTaxable: product.is_taxable,
      })
      setFeedback({
        tone: 'ok',
        text: `+1 ${product.name} (${formatIDR(product.price)})`,
      })
    },
    [addItem],
  )

  const handleBarcodeLookup = useCallback(
    (rawCode: string) => {
      const code = rawCode.trim()
      if (!code) return
      const product = findByBarcodeSync(code)
      if (!product) {
        setFeedback({
          tone: 'error',
          text: `Barcode "${code}" tidak ditemukan di cache katalog.`,
        })
        return
      }
      addProductToCart(product)
    },
    [addProductToCart],
  )

  useBarcodeScanner({
    enabled: !anyModalOpen && editingQtyId === null,
    barcodeInputRef,
    onScan: handleBarcodeLookup,
  })

  const openQtyEditor = useCallback(() => {
    if (items.length === 0) {
      setFeedback({ tone: 'info', text: 'Keranjang kosong.' })
      return
    }
    const target =
      items.find((i) => i.productId === selectedProductId) ??
      items[items.length - 1]
    selectItem(target.productId)
    setEditingQtyId(target.productId)
    setQtyDraft(String(target.quantity))
    requestAnimationFrame(() => {
      qtyInputRef.current?.focus()
      qtyInputRef.current?.select()
    })
  }, [items, selectedProductId, selectItem])

  // Global keyboard-first POS shortcuts (F2, F4, F8, F12, ArrowUp/Down, Delete).
  useEffect(() => {
    function handleGlobalKeyDown(e: KeyboardEvent) {
      if (e.key === 'F2') {
        e.preventDefault()
        setHoldOpen(false)
        setPaymentOpen(false)
        setEditingQtyId(null)
        setSearchOpen(true)
        return
      }
      if (e.key === 'F4') {
        e.preventDefault()
        if (!anyModalOpen) openQtyEditor()
        return
      }
      if (e.key === 'F8') {
        e.preventDefault()
        setSearchOpen(false)
        setPaymentOpen(false)
        setEditingQtyId(null)
        setHoldOpen(true)
        return
      }
      if (e.key === 'F12') {
        e.preventDefault()
        if (items.length === 0) {
          setFeedback({
            tone: 'info',
            text: 'Tambahkan minimal 1 item sebelum membayar.',
          })
          return
        }
        setSearchOpen(false)
        setHoldOpen(false)
        setEditingQtyId(null)
        setPaymentOpen(true)
        return
      }

      if (anyModalOpen || editingQtyId !== null) return

      if (
        (e.key === 'ArrowDown' || e.key === 'ArrowUp') &&
        items.length > 0 &&
        (e.target === barcodeInputRef.current || !isEditableElement(e.target))
      ) {
        e.preventDefault()
        const idx = items.findIndex((i) => i.productId === selectedProductId)
        const nextIdx =
          e.key === 'ArrowDown'
            ? Math.min(idx < 0 ? 0 : idx + 1, items.length - 1)
            : Math.max(idx < 0 ? items.length - 1 : idx - 1, 0)
        selectItem(items[nextIdx].productId)
        return
      }

      if (
        e.key === 'Delete' &&
        selectedProductId !== null &&
        !isEditableElement(e.target)
      ) {
        e.preventDefault()
        removeItem(selectedProductId)
      }
    }

    window.addEventListener('keydown', handleGlobalKeyDown)
    return () => window.removeEventListener('keydown', handleGlobalKeyDown)
  }, [
    anyModalOpen,
    editingQtyId,
    items,
    openQtyEditor,
    removeItem,
    selectItem,
    selectedProductId,
  ])

  async function handleSyncCatalog() {
    if (!token) {
      setFeedback({
        tone: 'info',
        text: 'Belum login ke backend API. Gunakan "Muat Sample" untuk uji lokal.',
      })
      return
    }
    setSyncing(true)
    try {
      const res = await syncCatalogFromApi(token)
      setCachedCount(res.totalCached)
      setFeedback({
        tone: 'ok',
        text: `Sinkronisasi selesai: ${res.syncedCount} update (${res.totalCached} produk di cache).`,
      })
    } catch (err) {
      setFeedback({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Gagal sinkronisasi katalog.',
      })
    } finally {
      setSyncing(false)
      focusBarcodeInput()
    }
  }

  async function handleSeedSampleCatalog() {
    await upsertCatalogProducts(SAMPLE_CATALOG, new Date().toISOString())
    const count = await hydrateCatalogIndex()
    setCachedCount(count)
    setFeedback({
      tone: 'info',
      text: `${count} produk sample dimuat ke IndexedDB (coba scan 8991002101015 atau tekan F2).`,
    })
    focusBarcodeInput()
  }

  function commitQtyEdit(productId: number) {
    const parsed = Number.parseInt(qtyDraft, 10)
    if (!Number.isNaN(parsed)) {
      updateQuantity(productId, parsed)
    }
    setEditingQtyId(null)
  }

  return (
    <div className="flex min-h-screen flex-col bg-slate-100 text-slate-900">
      {/* Top Bar */}
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white px-5 py-3">
        <div className="flex items-center gap-3">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-900 font-mono text-xs font-bold text-white">
            PR
          </div>
          <div>
            <h1 className="text-sm font-bold tracking-tight text-slate-900">
              POS Retail · Layar Kasir
            </h1>
            <p className="text-xs text-slate-500">
              {user ? `${user.fullName} (${user.role})` : 'Mode Kasir Lokal'} ·{' '}
              <span className="font-mono">{cachedCount}</span> produk di cache
              0ms
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {cachedCount === 0 && (
            <button
              type="button"
              onClick={() => void handleSeedSampleCatalog()}
              className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100"
            >
              Muat Sample Katalog
            </button>
          )}
          <button
            type="button"
            disabled={syncing}
            onClick={() => void handleSyncCatalog()}
            className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            {syncing ? 'Menyinkronkan...' : 'Sync Katalog'}
          </button>
        </div>
      </header>

      {/* Main 2-Column Cashier Workspace */}
      <main className="mx-auto grid w-full max-w-[1440px] flex-1 grid-cols-1 gap-4 p-4 lg:grid-cols-[1fr_380px]">
        {/* Left: Barcode Input + Active Cart */}
        <section className="flex min-h-0 flex-col gap-3">
          <form
            onSubmit={(e) => {
              e.preventDefault()
              handleBarcodeLookup(barcodeInput)
              setBarcodeInput('')
              focusBarcodeInput()
            }}
            className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white p-3 shadow-xs"
          >
            <div className="relative flex-1">
              <label htmlFor="barcode-input" className="sr-only">
                Scan barcode atau masukkan SKU
              </label>
              <input
                id="barcode-input"
                ref={barcodeInputRef}
                type="text"
                autoComplete="off"
                value={barcodeInput}
                onChange={(e) => setBarcodeInput(e.target.value)}
                placeholder="Scan barcode (HID aktif) atau ketik SKU lalu Enter..."
                className="w-full rounded-lg border border-slate-300 bg-slate-50 px-4 py-3 font-mono text-base text-slate-900 placeholder:font-sans placeholder:text-slate-400 focus:border-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-slate-900/15"
              />
            </div>
            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              className="flex shrink-0 items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-3 text-sm font-semibold text-slate-800 hover:bg-slate-50"
            >
              <span>Cari</span>
              <kbd className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-xs text-slate-600">
                F2
              </kbd>
            </button>
          </form>

          {feedback && (
            <div
              role="status"
              aria-live="polite"
              className={`rounded-lg border px-4 py-2 text-xs font-medium ${
                feedback.tone === 'ok'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                  : feedback.tone === 'error'
                    ? 'border-red-200 bg-red-50 text-red-800'
                    : 'border-slate-200 bg-white text-slate-700'
              }`}
            >
              {feedback.text}
            </div>
          )}

          {/* Cart Table */}
          <div className="flex flex-1 flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
            <div className="grid grid-cols-[1fr_110px_110px_120px_44px] border-b border-slate-200 bg-slate-50 px-4 py-2.5 text-xs font-semibold uppercase tracking-wider text-slate-500">
              <span>Produk</span>
              <span className="text-right">Harga</span>
              <span className="text-center">Qty (F4)</span>
              <span className="text-right">Subtotal</span>
              <span className="sr-only">Aksi</span>
            </div>

            {items.length === 0 ? (
              <div className="flex flex-1 flex-col items-center justify-center gap-2 px-6 py-16 text-center">
                <p className="text-sm font-semibold text-slate-800">
                  Keranjang masih kosong
                </p>
                <p className="max-w-sm text-xs text-slate-500">
                  Arahkan scanner barcode atau tekan{' '}
                  <kbd className="rounded bg-slate-200 px-1.5 py-0.5 font-mono text-slate-800">
                    F2
                  </kbd>{' '}
                  untuk mencari produk dari cache lokal.
                </p>
              </div>
            ) : (
              <div className="flex-1 divide-y divide-slate-100 overflow-y-auto">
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
                      onClick={() => selectItem(item.productId)}
                      className={`grid grid-cols-[1fr_110px_110px_120px_44px] items-center px-4 py-3 text-sm transition-colors ${
                        isSelected
                          ? 'bg-slate-900/[0.04] ring-1 ring-inset ring-slate-900/20'
                          : 'hover:bg-slate-50'
                      }`}
                    >
                      <div className="min-w-0 pr-3">
                        <p className="truncate font-medium text-slate-900">
                          {item.name}
                        </p>
                        <p className="font-mono text-xs text-slate-500">
                          {item.sku}
                          {item.isTaxable ? ' · PPN 11%' : ''}
                        </p>
                      </div>

                      <div className="text-right font-mono text-xs text-slate-700 tabular-nums">
                        {formatIDR(item.price)}
                      </div>

                      <div className="flex items-center justify-center">
                        {isEditing ? (
                          <input
                            ref={qtyInputRef}
                            type="number"
                            min={0}
                            value={qtyDraft}
                            onChange={(e) => setQtyDraft(e.target.value)}
                            onBlur={() => commitQtyEdit(item.productId)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault()
                                commitQtyEdit(item.productId)
                              } else if (e.key === 'Escape') {
                                e.preventDefault()
                                setEditingQtyId(null)
                              }
                            }}
                            aria-label={`Ubah jumlah ${item.name}`}
                            className="w-20 rounded-md border border-slate-900 bg-white px-2 py-1 text-center font-mono text-sm font-semibold tabular-nums focus:outline-none"
                          />
                        ) : (
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              aria-label={`Kurangi ${item.name}`}
                              onClick={(e) => {
                                e.stopPropagation()
                                updateQuantity(
                                  item.productId,
                                  item.quantity - 1,
                                )
                              }}
                              className="h-7 w-7 rounded border border-slate-200 bg-white font-mono text-xs font-bold text-slate-700 hover:bg-slate-100"
                            >
                              -
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation()
                                selectItem(item.productId)
                                setEditingQtyId(item.productId)
                                setQtyDraft(String(item.quantity))
                                requestAnimationFrame(() => {
                                  qtyInputRef.current?.focus()
                                  qtyInputRef.current?.select()
                                })
                              }}
                              className="min-w-9 rounded px-1.5 py-1 text-center font-mono text-sm font-semibold text-slate-900 hover:bg-slate-200/70 tabular-nums"
                            >
                              {item.quantity}
                            </button>
                            <button
                              type="button"
                              aria-label={`Tambah ${item.name}`}
                              onClick={(e) => {
                                e.stopPropagation()
                                updateQuantity(
                                  item.productId,
                                  item.quantity + 1,
                                )
                              }}
                              className="h-7 w-7 rounded border border-slate-200 bg-white font-mono text-xs font-bold text-slate-700 hover:bg-slate-100"
                            >
                              +
                            </button>
                          </div>
                        )}
                      </div>

                      <div className="text-right font-mono text-sm font-semibold text-slate-900 tabular-nums">
                        {formatIDR(lineTotal)}
                      </div>

                      <div className="flex justify-end">
                        <button
                          type="button"
                          aria-label={`Hapus ${item.name}`}
                          onClick={(e) => {
                            e.stopPropagation()
                            removeItem(item.productId)
                          }}
                          className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"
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

        {/* Right: Order Summary & Primary Actions */}
        <aside className="flex flex-col justify-between gap-4 rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h2 className="text-sm font-semibold text-slate-900">
                Ringkasan Belanja
              </h2>
              <span className="rounded-full bg-slate-100 px-2.5 py-0.5 font-mono text-xs font-semibold text-slate-700">
                {totals.itemCount} item
              </span>
            </div>

            <dl className="space-y-2.5 text-sm">
              <div className="flex justify-between">
                <dt className="text-slate-500">Subtotal</dt>
                <dd className="font-mono font-medium text-slate-900 tabular-nums">
                  {formatIDR(totals.subtotal)}
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-500">PPN (11%)</dt>
                <dd className="font-mono font-medium text-slate-900 tabular-nums">
                  {formatIDR(totals.tax)}
                </dd>
              </div>
              {totals.discount > 0 && (
                <div className="flex justify-between text-emerald-700">
                  <dt>Diskon</dt>
                  <dd className="font-mono font-medium tabular-nums">
                    -{formatIDR(totals.discount)}
                  </dd>
                </div>
              )}
            </dl>

            <div className="rounded-xl bg-slate-900 px-4 py-4 text-white">
              <p className="text-xs uppercase tracking-wider text-slate-400">
                Total Bayar
              </p>
              <p className="mt-1 font-mono text-3xl font-bold tracking-tight tabular-nums">
                {formatIDR(totals.total)}
              </p>
            </div>
          </div>

          <div className="space-y-3">
            <button
              type="button"
              disabled={items.length === 0}
              onClick={() => setPaymentOpen(true)}
              className="flex w-full items-center justify-between rounded-xl bg-emerald-600 px-5 py-4 text-base font-bold text-white shadow-xs transition-colors hover:bg-emerald-700 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-400"
            >
              <span>Bayar Sekarang</span>
              <kbd className="rounded bg-emerald-700/80 px-2 py-0.5 font-mono text-xs font-semibold text-white">
                F12
              </kbd>
            </button>

            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => setSearchOpen(true)}
                className="flex flex-col items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
              >
                <kbd className="rounded bg-white px-1.5 py-0.5 font-mono text-[11px] text-slate-600 shadow-2xs">
                  F2
                </kbd>
                <span>Cari</span>
              </button>
              <button
                type="button"
                disabled={items.length === 0}
                onClick={openQtyEditor}
                className="flex flex-col items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-40"
              >
                <kbd className="rounded bg-white px-1.5 py-0.5 font-mono text-[11px] text-slate-600 shadow-2xs">
                  F4
                </kbd>
                <span>Ubah Qty</span>
              </button>
              <button
                type="button"
                onClick={() => setHoldOpen(true)}
                className="relative flex flex-col items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
              >
                <kbd className="rounded bg-white px-1.5 py-0.5 font-mono text-[11px] text-slate-600 shadow-2xs">
                  F8
                </kbd>
                <span>Hold</span>
                {heldCarts.length > 0 && (
                  <span className="absolute -top-1.5 -right-1.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-amber-500 px-1 font-mono text-[10px] font-bold text-white">
                    {heldCarts.length}
                  </span>
                )}
              </button>
            </div>

            {items.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  clearCart()
                  setFeedback({ tone: 'info', text: 'Keranjang dikosongkan.' })
                  focusBarcodeInput()
                }}
                className="w-full rounded-lg border border-slate-200 py-2 text-xs font-medium text-slate-500 hover:bg-red-50 hover:text-red-700"
              >
                Batalkan / Kosongkan Keranjang
              </button>
            )}
          </div>
        </aside>
      </main>

      {/* Keyboard Shortcut Footer Bar */}
      <footer className="border-t border-slate-200 bg-white px-5 py-2 text-xs text-slate-500">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-4">
            <span>
              <kbd className="font-mono font-semibold text-slate-700">F2</kbd>{' '}
              Cari
            </span>
            <span>
              <kbd className="font-mono font-semibold text-slate-700">F4</kbd>{' '}
              Qty
            </span>
            <span>
              <kbd className="font-mono font-semibold text-slate-700">F8</kbd>{' '}
              Hold
            </span>
            <span>
              <kbd className="font-mono font-semibold text-slate-700">F12</kbd>{' '}
              Bayar
            </span>
            <span>
              <kbd className="font-mono font-semibold text-slate-700">↑/↓</kbd>{' '}
              Pilih Item
            </span>
          </div>
          <span>HID Barcode Scanner: Siap</span>
        </div>
      </footer>

      {searchOpen && (
        <ProductSearchModal
          onClose={() => setSearchOpen(false)}
          onSelect={addProductToCart}
        />
      )}

      {holdOpen && (
        <HoldListModal
          onClose={() => setHoldOpen(false)}
          onFeedback={(text) => setFeedback({ tone: 'info', text })}
        />
      )}

      {paymentOpen && (
        <PaymentModal
          shiftId={1}
          onClose={() => setPaymentOpen(false)}
          onCompleted={(receipt, method) => {
            setFeedback({
              tone: 'ok',
              text: `Transaksi ${receipt.receipt_no} (${method}) selesai · Total ${formatIDR(receipt.total_amount)}.`,
            })
          }}
        />
      )}
    </div>
  )
}
