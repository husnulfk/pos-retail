import { useCallback, useEffect, useState } from 'react'

import type { PrintableReceipt } from '../lib/receipt'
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
import { formatTrxDateTime, statusBadgeClass } from '../lib/transactionFormat'
import { formatIDR, useAuthStore } from '../stores'
import { SupervisorOverrideModal } from './SupervisorOverrideModal'
import {
  TransactionDetailPane,
  type TrxActionMode,
} from './TransactionDetailPane'

interface TransactionHistoryModalProps {
  activeShift: CashierShift | null
  onClose: () => void
  onReprint: (receipt: PrintableReceipt) => void
  onMutated?: (message: string) => void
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

  const [actionMode, setActionMode] = useState<TrxActionMode>('NONE')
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
        setDetail(await getTransactionDetail(token, id))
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

        <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-[360px_1fr]">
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
                {rows.map((trx) => (
                  <li key={trx.id}>
                    <button
                      type="button"
                      onClick={() => handleSelectRow(trx.id)}
                      className={`w-full px-5 py-3.5 text-left transition-colors ${
                        trx.id === selectedId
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
                          {formatTrxDateTime(trx.created_at)} ·{' '}
                          {trx.payment_method}
                        </span>
                        <span className="font-mono font-semibold text-md-on-surface tabular-nums">
                          {formatIDR(trx.total_amount)}
                        </span>
                      </div>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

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
              <TransactionDetailPane
                detail={detail}
                needsOverride={needsOverride}
                actionMode={actionMode}
                reason={reason}
                returnQtys={returnQtys}
                submitting={submitting}
                actionError={actionError}
                onReprint={onReprint}
                onChangeActionMode={(mode) => {
                  setActionMode(mode)
                  setActionError(null)
                }}
                onChangeReason={setReason}
                onChangeReturnQty={(pid, qty) =>
                  setReturnQtys((prev) => ({ ...prev, [pid]: qty }))
                }
                onSubmitAction={(e) => void handleActionSubmit(e)}
              />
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
