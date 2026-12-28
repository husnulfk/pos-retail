import assert from 'node:assert/strict'
import test from 'node:test'

import {
  buildReceiptFromTransaction,
  extractCouponCodeFromNotes,
  loadReceiptPreferences,
  saveReceiptPreferences,
} from './receipt.ts'
import type { TransactionDetail } from './transactionApi.ts'

test('extractCouponCodeFromNotes extracts uppercase coupon tag', () => {
  assert.equal(extractCouponCodeFromNotes('Catatan [KUPON: hemat2k]'), 'HEMAT2K')
  assert.equal(extractCouponCodeFromNotes('[KUPON: PROMO_10]'), 'PROMO_10')
  assert.equal(extractCouponCodeFromNotes('Tanpa kupon'), undefined)
  assert.equal(extractCouponCodeFromNotes(null), undefined)
})

test('buildReceiptFromTransaction maps totals, DPP, coupon, and reprint flag', () => {
  const detail: TransactionDetail = {
    id: 10,
    receipt_no: 'INV-20261229-001',
    shift_id: 4,
    cashier_id: 3,
    cashier_name: 'Andi Pratama',
    subtotal_amount: 20000,
    discount_amount: 2000,
    tax_amount: 1980,
    rounding_amount: 0,
    total_amount: 19980,
    paid_amount: 20000,
    change_amount: 20,
    payment_method: 'CASH',
    status: 'VOIDED',
    returned_amount: 0,
    voided_by: 2,
    voided_at: '2026-12-29T00:10:00Z',
    void_reason: 'Salah scan',
    notes: 'Order biasa [KUPON: HEMAT2K]',
    created_at: '2026-12-29T00:05:00Z',
    items: [
      {
        id: 1,
        product_id: 101,
        product_name: 'Aqua 600ml',
        qty: 5,
        returned_qty: 0,
        unit_price: 4000,
        discount_amount: 0,
        tax_amount: 2200,
        subtotal: 20000,
      },
    ],
    returns: [],
  }

  const printable = buildReceiptFromTransaction(detail, true)
  assert.equal(printable.isReprint, true)
  assert.equal(printable.status, 'VOIDED')
  assert.equal(printable.couponCode, 'HEMAT2K')
  assert.equal(printable.dppAmount, 18000)
  assert.equal(printable.items.length, 1)
  assert.equal(printable.items[0].name, 'Aqua 600ml')
})

test('receipt preferences fall back safely and persist when localStorage exists', () => {
  const original = globalThis.localStorage
  const data = new Map<string, string>()

  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => {
        data.set(k, v)
      },
    },
  })

  try {
    assert.deepEqual(loadReceiptPreferences(), {
      paperWidth: '58mm',
      autoPrint: false,
    })
    saveReceiptPreferences({ paperWidth: '80mm', autoPrint: true })
    assert.deepEqual(loadReceiptPreferences(), {
      paperWidth: '80mm',
      autoPrint: true,
    })
  } finally {
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: original,
    })
  }
})
