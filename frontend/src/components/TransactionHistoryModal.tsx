import { useCallback, useEffect, useState } from 'react'

import {
  buildReceiptFromTransaction,
  type PrintableReceipt,
} from '../lib/receipt'
import type { CashierShift } from '../lib/shiftApi'
import {
  getTransactionDetail,
  listTransactions,
  returnTransaction,
  voidTransaction,
  type SupervisorOverrideCreds,
  type TransactionDetail,
  type TransactionStatus,
  type TransactionSummary,
} from '../lib/transactionApi'
import { formatIDR, useAuthStore } from '../stores'
import { SupervisorOverrideModal } from './SupervisorOverrideModal'

interface TransactionHistoryModalProps {
  activeShift: CashierShift | null
  onClose: () => void
  onReprint: (receipt: PrintableReceipt) => void
  onMutated?: (message: string) => void
}

type ActionMode = 'NONE' | 'VOID' | 'RETURN'

function statusBadgeClass(status: TransactionStatus): string {
  if (status === 'VOIDED') {
    return 'bg-md-error-container text-md-on-error-container'
  }
  if (status === 'REFUNDED') {
    return 'bg-md-secondary-container text-md-on-secondary-container'
  }
  return 'bg-md-primary-container text-md-on-primary-container'
}

function formatDateTime(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return d.toLocaleString('id-ID', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  })
}

