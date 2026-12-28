import type { CashierShift } from '../lib/shiftApi'
import type { AuthUser } from '../stores'

interface PosHeaderProps {
  user: AuthUser | null
  cachedCount: number
  activeShift: CashierShift | null
  hasLastReceipt: boolean
  syncing: boolean
  onOpenShift: () => void
  onOpenCashMovement: () => void
  onCloseShift: (shift: CashierShift) => void
  onPrintLastReceipt: () => void
  onOpenHistory: () => void
  onOpenReports: () => void
  onOpenPromos: () => void
  onSyncCatalog: () => void
  onLogout: () => void
}

export function PosHeader({
  user,
  cachedCount,
  activeShift,
  hasLastReceipt,
  syncing,
  onOpenShift,
  onOpenCashMovement,
  onCloseShift,
  onPrintLastReceipt,
  onOpenHistory,
  onOpenReports,
  onOpenPromos,
  onSyncCatalog,
  onLogout,
}: PosHeaderProps) {
  const pillBtn =
    'h-10 rounded-full border border-md-outline-variant bg-md-surface-container-lowest px-4 text-xs font-medium text-md-on-surface transition-colors hover:bg-md-surface-container'

  return (
    <header className="sticky top-0 z-20 flex flex-wrap items-center justify-between gap-3 border-b border-md-outline-variant/60 bg-md-surface px-4 py-2.5 sm:px-6">
      <div className="flex items-center gap-3">
        <div
          aria-hidden="true"
          className="flex h-10 w-10 items-center justify-center rounded-xl bg-md-primary-container text-md-on-primary-container"
        >
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="h-5 w-5"
          >
            <rect x="3" y="4" width="18" height="12" rx="2" />
            <path d="M7 20h10" />
            <path d="M9 16v4" />
            <path d="M15 16v4" />
          </svg>
        </div>
        <div>
          <h1 className="text-base leading-tight font-medium tracking-tight text-md-on-surface">
            POS Retail
          </h1>
          <p className="text-xs text-md-on-surface-variant">
            <span className="font-medium text-md-on-surface">
              {user?.full_name}
            </span>{' '}
            ({user?.role}) ·{' '}
            <span className="font-mono tabular-nums">{cachedCount}</span> produk
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {activeShift ? (
          <>
            <span className="inline-flex h-10 items-center rounded-full bg-md-secondary-container px-3.5 font-mono text-xs font-semibold text-md-on-secondary-container">
              Shift #{activeShift.id}
            </span>
            <button type="button" onClick={onOpenCashMovement} className={pillBtn}>
              Kas Laci
            </button>
            <button
              type="button"
              onClick={() => onCloseShift(activeShift)}
              className={pillBtn}
            >
              Selesai Shift
            </button>
          </>
        ) : (
          <button
            type="button"
            onClick={onOpenShift}
            className="h-10 rounded-full bg-md-primary px-4 text-xs font-medium text-md-on-primary transition-colors hover:bg-md-primary/92"
          >
            Buka Shift
          </button>
        )}
        {hasLastReceipt && (
          <button type="button" onClick={onPrintLastReceipt} className={pillBtn}>
            Cetak Struk Terakhir
          </button>
        )}
        <button type="button" onClick={onOpenHistory} className={pillBtn}>
          Riwayat
        </button>
        {(user?.role === 'ADMIN' || user?.role === 'SUPERVISOR') && (
          <button type="button" onClick={onOpenReports} className={pillBtn}>
            Laporan
          </button>
        )}
        {user?.role === 'ADMIN' && (
          <button type="button" onClick={onOpenPromos} className={pillBtn}>
            Promo & Bundle
          </button>
        )}
        <button
          type="button"
          disabled={syncing}
          onClick={onSyncCatalog}
          className={`${pillBtn} disabled:opacity-50`}
        >
          {syncing ? 'Sinkronisasi...' : 'Sync Katalog'}
        </button>
        <button
          type="button"
          onClick={onLogout}
          className="h-10 rounded-full px-4 text-xs font-medium text-md-error transition-colors hover:bg-md-error-container/60"
        >
          Keluar
        </button>
      </div>
    </header>
  )
}
