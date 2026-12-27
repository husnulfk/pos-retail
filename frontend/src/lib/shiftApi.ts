export interface CashierShift {
  id: number
  cashier_id: number
  opened_at: string
  opening_cash: number
  status: 'OPEN' | 'CLOSED'
  notes: string | null
}

export interface CloseShiftResult {
  id: number
  cashier_id: number
  opened_at: string
  closed_at: string
  opening_cash: number
  cash_sales: number
  qris_sales: number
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
