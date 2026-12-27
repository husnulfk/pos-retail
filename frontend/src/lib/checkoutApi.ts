export type PaymentMethod = 'CASH' | 'QRIS'

export interface CheckoutItemPayload {
  product_id: number
  qty: number
  discount_amount: number
}

export interface CheckoutPayload {
  shift_id: number
  payment_method: PaymentMethod
  paid_amount: number
  discount_amount: number
  coupon_code?: string
  notes: string
  items: CheckoutItemPayload[]
}

export interface CheckoutReceipt {
  id: number
  receipt_no: string
  subtotal_amount: number
  tax_amount: number
  rounding_amount: number
  total_amount: number
  change_amount: number
}

interface ApiErrorResponse {
  error?: {
    code?: string
    message?: string
  }
}

export async function submitCheckout(
  token: string,
  idempotencyKey: string,
  payload: CheckoutPayload,
  baseUrl = '/api/v1',
): Promise<CheckoutReceipt> {
  const res = await fetch(`${baseUrl}/transactions/checkout`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
      'Idempotency-Key': idempotencyKey,
    },
    body: JSON.stringify(payload),
  })

  if (!res.ok) {
    let message = `Checkout gagal (HTTP ${res.status})`
    try {
      const body = (await res.json()) as ApiErrorResponse
      if (body.error?.message) {
        message = body.error.code
          ? `[${body.error.code}] ${body.error.message}`
          : body.error.message
      }
    } catch {
      // Keep HTTP status fallback message.
    }
    throw new Error(message)
  }

  const body = (await res.json()) as { data: CheckoutReceipt }
  return body.data
}
