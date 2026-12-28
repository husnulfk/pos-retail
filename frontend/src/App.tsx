import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { CashMovementModal } from './components/CashMovementModal'
import { CloseShiftModal } from './components/CloseShiftModal'
import { HoldListModal } from './components/HoldListModal'
import { LoginPage } from './components/LoginPage'
import { OpenShiftModal } from './components/OpenShiftModal'
import { PaymentModal } from './components/PaymentModal'
import { ProductSearchModal } from './components/ProductSearchModal'
import { PromoManagerModal } from './components/PromoManagerModal'
import { ReceiptPrintView } from './components/ReceiptPrintView'
import { ReportsModal } from './components/ReportsModal'
import { TransactionHistoryModal } from './components/TransactionHistoryModal'
import {
  findByBarcodeSync,
  hasProductInCatalog,
  hydrateCatalogIndex,
  syncCatalogFromApi,
} from './db/catalogCache'
import type { CatalogProduct } from './db/catalogDb'
import {
  isEditableElement,
  useBarcodeScanner,
} from './hooks/useBarcodeScanner'
import { listPromotions, type Promotion } from './lib/promoApi'
import { evaluateCartPromotions } from './lib/promoEngine'
import {
  loadReceiptPreferences,
  saveReceiptPreferences,
  type PrintableReceipt,
  type ReceiptPreferences,
} from './lib/receipt'
import { getCurrentShift, type CashierShift } from './lib/shiftApi'
import {
  calcCartTotals,
  formatIDR,
  useAuthStore,
  useCartStore,
} from './stores'

const CATALOG_SYNC_INTERVAL_MS = 15 * 60 * 1000

interface FeedbackBanner {
  tone: 'ok' | 'error' | 'info'
  text: string
}

export default function App() {
  const token = useAuthStore((s) => s.token)
  const user = useAuthStore((s) => s.user)
  const [initialBanner, setInitialBanner] = useState<FeedbackBanner | null>(null)
  const [justLoggedIn, setJustLoggedIn] = useState(false)

  if (!token || !user) {
    return (
      <LoginPage
        onLoggedIn={(loggedUser) => {
          setJustLoggedIn(true)
          setInitialBanner({
            tone: 'ok',
            text: `Masuk sebagai ${loggedUser.full_name}.`,
          })
        }}
      />
    )
  }

  return (
    <PosWorkspace
      initialBanner={initialBanner}
      justLoggedIn={justLoggedIn}
    />
  )
}

