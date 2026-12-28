import {
  buildReceiptFromTransaction,
  type PrintableReceipt,
} from '../lib/receipt'
import type { TransactionDetail } from '../lib/transactionApi'
import { formatTrxDateTime, statusBadgeClass } from '../lib/transactionFormat'
import { formatIDR } from '../stores'

export type TrxActionMode = 'NONE' | 'VOID' | 'RETURN'

interface TransactionDetailPaneProps {
  detail: TransactionDetail
  needsOverride: boolean
  actionMode: TrxActionMode
  reason: string
  returnQtys: Record<number, number>
  submitting: boolean
  actionError: string | null
  onReprint: (receipt: PrintableReceipt) => void
  onChangeActionMode: (mode: TrxActionMode) => void
  onChangeReason: (value: string) => void
  onChangeReturnQty: (productId: number, qty: number) => void
  onSubmitAction: (e: React.FormEvent) => void
}

export function TransactionDetailPane({
  detail,
  needsOverride,
  actionMode,
  reason,
  returnQtys,
  submitting,
  actionError,
  onReprint,
  onChangeActionMode,
  onChangeReason,
  onChangeReturnQty,
  onSubmitAction,
}: TransactionDetailPaneProps) {
  const canVoid =
    detail.status === 'COMPLETED' && (detail.returns?.length ?? 0) === 0
  const canReturn =
    detail.status === 'COMPLETED' &&
    detail.items.some((it) => it.qty - it.returned_qty > 0)

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-md-outline-variant/50 pb-4">
        <div>
          <div className="flex items-center gap-2">
            <h3 className="font-mono text-base font-bold text-md-on-surface">
              {detail.receipt_no}
            </h3>
            <span
              className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${statusBadgeClass(detail.status)}`}
            >
              {detail.status}
            </span>
          </div>
          <p className="mt-1 text-xs text-md-on-surface-variant">
            {formatTrxDateTime(detail.created_at)} · Kasir: {detail.cashier_name}{' '}
            · Shift #{detail.shift_id}
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => onReprint(buildReceiptFromTransaction(detail, true))}
            className="h-9 rounded-full border border-md-outline-variant px-4 text-xs font-medium text-md-on-surface hover:bg-md-surface-container"
          >
            Reprint Struk
          </button>
          {detail.status === 'COMPLETED' && (
            <>
              <button
                type="button"
                disabled={!canReturn || submitting}
                onClick={() =>
                  onChangeActionMode(actionMode === 'RETURN' ? 'NONE' : 'RETURN')
                }
                className="h-9 rounded-full border border-md-outline-variant px-4 text-xs font-medium text-md-on-surface hover:bg-md-surface-container disabled:opacity-40"
              >
                Retur Item
              </button>
              <button
                type="button"
                disabled={!canVoid || submitting}
                onClick={() =>
                  onChangeActionMode(actionMode === 'VOID' ? 'NONE' : 'VOID')
                }
                className="h-9 rounded-full bg-md-error px-4 text-xs font-medium text-md-on-error hover:bg-md-error/92 disabled:opacity-40"
              >
                Void Transaksi
              </button>
            </>
          )}
        </div>
      </div>

      {actionMode !== 'NONE' && (
        <form
          onSubmit={onSubmitAction}
          className="space-y-3 rounded-2xl border border-md-outline-variant bg-md-surface-container-low p-4"
        >
          <p className="text-xs font-semibold text-md-on-surface">
            {actionMode === 'VOID'
              ? 'Konfirmasi Void Transaksi'
              : 'Form Retur Item'}
            {needsOverride ? ' (Memerlukan PIN Supervisor)' : ''}
          </p>

          {actionMode === 'RETURN' && (
            <div className="space-y-2">
              {detail.items.map((it) => {
                const maxRet = it.qty - it.returned_qty
                if (maxRet <= 0) return null
                return (
                  <div
                    key={it.id}
                    className="flex items-center justify-between gap-3 rounded-xl bg-md-surface-container-lowest px-3 py-2 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-medium text-md-on-surface">
                        {it.product_name}
                      </p>
                      <p className="text-md-on-surface-variant">
                        Sisa dapat diretur: {maxRet}
                      </p>
                    </div>
                    <input
                      type="number"
                      min={0}
                      max={maxRet}
                      aria-label={`Qty retur ${it.product_name}`}
                      value={returnQtys[it.product_id] ?? 0}
                      onChange={(e) => {
                        const raw = Number.parseInt(e.target.value, 10)
                        const next = Number.isNaN(raw)
                          ? 0
                          : Math.max(0, Math.min(raw, maxRet))
                        onChangeReturnQty(it.product_id, next)
                      }}
                      className="h-9 w-20 rounded-lg border border-md-outline px-2 text-center font-mono text-xs tabular-nums"
                    />
                  </div>
                )
              })}
            </div>
          )}

          <input
            type="text"
            required
            maxLength={255}
            value={reason}
            onChange={(e) => onChangeReason(e.target.value)}
            placeholder={
              actionMode === 'VOID'
                ? 'Alasan void (wajib)...'
                : 'Alasan retur item (wajib)...'
            }
            className="h-10 w-full rounded-xl border border-md-outline bg-md-surface-container-lowest px-3 text-xs text-md-on-surface focus:border-md-primary focus:outline-none"
          />

          {actionError && (
            <p
              role="alert"
              className="rounded-xl bg-md-error-container px-3 py-2 text-xs font-medium text-md-on-error-container"
            >
              {actionError}
            </p>
          )}

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => onChangeActionMode('NONE')}
              className="h-9 rounded-full px-4 text-xs font-medium text-md-on-surface-variant hover:bg-md-surface-container"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="h-9 rounded-full bg-md-error px-5 text-xs font-medium text-md-on-error hover:bg-md-error/92 disabled:opacity-50"
            >
              {submitting
                ? 'Memproses...'
                : actionMode === 'VOID'
                  ? 'Lanjutkan Void'
                  : 'Lanjutkan Retur'}
            </button>
          </div>
        </form>
      )}

      <div className="overflow-hidden rounded-2xl border border-md-outline-variant/50">
        <div className="grid grid-cols-[1fr_72px_100px] bg-md-surface-container px-4 py-2 text-[11px] font-medium text-md-on-surface-variant">
          <span>Item</span>
          <span className="text-center">Qty</span>
          <span className="text-right">Subtotal</span>
        </div>
        <ul className="divide-y divide-md-outline-variant/40 text-xs">
          {detail.items.map((it) => (
            <li
              key={it.id}
              className="grid grid-cols-[1fr_72px_100px] items-center px-4 py-2.5"
            >
              <div className="min-w-0 pr-2">
                <p className="truncate font-medium text-md-on-surface">
                  {it.product_name}
                </p>
                <p className="font-mono text-[11px] text-md-on-surface-variant">
                  {formatIDR(it.unit_price)}
                  {it.discount_amount > 0
                    ? ` · Diskon −${formatIDR(it.discount_amount)}`
                    : ''}
                  {it.returned_qty > 0 ? ` · Diretur ${it.returned_qty}` : ''}
                </p>
              </div>
              <span className="text-center font-mono tabular-nums">
                {it.qty}
              </span>
              <span className="text-right font-mono font-semibold tabular-nums">
                {formatIDR(it.subtotal)}
              </span>
            </li>
          ))}
        </ul>
      </div>

      <dl className="space-y-1.5 rounded-2xl bg-md-surface-container-low p-4 text-xs">
        <div className="flex justify-between">
          <dt className="text-md-on-surface-variant">Subtotal</dt>
          <dd className="font-mono tabular-nums">
            {formatIDR(detail.subtotal_amount)}
          </dd>
        </div>
        {detail.discount_amount > 0 && (
          <div className="flex justify-between text-md-primary">
            <dt>Diskon / Promo</dt>
            <dd className="font-mono tabular-nums">
              −{formatIDR(detail.discount_amount)}
            </dd>
          </div>
        )}
        <div className="flex justify-between">
          <dt className="text-md-on-surface-variant">PPN 11%</dt>
          <dd className="font-mono tabular-nums">
            {formatIDR(detail.tax_amount)}
          </dd>
        </div>
        <div className="flex justify-between border-t border-md-outline-variant/60 pt-2 text-sm font-bold text-md-on-surface">
          <dt>Total ({detail.payment_method})</dt>
          <dd className="font-mono tabular-nums">
            {formatIDR(detail.total_amount)}
          </dd>
        </div>
        <div className="flex justify-between text-md-on-surface-variant">
          <dt>Dibayar / Kembali</dt>
          <dd className="font-mono tabular-nums">
            {formatIDR(detail.paid_amount)} / {formatIDR(detail.change_amount)}
          </dd>
        </div>
        {detail.returned_amount > 0 && (
          <div className="flex justify-between font-semibold text-md-error">
            <dt>Total Refund</dt>
            <dd className="font-mono tabular-nums">
              −{formatIDR(detail.returned_amount)}
            </dd>
          </div>
        )}
      </dl>

      {detail.void_reason && (
        <div className="rounded-2xl bg-md-error-container/50 p-3.5 text-xs text-md-on-error-container">
          <p className="font-semibold">
            Catatan {detail.status === 'VOIDED' ? 'Void' : 'Refund'}
          </p>
          <p className="mt-0.5">{detail.void_reason}</p>
        </div>
      )}

      {detail.returns.length > 0 && (
        <div className="space-y-2">
          <h4 className="text-xs font-medium tracking-wide text-md-on-surface-variant uppercase">
            Riwayat Retur ({detail.returns.length})
          </h4>
          <ul className="space-y-2">
            {detail.returns.map((r) => (
              <li
                key={r.id}
                className="flex items-center justify-between gap-3 rounded-xl border border-md-outline-variant/50 px-3.5 py-2.5 text-xs"
              >
                <div className="min-w-0">
                  <p className="font-medium text-md-on-surface">{r.reason}</p>
                  <p className="text-[11px] text-md-on-surface-variant">
                    {formatTrxDateTime(r.created_at)} · Otorisasi:{' '}
                    {r.approved_by_name}
                  </p>
                </div>
                <span className="shrink-0 font-mono font-semibold text-md-error tabular-nums">
                  −{formatIDR(r.refund_amount)}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}
