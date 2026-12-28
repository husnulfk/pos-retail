import { Suspense, lazy } from 'react'

import type { CatalogProduct } from '../db/catalogDb'
import type { Promotion } from '../lib/promoApi'
import type { PrintableReceipt, ReceiptPreferences } from '../lib/receipt'
import type { CashierShift } from '../lib/shiftApi'
import { formatIDR } from '../stores'
import type { FeedbackBanner } from './CartPanel'
import { OpenShiftModal } from './OpenShiftModal'
import { PaymentModal } from './PaymentModal'
import { ProductSearchModal } from './ProductSearchModal'

// Lazy-load secondary modals so initial cashier boot stays lean.
const CashMovementModal = lazy(() =>
  import('./CashMovementModal').then((m) => ({ default: m.CashMovementModal })),
)
const CloseShiftModal = lazy(() =>
  import('./CloseShiftModal').then((m) => ({ default: m.CloseShiftModal })),
)
const HoldListModal = lazy(() =>
  import('./HoldListModal').then((m) => ({ default: m.HoldListModal })),
)
const PromoManagerModal = lazy(() =>
  import('./PromoManagerModal').then((m) => ({ default: m.PromoManagerModal })),
)
const ReportsModal = lazy(() =>
  import('./ReportsModal').then((m) => ({ default: m.ReportsModal })),
)
const TransactionHistoryModal = lazy(() =>
  import('./TransactionHistoryModal').then((m) => ({
    default: m.TransactionHistoryModal,
  })),
)

interface WorkspaceModalsProps {
  searchOpen: boolean
  holdOpen: boolean
  paymentOpen: boolean
  promoOpen: boolean
  reportsOpen: boolean
  historyOpen: boolean
  shiftModalOpen: boolean
  cashMovementOpen: boolean
  closingShift: CashierShift | null
  activeShift: CashierShift | null
  activePromos: Promotion[]
  receiptPrefs: ReceiptPreferences
  hasItems: boolean
  pendingPaymentAfterShift: boolean
  onCloseSearch: () => void
  onSelectProduct: (p: CatalogProduct) => void
  onCloseHold: () => void
  onClosePayment: () => void
  onClosePromo: () => void
  onPromosChanged: () => void
  onCloseReports: () => void
  onCloseHistory: () => void
  onCloseShiftModal: () => void
  onOpenedShift: (shift: CashierShift, openPayment: boolean) => void
  onCloseCashMovement: () => void
  onCloseClosingShift: () => void
  onClosedShift: (shiftId: number, variance: number) => void
  onLogout: () => void
  onChangeReceiptPrefs: (next: ReceiptPreferences) => void
  onPrintReceipt: (receipt: PrintableReceipt) => void
  onPaymentCompleted: (
    receiptNo: string,
    method: string,
    totalAmount: number,
    printable: PrintableReceipt,
  ) => void
  onFeedback: (banner: FeedbackBanner) => void
}

export function WorkspaceModals(p: WorkspaceModalsProps) {
  return (
    <>
      {p.searchOpen && (
        <ProductSearchModal
          onClose={p.onCloseSearch}
          onSelect={p.onSelectProduct}
        />
      )}
      {p.paymentOpen && p.activeShift && (
        <PaymentModal
          shiftId={p.activeShift.id}
          activePromos={p.activePromos}
          receiptPrefs={p.receiptPrefs}
          onChangeReceiptPrefs={p.onChangeReceiptPrefs}
          onPrintReceipt={p.onPrintReceipt}
          onClose={p.onClosePayment}
          onCompleted={(receipt, method, printable) =>
            p.onPaymentCompleted(
              receipt.receipt_no,
              method,
              receipt.total_amount,
              printable,
            )
          }
        />
      )}
      {p.shiftModalOpen && (
        <OpenShiftModal
          onClose={p.onCloseShiftModal}
          onOpened={(shift) =>
            p.onOpenedShift(shift, p.pendingPaymentAfterShift && p.hasItems)
          }
        />
      )}
      <Suspense fallback={null}>
        {p.holdOpen && (
          <HoldListModal
            onClose={p.onCloseHold}
            onFeedback={(text) => p.onFeedback({ tone: 'info', text })}
          />
        )}
        {p.promoOpen && (
          <PromoManagerModal
            onClose={p.onClosePromo}
            onChanged={p.onPromosChanged}
          />
        )}
        {p.reportsOpen && <ReportsModal onClose={p.onCloseReports} />}
        {p.historyOpen && (
          <TransactionHistoryModal
            activeShift={p.activeShift}
            onClose={p.onCloseHistory}
            onReprint={p.onPrintReceipt}
            onMutated={(text) => p.onFeedback({ tone: 'info', text })}
          />
        )}
        {p.cashMovementOpen && p.activeShift && (
          <CashMovementModal
            shift={p.activeShift}
            onClose={p.onCloseCashMovement}
            onRecorded={(mov) => {
              const label =
                mov.movement_type === 'CASH_IN' ? 'Kas Masuk' : 'Kas Keluar'
              p.onFeedback({
                tone: 'ok',
                text: `${label} ${formatIDR(mov.amount)} dicatat · ${mov.reason}`,
              })
            }}
          />
        )}
        {p.closingShift && (
          <CloseShiftModal
            shift={p.closingShift}
            onClose={p.onCloseClosingShift}
            onClosed={(res) => p.onClosedShift(res.id, res.cash_variance)}
            onLogout={p.onLogout}
          />
        )}
      </Suspense>
    </>
  )
}
