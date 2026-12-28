import type { TransactionStatus } from './transactionApi'

export function statusBadgeClass(status: TransactionStatus): string {
  if (status === 'VOIDED') {
    return 'bg-md-error-container text-md-on-error-container'
  }
  if (status === 'REFUNDED') {
    return 'bg-md-secondary-container text-md-on-secondary-container'
  }
  return 'bg-md-primary-container text-md-on-primary-container'
}

export function formatTrxDateTime(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return d.toLocaleString('id-ID', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  })
}
