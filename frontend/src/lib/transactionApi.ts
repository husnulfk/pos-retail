export type TransactionStatus = 'COMPLETED' | 'VOIDED' | 'REFUNDED'

export interface SupervisorOverrideCreds {
  supervisor_username: string
  supervisor_pin: string
}

export interface TransactionSummary {
  id: number
  receipt_no: string
  shift_id: number
  cashier_id: number
  cashier_name: string
  subtotal_amount: number
  discount_amount: number
  tax_amount: number
  rounding_amount: number
  total_amount: number
  paid_amount: number
  change_amount: number
  payment_method: string
  status: TransactionStatus
  returned_amount: number
  voided_by: number | null
  voided_at: string | null
  void_reason: string | null
  notes: string | null
  created_at: string
}

export interface TransactionItem {
  id: number
  product_id: number
  product_name: string
  qty: number
  returned_qty: number
  unit_price: number
  discount_amount: number
  tax_amount: number
  subtotal: number
}

export interface TransactionReturnRecord {
  id: number
  approved_by: number
  approved_by_name: string
  processed_by: number
  refund_amount: number
  reason: string
  created_at: string
}

export interface TransactionDetail extends TransactionSummary {
  items: TransactionItem[]
  returns: TransactionReturnRecord[]
}

export interface TransactionFilter {
  from?: string
  to?: string
  shift_id?: number
  status?: TransactionStatus | ''
  search?: string
  limit?: number
}

export interface VoidTransactionResult {
  id: number
  receipt_no: string
  status: 'VOIDED'
  approved_by: number
  reason: string
}

export interface ReturnTransactionResult {
  return_id: number
  transaction_id: number
  receipt_no: string
  refund_amount: number
  status: TransactionStatus
  approved_by: number
  reason: string
}

interface ApiErrorResponse {
  error?: {
    code?: string
    message?: string
  }
}

async function parseError(res: Response, fallback: string): Promise<string> {
  try {
    const body = (await res.json()) as ApiErrorResponse
    if (body.error?.message) return body.error.message
  } catch {
    // Keep HTTP status fallback message.
  }
  return fallback
}

export async function listTransactions(
  token: string,
  filter: TransactionFilter = {},
  baseUrl = '/api/v1',
): Promise<TransactionSummary[]> {
  const params = new URLSearchParams()
  if (filter.from) params.set('from', filter.from)
  if (filter.to) params.set('to', filter.to)
  if (filter.shift_id && filter.shift_id > 0) {
    params.set('shift_id', String(filter.shift_id))
  }
  if (filter.status) params.set('status', filter.status)
  if (filter.search?.trim()) params.set('search', filter.search.trim())
  if (filter.limit && filter.limit > 0) {
    params.set('limit', String(filter.limit))
  }

  const qs = params.toString()
  const res = await fetch(`${baseUrl}/transactions${qs ? `?${qs}` : ''}`, {
    headers: { Authorization: `Bearer ${token}` },
  })
  if (!res.ok) {
    throw new Error(
      await parseError(res, `Gagal memuat transaksi (HTTP ${res.status})`),
    )
  }
  const body = (await res.json()) as { data: TransactionSummary[] }
  return body.data ?? []
}

export async function getTransactionDetail(
  token: string,
  id: number,
  baseUrl = '/api/v1',
): Promise<TransactionDetail> {
  const res = await fetch(`${baseUrl}/transactions/${id}`, {
    headers: { Authorization: `Bearer ${token}` },
  })
  if (!res.ok) {
    throw new Error(
      await parseError(res, `Gagal memuat detail struk (HTTP ${res.status})`),
    )
  }
  const body = (await res.json()) as { data: TransactionDetail }
  return body.data
}

export async function voidTransaction(
  token: string,
  id: number,
  payload: { reason: string } & Partial<SupervisorOverrideCreds>,
  baseUrl = '/api/v1',
): Promise<VoidTransactionResult> {
  const res = await fetch(`${baseUrl}/transactions/${id}/void`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      reason: payload.reason.trim(),
      supervisor_username: payload.supervisor_username?.trim() ?? '',
      supervisor_pin: payload.supervisor_pin?.trim() ?? '',
    }),
  })
  if (!res.ok) {
    throw new Error(
      await parseError(res, `Gagal void transaksi (HTTP ${res.status})`),
    )
  }
  const body = (await res.json()) as { data: VoidTransactionResult }
  return body.data
}

export async function returnTransaction(
  token: string,
  id: number,
  payload: {
    items: { product_id: number; qty: number }[]
    reason: string
  } & Partial<SupervisorOverrideCreds>,
  baseUrl = '/api/v1',
): Promise<ReturnTransactionResult> {
  const res = await fetch(`${baseUrl}/transactions/${id}/return`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      items: payload.items,
      reason: payload.reason.trim(),
      supervisor_username: payload.supervisor_username?.trim() ?? '',
      supervisor_pin: payload.supervisor_pin?.trim() ?? '',
    }),
  })
  if (!res.ok) {
    throw new Error(
      await parseError(res, `Gagal retur item (HTTP ${res.status})`),
    )
  }
  const body = (await res.json()) as { data: ReturnTransactionResult }
  return body.data
}
