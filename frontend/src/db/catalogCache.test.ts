import 'fake-indexeddb/auto'
import assert from 'node:assert/strict'
import { beforeEach, describe, it } from 'node:test'

import {
  clearCatalogCache,
  findByBarcode,
  findByBarcodeSync,
  hydrateCatalogIndex,
  searchCatalog,
  syncCatalogFromApi,
  upsertCatalogProducts,
} from './catalogCache.ts'
import type { CatalogProduct } from './catalogDb.ts'

function makeProduct(overrides: Partial<CatalogProduct> = {}): CatalogProduct {
  return {
    id: 1,
    category_id: 10,
    sku: 'SKU-001',
    barcode: '8991002101015',
    alt_barcodes: ['8991002101016'],
    name: 'Indomie Goreng',
    unit: 'PCS',
    cost_price: 2800,
    price: 3500,
    stock_qty: 50,
    min_stock_qty: 5,
    is_taxable: true,
    is_active: true,
    updated_at: '2026-12-26T10:00:00Z',
    ...overrides,
  }
}

describe('catalogCache (Dexie + 0ms barcode index)', () => {
  beforeEach(async () => {
    await clearCatalogCache()
  })

  it('persists to IndexedDB and resolves primary, alt barcode, and SKU synchronously', async () => {
    const p1 = makeProduct()
    await upsertCatalogProducts([p1], '2026-12-26T10:00:00Z')

    const count = await hydrateCatalogIndex()
    assert.equal(count, 1)

    assert.equal(findByBarcodeSync('8991002101015')?.id, 1)
    assert.equal(findByBarcodeSync(' 8991002101016 ')?.id, 1)
    assert.equal(findByBarcodeSync('SKU-001')?.id, 1)
    assert.equal(findByBarcodeSync('UNKNOWN'), undefined)
  })

  it('cleans stale barcode keys on update and removes deactivated products from index', async () => {
    await upsertCatalogProducts([makeProduct()])
    await hydrateCatalogIndex()

    await upsertCatalogProducts([
      makeProduct({ barcode: '8999999999999', alt_barcodes: [] }),
    ])
    assert.equal(findByBarcodeSync('8991002101015'), undefined)
    assert.equal(findByBarcodeSync('8991002101016'), undefined)
    assert.equal(findByBarcodeSync('8999999999999')?.id, 1)

    await upsertCatalogProducts([makeProduct({ barcode: '8999999999999', is_active: false })])
    assert.equal(findByBarcodeSync('8999999999999'), undefined)
  })

  it('falls back to IndexedDB query before hydration and supports local text search', async () => {
    await upsertCatalogProducts([
      makeProduct({ id: 1, name: 'Indomie Goreng', barcode: '111' }),
      makeProduct({ id: 2, sku: 'SKU-002', name: 'Teh Botol Sosro', barcode: '222', alt_barcodes: [] }),
    ])

    const found = await findByBarcode('222')
    assert.equal(found?.name, 'Teh Botol Sosro')

    await hydrateCatalogIndex()
    const searchRes = searchCatalog('teh botol')
    assert.equal(searchRes.length, 1)
    assert.equal(searchRes[0].id, 2)
  })

  it('syncs incrementally with updated_since and handles has_more pagination', async () => {
    const requestedUrls: string[] = []
    const responses = [
      {
        data: [makeProduct({ id: 1, barcode: '1001', updated_at: '2026-12-26T10:00:00Z' })],
        meta: { synced_at: '2026-12-26T10:01:00Z', count: 1, has_more: true },
      },
      {
        data: [makeProduct({ id: 2, sku: 'SKU-002', barcode: '1002', alt_barcodes: [], updated_at: '2026-12-26T10:00:30Z' })],
        meta: { synced_at: '2026-12-26T10:01:05Z', count: 1, has_more: false },
      },
    ]

    const mockFetch: typeof fetch = async (input) => {
      requestedUrls.push(String(input))
      const body = responses.shift()
      return new Response(JSON.stringify(body), { status: 200 })
    }

    const res = await syncCatalogFromApi('test-jwt', { limit: 1, fetchFn: mockFetch })
    assert.equal(res.syncedCount, 2)
    assert.equal(res.totalCached, 2)
    assert.equal(res.syncedAt, '2026-12-26T10:01:05Z')
    assert.equal(requestedUrls.length, 2)
    assert.match(requestedUrls[1], /updated_since=2026-12-26T10%3A00%3A00Z/)
    assert.equal(findByBarcodeSync('1001')?.id, 1)
    assert.equal(findByBarcodeSync('1002')?.id, 2)
  })
})
