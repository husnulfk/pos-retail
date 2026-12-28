import { useEffect, useState } from 'react'

import {
  getDailySalesReport,
  getPeakCashierReport,
  getProductMarginReport,
  type DailySalesReport,
  type PeakCashierReport,
  type ProductMarginReport,
} from '../lib/reportApi'
import { useAuthStore } from '../stores'
import { DailySalesTab, PeakCashierTab, ProductMarginTab } from './ReportTabs'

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
    void Promise.all([
      getDailySalesReport(token, fromDate, toDate),
      getProductMarginReport(token, fromDate, toDate),
      getPeakCashierReport(token, fromDate, toDate),
    ])
      .then(([d, m, p]) => {
        if (!active) return
        setDaily(d)
        setMargin(m)
        setPeak(p)
        setError(null)
      })
      .catch((err: unknown) => {
        if (active) {
          setError(err instanceof Error ? err.message : 'Gagal memuat laporan.')
        }
      })
      .finally(() => {
        if (active) setLoading(false)
      })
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
            <DailySalesTab daily={daily} />
          ) : tab === 'margin' && margin ? (
            <ProductMarginTab margin={margin} />
          ) : tab === 'peak' && peak ? (
            <PeakCashierTab peak={peak} />
          ) : null}
        </div>
      </div>
    </div>
  )
}
