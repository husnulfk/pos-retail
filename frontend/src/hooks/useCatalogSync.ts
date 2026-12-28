import { useCallback, useEffect, useState } from 'react'

import {
  hasProductInCatalog,
  hydrateCatalogIndex,
  syncCatalogFromApi,
} from '../db/catalogCache'
import { useCartStore } from '../stores'

const CATALOG_SYNC_INTERVAL_MS = 15 * 60 * 1000

export function useCatalogSync(
  token: string | null,
  onPruned: (count: number) => void,
  onFeedback: (tone: 'ok' | 'error', text: string) => void,
) {
  const removeItem = useCartStore((s) => s.removeItem)
  const [cachedCount, setCachedCount] = useState(0)
  const [syncing, setSyncing] = useState(false)

  const pruneStaleCartItems = useCallback(() => {
    const stale = useCartStore
      .getState()
      .items.filter((item) => !hasProductInCatalog(item.productId))
    if (stale.length === 0) return
    for (const item of stale) removeItem(item.productId)
    onPruned(stale.length)
  }, [onPruned, removeItem])

  useEffect(() => {
    let active = true
    void hydrateCatalogIndex().then((count) => {
      if (active) setCachedCount(count)
    })
    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    if (!token) return
    let active = true
    const runSync = async (fullResync: boolean) => {
      setSyncing(true)
      try {
        const res = await syncCatalogFromApi(token, { fullResync })
        if (active) {
          setCachedCount(res.totalCached)
          if (fullResync && res.totalCached > 0) pruneStaleCartItems()
        }
      } catch {
        // Keep existing IndexedDB cache usable if network is temporarily unavailable.
      } finally {
        if (active) setSyncing(false)
      }
    }
    void runSync(true)
    const timer = window.setInterval(
      () => void runSync(false),
      CATALOG_SYNC_INTERVAL_MS,
    )
    return () => {
      active = false
      window.clearInterval(timer)
    }
  }, [pruneStaleCartItems, token])

  const syncNow = useCallback(async () => {
    if (!token) return
    setSyncing(true)
    try {
      const res = await syncCatalogFromApi(token, { fullResync: true })
      setCachedCount(res.totalCached)
      pruneStaleCartItems()
      onFeedback('ok', `Katalog diperbarui: ${res.totalCached} produk.`)
    } catch (err) {
      onFeedback(
        'error',
        err instanceof Error ? err.message : 'Gagal sinkronkan katalog.',
      )
    } finally {
      setSyncing(false)
    }
  }, [onFeedback, pruneStaleCartItems, token])

  return { cachedCount, syncing, syncNow }
}
