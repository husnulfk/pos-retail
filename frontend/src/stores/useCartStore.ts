import { create } from 'zustand'
import { persist } from 'zustand/middleware'

export interface CartItem {
  productId: number
  sku: string
  barcode: string | null
  name: string
  unit: string
  price: number
  isTaxable: boolean
  quantity: number
  discountAmount: number
}

export interface HeldCart {
  id: string
  label: string
  heldAt: string
  items: CartItem[]
  discountAmount: number
  couponCode?: string
}

export interface CartTotals {
  itemCount: number
  subtotal: number
  discount: number
  tax: number
  rounding: number
  total: number
}

/** Matches Oracle sp_checkout_process: PPN 11% rounded per taxable line. */
export function calcCartTotals(
  items: CartItem[],
  orderDiscount = 0,
): CartTotals {
  let itemCount = 0
  let subtotal = 0
  let tax = 0

  for (const item of items) {
    itemCount += item.quantity
    const lineSubtotal = Math.max(
      item.price * item.quantity - item.discountAmount,
      0,
    )
    const lineTax = item.isTaxable ? Math.round(lineSubtotal * 0.11) : 0
    subtotal += lineSubtotal
    tax += lineTax
  }

  const discount = Math.max(orderDiscount, 0)
  const rounding = 0
  const total = Math.max(subtotal - discount + tax + rounding, 0)

  return { itemCount, subtotal, discount, tax, rounding, total }
}

export function formatIDR(amount: number): string {
  return `Rp ${Math.round(amount).toLocaleString('id-ID')}`
}

interface CartState {
  items: CartItem[]
  discountAmount: number
  couponCode: string
  selectedProductId: number | null
  heldCarts: HeldCart[]
  addItem: (
    item: Omit<CartItem, 'quantity' | 'discountAmount'>,
    qty?: number,
  ) => void
  updateQuantity: (productId: number, quantity: number) => void
  removeItem: (productId: number) => void
  selectItem: (productId: number | null) => void
  setDiscountAmount: (amount: number) => void
  setCouponCode: (code: string) => void
  clearCart: () => void
  holdCurrentCart: (label?: string) => boolean
  resumeHeldCart: (holdId: string) => void
  deleteHeldCart: (holdId: string) => void
}

export const useCartStore = create<CartState>()(
  persist(
    (set, get) => ({
      items: [],
      discountAmount: 0,
      couponCode: '',
      selectedProductId: null,
      heldCarts: [],

      addItem: (item, qty = 1) =>
        set((state) => {
          const delta = Math.max(1, Math.floor(qty))
          const existing = state.items.find(
            (i) => i.productId === item.productId,
          )
          const nextItems = existing
            ? state.items.map((i) =>
                i.productId === item.productId
                  ? { ...i, quantity: i.quantity + delta }
                  : i,
              )
            : [
                ...state.items,
                { ...item, quantity: delta, discountAmount: 0 },
              ]
          return {
            items: nextItems,
            selectedProductId: item.productId,
          }
        }),

      updateQuantity: (productId, quantity) =>
        set((state) => {
          if (quantity <= 0) {
            const nextItems = state.items.filter(
              (i) => i.productId !== productId,
            )
            const nextSelected =
              state.selectedProductId === productId
                ? (nextItems[nextItems.length - 1]?.productId ?? null)
                : state.selectedProductId
            return { items: nextItems, selectedProductId: nextSelected }
          }
          return {
            items: state.items.map((i) =>
              i.productId === productId
                ? { ...i, quantity: Math.floor(quantity) }
                : i,
            ),
          }
        }),

      removeItem: (productId) =>
        set((state) => {
          const nextItems = state.items.filter((i) => i.productId !== productId)
          const nextSelected =
            state.selectedProductId === productId
              ? (nextItems[nextItems.length - 1]?.productId ?? null)
              : state.selectedProductId
          return { items: nextItems, selectedProductId: nextSelected }
        }),

      selectItem: (productId) => set({ selectedProductId: productId }),

      setDiscountAmount: (amount) =>
        set({ discountAmount: Math.max(0, Math.floor(amount)) }),

      setCouponCode: (code) =>
        set({ couponCode: code.trim().toUpperCase() }),

      clearCart: () =>
        set({
          items: [],
          discountAmount: 0,
          couponCode: '',
          selectedProductId: null,
        }),

      holdCurrentCart: (label) => {
        const { items, discountAmount, couponCode, heldCarts } = get()
        if (items.length === 0) return false
        const id = `HOLD-${Date.now().toString(36).toUpperCase()}`
        const held: HeldCart = {
          id,
          label: label?.trim() || `Antrian #${heldCarts.length + 1}`,
          heldAt: new Date().toISOString(),
          items,
          discountAmount,
          couponCode,
        }
        set({
          heldCarts: [held, ...heldCarts],
          items: [],
          discountAmount: 0,
          couponCode: '',
          selectedProductId: null,
        })
        return true
      },

      resumeHeldCart: (holdId) =>
        set((state) => {
          const target = state.heldCarts.find((h) => h.id === holdId)
          if (!target) return state
          const remaining = state.heldCarts.filter((h) => h.id !== holdId)
          // If current cart is non-empty, park it automatically so no items are lost.
          const nextHeld =
            state.items.length > 0
              ? [
                  {
                    id: `HOLD-${Date.now().toString(36).toUpperCase()}`,
                    label: `Auto-Hold #${remaining.length + 1}`,
                    heldAt: new Date().toISOString(),
                    items: state.items,
                    discountAmount: state.discountAmount,
                    couponCode: state.couponCode,
                  },
                  ...remaining,
                ]
              : remaining
          return {
            items: target.items,
            discountAmount: target.discountAmount,
            couponCode: target.couponCode ?? '',
            selectedProductId:
              target.items[target.items.length - 1]?.productId ?? null,
            heldCarts: nextHeld,
          }
        }),

      deleteHeldCart: (holdId) =>
        set((state) => ({
          heldCarts: state.heldCarts.filter((h) => h.id !== holdId),
        })),
    }),
    {
      name: 'pos-retail-cart',
    },
  ),
)
