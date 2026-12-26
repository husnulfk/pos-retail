import assert from 'node:assert/strict'
import { beforeEach, describe, it } from 'node:test'

import { calcCartTotals, useCartStore } from './useCartStore.ts'

const ITEM_TAXABLE = {
  productId: 101,
  sku: 'MKN-001',
  barcode: '8991002101015',
  name: 'Indomie Goreng',
  unit: 'PCS',
  price: 3500,
  isTaxable: true,
}

const ITEM_NON_TAX = {
  productId: 102,
  sku: 'MNM-001',
  barcode: '8996001301012',
  name: 'Air Mineral',
  unit: 'BTL',
  price: 4000,
  isTaxable: false,
}

describe('useCartStore & calcCartTotals', () => {
  beforeEach(() => {
    useCartStore.setState({
      items: [],
      discountAmount: 0,
      selectedProductId: null,
      heldCarts: [],
    })
  })

  it('calculates PPN 11% per taxable line matching Oracle sp_checkout_process', () => {
    const totals = calcCartTotals(
      [
        { ...ITEM_TAXABLE, quantity: 2, discountAmount: 0 }, // 7000 -> tax 770
        { ...ITEM_NON_TAX, quantity: 1, discountAmount: 0 }, // 4000 -> tax 0
      ],
      1000,
    )

    assert.equal(totals.itemCount, 3)
    assert.equal(totals.subtotal, 11000)
    assert.equal(totals.tax, 770)
    assert.equal(totals.discount, 1000)
    assert.equal(totals.total, 10770)
  })

  it('parks active cart on Hold and auto-parks current cart when resuming another', () => {
    const store = useCartStore.getState()
    store.addItem(ITEM_TAXABLE, 2)
    assert.equal(store.holdCurrentCart('Pelanggan A'), true)
    assert.equal(useCartStore.getState().items.length, 0)
    assert.equal(useCartStore.getState().heldCarts.length, 1)

    const holdId = useCartStore.getState().heldCarts[0].id
    useCartStore.getState().addItem(ITEM_NON_TAX, 1)
    useCartStore.getState().resumeHeldCart(holdId)

    const after = useCartStore.getState()
    assert.equal(after.items.length, 1)
    assert.equal(after.items[0].productId, 101)
    assert.equal(after.heldCarts.length, 1)
    assert.equal(after.heldCarts[0].items[0].productId, 102)
  })

  it('removes item when quantity updated to 0 and updates selection', () => {
    const store = useCartStore.getState()
    store.addItem(ITEM_TAXABLE, 1)
    store.addItem(ITEM_NON_TAX, 1)
    store.updateQuantity(102, 0)

    const after = useCartStore.getState()
    assert.equal(after.items.length, 1)
    assert.equal(after.selectedProductId, 101)
  })
})
