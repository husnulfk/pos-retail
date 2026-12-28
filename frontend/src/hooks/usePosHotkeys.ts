import { useEffect, type RefObject } from 'react'

import { isEditableElement } from './useBarcodeScanner'
import type { CartItem } from '../stores'

interface PosHotkeysOptions {
  items: CartItem[]
  selectedProductId: number | null
  anyModalOpen: boolean
  editingQtyId: number | null
  barcodeInputRef: RefObject<HTMLInputElement | null>
  onOpenSearch: () => void
  onOpenQty: () => void
  onOpenHold: () => void
  onOpenPayment: () => void
  onSelectItem: (productId: number) => void
  onRemoveItem: (productId: number) => void
}

export function usePosHotkeys(opts: PosHotkeysOptions) {
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'F2') {
        e.preventDefault()
        opts.onOpenSearch()
        return
      }
      if (e.key === 'F4') {
        e.preventDefault()
        if (!opts.anyModalOpen) opts.onOpenQty()
        return
      }
      if (e.key === 'F8') {
        e.preventDefault()
        opts.onOpenHold()
        return
      }
      if (e.key === 'F12') {
        e.preventDefault()
        opts.onOpenPayment()
        return
      }
      if (opts.anyModalOpen || opts.editingQtyId !== null) return

      if (
        (e.key === 'ArrowDown' || e.key === 'ArrowUp') &&
        opts.items.length > 0 &&
        (e.target === opts.barcodeInputRef.current || !isEditableElement(e.target))
      ) {
        e.preventDefault()
        const idx = opts.items.findIndex(
          (i) => i.productId === opts.selectedProductId,
        )
        const nextIdx =
          e.key === 'ArrowDown'
            ? Math.min(idx < 0 ? 0 : idx + 1, opts.items.length - 1)
            : Math.max(idx < 0 ? opts.items.length - 1 : idx - 1, 0)
        opts.onSelectItem(opts.items[nextIdx].productId)
        return
      }
      if (
        e.key === 'Delete' &&
        opts.selectedProductId !== null &&
        !isEditableElement(e.target)
      ) {
        e.preventDefault()
        opts.onRemoveItem(opts.selectedProductId)
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [opts])
}
