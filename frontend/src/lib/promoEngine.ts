import type { CartItem } from '../stores/useCartStore.ts'
import type { AppliedPromo, DiscountType, Promotion } from './promoApi.ts'

export interface CartPromoEvaluation {
  items: CartItem[]
  subtotal: number
  itemDiscount: number
  bundleDiscount: number
  orderDiscount: number
  couponDiscount: number
  totalOrderDiscount: number
  tax: number
  total: number
  appliedPromos: AppliedPromo[]
  appliedCoupon: string
  couponError: string | null
}

function calcDiscountAmount(
  base: number,
  discountType: DiscountType | null,
  discountValue: number,
  maxDiscount: number | null,
  qty: number,
): number {
  if (base <= 0 || !discountType || discountValue <= 0) return 0
  let amt = 0
  if (discountType === 'NOMINAL') {
    amt = discountValue * qty
  } else if (discountType === 'PERCENT') {
    amt = Math.round((base * discountValue) / 100)
  }
  if (maxDiscount !== null && amt > maxDiscount) amt = maxDiscount
  if (amt > base) amt = base
  return Math.max(0, amt)
}

/** Mirrors backend/internal/pos/promo_engine.go EvaluatePromotions 1-to-1. */
export function evaluateCartPromotions(
  items: CartItem[],
  promos: Promotion[],
  couponCode = '',
  nowMs = Date.now(),
): CartPromoEvaluation {
  const safeItems = Array.isArray(items) ? items : []
  const safePromos = Array.isArray(promos) ? promos : []
  const active = safePromos.filter((p) => {
    if (!p.is_active) return false
    const start = Date.parse(p.starts_at)
    const end = Date.parse(p.ends_at)
    return !Number.isNaN(start) && !Number.isNaN(end) && nowMs >= start && nowMs <= end
  })

  const appliedPromos: AppliedPromo[] = []
  let itemDiscount = 0

  // 1. Best ITEM_DISCOUNT per cart line.
  const evalItems = safeItems.map((it) => {
    const lineGross = it.price * it.quantity
    let bestAmt = 0
    let bestPromo: Promotion | null = null
    for (const p of active) {
      if (p.promo_type !== 'ITEM_DISCOUNT' || p.target_product_id !== it.productId) {
        continue
      }
      const amt = calcDiscountAmount(
        lineGross,
        p.discount_type,
        p.discount_value,
        p.max_discount,
        it.quantity,
      )
      if (amt > bestAmt) {
        bestAmt = amt
        bestPromo = p
      }
    }
    if (bestPromo && bestAmt > 0) {
      itemDiscount += bestAmt
      appliedPromos.push({
        promotion_id: bestPromo.id,
        name: bestPromo.name,
        promo_type: bestPromo.promo_type,
        amount: bestAmt,
      })
    }
    return { ...it, discountAmount: bestAmt }
  })

  let subtotal = 0
  let tax = 0
  const remQty = new Map<number, number>()
  const unitPriceByProd = new Map<number, number>()
  const lineSubByProd = new Map<number, number>()
  const qtyByProd = new Map<number, number>()

  for (const it of evalItems) {
    const lineSub = Math.max(it.price * it.quantity - it.discountAmount, 0)
    subtotal += lineSub
    if (it.isTaxable) {
      tax += Math.round(lineSub * 0.11)
    }
    remQty.set(it.productId, (remQty.get(it.productId) ?? 0) + it.quantity)
    unitPriceByProd.set(it.productId, it.price)
    lineSubByProd.set(it.productId, (lineSubByProd.get(it.productId) ?? 0) + lineSub)
    qtyByProd.set(it.productId, (qtyByProd.get(it.productId) ?? 0) + it.quantity)
  }

  // 2. Greedy BUNDLE matching sorted by highest saving per set descending.
  const bundles = active
    .filter((p) => p.promo_type === 'BUNDLE' && p.bundle_price !== null && p.bundle_items.length > 0)
    .map((promo) => {
      let normalPrice = 0
      for (const bi of promo.bundle_items) {
        normalPrice += (unitPriceByProd.get(bi.product_id) ?? 0) * bi.qty
      }
      return { promo, savingPerSet: normalPrice - (promo.bundle_price ?? 0) }
    })
    .filter((b) => b.savingPerSet > 0)
    .sort((a, b) =>
      b.savingPerSet !== a.savingPerSet
        ? b.savingPerSet - a.savingPerSet
        : a.promo.id - b.promo.id,
    )

  let bundleDiscount = 0
  for (const { promo, savingPerSet } of bundles) {
    let sets = Number.POSITIVE_INFINITY
    for (const bi of promo.bundle_items) {
      if (bi.qty <= 0) {
        sets = 0
        break
      }
      const avail = Math.floor((remQty.get(bi.product_id) ?? 0) / bi.qty)
      if (avail < sets) sets = avail
    }
    if (sets <= 0 || !Number.isFinite(sets)) continue
    for (const bi of promo.bundle_items) {
      remQty.set(bi.product_id, (remQty.get(bi.product_id) ?? 0) - sets * bi.qty)
    }
    const amt = sets * savingPerSet
    bundleDiscount += amt
    appliedPromos.push({
      promotion_id: promo.id,
      name: promo.name,
      promo_type: promo.promo_type,
      amount: amt,
    })
  }

  // 3. Best ORDER_DISCOUNT meeting min_subtotal.
  const remainingAfterBundle = Math.max(subtotal - bundleDiscount, 0)
  let orderDiscount = 0
  let bestOrderPromo: Promotion | null = null
  for (const p of active) {
    if (p.promo_type !== 'ORDER_DISCOUNT' || subtotal < p.min_subtotal) continue
    const amt = calcDiscountAmount(
      remainingAfterBundle,
      p.discount_type,
      p.discount_value,
      p.max_discount,
      1,
    )
    if (amt > orderDiscount) {
      orderDiscount = amt
      bestOrderPromo = p
    }
  }
  if (bestOrderPromo && orderDiscount > 0) {
    appliedPromos.push({
      promotion_id: bestOrderPromo.id,
      name: bestOrderPromo.name,
      promo_type: bestOrderPromo.promo_type,
      amount: orderDiscount,
    })
  }

  // 4. Optional COUPON (per-struk or per-item).
  let couponDiscount = 0
  let appliedCoupon = ''
  let couponError: string | null = null
  const normCode = couponCode.trim().toUpperCase()
  if (normCode) {
    const match = active.find(
      (p) =>
        p.promo_type === 'COUPON' &&
        (p.coupon_code ?? '').trim().toUpperCase() === normCode,
    )
    if (!match) {
      couponError = 'Kode kupon tidak ditemukan atau tidak aktif.'
    } else if (subtotal < match.min_subtotal) {
      couponError = `Minimum belanja Rp ${match.min_subtotal.toLocaleString('id-ID')} belum terpenuhi.`
    } else {
      const remaining = Math.max(subtotal - bundleDiscount - orderDiscount, 0)
      if (match.target_product_id !== null) {
        const targetSub = lineSubByProd.get(match.target_product_id) ?? 0
        if (targetSub <= 0) {
          couponError = 'Produk syarat kupon tidak ada di keranjang.'
        } else {
          const targetQty = qtyByProd.get(match.target_product_id) ?? 0
          couponDiscount = Math.min(
            calcDiscountAmount(
              targetSub,
              match.discount_type,
              match.discount_value,
              match.max_discount,
              targetQty,
            ),
            remaining,
          )
          appliedCoupon = normCode
        }
      } else {
        couponDiscount = calcDiscountAmount(
          remaining,
          match.discount_type,
          match.discount_value,
          match.max_discount,
          1,
        )
        appliedCoupon = normCode
      }
      if (appliedCoupon && couponDiscount > 0) {
        appliedPromos.push({
          promotion_id: match.id,
          name: match.name,
          promo_type: match.promo_type,
          amount: couponDiscount,
          coupon_code: appliedCoupon,
        })
      }
    }
  }

  const totalOrderDiscount = Math.min(
    bundleDiscount + orderDiscount + couponDiscount,
    subtotal,
  )
  const total = Math.max(subtotal - totalOrderDiscount + tax, 0)

  return {
    items: evalItems,
    subtotal,
    itemDiscount,
    bundleDiscount,
    orderDiscount,
    couponDiscount,
    totalOrderDiscount,
    tax,
    total,
    appliedPromos,
    appliedCoupon,
    couponError,
  }
}
