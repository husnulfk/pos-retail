import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { HoldListModal } from './components/HoldListModal'
import { LoginPage } from './components/LoginPage'
import { OpenShiftModal } from './components/OpenShiftModal'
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
import { getCurrentShift, type CashierShift } from './lib/shiftApi'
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

const CATALOG_SYNC_INTERVAL_MS = 15 * 60 * 1000

interface FeedbackBanner {
  tone: 'ok' | 'error' | 'info'
  text: string
}

export default function App() {
  const token = useAuthStore((s) => s.token)
  const user = useAuthStore((s) => s.user)
  const [initialBanner, setInitialBanner] = useState<FeedbackBanner | null>(null)

  if (!token || !user) {
    return (
      <LoginPage
        onLoggedIn={(loggedUser) => {
          setInitialBanner({
            tone: 'ok',
            text: `Masuk sebagai ${loggedUser.full_name} (${loggedUser.role}). Menyinkronkan katalog...`,
          })
        }}
      />
    )
  }

  return <PosWorkspace initialBanner={initialBanner} />
}

function PosWorkspace({
  initialBanner,
}: {
  initialBanner: FeedbackBanner | null
}) {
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
  const clearSession = useAuthStore((s) => s.clearSession)

  const [barcodeInput, setBarcodeInput] = useState('')
  const [cachedCount, setCachedCount] = useState(0)
  const [syncing, setSyncing] = useState(false)
  const [feedback, setFeedback] = useState<FeedbackBanner | null>(initialBanner)

  const [searchOpen, setSearchOpen] = useState(false)
  const [holdOpen, setHoldOpen] = useState(false)
  const [paymentOpen, setPaymentOpen] = useState(false)
  const [activeShift, setActiveShift] = useState<CashierShift | null>(null)
  const [shiftModalOpen, setShiftModalOpen] = useState(false)
  const [pendingPaymentAfterShift, setPendingPaymentAfterShift] =
    useState(false)

  const [editingQtyId, setEditingQtyId] = useState<number | null>(null)
  const [qtyDraft, setQtyDraft] = useState('')

  const barcodeInputRef = useRef<HTMLInputElement>(null)
  const qtyInputRef = useRef<HTMLInputElement>(null)

  const anyModalOpen = searchOpen || holdOpen || paymentOpen || shiftModalOpen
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

  // Auto-sync catalog on login/session restore and every 15 minutes (PRD 3.1).
  useEffect(() => {
    if (!token) return
    let active = true

    const runAutoSync = async () => {
      setSyncing(true)
      try {
        const res = await syncCatalogFromApi(token)
        if (active) setCachedCount(res.totalCached)
      } catch {
        // Keep existing IndexedDB cache usable if network is temporarily unavailable.
      } finally {
        if (active) setSyncing(false)
      }
    }

    void runAutoSync()
    const timer = window.setInterval(
      () => void runAutoSync(),
      CATALOG_SYNC_INTERVAL_MS,
    )
    return () => {
      active = false
      window.clearInterval(timer)
    }
  }, [token])

  // Check active cashier shift on session start; prompt to open if none is OPEN.
  useEffect(() => {
    if (!token) return
    let active = true
    void getCurrentShift(token)
      .then((shift) => {
        if (!active) return
        setActiveShift(shift)
        if (!shift) setShiftModalOpen(true)
      })
      .catch(() => {
        // Leave shift null; cashier can open shift manually from header or on F12.
      })
    return () => {
      active = false
    }
  }, [token])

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
        text: `+1 ${product.name} · ${formatIDR(product.price)}`,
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
          text: `Barcode "${code}" tidak ditemukan di katalog lokal.`,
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
      setFeedback({ tone: 'info', text: 'Keranjang masih kosong.' })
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

  const openPaymentOrShift = useCallback(() => {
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
    if (!activeShift) {
      setPendingPaymentAfterShift(true)
      setShiftModalOpen(true)
      return
    }
    setPaymentOpen(true)
  }, [activeShift, items.length])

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
        openPaymentOrShift()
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
    openPaymentOrShift,
    openQtyEditor,
    removeItem,
    selectItem,
    selectedProductId,
  ])

  async function handleSyncCatalog() {
    if (!token) return
    setSyncing(true)
    try {
      const res = await syncCatalogFromApi(token)
      setCachedCount(res.totalCached)
      setFeedback({
        tone: 'ok',
        text: `Sinkronisasi selesai: ${res.syncedCount} pembaruan (${res.totalCached} produk).`,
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
      text: `${count} produk sample dimuat ke cache lokal (coba scan 8991002101015 atau tekan F2).`,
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
    <div className="flex min-h-screen flex-col bg-md-surface-container-low text-md-on-surface">
      {/* M3 Top App Bar */}
      <header className="sticky top-0 z-20 flex flex-wrap items-center justify-between gap-3 border-b border-md-outline-variant/60 bg-md-surface px-4 py-2.5 sm:px-6">
        <div className="flex items-center gap-3">
          <div
            aria-hidden="true"
            className="flex h-10 w-10 items-center justify-center rounded-xl bg-md-primary-container text-md-on-primary-container"
          >
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="h-5 w-5"
            >
              <rect x="3" y="4" width="18" height="12" rx="2" />
              <path d="M7 20h10" />
              <path d="M9 16v4" />
              <path d="M15 16v4" />
            </svg>
          </div>
          <div>
            <h1 className="text-base leading-tight font-medium tracking-tight text-md-on-surface">
              POS Retail · Kasir
            </h1>
            <p className="text-xs text-md-on-surface-variant">
              <span className="font-medium text-md-on-surface">
                {user?.full_name}
              </span>{' '}
              ({user?.role}) ·{' '}
              <span className="font-mono tabular-nums">{cachedCount}</span>{' '}
              produk di cache
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {activeShift ? (
            <span className="inline-flex h-10 items-center rounded-full bg-md-secondary-container px-3.5 font-mono text-xs font-semibold text-md-on-secondary-container">
              Shift #{activeShift.id}
            </span>
          ) : (
            <button
              type="button"
              onClick={() => setShiftModalOpen(true)}
              className="h-10 rounded-full bg-md-primary px-4 text-xs font-medium text-md-on-primary transition-colors hover:bg-md-primary/92"
            >
              Buka Shift
            </button>
          )}
          {cachedCount === 0 && (
            <button
              type="button"
              onClick={() => void handleSeedSampleCatalog()}
              className="h-10 rounded-full bg-md-tertiary-container px-4 text-xs font-medium text-md-on-tertiary-container transition-colors hover:brightness-95"
            >
              Muat Sample Katalog
            </button>
          )}
          <button
            type="button"
            disabled={syncing}
            onClick={() => void handleSyncCatalog()}
            className="h-10 rounded-full border border-md-outline-variant bg-md-surface-container-lowest px-4 text-xs font-medium text-md-on-surface transition-colors hover:bg-md-surface-container disabled:opacity-50"
          >
            {syncing ? 'Menyinkronkan...' : 'Sync Katalog'}
          </button>
          <button
            type="button"
            onClick={() => {
              clearSession()
            }}
            className="h-10 rounded-full px-4 text-xs font-medium text-md-error transition-colors hover:bg-md-error-container/60"
          >
            Keluar
          </button>
        </div>
      </header>

      {/* Main 2-Column Cashier Workspace */}
      <main className="mx-auto grid w-full max-w-[1440px] flex-1 grid-cols-1 gap-4 p-4 sm:p-5 lg:grid-cols-[1fr_400px]">
        {/* Left: Scan Bar + Active Cart */}
        <section className="flex min-h-0 flex-col gap-3">
          {/* M3 Scan Bar Card */}
          <div className="rounded-[24px] border border-md-outline-variant/60 bg-md-surface-container-lowest p-3.5 shadow-2xs">
            <form
              onSubmit={(e) => {
                e.preventDefault()
                handleBarcodeLookup(barcodeInput)
                setBarcodeInput('')
                focusBarcodeInput()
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
                  onChange={(e) => setBarcodeInput(e.target.value)}
                  placeholder="Scan barcode atau ketik SKU lalu Enter..."
                  className="h-13 w-full rounded-full border border-md-outline bg-md-surface-container-low pr-4 pl-12 font-mono text-base text-md-on-surface placeholder:font-sans placeholder:text-md-on-surface-variant/70 transition-colors hover:border-md-on-surface focus:border-2 focus:border-md-primary focus:bg-md-surface-container-lowest focus:outline-none"
                />
              </div>
              <button
                type="button"
                onClick={() => setSearchOpen(true)}
                className="flex h-13 shrink-0 items-center justify-center gap-2 rounded-full bg-md-secondary-container px-5 text-sm font-medium text-md-on-secondary-container transition-colors hover:brightness-95"
              >
                <span>Cari Produk</span>
                <kbd className="rounded-md bg-md-surface-container-lowest/80 px-1.5 py-0.5 font-mono text-xs font-semibold text-md-on-surface">
                  F2
                </kbd>
              </button>
            </form>

            {/* Fixed-height status strip (prevents layout shift on rapid scans) */}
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
                : 'HID Barcode Scanner siap · Arahkan scanner ke produk atau tekan F2 untuk cari.'}
            </div>
          </div>

          {/* M3 Cart Container */}
          <div className="flex flex-1 flex-col overflow-hidden rounded-[24px] border border-md-outline-variant/60 bg-md-surface-container-lowest shadow-2xs">
            <div className="hidden grid-cols-[1fr_112px_132px_124px_48px] border-b border-md-outline-variant/60 bg-md-surface-container px-4 py-3 text-xs font-medium tracking-wide text-md-on-surface-variant sm:grid">
              <span>Produk</span>
              <span className="text-right">Harga</span>
              <span className="text-center">Jumlah (F4)</span>
              <span className="text-right">Subtotal</span>
              <span className="sr-only">Hapus</span>
            </div>

            {items.length === 0 ? (
              <div className="flex flex-1 flex-col items-center justify-center gap-2.5 px-6 py-16 text-center">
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
                  Keranjang belum terisi
                </p>
                <p className="max-w-sm text-sm text-md-on-surface-variant">
                  Scan barcode barang atau tekan{' '}
                  <kbd className="rounded bg-md-surface-container-high px-1.5 py-0.5 font-mono text-xs font-semibold text-md-on-surface">
                    F2
                  </kbd>{' '}
                  untuk mencari produk dari katalog lokal.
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
                      onClick={() => selectItem(item.productId)}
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
                            className="h-9 w-20 rounded-xl border-2 border-md-primary bg-md-surface-container-lowest px-2 text-center font-mono text-sm font-semibold text-md-on-surface tabular-nums focus:outline-none"
                          />
                        ) : (
                          <div className="inline-flex items-center gap-1 rounded-full bg-md-surface-container p-0.5">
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
                              className="flex h-8 w-8 items-center justify-center rounded-full text-base font-medium text-md-on-surface transition-colors hover:bg-md-surface-container-highest"
                            >
                              −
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
                              className="min-w-9 rounded-full px-2 py-1 text-center font-mono text-sm font-semibold text-md-on-surface transition-colors hover:bg-md-surface-container-highest tabular-nums"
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
                              className="flex h-8 w-8 items-center justify-center rounded-full text-base font-medium text-md-on-surface transition-colors hover:bg-md-surface-container-highest"
                            >
                              +
                            </button>
                          </div>
                        )}
                      </div>

                      <div className="text-right font-mono text-sm font-semibold text-md-on-surface tabular-nums">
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

        {/* Right: Order Summary & Primary Checkout Panel */}
        <aside className="flex flex-col justify-between gap-5 rounded-[24px] border border-md-outline-variant/60 bg-md-surface-container-lowest p-5 shadow-2xs">
          <div className="space-y-4">
            <div className="flex items-center justify-between border-b border-md-outline-variant/50 pb-3">
              <h2 className="text-base font-medium text-md-on-surface">
                Ringkasan Belanja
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
                <dt className="text-md-on-surface-variant">PPN (11%)</dt>
                <dd className="font-mono font-medium text-md-on-surface tabular-nums">
                  {formatIDR(totals.tax)}
                </dd>
              </div>
              {totals.discount > 0 && (
                <div className="flex justify-between text-md-primary">
                  <dt>Diskon</dt>
                  <dd className="font-mono font-medium tabular-nums">
                    −{formatIDR(totals.discount)}
                  </dd>
                </div>
              )}
            </dl>

            {/* M3 Primary Container Total Display */}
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
            {/* Primary M3 Filled Button */}
            <button
              type="button"
              disabled={items.length === 0}
              onClick={openPaymentOrShift}
              className="flex h-14 w-full items-center justify-between rounded-full bg-md-primary px-6 text-base font-medium text-md-on-primary shadow-xs transition-colors hover:bg-md-primary/92 active:scale-[0.99] disabled:cursor-not-allowed disabled:bg-md-on-surface/12 disabled:text-md-on-surface/38 disabled:shadow-none"
            >
              <span>Bayar Sekarang</span>
              <kbd className="rounded-full bg-md-on-primary/18 px-2.5 py-0.5 font-mono text-xs font-semibold">
                F12
              </kbd>
            </button>

            {/* Secondary M3 Tonal Action Strip */}
            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => setSearchOpen(true)}
                className="flex min-h-[60px] flex-col items-center justify-center gap-1 rounded-2xl bg-md-surface-container px-2 py-2.5 text-xs font-medium text-md-on-surface transition-colors hover:bg-md-secondary-container/70"
              >
                <kbd className="rounded-md bg-md-surface-container-lowest px-1.5 py-0.5 font-mono text-[11px] font-semibold text-md-on-surface-variant">
                  F2
                </kbd>
                <span>Cari</span>
              </button>
              <button
                type="button"
                disabled={items.length === 0}
                onClick={openQtyEditor}
                className="flex min-h-[60px] flex-col items-center justify-center gap-1 rounded-2xl bg-md-surface-container px-2 py-2.5 text-xs font-medium text-md-on-surface transition-colors hover:bg-md-secondary-container/70 disabled:opacity-40"
              >
                <kbd className="rounded-md bg-md-surface-container-lowest px-1.5 py-0.5 font-mono text-[11px] font-semibold text-md-on-surface-variant">
                  F4
                </kbd>
                <span>Ubah Qty</span>
              </button>
              <button
                type="button"
                onClick={() => setHoldOpen(true)}
                className="relative flex min-h-[60px] flex-col items-center justify-center gap-1 rounded-2xl bg-md-surface-container px-2 py-2.5 text-xs font-medium text-md-on-surface transition-colors hover:bg-md-secondary-container/70"
              >
                <kbd className="rounded-md bg-md-surface-container-lowest px-1.5 py-0.5 font-mono text-[11px] font-semibold text-md-on-surface-variant">
                  F8
                </kbd>
                <span>Hold</span>
                {heldCarts.length > 0 && (
                  <span className="absolute top-1.5 right-1.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-md-error px-1 font-mono text-[10px] font-bold text-md-on-error">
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
                className="h-10 w-full rounded-full text-xs font-medium text-md-error transition-colors hover:bg-md-error-container/60"
              >
                Batalkan / Kosongkan Keranjang
              </button>
            )}
          </div>
        </aside>
      </main>

      {/* Keyboard Shortcut Footer Bar */}
      <footer className="border-t border-md-outline-variant/60 bg-md-surface px-5 py-2 text-xs text-md-on-surface-variant">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-4">
            <span>
              <kbd className="font-mono font-semibold text-md-on-surface">
                F2
              </kbd>{' '}
              Cari
            </span>
            <span>
              <kbd className="font-mono font-semibold text-md-on-surface">
                F4
              </kbd>{' '}
              Qty
            </span>
            <span>
              <kbd className="font-mono font-semibold text-md-on-surface">
                F8
              </kbd>{' '}
              Hold
            </span>
            <span>
              <kbd className="font-mono font-semibold text-md-on-surface">
                F12
              </kbd>{' '}
              Bayar
            </span>
            <span>
              <kbd className="font-mono font-semibold text-md-on-surface">
                ↑/↓
              </kbd>{' '}
              Pilih Item
            </span>
          </div>
          <span className="font-medium text-md-primary">
            HID Barcode Scanner: Aktif
          </span>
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

      {paymentOpen && activeShift && (
        <PaymentModal
          shiftId={activeShift.id}
          onClose={() => setPaymentOpen(false)}
          onCompleted={(receipt, method) => {
            setFeedback({
              tone: 'ok',
              text: `Transaksi ${receipt.receipt_no} (${method}) selesai · Total ${formatIDR(receipt.total_amount)}.`,
            })
          }}
        />
      )}

      {shiftModalOpen && (
        <OpenShiftModal
          onClose={() => {
            setShiftModalOpen(false)
            setPendingPaymentAfterShift(false)
          }}
          onOpened={(shift) => {
            setActiveShift(shift)
            setShiftModalOpen(false)
            setFeedback({
              tone: 'ok',
              text: `Shift #${shift.id} dibuka · Modal awal ${formatIDR(shift.opening_cash)}.`,
            })
            if (pendingPaymentAfterShift && items.length > 0) {
              setPendingPaymentAfterShift(false)
              setPaymentOpen(true)
            }
          }}
        />
      )}
    </div>
  )
}
