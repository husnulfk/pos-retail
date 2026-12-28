import type { CheckoutReceipt, PaymentMethod } from '../lib/checkoutApi'
import type {
  PrintableReceipt,
  ReceiptPaperWidth,
  ReceiptPreferences,
} from '../lib/receipt'
import { formatIDR } from '../stores'

interface PaymentSuccessViewProps {
  receipt: CheckoutReceipt
  printableReceipt: PrintableReceipt | null
  method: PaymentMethod
  receiptPrefs: ReceiptPreferences
  onChangeReceiptPrefs: (next: ReceiptPreferences) => void
  onPrintReceipt: (receipt: PrintableReceipt) => void
  onClose: () => void
}

export function PaymentSuccessView({
  receipt,
  printableReceipt,
  method,
  receiptPrefs,
  onChangeReceiptPrefs,
  onPrintReceipt,
  onClose,
}: PaymentSuccessViewProps) {
  return (
    <div className="space-y-5 p-6">
      <div className="rounded-[20px] bg-md-primary-container p-5 text-center text-md-on-primary-container">
        <p className="font-mono text-xs font-semibold tracking-wider uppercase opacity-80">
          {receipt.receipt_no}
        </p>
        <p className="mt-1 font-mono text-2xl font-bold tabular-nums">
          Kembalian {formatIDR(receipt.change_amount)}
        </p>
        <p className="mt-1 text-xs opacity-85">
          Metode: {method === 'CASH' ? 'Tunai' : 'QRIS'} · Total{' '}
          {formatIDR(receipt.total_amount)}
        </p>
      </div>

      <dl className="space-y-2 rounded-2xl bg-md-surface-container-low p-4 text-sm">
        <div className="flex justify-between">
          <dt className="text-md-on-surface-variant">Subtotal</dt>
          <dd className="font-mono text-md-on-surface tabular-nums">
            {formatIDR(receipt.subtotal_amount)}
          </dd>
        </div>
        <div className="flex justify-between">
          <dt className="text-md-on-surface-variant">PPN (11%)</dt>
          <dd className="font-mono text-md-on-surface tabular-nums">
            {formatIDR(receipt.tax_amount)}
          </dd>
        </div>
        <div className="flex justify-between border-t border-md-outline-variant/60 pt-2 font-semibold text-md-on-surface">
          <dt>Total Tagihan</dt>
          <dd className="font-mono tabular-nums">
            {formatIDR(receipt.total_amount)}
          </dd>
        </div>
      </dl>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-md-outline-variant/60 px-4 py-3 text-xs">
        <div className="flex items-center gap-2">
          <span className="text-md-on-surface-variant">Lebar Kertas</span>
          <div className="inline-flex rounded-full bg-md-surface-container p-0.5">
            {(['58mm', '80mm'] as ReceiptPaperWidth[]).map((w) => (
              <button
                key={w}
                type="button"
                aria-pressed={receiptPrefs.paperWidth === w}
                onClick={() =>
                  onChangeReceiptPrefs({
                    ...receiptPrefs,
                    paperWidth: w,
                  })
                }
                className={`rounded-full px-3 py-1 font-mono text-[11px] font-semibold transition-colors ${
                  receiptPrefs.paperWidth === w
                    ? 'bg-md-primary text-md-on-primary'
                    : 'text-md-on-surface-variant hover:text-md-on-surface'
                }`}
              >
                {w}
              </button>
            ))}
          </div>
        </div>
        <label className="inline-flex cursor-pointer items-center gap-2 text-md-on-surface">
          <input
            type="checkbox"
            checked={receiptPrefs.autoPrint}
            onChange={(e) =>
              onChangeReceiptPrefs({
                ...receiptPrefs,
                autoPrint: e.target.checked,
              })
            }
            className="h-4 w-4 accent-md-primary"
          />
          <span>Auto-print setelah bayar</span>
        </label>
      </div>

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <button
          type="button"
          disabled={!printableReceipt}
          onClick={() => {
            if (printableReceipt) onPrintReceipt(printableReceipt)
          }}
          className="h-12 w-full rounded-full bg-md-primary text-sm font-medium text-md-on-primary transition-colors hover:bg-md-primary/92 disabled:opacity-40"
        >
          Cetak Struk (Enter / P)
        </button>
        <button
          type="button"
          onClick={onClose}
          className="h-12 w-full rounded-full border border-md-outline-variant bg-md-surface-container-lowest text-sm font-medium text-md-on-surface transition-colors hover:bg-md-surface-container"
        >
          Transaksi Baru (Esc)
        </button>
      </div>
    </div>
  )
}
