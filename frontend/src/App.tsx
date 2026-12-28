import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { CartPanel, type FeedbackBanner } from './components/CartPanel'
import { LoginPage } from './components/LoginPage'
import { OrderSummaryPanel } from './components/OrderSummaryPanel'
import { PosHeader } from './components/PosHeader'
import { ReceiptPrintView } from './components/ReceiptPrintView'
import { WorkspaceModals } from './components/WorkspaceModals'
import { findByBarcodeSync } from './db/catalogCache'
import type { CatalogProduct } from './db/catalogDb'
import { useBarcodeScanner } from './hooks/useBarcodeScanner'
import { useCatalogSync } from './hooks/useCatalogSync'
import { usePosHotkeys } from './hooks/usePosHotkeys'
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
    <PosWorkspace initialBanner={initialBanner} justLoggedIn={justLoggedIn} />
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
  const [feedback, setFeedback] = useState<FeedbackBanner | null>(initialBanner)

  const [searchOpen, setSearchOpen] = useState(false)
  const [holdOpen, setHoldOpen] = useState(false)
  const [paymentOpen, setPaymentOpen] = useState(false)
  const [promoOpen, setPromoOpen] = useState(false)
  const [reportsOpen, setReportsOpen] = useState(false)
  const [historyOpen, setHistoryOpen] = useState(false)
  const [shiftModalOpen, setShiftModalOpen] = useState(justLoggedIn)
  const [cashMovementOpen, setCashMovementOpen] = useState(false)
  const [closingShift, setClosingShift] = useState<CashierShift | null>(null)
  const [pendingPaymentAfterShift, setPendingPaymentAfterShift] =
    useState(false)

  const [receiptPrefs, setReceiptPrefs] = useState<ReceiptPreferences>(() =>
    loadReceiptPreferences(),
  )
  const [lastReceipt, setLastReceipt] = useState<PrintableReceipt | null>(null)
  const [printJob, setPrintJob] = useState<PrintableReceipt | null>(null)
  const [activePromos, setActivePromos] = useState<Promotion[]>([])
  const [activeShift, setActiveShift] = useState<CashierShift | null>(null)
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
  const totals = useMemo(
    () =>
      calcCartTotals(
        promoEval.items,
        Math.max(discountAmount, promoEval.totalOrderDiscount),
      ),
    [discountAmount, promoEval.items, promoEval.totalOrderDiscount],
  )

  const updateReceiptPrefs = useCallback((next: ReceiptPreferences) => {
    setReceiptPrefs(next)
    saveReceiptPreferences(next)
  }, [])

  const triggerPrint = useCallback((receipt: PrintableReceipt) => {
    setPrintJob(receipt)
    requestAnimationFrame(() => requestAnimationFrame(() => window.print()))
  }, [])

  const refreshActivePromos = useCallback(async () => {
    if (!token) return
    try {
      setActivePromos(await listPromotions(token, true))
    } catch {
      // Keep existing promos in memory if fetch fails transiently.
    }
  }, [token])

  const focusBarcodeInput = useCallback(() => {
    requestAnimationFrame(() => barcodeInputRef.current?.focus())
  }, [])

  const onPruned = useCallback((count: number) => {
    setFeedback({
      tone: 'info',
      text: `${count} item lama dihapus dari keranjang karena tidak ada di katalog server.`,
    })
  }, [])
  const onSyncFeedback = useCallback((tone: 'ok' | 'error', text: string) => {
    setFeedback({ tone, text })
  }, [])
  const { cachedCount, syncing, syncNow } = useCatalogSync(
    token,
    onPruned,
    onSyncFeedback,
  )

  useEffect(() => {
    if (!token) return
    let active = true
    void listPromotions(token, true)
      .then((rows) => {
        if (active) setActivePromos(rows)
      })
      .catch(() => {})
    void fetch('/api/v1/auth/me', {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then((res) => {
        if (active && res.status === 401) clearSession()
      })
      .catch(() => {})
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
  }, [clearSession, justLoggedIn, token])

  useEffect(() => {
    if (!anyModalOpen && editingQtyId === null) focusBarcodeInput()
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

  const startEditQty = useCallback(
    (productId: number, currentQty: number) => {
      selectItem(productId)
      setEditingQtyId(productId)
      setQtyDraft(String(currentQty))
      requestAnimationFrame(() => {
        qtyInputRef.current?.focus()
        qtyInputRef.current?.select()
      })
    },
    [selectItem],
  )

  const openQtyEditor = useCallback(() => {
    if (items.length === 0) {
      setFeedback({ tone: 'info', text: 'Keranjang kosong.' })
      return
    }
    const target =
      items.find((i) => i.productId === selectedProductId) ??
      items[items.length - 1]
    startEditQty(target.productId, target.quantity)
  }, [items, selectedProductId, startEditQty])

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

  usePosHotkeys({
    items,
    selectedProductId,
    anyModalOpen,
    editingQtyId,
    barcodeInputRef,
    onOpenSearch: () => {
      setHoldOpen(false)
      setPaymentOpen(false)
      setEditingQtyId(null)
      setSearchOpen(true)
    },
    onOpenQty: openQtyEditor,
    onOpenHold: () => {
      setSearchOpen(false)
      setPaymentOpen(false)
      setEditingQtyId(null)
      setHoldOpen(true)
    },
    onOpenPayment: openPaymentOrShift,
    onSelectItem: selectItem,
    onRemoveItem: removeItem,
  })

  return (
    <>
      <div className="print-hidden flex min-h-screen flex-col bg-md-surface-container-low text-md-on-surface">
        <PosHeader
          user={user}
          cachedCount={cachedCount}
          activeShift={activeShift}
          hasLastReceipt={lastReceipt !== null}
          syncing={syncing}
          onOpenShift={() => setShiftModalOpen(true)}
          onOpenCashMovement={() => setCashMovementOpen(true)}
          onCloseShift={setClosingShift}
          onPrintLastReceipt={() => {
            if (lastReceipt) triggerPrint({ ...lastReceipt, isReprint: true })
          }}
          onOpenHistory={() => setHistoryOpen(true)}
          onOpenReports={() => setReportsOpen(true)}
          onOpenPromos={() => setPromoOpen(true)}
          onSyncCatalog={() => {
            void syncNow().then(focusBarcodeInput)
          }}
          onLogout={clearSession}
        />

        <main className="mx-auto grid w-full max-w-[1440px] flex-1 grid-cols-1 gap-4 p-4 sm:p-5 lg:grid-cols-[1fr_400px]">
          <CartPanel
            items={promoEval.items}
            selectedProductId={selectedProductId}
            barcodeInput={barcodeInput}
            barcodeInputRef={barcodeInputRef}
            qtyInputRef={qtyInputRef}
            editingQtyId={editingQtyId}
            qtyDraft={qtyDraft}
            feedback={feedback}
            onBarcodeChange={setBarcodeInput}
            onBarcodeSubmit={() => {
              handleBarcodeLookup(barcodeInput)
              setBarcodeInput('')
              focusBarcodeInput()
            }}
            onOpenSearch={() => setSearchOpen(true)}
            onSelectItem={selectItem}
            onStartEditQty={startEditQty}
            onQtyDraftChange={setQtyDraft}
            onCommitQty={(pid) => {
              const parsed = Number.parseInt(qtyDraft, 10)
              if (!Number.isNaN(parsed)) updateQuantity(pid, parsed)
              setEditingQtyId(null)
            }}
            onCancelEditQty={() => setEditingQtyId(null)}
            onUpdateQty={updateQuantity}
            onRemoveItem={removeItem}
          />
          <OrderSummaryPanel
            hasItems={items.length > 0}
            totals={totals}
            promoEval={promoEval}
            couponCode={couponCode}
            heldCount={heldCarts.length}
            onApplyCoupon={setCouponCode}
            onPay={openPaymentOrShift}
            onOpenSearch={() => setSearchOpen(true)}
            onEditQty={openQtyEditor}
            onOpenHold={() => setHoldOpen(true)}
            onClearCart={() => {
              clearCart()
              setFeedback({ tone: 'info', text: 'Keranjang dikosongkan.' })
              focusBarcodeInput()
            }}
          />
        </main>

        <footer className="border-t border-md-outline-variant/60 bg-md-surface px-5 py-2 text-xs text-md-on-surface-variant">
          <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-4">
              <span><kbd className="font-mono font-semibold text-md-on-surface">F2</kbd> Cari</span>
              <span><kbd className="font-mono font-semibold text-md-on-surface">F4</kbd> Qty</span>
              <span><kbd className="font-mono font-semibold text-md-on-surface">F8</kbd> Hold</span>
              <span><kbd className="font-mono font-semibold text-md-on-surface">F12</kbd> Bayar</span>
              <span><kbd className="font-mono font-semibold text-md-on-surface">↑/↓</kbd> Pilih Baris</span>
            </div>
            <span className="font-medium text-md-primary">Scanner HID aktif</span>
          </div>
        </footer>

        <WorkspaceModals
          searchOpen={searchOpen}
          holdOpen={holdOpen}
          paymentOpen={paymentOpen}
          promoOpen={promoOpen}
          reportsOpen={reportsOpen}
          historyOpen={historyOpen}
          shiftModalOpen={shiftModalOpen}
          cashMovementOpen={cashMovementOpen}
          closingShift={closingShift}
          activeShift={activeShift}
          activePromos={activePromos}
          receiptPrefs={receiptPrefs}
          hasItems={items.length > 0}
          pendingPaymentAfterShift={pendingPaymentAfterShift}
          onCloseSearch={() => setSearchOpen(false)}
          onSelectProduct={addProductToCart}
          onCloseHold={() => setHoldOpen(false)}
          onClosePayment={() => setPaymentOpen(false)}
          onClosePromo={() => setPromoOpen(false)}
          onPromosChanged={() => void refreshActivePromos()}
          onCloseReports={() => setReportsOpen(false)}
          onCloseHistory={() => setHistoryOpen(false)}
          onCloseShiftModal={() => {
            setShiftModalOpen(false)
            setPendingPaymentAfterShift(false)
          }}
          onOpenedShift={(shift, openPayment) => {
            setActiveShift(shift)
            setShiftModalOpen(false)
            setFeedback({
              tone: 'ok',
              text: `Shift #${shift.id} dibuka · Modal ${formatIDR(shift.opening_cash)}`,
            })
            if (openPayment) {
              setPendingPaymentAfterShift(false)
              setPaymentOpen(true)
            }
          }}
          onCloseCashMovement={() => setCashMovementOpen(false)}
          onCloseClosingShift={() => setClosingShift(null)}
          onClosedShift={(id, variance) => {
            setActiveShift(null)
            setFeedback({
              tone: 'info',
              text: `Shift #${id} ditutup · Selisih ${formatIDR(variance)}`,
            })
          }}
          onLogout={() => {
            setClosingShift(null)
            clearSession()
          }}
          onChangeReceiptPrefs={updateReceiptPrefs}
          onPrintReceipt={triggerPrint}
          onPaymentCompleted={(receiptNo, method, total, printable) => {
            setLastReceipt(printable)
            setFeedback({
              tone: 'ok',
              text: `${receiptNo} (${method}) lunas · ${formatIDR(total)}`,
            })
          }}
          onFeedback={setFeedback}
        />
      </div>
      <ReceiptPrintView
        receipt={printJob}
        paperWidth={receiptPrefs.paperWidth}
      />
    </>
  )
}
