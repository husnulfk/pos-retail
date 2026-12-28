import {
  STORE_RECEIPT_CONFIG,
  type PrintableReceipt,
  type ReceiptPaperWidth,
} from '../lib/receipt'
import { formatIDR } from '../stores'

interface ReceiptPrintViewProps {
  receipt: PrintableReceipt | null
  paperWidth: ReceiptPaperWidth
}

function formatReceiptDateTime(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return d.toLocaleString('id-ID', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })
}

export function ReceiptPrintView({
  receipt,
  paperWidth,
}: ReceiptPrintViewProps) {
  if (!receipt) return null

  const widthClass =
    paperWidth === '80mm'
      ? 'w-[80mm] px-3 py-2.5 text-[11px]'
      : 'w-[58mm] px-2 py-2 text-[10px]'

  return (
    <section
      aria-label="Struk cetak"
      className={`receipt-print-root hidden bg-white font-mono leading-snug text-black ${widthClass}`}
    >
      {/* Header Toko */}
      <header className="text-center">
        <p className="text-[1.1em] font-bold tracking-wide">
          {STORE_RECEIPT_CONFIG.name}
        </p>
        <p>{STORE_RECEIPT_CONFIG.address}</p>
        <p>{STORE_RECEIPT_CONFIG.phone}</p>
      </header>

      {(receipt.isReprint || receipt.status === 'VOIDED') && (
        <div className="my-1.5 border-y border-dashed border-black py-1 text-center font-bold">
          {receipt.isReprint && <p>*** REPRINT / SALINAN ***</p>}
          {receipt.status === 'VOIDED' && <p>*** VOID / BATAL ***</p>}
        </div>
      )}

      <hr className="my-1.5 border-dashed border-black" />

      {/* Metadata */}
      <dl className="space-y-0.5">
        <div className="flex justify-between gap-2">
          <dt>No.</dt>
          <dd className="text-right font-semibold">{receipt.receiptNo}</dd>
        </div>
        <div className="flex justify-between gap-2">
          <dt>Tgl</dt>
          <dd className="text-right">
            {formatReceiptDateTime(receipt.createdAt)}
          </dd>
        </div>
        <div className="flex justify-between gap-2">
          <dt>Kasir</dt>
          <dd className="truncate text-right">{receipt.cashierName}</dd>
        </div>
        <div className="flex justify-between gap-2">
          <dt>Shift</dt>
          <dd className="text-right">#{receipt.shiftId}</dd>
        </div>
      </dl>

      <hr className="my-1.5 border-dashed border-black" />

      {/* Daftar Item */}
      <ul className="space-y-1">
        {receipt.items.map((item, idx) => (
          <li key={`${item.name}-${idx}`}>
            <p className="break-words font-semibold">{item.name}</p>
            <div className="flex justify-between gap-2 tabular-nums">
              <span>
                {item.qty} x {formatIDR(item.unitPrice)}
              </span>
              <span>{formatIDR(item.subtotal)}</span>
            </div>
            {item.discountAmount > 0 && (
              <div className="flex justify-between gap-2 tabular-nums">
                <span>  Diskon item</span>
                <span>-{formatIDR(item.discountAmount)}</span>
              </div>
            )}
          </li>
        ))}
      </ul>

      <hr className="my-1.5 border-dashed border-black" />

      {/* Ringkasan */}
      <dl className="space-y-0.5 tabular-nums">
        <div className="flex justify-between gap-2">
          <dt>Subtotal</dt>
          <dd>{formatIDR(receipt.subtotalAmount)}</dd>
        </div>
        {receipt.discountAmount > 0 && (
          <div className="flex justify-between gap-2">
            <dt>Diskon / Promo</dt>
            <dd>-{formatIDR(receipt.discountAmount)}</dd>
          </div>
        )}
        {receipt.couponCode && (
          <div className="flex justify-between gap-2">
            <dt>Kupon</dt>
            <dd>{receipt.couponCode}</dd>
          </div>
        )}
        <div className="flex justify-between gap-2">
          <dt>DPP</dt>
          <dd>{formatIDR(receipt.dppAmount)}</dd>
        </div>
        <div className="flex justify-between gap-2">
          <dt>PPN 11%</dt>
          <dd>{formatIDR(receipt.taxAmount)}</dd>
        </div>
        <div className="mt-1 flex justify-between gap-2 border-t border-dashed border-black pt-1 text-[1.1em] font-bold">
          <dt>TOTAL</dt>
          <dd>{formatIDR(receipt.totalAmount)}</dd>
        </div>
        <div className="flex justify-between gap-2 pt-1">
          <dt>Bayar ({receipt.paymentMethod})</dt>
          <dd>{formatIDR(receipt.paidAmount)}</dd>
        </div>
        <div className="flex justify-between gap-2">
          <dt>Kembali</dt>
          <dd>{formatIDR(receipt.changeAmount)}</dd>
        </div>
      </dl>

      <hr className="my-1.5 border-dashed border-black" />

      {/* Footer */}
      <footer className="text-center">
        <p>{STORE_RECEIPT_CONFIG.footer}</p>
        <p className="mt-0.5">Barang yang sudah dibeli</p>
        <p>dapat diretur sesuai ketentuan.</p>
      </footer>
    </section>
  )
}
