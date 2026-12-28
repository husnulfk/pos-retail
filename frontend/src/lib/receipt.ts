import type { TransactionDetail } from './transactionApi'

export const STORE_RECEIPT_CONFIG = {
  name: 'POS RETAIL MINIMARKET',
  address: 'Jl. Merdeka No. 123, Jakarta',
  phone: 'Telp. (021) 555-0199',
  footer: 'Terima kasih atas kunjungan Anda!',
} as const

export type ReceiptPaperWidth = '58mm' | '80mm'

export interface ReceiptPreferences {
  paperWidth: ReceiptPaperWidth
  autoPrint: boolean
}

export interface PrintableReceiptItem {
  name: string
  qty: number
  unitPrice: number
  discountAmount: number
  subtotal: number
}

export interface PrintableReceipt {
  receiptNo: string
  createdAt: string
  cashierName: string
  shiftId: number
  status: 'COMPLETED' | 'VOIDED' | 'REFUNDED'
  isReprint: boolean
  items: PrintableReceiptItem[]
  subtotalAmount: number
  discountAmount: number
  couponCode?: string
  dppAmount: number
  taxAmount: number
  totalAmount: number
  paymentMethod: string
  paidAmount: number
  changeAmount: number
}

const PREFS_STORAGE_KEY = 'pos-retail-receipt-prefs'

const DEFAULT_PREFS: ReceiptPreferences = {
  paperWidth: '58mm',
  autoPrint: false,
}

export function loadReceiptPreferences(): ReceiptPreferences {
  try {
    const raw = globalThis.localStorage?.getItem(PREFS_STORAGE_KEY)
    if (!raw) return DEFAULT_PREFS
    const parsed = JSON.parse(raw) as Partial<ReceiptPreferences>
    return {
      paperWidth: parsed.paperWidth === '80mm' ? '80mm' : '58mm',
      autoPrint: Boolean(parsed.autoPrint),
    }
  } catch {
    return DEFAULT_PREFS
  }
}

export function saveReceiptPreferences(prefs: ReceiptPreferences): void {
  try {
    globalThis.localStorage?.setItem(PREFS_STORAGE_KEY, JSON.stringify(prefs))
  } catch {
    // Ignore storage quota or unavailable storage errors.
  }
}

export function extractCouponCodeFromNotes(
  notes?: string | null,
): string | undefined {
  if (!notes) return undefined
  const match = notes.match(/\[KUPON:\s*([A-Z0-9_-]+)\]/i)
  return match ? match[1].toUpperCase() : undefined
}

export function buildReceiptFromTransaction(
  detail: TransactionDetail,
  isReprint = true,
): PrintableReceipt {
  return {
    receiptNo: detail.receipt_no,
    createdAt: detail.created_at,
    cashierName: detail.cashier_name,
    shiftId: detail.shift_id,
    status: detail.status,
    isReprint,
    items: detail.items.map((it) => ({
      name: it.product_name,
      qty: it.qty,
      unitPrice: it.unit_price,
      discountAmount: it.discount_amount,
      subtotal: it.subtotal,
    })),
    subtotalAmount: detail.subtotal_amount,
    discountAmount: detail.discount_amount,
    couponCode: extractCouponCodeFromNotes(detail.notes),
    dppAmount: Math.max(detail.subtotal_amount - detail.discount_amount, 0),
    taxAmount: detail.tax_amount,
    totalAmount: detail.total_amount,
    paymentMethod: detail.payment_method,
    paidAmount: detail.paid_amount,
    changeAmount: detail.change_amount,
  }
}