function PosWorkspace({
  initialBanner,
  justLoggedIn,
}: {
  initialBanner: FeedbackBanner | null
  justLoggedIn: boolean
}) {
  const items = useCartStore((s) => s.items)
  const discountAmount = useCartStore((s) => s.discountAmount)
  const couponCode = useCartStore((s) => s.couponCode)
  const selectedProductId = useCartStore((s) => s.selectedProductId)
  const heldCarts = useCartStore((s) => s.heldCarts)
  const addItem = useCartStore((s) => s.addItem)
  const updateQuantity = useCartStore((s) => s.updateQuantity)
  const removeItem = useCartStore((s) => s.removeItem)
  const selectItem = useCartStore((s) => s.selectItem)
  const setCouponCode = useCartStore((s) => s.setCouponCode)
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
  const [promoOpen, setPromoOpen] = useState(false)
  const [reportsOpen, setReportsOpen] = useState(false)
  const [historyOpen, setHistoryOpen] = useState(false)
  const [receiptPrefs, setReceiptPrefs] = useState<ReceiptPreferences>(() =>
    loadReceiptPreferences(),
  )
  const [lastReceipt, setLastReceipt] = useState<PrintableReceipt | null>(null)
  const [printJob, setPrintJob] = useState<PrintableReceipt | null>(null)

  const updateReceiptPrefs = useCallback((next: ReceiptPreferences) => {
    setReceiptPrefs(next)
    saveReceiptPreferences(next)
  }, [])

  const triggerPrint = useCallback((receipt: PrintableReceipt) => {
    setPrintJob(receipt)
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        window.print()
      })
    })
  }, [])
  const [activePromos, setActivePromos] = useState<Promotion[]>([])
  const [couponDraft, setCouponDraft] = useState(couponCode)
  const [activeShift, setActiveShift] = useState<CashierShift | null>(null)
  const [shiftModalOpen, setShiftModalOpen] = useState(justLoggedIn)
  const [cashMovementOpen, setCashMovementOpen] = useState(false)
  const [closingShift, setClosingShift] = useState<CashierShift | null>(null)
  const [pendingPaymentAfterShift, setPendingPaymentAfterShift] =
    useState(false)

  const [editingQtyId, setEditingQtyId] = useState<number | null>(null)
  const [qtyDraft, setQtyDraft] = useState('')

  const barcodeInputRef = useRef<HTMLInputElement>(null)
  const qtyInputRef = useRef<HTMLInputElement>(null)

  const anyModalOpen =
    searchOpen ||
    holdOpen ||
    paymentOpen ||
    promoOpen ||
    reportsOpen ||
    historyOpen ||
    shiftModalOpen ||
    cashMovementOpen ||
    closingShift !== null
  const promoEval = useMemo(
    () => evaluateCartPromotions(items, activePromos, couponCode),
    [activePromos, couponCode, items],
  )
  const effectiveItems = promoEval.items
  const totals = useMemo(
    () =>
      calcCartTotals(
        effectiveItems,
        Math.max(discountAmount, promoEval.totalOrderDiscount),
      ),
    [discountAmount, effectiveItems, promoEval.totalOrderDiscount],
  )

  const refreshActivePromos = useCallback(async () => {
    if (!token) return
    try {
      const rows = await listPromotions(token, true)
      setActivePromos(rows)
    } catch {
      // Keep existing promos in memory if fetch fails transiently.
    }
  }, [token])

  useEffect(() => {
    void refreshActivePromos()
  }, [refreshActivePromos])

  useEffect(() => {
    setCouponDraft(couponCode)
  }, [couponCode])

  const focusBarcodeInput = useCallback(() => {
    requestAnimationFrame(() => {
      barcodeInputRef.current?.focus()
    })
  }, [])

  const pruneStaleCartItems = useCallback(() => {
    const stale = useCartStore
      .getState()
      .items.filter((item) => !hasProductInCatalog(item.productId))
    if (stale.length === 0) return
    for (const item of stale) {
      removeItem(item.productId)
    }
    setFeedback({
      tone: 'info',
      text: `${stale.length} item lama dihapus dari keranjang karena tidak ada di katalog server.`,
    })
  }, [removeItem])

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

  // Full sync on session start so IndexedDB matches Oracle product IDs, then incremental every 15 min.
  useEffect(() => {
    if (!token) return
    let active = true

    const runSync = async (fullResync: boolean) => {
      setSyncing(true)
      try {
        const res = await syncCatalogFromApi(token, { fullResync })
        if (active) {
          setCachedCount(res.totalCached)
          if (fullResync && res.totalCached > 0) {
            pruneStaleCartItems()
          }
        }
      } catch {
        // Keep existing IndexedDB cache usable if network is temporarily unavailable.
      } finally {
        if (active) setSyncing(false)
      }
    }

    void runSync(true)
    const timer = window.setInterval(
      () => void runSync(false),
      CATALOG_SYNC_INTERVAL_MS,
    )
    return () => {
      active = false
      window.clearInterval(timer)
    }
  }, [pruneStaleCartItems, token])

  // Verify stored JWT on startup; clear stale/expired session on 401 so user returns to LoginPage.
  useEffect(() => {
    if (!token) return
    let active = true
    void fetch('/api/v1/auth/me', {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then((res) => {
        if (active && res.status === 401) {
          clearSession()
        }
      })
      .catch(() => {
        // Ignore transient offline network errors; keep cached workspace usable.
      })
    return () => {
      active = false
    }
  }, [clearSession, token])

  // Check active shift on session start; keep OpenShiftModal open when none exists.
  useEffect(() => {
    if (!token) return
    let active = true
    void getCurrentShift(token)
      .then((shift) => {
        if (!active) return
        setActiveShift(shift)
        setShiftModalOpen(!shift)
      })
      .catch(() => {
        if (active && justLoggedIn) setShiftModalOpen(true)
      })
    return () => {
      active = false
    }
  }, [justLoggedIn, token])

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
          text: `Barcode "${code}" tidak ada di katalog.`,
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

  const openPaymentOrShift = useCallback(() => {
    if (items.length === 0) {
      setFeedback({
        tone: 'info',
        text: 'Tambahkan minimal 1 item sebelum bayar.',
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
      const res = await syncCatalogFromApi(token, { fullResync: true })
      setCachedCount(res.totalCached)
      pruneStaleCartItems()
      setFeedback({
        tone: 'ok',
        text: `Katalog diperbarui: ${res.totalCached} produk.`,
      })
    } catch (err) {
      setFeedback({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Gagal sinkronkan katalog.',
      })
    } finally {
      setSyncing(false)
      focusBarcodeInput()
    }
  }

  function commitQtyEdit(productId: number) {
    const parsed = Number.parseInt(qtyDraft, 10)
    if (!Number.isNaN(parsed)) {
      updateQuantity(productId, parsed)
    }
    setEditingQtyId(null)
  }

  return (
    <>
      <div className="print-hidden flex min-h-screen flex-col bg-md-surface-container-low text-md-on-surface">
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
              POS Retail
            </h1>
            <p className="text-xs text-md-on-surface-variant">
              <span className="font-medium text-md-on-surface">
                {user?.full_name}
              </span>{' '}
              ({user?.role}) ·{' '}
              <span className="font-mono tabular-nums">{cachedCount}</span>{' '}
              produk
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {activeShift ? (
            <>
              <span className="inline-flex h-10 items-center rounded-full bg-md-secondary-container px-3.5 font-mono text-xs font-semibold text-md-on-secondary-container">
                Shift #{activeShift.id}
              </span>
              <button
                type="button"
                onClick={() => setCashMovementOpen(true)}
                className="h-10 rounded-full border border-md-outline-variant bg-md-surface-container-lowest px-4 text-xs font-medium text-md-on-surface transition-colors hover:bg-md-surface-container"
              >
                Kas Laci
              </button>
              <button
                type="button"
                onClick={() => setClosingShift(activeShift)}
                className="h-10 rounded-full border border-md-outline-variant bg-md-surface-container-lowest px-4 text-xs font-medium text-md-on-surface transition-colors hover:bg-md-surface-container"
              >
                Selesai Shift
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => setShiftModalOpen(true)}
              className="h-10 rounded-full bg-md-primary px-4 text-xs font-medium text-md-on-primary transition-colors hover:bg-md-primary/92"
            >
              Buka Shift
            </button>
          )}
          {lastReceipt && (
            <button
              type="button"
              onClick={() => triggerPrint({ ...lastReceipt, isReprint: true })}
              className="h-10 rounded-full border border-md-outline-variant bg-md-surface-container-lowest px-4 text-xs font-medium text-md-on-surface transition-colors hover:bg-md-surface-container"
            >
              Cetak Struk Terakhir
            </button>
          )}
          <button
            type="button"
            onClick={() => setHistoryOpen(true)}
            className="h-10 rounded-full border border-md-outline-variant bg-md-surface-container-lowest px-4 text-xs font-medium text-md-on-surface transition-colors hover:bg-md-surface-container"
          >
            Riwayat
          </button>
          {(user?.role === 'ADMIN' || user?.role === 'SUPERVISOR') && (
            <button
              type="button"
              onClick={() => setReportsOpen(true)}
              className="h-10 rounded-full border border-md-outline-variant bg-md-surface-container-lowest px-4 text-xs font-medium text-md-on-surface transition-colors hover:bg-md-surface-container"
            >
              Laporan
            </button>
          )}
          {user?.role === 'ADMIN' && (
            <button
              type="button"
              onClick={() => setPromoOpen(true)}
              className="h-10 rounded-full border border-md-outline-variant bg-md-surface-container-lowest px-4 text-xs font-medium text-md-on-surface transition-colors hover:bg-md-surface-container"
            >
              Promo & Bundle
            </button>
          )}
          <button
            type="button"
            disabled={syncing}
            onClick={() => void handleSyncCatalog()}
            className="h-10 rounded-full border border-md-outline-variant bg-md-surface-container-lowest px-4 text-xs font-medium text-md-on-surface transition-colors hover:bg-md-surface-container disabled:opacity-50"
          >
            {syncing ? 'Sinkronisasi...' : 'Sync Katalog'}
          </button>
          <button
            type="button"
            onClick={() => clearSession()}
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
                  placeholder="Scan barcode atau ketik SKU..."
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
                : 'Scanner aktif. Scan barcode atau tekan F2.'}
            </div>
          </div>

          {/* M3 Cart Container */}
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
                {effectiveItems.map((item) => {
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

            {/* Kupon */}
            <form
              onSubmit={(e) => {
                e.preventDefault()
                setCouponCode(couponDraft)
              }}
              className="flex gap-2"
            >
              <input
                type="text"
                aria-label="Kode kupon"
                value={couponDraft}
                onChange={(e) => setCouponDraft(e.target.value.toUpperCase())}
                placeholder="Kode kupon..."
                className="h-10 min-w-0 flex-1 rounded-xl border border-md-outline-variant bg-transparent px-3 font-mono text-xs uppercase text-md-on-surface placeholder:font-sans placeholder:normal-case focus:border-2 focus:border-md-primary focus:outline-none"
              />
              {couponCode ? (
                <button
                  type="button"
                  onClick={() => {
                    setCouponCode('')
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
              <span>Bayar</span>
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
                <span>Qty</span>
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
                Kosongkan Keranjang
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
              Pilih Baris
            </span>
          </div>
          <span className="font-medium text-md-primary">Scanner HID aktif</span>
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
          activePromos={activePromos}
          receiptPrefs={receiptPrefs}
          onChangeReceiptPrefs={updateReceiptPrefs}
          onPrintReceipt={triggerPrint}
          onClose={() => setPaymentOpen(false)}
          onCompleted={(receipt, method, printable) => {
            setLastReceipt(printable)
            setFeedback({
              tone: 'ok',
              text: `${receipt.receipt_no} (${method}) lunas · ${formatIDR(receipt.total_amount)}`,
            })
          }}
        />
      )}

      {promoOpen && (
        <PromoManagerModal
          onClose={() => setPromoOpen(false)}
          onChanged={() => void refreshActivePromos()}
        />
      )}

      {reportsOpen && (
        <ReportsModal onClose={() => setReportsOpen(false)} />
      )}

      {historyOpen && (
        <TransactionHistoryModal
          activeShift={activeShift}
          onClose={() => setHistoryOpen(false)}
          onReprint={triggerPrint}
          onMutated={(text) => setFeedback({ tone: 'info', text })}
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
              text: `Shift #${shift.id} dibuka · Modal ${formatIDR(shift.opening_cash)}`,
            })
            if (pendingPaymentAfterShift && items.length > 0) {
              setPendingPaymentAfterShift(false)
              setPaymentOpen(true)
            }
          }}
        />
      )}

      {cashMovementOpen && activeShift && (
        <CashMovementModal
          shift={activeShift}
          onClose={() => setCashMovementOpen(false)}
          onRecorded={(mov) => {
            const label =
              mov.movement_type === 'CASH_IN' ? 'Kas Masuk' : 'Kas Keluar'
            setFeedback({
              tone: 'ok',
              text: `${label} ${formatIDR(mov.amount)} dicatat · ${mov.reason}`,
            })
          }}
        />
      )}

      {closingShift && (
        <CloseShiftModal
          shift={closingShift}
          onClose={() => setClosingShift(null)}
          onClosed={(res) => {
            setActiveShift(null)
            setFeedback({
              tone: 'info',
              text: `Shift #${res.id} ditutup · Selisih ${formatIDR(res.cash_variance)}`,
            })
          }}
          onLogout={() => {
            setClosingShift(null)
            clearSession()
          }}
        />
      )}
      </div>
      <ReceiptPrintView
        receipt={printJob}
        paperWidth={receiptPrefs.paperWidth}
      />
    </>
  )
}