export function TransactionHistoryModal({
  activeShift,
  onClose,
  onReprint,
  onMutated,
}: TransactionHistoryModalProps) {
  const token = useAuthStore((s) => s.token)
  const user = useAuthStore((s) => s.user)
  const needsOverride = user?.role === 'CASHIER'

  const [onlyActiveShift, setOnlyActiveShift] = useState(Boolean(activeShift))
  const [fromDate, setFromDate] = useState('')
  const [toDate, setToDate] = useState('')
  const [statusFilter, setStatusFilter] = useState<TransactionStatus | ''>('')
  const [search, setSearch] = useState('')

  const [rows, setRows] = useState<TransactionSummary[]>([])
  const [loadingList, setLoadingList] = useState(true)
  const [listError, setListError] = useState<string | null>(null)

  const [selectedId, setSelectedId] = useState<number | null>(null)
  const [detail, setDetail] = useState<TransactionDetail | null>(null)
  const [loadingDetail, setLoadingDetail] = useState(false)
  const [detailError, setDetailError] = useState<string | null>(null)

  const [actionMode, setActionMode] = useState<ActionMode>('NONE')
  const [reason, setReason] = useState('')
  const [returnQtys, setReturnQtys] = useState<Record<number, number>>({})
  const [submitting, setSubmitting] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)
  const [pendingOverride, setPendingOverride] = useState<
    | { kind: 'VOID'; reason: string }
    | {
        kind: 'RETURN'
        reason: string
        items: { product_id: number; qty: number }[]
      }
    | null
  >(null)

  const refreshList = useCallback(async () => {
    if (!token) return
    setLoadingList(true)
    setListError(null)
    try {
      const data = await listTransactions(token, {
        shift_id: onlyActiveShift && activeShift ? activeShift.id : undefined,
        from: onlyActiveShift ? undefined : fromDate || undefined,
        to: onlyActiveShift ? undefined : toDate || undefined,
        status: statusFilter,
        search,
      })
      setRows(data)
    } catch (err) {
      setListError(
        err instanceof Error ? err.message : 'Gagal memuat riwayat transaksi.',
      )
    } finally {
      setLoadingList(false)
    }
  }, [activeShift, fromDate, onlyActiveShift, search, statusFilter, token, toDate])

  useEffect(() => {
    if (!token) return
    let active = true
    void listTransactions(token, {
      shift_id: onlyActiveShift && activeShift ? activeShift.id : undefined,
      from: onlyActiveShift ? undefined : fromDate || undefined,
      to: onlyActiveShift ? undefined : toDate || undefined,
      status: statusFilter,
      search,
    })
      .then((data) => {
        if (active) {
          setRows(data)
          setListError(null)
        }
      })
      .catch((err: unknown) => {
        if (active) {
          setListError(
            err instanceof Error
              ? err.message
              : 'Gagal memuat riwayat transaksi.',
          )
        }
      })
      .finally(() => {
        if (active) setLoadingList(false)
      })
    return () => {
      active = false
    }
  }, [activeShift, fromDate, onlyActiveShift, search, statusFilter, token, toDate])

  const loadDetail = useCallback(
    async (id: number) => {
      if (!token) return
      setLoadingDetail(true)
      setDetailError(null)
      try {
        const data = await getTransactionDetail(token, id)
        setDetail(data)
      } catch (err) {
        setDetailError(
          err instanceof Error ? err.message : 'Gagal memuat detail struk.',
        )
      } finally {
        setLoadingDetail(false)
      }
    },
    [token],
  )

  useEffect(() => {
    function onWindowKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape' && !submitting && !pendingOverride) {
        e.preventDefault()
        onClose()
      }
    }
    window.addEventListener('keydown', onWindowKeyDown)
    return () => window.removeEventListener('keydown', onWindowKeyDown)
  }, [onClose, pendingOverride, submitting])

  function handleSelectRow(id: number) {
    setSelectedId(id)
    setActionMode('NONE')
    setReason('')
    setReturnQtys({})
    setActionError(null)
    void loadDetail(id)
  }

  async function executeVoid(
    trxId: number,
    voidReason: string,
    creds?: SupervisorOverrideCreds,
  ) {
    if (!token) return
    setSubmitting(true)
    setActionError(null)
    try {
      const res = await voidTransaction(token, trxId, {
        reason: voidReason,
        ...creds,
      })
      setActionMode('NONE')
      setReason('')
      setPendingOverride(null)
      await Promise.all([refreshList(), loadDetail(trxId)])
      onMutated?.(`Transaksi ${res.receipt_no} berhasil di-void.`)
    } finally {
      setSubmitting(false)
    }
  }

  async function executeReturn(
    trxId: number,
    retReason: string,
    items: { product_id: number; qty: number }[],
    creds?: SupervisorOverrideCreds,
  ) {
    if (!token) return
    setSubmitting(true)
    setActionError(null)
    try {
      const res = await returnTransaction(token, trxId, {
        items,
        reason: retReason,
        ...creds,
      })
      setActionMode('NONE')
      setReason('')
      setReturnQtys({})
      setPendingOverride(null)
      await Promise.all([refreshList(), loadDetail(trxId)])
      onMutated?.(
        `Retur ${res.receipt_no} selesai · Refund ${formatIDR(res.refund_amount)}.`,
      )
    } finally {
      setSubmitting(false)
    }
  }

  async function handleActionSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!detail || submitting) return
    const trimmedReason = reason.trim()
    if (!trimmedReason) {
      setActionError('Alasan wajib diisi.')
      return
    }

    if (actionMode === 'VOID') {
      if (needsOverride) {
        setPendingOverride({ kind: 'VOID', reason: trimmedReason })
        return
      }
      try {
        await executeVoid(detail.id, trimmedReason)
      } catch (err) {
        setActionError(
          err instanceof Error ? err.message : 'Gagal void transaksi.',
        )
      }
      return
    }

    if (actionMode === 'RETURN') {
      const items = Object.entries(returnQtys)
        .map(([pid, qty]) => ({ product_id: Number(pid), qty }))
        .filter((it) => it.qty > 0)
      if (items.length === 0) {
        setActionError('Pilih minimal 1 item dan jumlah retur.')
        return
      }
      if (needsOverride) {
        setPendingOverride({ kind: 'RETURN', reason: trimmedReason, items })
        return
      }
      try {
        await executeReturn(detail.id, trimmedReason, items)
      } catch (err) {
        setActionError(
          err instanceof Error ? err.message : 'Gagal memproses retur.',
        )
      }
    }
  }

  const canVoid =
    detail?.status === 'COMPLETED' && (detail.returns?.length ?? 0) === 0
  const canReturn =
    detail?.status === 'COMPLETED' &&
    detail.items.some((it) => it.qty - it.returned_qty > 0)

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-md-scrim/45 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="trx-history-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !submitting && !pendingOverride) {
          onClose()
        }
      }}
    >
      <div className="flex h-[88vh] w-full max-w-5xl flex-col overflow-hidden rounded-[28px] bg-md-surface-container-lowest shadow-xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-md-outline-variant/60 px-6 py-4">
          <div>
            <h2
              id="trx-history-title"
              className="text-lg font-medium text-md-on-surface"
            >
              Riwayat Transaksi
            </h2>
            <p className="text-xs text-md-on-surface-variant">
              Lihat detail struk, void transaksi, atau proses retur item
            </p>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            className="rounded-full px-3 py-1.5 text-xs font-medium text-md-on-surface-variant hover:bg-md-surface-container disabled:opacity-40"
          >
            Esc
          </button>
        </div>

        {/* Filter Bar */}
        <div className="flex flex-wrap items-center gap-2 border-b border-md-outline-variant/50 bg-md-surface-container-low px-6 py-3">
          <input
            type="text"
            aria-label="Cari nomor struk"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari no. struk (INV-...)"
            className="h-9 min-w-44 flex-1 rounded-full border border-md-outline-variant bg-md-surface-container-lowest px-3.5 font-mono text-xs text-md-on-surface placeholder:font-sans focus:border-md-primary focus:outline-none"
          />
          {activeShift && (
            <button
              type="button"
              aria-pressed={onlyActiveShift}
              onClick={() => setOnlyActiveShift((v) => !v)}
              className={`h-9 rounded-full px-3.5 text-xs font-medium transition-colors ${
                onlyActiveShift
                  ? 'bg-md-secondary-container text-md-on-secondary-container'
                  : 'border border-md-outline-variant bg-md-surface-container-lowest text-md-on-surface-variant'
              }`}
            >
              Shift #{activeShift.id}
            </button>
          )}
          {!onlyActiveShift && (
            <>
              <input
                type="date"
                aria-label="Dari tanggal"
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
                className="h-9 rounded-full border border-md-outline-variant bg-md-surface-container-lowest px-3 text-xs text-md-on-surface"
              />
              <input
                type="date"
                aria-label="Sampai tanggal"
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
                className="h-9 rounded-full border border-md-outline-variant bg-md-surface-container-lowest px-3 text-xs text-md-on-surface"
              />
            </>
          )}
          <select
            aria-label="Filter status transaksi"
            value={statusFilter}
            onChange={(e) =>
              setStatusFilter(e.target.value as TransactionStatus | '')
            }
            className="h-9 rounded-full border border-md-outline-variant bg-md-surface-container-lowest px-3 text-xs text-md-on-surface"
          >
            <option value="">Semua Status</option>
            <option value="COMPLETED">Completed</option>
            <option value="VOIDED">Voided</option>
            <option value="REFUNDED">Refunded</option>
          </select>
        </div>

        {/* Body */}
        <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-[360px_1fr]">
          {/* List */}
          <div className="min-h-0 overflow-y-auto border-b border-md-outline-variant/50 lg:border-r lg:border-b-0">
            {loadingList && rows.length === 0 ? (
              <p className="p-6 text-center text-xs text-md-on-surface-variant">
                Memuat transaksi...
              </p>
            ) : listError ? (
              <p className="m-4 rounded-2xl bg-md-error-container p-3 text-xs text-md-on-error-container">
                {listError}
              </p>
            ) : rows.length === 0 ? (
              <p className="p-6 text-center text-xs text-md-on-surface-variant">
                Tidak ada transaksi sesuai filter.
              </p>
            ) : (
              <ul className="divide-y divide-md-outline-variant/40">
                {rows.map((trx) => {
                  const selected = trx.id === selectedId
                  return (
                    <li key={trx.id}>
                      <button
                        type="button"
                        onClick={() => handleSelectRow(trx.id)}
                        className={`w-full px-5 py-3.5 text-left transition-colors ${
                          selected
                            ? 'bg-md-secondary-container/50'
                            : 'hover:bg-md-surface-container-low'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate font-mono text-xs font-semibold text-md-on-surface">
                            {trx.receipt_no}
                          </span>
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${statusBadgeClass(trx.status)}`}
                          >
                            {trx.status}
                          </span>
                        </div>
                        <div className="mt-1 flex items-center justify-between text-xs text-md-on-surface-variant">
                          <span>
                            {formatDateTime(trx.created_at)} ·{' '}
                            {trx.payment_method}
                          </span>
                          <span className="font-mono font-semibold text-md-on-surface tabular-nums">
                            {formatIDR(trx.total_amount)}
                          </span>
                        </div>
                      </button>
                    </li>
                  )
                })}
              </ul>
            )}
          </div>

          {/* Detail */}
          <div className="min-h-0 overflow-y-auto p-6">
            {loadingDetail ? (
              <p className="py-12 text-center text-xs text-md-on-surface-variant">
                Memuat detail struk...
              </p>
            ) : detailError ? (
              <p className="rounded-2xl bg-md-error-container p-4 text-xs text-md-on-error-container">
                {detailError}
              </p>
            ) : !detail ? (
              <p className="py-12 text-center text-sm text-md-on-surface-variant">
                Pilih transaksi di sebelah kiri untuk melihat detail struk.
              </p>
            ) : (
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
                      {formatDateTime(detail.created_at)} · Kasir:{' '}
                      {detail.cashier_name} · Shift #{detail.shift_id}
                    </p>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        onReprint(buildReceiptFromTransaction(detail, true))
                      }
                      className="h-9 rounded-full border border-md-outline-variant px-4 text-xs font-medium text-md-on-surface hover:bg-md-surface-container"
                    >
                      Reprint Struk
                    </button>
                    {detail.status === 'COMPLETED' && (
                      <>
                        <button
                          type="button"
                          disabled={!canReturn || submitting}
                          onClick={() => {
                            setActionMode(
                              actionMode === 'RETURN' ? 'NONE' : 'RETURN',
                            )
                            setActionError(null)
                          }}
                          className="h-9 rounded-full border border-md-outline-variant px-4 text-xs font-medium text-md-on-surface hover:bg-md-surface-container disabled:opacity-40"
                        >
                          Retur Item
                        </button>
                        <button
                          type="button"
                          disabled={!canVoid || submitting}
                          onClick={() => {
                            setActionMode(
                              actionMode === 'VOID' ? 'NONE' : 'VOID',
                            )
                            setActionError(null)
                          }}
                          className="h-9 rounded-full bg-md-error px-4 text-xs font-medium text-md-on-error hover:bg-md-error/92 disabled:opacity-40"
                        >
                          Void Transaksi
                        </button>
                      </>
                    )}
                  </div>
                </div>

                {/* Void / Return Form */}
                {actionMode !== 'NONE' && (
                  <form
                    onSubmit={(e) => void handleActionSubmit(e)}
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
                                  const raw = Number.parseInt(
                                    e.target.value,
                                    10,
                                  )
                                  const next = Number.isNaN(raw)
                                    ? 0
                                    : Math.max(0, Math.min(raw, maxRet))
                                  setReturnQtys((prev) => ({
                                    ...prev,
                                    [it.product_id]: next,
                                  }))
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
                      onChange={(e) => setReason(e.target.value)}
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
                        onClick={() => {
                          setActionMode('NONE')
                          setActionError(null)
                        }}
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

                {/* Items Table */}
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
                            {it.returned_qty > 0
                              ? ` · Diretur ${it.returned_qty}`
                              : ''}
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

                {/* Totals */}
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
                      {formatIDR(detail.paid_amount)} /{' '}
                      {formatIDR(detail.change_amount)}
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

                {/* Void / Return Audit Info */}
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
                            <p className="font-medium text-md-on-surface">
                              {r.reason}
                            </p>
                            <p className="text-[11px] text-md-on-surface-variant">
                              {formatDateTime(r.created_at)} · Otorisasi:{' '}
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
            )}
          </div>
        </div>
      </div>

      {pendingOverride && detail && (
        <SupervisorOverrideModal
          title={
            pendingOverride.kind === 'VOID'
              ? 'Otorisasi Void Transaksi'
              : 'Otorisasi Retur Item'
          }
          description={`Masukkan username & PIN Supervisor/Admin untuk menyetujui ${pendingOverride.kind === 'VOID' ? 'void' : 'retur'} pada struk ${detail.receipt_no}.`}
          onCancel={() => setPendingOverride(null)}
          onConfirm={async (creds) => {
            if (pendingOverride.kind === 'VOID') {
              await executeVoid(detail.id, pendingOverride.reason, creds)
            } else {
              await executeReturn(
                detail.id,
                pendingOverride.reason,
                pendingOverride.items,
                creds,
              )
            }
          }}
        />
      )}
    </div>
  )
}
