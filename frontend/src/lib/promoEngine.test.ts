import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import type { CartItem } from '../stores/useCartStore.ts'
import type { Promotion } from './promoApi.ts'
import { evaluateCartPromotions } from './promoEngine.ts'

const NOW = Date.parse('2026-12-27T12:00:00Z')
const PAST = '2026-12-26T12:00:00Z'
const FUTURE = '2026-12-28T12:00:00Z'

const ITEMS: CartItem[] = [
  {
    productId: 101,
    sku: 'SKU-101',
    barcode: null,
    name: 'Kopi',
    unit: 'PCS',
    price: 10000,
    isTaxable: true,
    quantity: 2,
    discountAmount: 0,
  },
  {
    productId: 102,
    sku: 'SKU-102',
    barcode: null,
    name: 'Roti',
    unit: 'PCS',
    price: 15000,
    isTaxable: false,
    quantity: 1,
    discountAmount: 0,
  },
]

const PROMOS: Promotion[] = [
  {
    id: 1,
    name: 'Diskon Kopi 1rb',
    promo_type: 'ITEM_DISCOUNT',
    discount_type: 'NOMINAL',
    discount_value: 1000,
    bundle_price: null,
    target_product_id: 101,
    coupon_code: null,
    min_subtotal: 0,
    max_discount: null,
    starts_at: PAST,
    ends_at: FUTURE,
    is_active: true,
    bundle_items: [],
  },
  {
    id: 2,
    name: 'Paket Kopi + Roti',
    promo_type: 'BUNDLE',
    discount_type: null,
    discount_value: 0,
    bundle_price: 20000,
    target_product_id: null,
    coupon_code: null,
    min_subtotal: 0,
    max_discount: null,
    starts_at: PAST,
    ends_at: FUTURE,
    is_active: true,
    bundle_items: [
      { product_id: 101, qty: 1 },
      { product_id: 102, qty: 1 },
    ],
  },
  {
    id: 3,
    name: 'Diskon Struk 10% max 2500',
    promo_type: 'ORDER_DISCOUNT',
    discount_type: 'PERCENT',
    discount_value: 10,
    bundle_price: null,
    target_product_id: null,
    coupon_code: null,
    min_subtotal: 20000,
    max_discount: 2500,
    starts_at: PAST,
    ends_at: FUTURE,
    is_active: true,
    bundle_items: [],
  },
  {
    id: 4,
    name: 'Kupon HEMAT3K',
    promo_type: 'COUPON',
    discount_type: 'NOMINAL',
    discount_value: 3000,
    bundle_price: null,
    target_product_id: null,
    coupon_code: 'HEMAT3K',
    min_subtotal: 10000,
    max_discount: null,
    starts_at: PAST,
    ends_at: FUTURE,
    is_active: true,
    bundle_items: [],
  },
]

describe('evaluateCartPromotions', () => {
  it('matches backend promo engine totals and PPN 11% math', () => {
    const res = evaluateCartPromotions(ITEMS, PROMOS, 'hemat3k', NOW)
    assert.equal(res.couponError, null)
    assert.equal(res.appliedCoupon, 'HEMAT3K')
    assert.equal(res.itemDiscount, 2000)
    assert.equal(res.bundleDiscount, 5000)
    assert.equal(res.orderDiscount, 2500)
    assert.equal(res.couponDiscount, 3000)
    assert.equal(res.totalOrderDiscount, 10500)
    assert.equal(res.subtotal, 33000)
    assert.equal(res.tax, 1980)
    assert.equal(res.total, 24480)
  })

  it('reports coupon error for unknown code without breaking auto promos', () => {
    const res = evaluateCartPromotions(ITEMS, PROMOS, 'NOPE', NOW)
    assert.ok(res.couponError)
    assert.equal(res.appliedCoupon, '')
    assert.equal(res.bundleDiscount, 5000)
    assert.equal(res.orderDiscount, 2500)
  })
})
