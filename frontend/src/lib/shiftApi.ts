export interface CashierShift {
  id: number
  cashier_id: number
  opened_at: string
  opening_cash: number
  status: 'OPEN' | 'CLOSED'
  notes: string | null
}

interface ApiErrorResponse {
  error?: {
    code?: string
    message?: string
  }
}

export async function getCurrentShift(
  token: string,
  baseUrl = '/api/v1',
): Promise<CashierShift | null> {
  const res = await fetch(`${baseUrl}/shifts/current`, {
    headers: {
      Authorization: `Bearer ${token}`,
    },
  })

  if (!res.ok) {
    throw new Error(`Gagal memeriksa shift aktif (HTTP ${res.status})`)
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
    let message = `Gagal membuka shift (HTTP ${res.status})`
    try {
      const body = (await res.json()) as ApiErrorResponse
      if (body.error?.message) {
        message = body.error.message
      }
    } catch {
      // Keep HTTP status fallback message.
    }
    throw new Error(message)
  }

  const body = (await res.json()) as { data: CashierShift }
  return body.data
}
