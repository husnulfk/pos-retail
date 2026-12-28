export interface CashierShift {
  id: number
  cashier_id: number
  opened_at: string
  opening_cash: number
  status: 'OPEN' | 'CLOSED'
  notes: string | null
}

export type CashMovementType = 'CASH_IN' | 'CASH_OUT'

export interface ShiftCashMovement {
  id: number
  shift_id: number
  user_id: number
  movement_type: CashMovementType
  amount: number
  reason: string
  created_at: string
}

export interface ShiftCashMovementsSummary {
  shift_id: number
  total_cash_in: number
  total_cash_out: number
  net_cash: number
  movements: ShiftCashMovement[]
}

export interface CloseShiftResult {
  id: number
  cashier_id: number
  opened_at: string
  closed_at: string
  opening_cash: number
  cash_sales: number
  qris_sales: number
  total_cash_in: number
  total_cash_out: number
  transaction_count: number
  expected_cash: number
  closing_cash: number
  cash_variance: number
  status: 'CLOSED'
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

export async function getCurrentShift(
  token: string,
  baseUrl = '/api/v1',
): Promise<CashierShift | null> {
  const res = await fetch(`${baseUrl}/shifts/current`, {
    headers: { Authorization: `Bearer ${token}` },
  })
  if (!res.ok) {
    throw new Error(await parseError(res, `Gagal cek shift (HTTP ${res.status})`))
  }
  const body = (await res.json()) as { data: CashierShift | null }
  return body.data
}

export async function openShift(
  token: string,
  openingCash: number,
  notes = '',
  baseUrl = '/api/v1',
): Promise<CashierShift> {
  const res = await fetch(`${baseUrl}/shifts/open`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      opening_cash: openingCash,
      notes: notes.trim(),
    }),
  })
  if (!res.ok) {
    throw new Error(await parseError(res, `Gagal buka shift (HTTP ${res.status})`))
  }
  const body = (await res.json()) as { data: CashierShift }
  return body.data
}

export async function closeShift(
  token: string,
  closingCash: number,
  notes = '',
  baseUrl = '/api/v1',
): Promise<CloseShiftResult> {
  const res = await fetch(`${baseUrl}/shifts/close`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      closing_cash: closingCash,
      notes: notes.trim(),
    }),
  })
  if (!res.ok) {
    throw new Error(await parseError(res, `Gagal tutup shift (HTTP ${res.status})`))
  }
  const body = (await res.json()) as { data: CloseShiftResult }
  return body.data
}

export async function getCurrentShiftCashMovements(
  token: string,
  baseUrl = '/api/v1',
): Promise<ShiftCashMovementsSummary> {
  const res = await fetch(`${baseUrl}/shifts/current/cash-movements`, {
    headers: { Authorization: `Bearer ${token}` },
  })
  if (!res.ok) {
    throw new Error(
      await parseError(res, `Gagal memuat kas laci (HTTP ${res.status})`),
    )
  }
  const body = (await res.json()) as { data: ShiftCashMovementsSummary }
  return body.data
}

export async function recordShiftCashMovement(
  token: string,
  payload: {
    movement_type: CashMovementType
    amount: number
    reason: string
  },
  baseUrl = '/api/v1',
): Promise<ShiftCashMovement> {
  const res = await fetch(`${baseUrl}/shifts/current/cash-movements`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      movement_type: payload.movement_type,
      amount: payload.amount,
      reason: payload.reason.trim(),
    }),
  })
  if (!res.ok) {
    throw new Error(
      await parseError(res, `Gagal mencatat kas laci (HTTP ${res.status})`),
    )
  }
  const body = (await res.json()) as { data: ShiftCashMovement }
  return body.data
}
