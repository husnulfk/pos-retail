import Dexie, { type EntityTable } from 'dexie'

export interface CatalogProduct {
  id: number
  category_id: number
  sku: string
  barcode: string | null
  alt_barcodes: string[]
  name: string
  unit: string
  cost_price: number
  price: number
  stock_qty: number
  min_stock_qty: number
  is_taxable: boolean
  is_active: boolean
  updated_at: string
}

export interface SyncMeta {
  key: string
  synced_at: string
}

class PosCatalogDB extends Dexie {
  products!: EntityTable<CatalogProduct, 'id'>
  syncMeta!: EntityTable<SyncMeta, 'key'>

  constructor() {
    super('pos-retail-catalog')
    this.version(1).stores({
      products: 'id, sku, barcode, *alt_barcodes, name, category_id, updated_at',
      syncMeta: 'key',
    })
  }
}

export const catalogDb = new PosCatalogDB()
