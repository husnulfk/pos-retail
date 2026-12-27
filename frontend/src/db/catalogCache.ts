import { catalogDb, type CatalogProduct } from './catalogDb.ts'

const SYNC_META_KEY = 'catalog'

const barcodeIndex = new Map<string, CatalogProduct>()
const productsById = new Map<number, CatalogProduct>()
let hydrated = false

function normalizeCode(code: string): string {
  return code.trim()
}

function unindexProduct(product: CatalogProduct): void {
  const keys = [product.barcode, product.sku, ...(product.alt_barcodes ?? [])]
  for (const raw of keys) {
    if (!raw) continue
    const key = normalizeCode(raw)
    if (barcodeIndex.get(key)?.id === product.id) {
      barcodeIndex.delete(key)
    }
  }
}

function indexProduct(product: CatalogProduct): void {
  const prev = productsById.get(product.id)
  if (prev) {
    unindexProduct(prev)
  }

  if (!product.is_active) {
    productsById.delete(product.id)
    return
  }

  productsById.set(product.id, product)

  const keys = [product.barcode, ...(product.alt_barcodes ?? []), product.sku]
  for (const raw of keys) {
    if (!raw) continue
    const key = normalizeCode(raw)
    if (key) {
      barcodeIndex.set(key, product)
    }
  }
}

export async function hydrateCatalogIndex(): Promise<number> {
  const all = await catalogDb.products.toArray()
  barcodeIndex.clear()
  productsById.clear()
  for (const product of all) {
    indexProduct(product)
  }
  hydrated = true
  return productsById.size
}

export function hasProductInCatalog(productId: number): boolean {
  return productsById.has(productId)
}

/** Synchronous O(1) barcode/SKU lookup from in-memory index hydrated by IndexedDB. */
export function findByBarcodeSync(code: string): CatalogProduct | undefined {
  const key = normalizeCode(code)
  if (!key) return undefined
  return barcodeIndex.get(key)
}

export async function findByBarcode(
  code: string,
): Promise<CatalogProduct | undefined> {
  const key = normalizeCode(code)
  if (!key) return undefined

  if (hydrated) {
    return barcodeIndex.get(key)
  }

  const byPrimary = await catalogDb.products.where('barcode').equals(key).first()
  if (byPrimary?.is_active) return byPrimary

  const byAlt = await catalogDb.products
    .where('alt_barcodes')
    .equals(key)
    .first()
  if (byAlt?.is_active) return byAlt

  const bySku = await catalogDb.products.where('sku').equals(key).first()
  return bySku?.is_active ? bySku : undefined
}

export function searchCatalog(query: string, limit = 20): CatalogProduct[] {
  const q = query.trim()
  if (!q) {
    return Array.from(productsById.values()).slice(0, limit)
  }

  const exact = barcodeIndex.get(q)
  const lower = q.toLowerCase()
  const results: CatalogProduct[] = exact ? [exact] : []

  for (const product of productsById.values()) {
    if (results.length >= limit) break
    if (exact && product.id === exact.id) continue

    const matches =
      product.name.toLowerCase().includes(lower) ||
      product.sku.toLowerCase().includes(lower) ||
      (product.barcode?.toLowerCase().includes(lower) ?? false) ||
      (product.alt_barcodes?.some((b) => b.toLowerCase().includes(lower)) ??
        false)

    if (matches) {
      results.push(product)
    }
  }

  return results
}

export async function upsertCatalogProducts(
  products: CatalogProduct[],
  syncedAt?: string,
): Promise<void> {
  await catalogDb.transaction(
    'rw',
    catalogDb.products,
    catalogDb.syncMeta,
    async () => {
      if (products.length > 0) {
        await catalogDb.products.bulkPut(products)
      }
      if (syncedAt) {
        await catalogDb.syncMeta.put({ key: SYNC_META_KEY, synced_at: syncedAt })
      }
    },
  )

  for (const product of products) {
    indexProduct(product)
  }
}

export async function clearCatalogCache(): Promise<void> {
  await catalogDb.transaction(
    'rw',
    catalogDb.products,
    catalogDb.syncMeta,
    async () => {
      await catalogDb.products.clear()
      await catalogDb.syncMeta.clear()
    },
  )
  barcodeIndex.clear()
  productsById.clear()
  hydrated = false
}

interface SyncApiResponse {
  data: CatalogProduct[]
  meta: {
    synced_at: string
    count: number
    has_more: boolean
  }
}

export interface SyncCatalogResult {
  syncedCount: number
  totalCached: number
  syncedAt: string
}

export async function syncCatalogFromApi(
  token: string,
  options: {
    baseUrl?: string
    limit?: number
    fetchFn?: typeof fetch
    fullResync?: boolean
  } = {},
): Promise<SyncCatalogResult> {
  const baseUrl = options.baseUrl ?? '/api/v1'
  const limit = options.limit ?? 500
  const fetchFn = options.fetchFn ?? fetch

  if (options.fullResync) {
    await clearCatalogCache()
    hydrated = true
  } else if (!hydrated) {
    await hydrateCatalogIndex()
  }

  const meta = await catalogDb.syncMeta.get(SYNC_META_KEY)
  let updatedSince = meta?.synced_at
  let syncedCount = 0
  let lastSyncedAt = updatedSince ?? ''

  // shortcut: stops if server returns has_more with an unchanged updated_at cursor; upgrade to keyset cursor if backend adds one.
  while (true) {
    const params = new URLSearchParams({ limit: String(limit) })
    if (updatedSince) {
      params.set('updated_since', updatedSince)
    }

    const res = await fetchFn(`${baseUrl}/catalog/sync?${params.toString()}`, {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    })
    if (!res.ok) {
      throw new Error(`Catalog sync failed with status ${res.status}`)
    }

    const payload = (await res.json()) as SyncApiResponse
    const rows = payload.data ?? []
    lastSyncedAt = payload.meta.synced_at

    const cursorNext = rows.length > 0 ? rows[rows.length - 1].updated_at : undefined
    const hasMore = Boolean(payload.meta.has_more && cursorNext && cursorNext !== updatedSince)

    await upsertCatalogProducts(rows, hasMore ? cursorNext : lastSyncedAt)
    syncedCount += rows.length

    if (!hasMore) {
      break
    }
    updatedSince = cursorNext
  }

  return {
    syncedCount,
    totalCached: productsById.size,
    syncedAt: lastSyncedAt,
  }
}
