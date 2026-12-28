export type PromoType = 'ITEM_DISCOUNT' | 'ORDER_DISCOUNT' | 'COUPON' | 'BUNDLE'
export type DiscountType = 'NOMINAL' | 'PERCENT'

export interface BundleItem {
  product_id: number
  product_name?: string
  qty: number
}

export interface Promotion {
  id: number
  name: string
  promo_type: PromoType
  discount_type: DiscountType | null
  discount_value: number
  bundle_price: number | null
  target_product_id: number | null
  coupon_code: string | null
  min_subtotal: number
  max_discount: number | null
  starts_at: string
  ends_at: string
  is_active: boolean
  bundle_items: BundleItem[]
  updated_at?: string
}

export interface PromotionUpsertPayload {
  name: string
  promo_type: PromoType
  discount_type?: DiscountType | null
  discount_value: number
  bundle_price?: number | null
  target_product_id?: number | null
  coupon_code?: string | null
  min_subtotal: number
  max_discount?: number | null
  starts_at: string
  ends_at: string
  is_active: boolean
  bundle_items?: { product_id: number; qty: number }[]
}

export interface AppliedPromo {
  promotion_id: number
  name: string
  promo_type: PromoType
  amount: number
  coupon_code?: string
}

interface ApiErrorResponse {
  error?: { code?: string; message?: string }
}

async function requestJson<T>(
  url: string,
  token: string,
  init: RequestInit = {},
): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
      ...init.headers,
    },
  })
  if (!res.ok) {
    let message = `Permintaan promo gagal (HTTP ${res.status})`
    try {
      const body = (await res.json()) as ApiErrorResponse
      if (body.error?.message) {
        message = body.error.code
          ? `[${body.error.code}] ${body.error.message}`
          : body.error.message
      }
    } catch {
      // Keep fallback message.
    }
    throw new Error(message)
  }
  const body = (await res.json()) as { data: T }
  return body.data
}

export async function listPromotions(
  token: string,
  activeOnly = false,
  baseUrl = '/api/v1',
): Promise<Promotion[]> {
  const qs = activeOnly ? '?active_only=true' : ''
  const rows = await requestJson<Promotion[] | null>(
    `${baseUrl}/promotions${qs}`,
    token,
  )
  return Array.isArray(rows) ? rows : []
}

export function createPromotion(
  token: string,
  payload: PromotionUpsertPayload,
  baseUrl = '/api/v1',
): Promise<{ id: number; name: string }> {
  return requestJson<{ id: number; name: string }>(
    `${baseUrl}/promotions`,
    token,
    { method: 'POST', body: JSON.stringify(payload) },
  )
}

export function updatePromotion(
  token: string,
  id: number,
  payload: PromotionUpsertPayload,
  baseUrl = '/api/v1',
): Promise<{ id: number; name: string }> {
  return requestJson<{ id: number; name: string }>(
    `${baseUrl}/promotions/${id}`,
    token,
    { method: 'PUT', body: JSON.stringify(payload) },
  )
}

export function deletePromotion(
  token: string,
  id: number,
  baseUrl = '/api/v1',
): Promise<{ deleted: boolean; id: number }> {
  return requestJson<{ deleted: boolean; id: number }>(
    `${baseUrl}/promotions/${id}`,
    token,
    { method: 'DELETE' },
  )
}
