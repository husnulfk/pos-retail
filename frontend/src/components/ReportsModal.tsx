import { useEffect, useState } from 'react'

import {
  getDailySalesReport,
  getPeakCashierReport,
  getProductMarginReport,
  type DailySalesReport,
  type PeakCashierReport,
  type ProductMarginReport,
} from '../lib/reportApi'
import { formatIDR, useAuthStore } from '../stores'

type ReportTab = 'daily' | 'margin' | 'peak'

interface ReportsModalProps {
  onClose: () => void
}

function formatDateInput(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

function daysAgo(days: number): string {
  const d = new Date()
  d.setDate(d.getDate() - days)
  return formatDateInput(d)
}

function KpiCard({
  label,
  value,
  sub,
}: {
  label: string
  value: string
  sub?: string
}) {
  return (
    <div className="rounded-2xl border border-md-outline-variant/60 bg-md-surface-container-low p-4">
      <p className="text-xs font-medium text-md-on-surface-variant">{label}</p>
      <p className="mt-1 font-mono text-xl font-bold text-md-on-surface tabular-nums">
        {value}
      </p>
      {sub && (
        <p className="mt-0.5 text-[11px] text-md-on-surface-variant">{sub}</p>
      )}
    </div>
  )
}

export function ReportsModal({ onClose }: ReportsModalProps) {
  const token = useAuthStore((s) => s.token)
  const [tab, setTab] = useState<ReportTab>('daily')
  const [fromDate, setFromDate] = useState(() => daysAgo(6))
  const [toDate, setToDate] = useState(() => daysAgo(0))
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const [daily, setDaily] = useState<DailySalesReport | null>(null)
  const [margin, setMargin] = useState<ProductMarginReport | null>(null)
  const [peak, setPeak] = useState<PeakCashierReport | null>(null)

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.preventDefault()
        onClose()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  useEffect(() => {
    if (!token) return
    let active = true
    ;(async () => {
      try {
        const [d, m, p] = await Promise.all([
          getDailySalesReport(token, fromDate, toDate),
          getProductMarginReport(token, fromDate, toDate),
          getPeakCashierReport(token, fromDate, toDate),
        ])
        if (!active) return
        setDaily(d)
        setMargin(m)
        setPeak(p)
        setError(null)
      } catch (err) {
        if (active) {
          setError(
            err instanceof Error ? err.message : 'Gagal memuat laporan.',
          )
        }
      } finally {
        if (active) setLoading(false)
      }
    })()
    return () => {
      active = false
    }
  }, [fromDate, toDate, token])

  function applyRange(nextFrom: string, nextTo: string) {
    setLoading(true)
    setError(null)
    setFromDate(nextFrom)
    setToDate(nextTo)
  }

  const maxHourlyTrx = Math.max(
    1,
    ...(peak?.hourly_traffic.map((h) => h.transaction_count) ?? [0]),
  )
  const hourlyByHour = new Map(
    (peak?.hourly_traffic ?? []).map((h) => [h.hour, h]),
  )
  const totalPaySales = Math.max(
    1,
    daily?.by_payment_method.reduce((s, r) => s + r.net_sales, 0) ?? 0,
  )

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-md-scrim/45 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="reports-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className="flex max-h-[90vh] w-full max-w-5xl flex-col overflow-hidden rounded-[28px] bg-md-surface-container-lowest shadow-xl">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-md-outline-variant/60 px-6 py-4">
          <h2
            id="reports-modal-title"
            className="text-lg font-medium text-md-on-surface"
          >
            Laporan & Analitik
          </h2>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => applyRange(daysAgo(0), daysAgo(0))}
              className="h-8 rounded-full border border-md-outline-variant px-3 text-xs font-medium text-md-on-surface hover:bg-md-surface-container"
            >
              Hari Ini
            </button>
            <button
              type="button"
              onClick={() => applyRange(daysAgo(6), daysAgo(0))}
              className="h-8 rounded-full border border-md-outline-variant px-3 text-xs font-medium text-md-on-surface hover:bg-md-surface-container"
            >
              7 Hari
            </button>
            <button
              type="button"
              onClick={() => applyRange(daysAgo(29), daysAgo(0))}
              className="h-8 rounded-full border border-md-outline-variant px-3 text-xs font-medium text-md-on-surface hover:bg-md-surface-container"
            >
              30 Hari
            </button>
            <input
              type="date"
              aria-label="Tanggal mulai"
              value={fromDate}
              onChange={(e) => applyRange(e.target.value, toDate)}
              className="h-8 rounded-lg border border-md-outline-variant bg-transparent px-2 font-mono text-xs"
            />
            <span className="text-xs text-md-on-surface-variant">s/d</span>
            <input
              type="date"
              aria-label="Tanggal akhir"
              value={toDate}
              onChange={(e) => applyRange(fromDate, e.target.value)}
              className="h-8 rounded-lg border border-md-outline-variant bg-transparent px-2 font-mono text-xs"
            />
            <button
              type="button"
              onClick={onClose}
              className="ml-1 rounded-full px-3 py-1.5 text-xs font-medium text-md-on-surface-variant hover:bg-md-surface-container"
            >
              Esc
            </button>
          </div>
        </div>

        {/* Tabs */}
        <div
          role="tablist"
          className="flex gap-2 border-b border-md-outline-variant/60 bg-md-surface px-6 py-2.5"
        >
          {(
            [
              ['daily', 'Penjualan Harian'],
              ['margin', 'Margin & Produk'],
              ['peak', 'Jam Sibuk & Kasir'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={tab === key}
              onClick={() => setTab(key)}
              className={`h-9 rounded-full px-4 text-xs font-medium transition-colors ${
                tab === key
                  ? 'bg-md-primary text-md-on-primary'
                  : 'bg-md-surface-container text-md-on-surface hover:bg-md-secondary-container/70'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {/* Content */}
        <div className="flex-1 space-y-5 overflow-y-auto p-6">
          {error && (
            <p
              role="alert"
              className="rounded-2xl bg-md-error-container px-4 py-3 text-sm font-medium text-md-on-error-container"
            >
              {error}
            </p>
          )}

          {loading ? (
            <p className="py-12 text-center text-sm text-md-on-surface-variant">
              Memuat data laporan...
            </p>
          ) : tab === 'daily' && daily ? (
            <div className="space-y-5">
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <KpiCard
                  label="Omzet Bersih"
                  value={formatIDR(daily.net_sales)}
                  sub={`PPN ${formatIDR(daily.total_tax)}`}
                />
                <KpiCard
                  label="Jumlah Transaksi"
                  value={daily.transaction_count.toLocaleString('id-ID')}
                  sub="Transaksi selesai"
                />
                <KpiCard
                  label="Rata-rata Belanja"
                  value={formatIDR(daily.average_basket)}
                  sub="Per struk"
                />
                <KpiCard
                  label="Total Diskon"
                  value={formatIDR(daily.total_discount)}
                  sub={`Bruto ${formatIDR(daily.gross_sales)}`}
                />
              </div>

              <section className="space-y-2.5">
                <h3 className="text-sm font-semibold text-md-on-surface">
                  Rincian per Metode Bayar
                </h3>
                {daily.by_payment_method.length === 0 ? (
                  <p className="text-xs text-md-on-surface-variant">
                    Belum ada transaksi pada periode ini.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {daily.by_payment_method.map((pm) => {
                      const pct = Math.round(
                        (pm.net_sales / totalPaySales) * 100,
                      )
                      return (
                        <div key={pm.payment_method} className="space-y-1">
                          <div className="flex justify-between text-xs">
                            <span className="font-medium text-md-on-surface">
                              {pm.payment_method} ({pm.transaction_count} trx)
                            </span>
                            <span className="font-mono font-semibold text-md-on-surface tabular-nums">
                              {formatIDR(pm.net_sales)} ({pct}%)
                            </span>
                          </div>
                          <div className="h-2.5 overflow-hidden rounded-full bg-md-surface-container">
                            <div
                              className="h-full rounded-full bg-md-primary"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </div>
                      )
                    })}
                  </div>
                )}
              </section>

              <section className="space-y-2.5">
                <h3 className="text-sm font-semibold text-md-on-surface">
                  Ringkasan per Tanggal
                </h3>
                <div className="overflow-x-auto rounded-2xl border border-md-outline-variant/60">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-md-surface-container text-md-on-surface-variant">
                      <tr>
                        <th className="px-4 py-2.5 font-medium">Tanggal</th>
                        <th className="px-4 py-2.5 text-right font-medium">
                          Transaksi
                        </th>
                        <th className="px-4 py-2.5 text-right font-medium">
                          Bruto
                        </th>
                        <th className="px-4 py-2.5 text-right font-medium">
                          Diskon
                        </th>
                        <th className="px-4 py-2.5 text-right font-medium">
                          Omzet Bersih
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-md-outline-variant/40">
                      {daily.daily_series.length === 0 ? (
                        <tr>
                          <td
                            colSpan={5}
                            className="px-4 py-6 text-center text-md-on-surface-variant"
                          >
                            Tidak ada data penjualan.
                          </td>
                        </tr>
                      ) : (
                        daily.daily_series.map((row) => (
                          <tr key={row.sales_date}>
                            <td className="px-4 py-2.5 font-mono">
                              {row.sales_date}
                            </td>
                            <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                              {row.transaction_count}
                            </td>
                            <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                              {formatIDR(row.gross_sales)}
                            </td>
                            <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                              {formatIDR(row.total_discount)}
                            </td>
                            <td className="px-4 py-2.5 text-right font-mono font-semibold tabular-nums">
                              {formatIDR(row.net_sales)}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </section>
            </div>
          ) : tab === 'margin' && margin ? (
            <div className="space-y-5">
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <KpiCard
                  label="Omzet Produk"
                  value={formatIDR(margin.total_revenue)}
                  sub={`${margin.total_units_sold} unit terjual`}
                />
                <KpiCard
                  label="Total HPP (COGS)"
                  value={formatIDR(margin.total_cogs)}
                />
                <KpiCard
                  label="Laba Kotor"
                  value={formatIDR(margin.gross_profit)}
                />
                <KpiCard
                  label="Margin Kotor"
                  value={`${margin.gross_margin_pct.toFixed(1)}%`}
                />
              </div>

              <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
                <section className="space-y-2.5">
                  <h3 className="text-sm font-semibold text-md-on-surface">
                    Produk Terlaris
                  </h3>
                  <div className="overflow-x-auto rounded-2xl border border-md-outline-variant/60">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-md-surface-container text-md-on-surface-variant">
                        <tr>
                          <th className="px-3 py-2.5 font-medium">Produk</th>
                          <th className="px-3 py-2.5 text-right font-medium">
                            Qty
                          </th>
                          <th className="px-3 py-2.5 text-right font-medium">
                            Omzet
                          </th>
                          <th className="px-3 py-2.5 text-right font-medium">
                            Margin
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-md-outline-variant/40">
                        {margin.top_products.length === 0 ? (
                          <tr>
                            <td
                              colSpan={4}
                              className="px-3 py-6 text-center text-md-on-surface-variant"
                            >
                              Belum ada penjualan produk.
                            </td>
                          </tr>
                        ) : (
                          margin.top_products.map((row) => (
                            <tr key={row.product_id}>
                              <td className="px-3 py-2">
                                <p className="font-medium text-md-on-surface">
                                  {row.name}
                                </p>
                                <p className="font-mono text-[11px] text-md-on-surface-variant">
                                  {row.sku}
                                </p>
                              </td>
                              <td className="px-3 py-2 text-right font-mono tabular-nums">
                                {row.qty_sold}
                              </td>
                              <td className="px-3 py-2 text-right font-mono tabular-nums">
                                {formatIDR(row.revenue)}
                              </td>
                              <td className="px-3 py-2 text-right font-mono font-semibold text-md-primary tabular-nums">
                                {row.margin_pct.toFixed(1)}%
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </section>

                <section className="space-y-2.5">
                  <h3 className="text-sm font-semibold text-md-on-surface">
                    Stok Lambat Laku Menumpuk
                  </h3>
                  <div className="overflow-x-auto rounded-2xl border border-md-outline-variant/60">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-md-surface-container text-md-on-surface-variant">
                        <tr>
                          <th className="px-3 py-2.5 font-medium">Produk</th>
                          <th className="px-3 py-2.5 text-right font-medium">
                            Terjual
                          </th>
                          <th className="px-3 py-2.5 text-right font-medium">
                            Stok
                          </th>
                          <th className="px-3 py-2.5 text-right font-medium">
                            Nilai Stok
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-md-outline-variant/40">
                        {margin.slow_moving_products.length === 0 ? (
                          <tr>
                            <td
                              colSpan={4}
                              className="px-3 py-6 text-center text-md-on-surface-variant"
                            >
                              Tidak ada stok menumpuk.
                            </td>
                          </tr>
                        ) : (
                          margin.slow_moving_products.map((row) => (
                            <tr key={row.product_id}>
                              <td className="px-3 py-2">
                                <p className="font-medium text-md-on-surface">
                                  {row.name}
                                </p>
                                <p className="font-mono text-[11px] text-md-on-surface-variant">
                                  {row.sku}
                                </p>
                              </td>
                              <td className="px-3 py-2 text-right font-mono tabular-nums">
                                {row.qty_sold}
                              </td>
                              <td className="px-3 py-2 text-right font-mono tabular-nums">
                                {row.stock_qty}
                              </td>
                              <td className="px-3 py-2 text-right font-mono font-semibold text-md-error tabular-nums">
                                {formatIDR(row.stock_value)}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </section>
              </div>
            </div>
          ) : tab === 'peak' && peak ? (
            <div className="space-y-5">
              <div className="rounded-2xl bg-md-primary-container px-5 py-4 text-md-on-primary-container">
                <p className="text-xs font-medium uppercase tracking-wider opacity-80">
                  Jam Tersibuk
                </p>
                <p className="mt-1 font-mono text-2xl font-bold">
                  {peak.peak_hour !== null
                    ? `${String(peak.peak_hour).padStart(2, '0')}:00 – ${String(peak.peak_hour).padStart(2, '0')}:59`
                    : 'Belum ada transaksi'}
                </p>
              </div>

              <section className="space-y-2.5">
                <h3 className="text-sm font-semibold text-md-on-surface">
                  Distribusi Transaksi per Jam (00–23)
                </h3>
                <div className="flex h-40 items-end gap-1 rounded-2xl border border-md-outline-variant/60 bg-md-surface-container-low p-3">
                  {Array.from({ length: 24 }, (_, hour) => {
                    const row = hourlyByHour.get(hour)
                    const count = row?.transaction_count ?? 0
                    const heightPct =
                      count > 0 ? Math.max(8, (count / maxHourlyTrx) * 100) : 0
                    const isPeak = peak.peak_hour === hour && count > 0
                    return (
                      <div
                        key={hour}
                        className="flex h-full flex-1 flex-col items-center justify-end gap-1"
                        title={`${String(hour).padStart(2, '0')}:00 — ${count} trx (${formatIDR(row?.net_sales ?? 0)})`}
                      >
                        <div
                          className={`w-full rounded-t-md transition-all ${
                            isPeak
                              ? 'bg-md-primary'
                              : count > 0
                                ? 'bg-md-primary/45'
                                : 'bg-md-outline-variant/40'
                          }`}
                          style={{ height: count > 0 ? `${heightPct}%` : '4px' }}
                        />
                        <span className="font-mono text-[9px] text-md-on-surface-variant">
                          {String(hour).padStart(2, '0')}
                        </span>
                      </div>
                    )
                  })}
                </div>
              </section>

              <section className="space-y-2.5">
                <h3 className="text-sm font-semibold text-md-on-surface">
                  Performa Kasir
                </h3>
                <div className="overflow-x-auto rounded-2xl border border-md-outline-variant/60">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-md-surface-container text-md-on-surface-variant">
                      <tr>
                        <th className="px-4 py-2.5 font-medium">Kasir</th>
                        <th className="px-4 py-2.5 text-right font-medium">
                          Total Transaksi
                        </th>
                        <th className="px-4 py-2.5 text-right font-medium">
                          Rata-rata Struk
                        </th>
                        <th className="px-4 py-2.5 text-right font-medium">
                          Total Omzet
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-md-outline-variant/40">
                      {peak.cashiers.length === 0 ? (
                        <tr>
                          <td
                            colSpan={4}
                            className="px-4 py-6 text-center text-md-on-surface-variant"
                          >
                            Belum ada transaksi kasir.
                          </td>
                        </tr>
                      ) : (
                        peak.cashiers.map((c) => (
                          <tr key={c.cashier_id}>
                            <td className="px-4 py-2.5">
                              <p className="font-medium text-md-on-surface">
                                {c.full_name}
                              </p>
                              <p className="font-mono text-[11px] text-md-on-surface-variant">
                                @{c.username}
                              </p>
                            </td>
                            <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                              {c.transaction_count}
                            </td>
                            <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                              {formatIDR(c.average_basket)}
                            </td>
                            <td className="px-4 py-2.5 text-right font-mono font-semibold tabular-nums">
                              {formatIDR(c.net_sales)}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </section>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  )
}
