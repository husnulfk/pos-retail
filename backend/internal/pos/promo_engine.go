package pos

import (
	"fmt"
	"math"
	"sort"
	"strings"
	"time"
)

func ValidatePromotionRequest(req PromotionUpsertRequest) error {
	if strings.TrimSpace(req.Name) == "" {
		return fmt.Errorf("%w: nama promo wajib diisi", ErrInvalidPromotion)
	}
	if req.EndsAt.Before(req.StartsAt) {
		return fmt.Errorf("%w: ends_at harus >= starts_at", ErrInvalidPromotion)
	}
	if req.MinSubtotal < 0 {
		return fmt.Errorf("%w: min_subtotal tidak boleh negatif", ErrInvalidPromotion)
	}
	if req.MaxDiscount != nil && *req.MaxDiscount < 0 {
		return fmt.Errorf("%w: max_discount tidak boleh negatif", ErrInvalidPromotion)
	}

	validateDiscount := func() error {
		if req.DiscountType == nil {
			return fmt.Errorf("%w: discount_type wajib diisi", ErrInvalidPromotion)
		}
		dt := strings.ToUpper(strings.TrimSpace(*req.DiscountType))
		if dt != DiscountNominal && dt != DiscountPercent {
			return fmt.Errorf("%w: discount_type harus NOMINAL atau PERCENT", ErrInvalidPromotion)
		}
		if req.DiscountValue <= 0 {
			return fmt.Errorf("%w: discount_value harus > 0", ErrInvalidPromotion)
		}
		if dt == DiscountPercent && req.DiscountValue > 100 {
			return fmt.Errorf("%w: persentase diskon maksimal 100", ErrInvalidPromotion)
		}
		return nil
	}

	switch req.PromoType {
	case PromoItemDiscount:
		if req.TargetProductID == nil || *req.TargetProductID <= 0 {
			return fmt.Errorf("%w: target_product_id wajib diisi untuk ITEM_DISCOUNT", ErrInvalidPromotion)
		}
		return validateDiscount()
	case PromoOrderDiscount:
		return validateDiscount()
	case PromoCoupon:
		if req.CouponCode == nil || strings.TrimSpace(*req.CouponCode) == "" {
			return fmt.Errorf("%w: coupon_code wajib diisi untuk COUPON", ErrInvalidPromotion)
		}
		if req.TargetProductID != nil && *req.TargetProductID <= 0 {
			return fmt.Errorf("%w: target_product_id tidak valid", ErrInvalidPromotion)
		}
		return validateDiscount()
	case PromoBundle:
		if req.BundlePrice == nil || *req.BundlePrice < 0 {
			return fmt.Errorf("%w: bundle_price wajib diisi dan >= 0", ErrInvalidPromotion)
		}
		if len(req.BundleItems) == 0 {
			return fmt.Errorf("%w: bundle_items wajib diisi", ErrInvalidPromotion)
		}
		seen := make(map[int64]struct{}, len(req.BundleItems))
		var totalQty int64
		for _, bi := range req.BundleItems {
			if bi.ProductID <= 0 || bi.Qty <= 0 {
				return fmt.Errorf("%w: item bundle tidak valid", ErrInvalidPromotion)
			}
			if _, dup := seen[bi.ProductID]; dup {
				return fmt.Errorf("%w: product_id duplikat pada bundle_items", ErrInvalidPromotion)
			}
			seen[bi.ProductID] = struct{}{}
			totalQty += bi.Qty
		}
		if totalQty < 2 {
			return fmt.Errorf("%w: total qty bundle minimal 2", ErrInvalidPromotion)
		}
		return nil
	default:
		return fmt.Errorf("%w: promo_type tidak dikenali", ErrInvalidPromotion)
	}
}

func calcDiscountAmount(base int64, discountType *string, discountValue int64, maxDiscount *int64, qty int64) int64 {
	if base <= 0 || discountType == nil || discountValue <= 0 {
		return 0
	}
	var amt int64
	switch strings.ToUpper(strings.TrimSpace(*discountType)) {
	case DiscountNominal:
		amt = discountValue * qty
	case DiscountPercent:
		amt = int64(math.Round(float64(base) * float64(discountValue) / 100.0))
	}
	if maxDiscount != nil && amt > *maxDiscount {
		amt = *maxDiscount
	}
	if amt > base {
		amt = base
	}
	if amt < 0 {
		return 0
	}
	return amt
}

// EvaluatePromotions applies active item discounts, bundles, order discount, and coupon.
// Tax matches Oracle sp_checkout_process: PPN 11% rounded per taxable line after item discount.
func EvaluatePromotions(items []PromoEvalItem, promos []Promotion, couponCode string, now time.Time) (PromoEvaluation, error) {
	evalItems := make([]PromoEvalItem, len(items))
	copy(evalItems, items)

	active := make([]Promotion, 0, len(promos))
	for _, p := range promos {
		if p.IsActive && !now.Before(p.StartsAt) && !now.After(p.EndsAt) {
			active = append(active, p)
		}
	}

	applied := make([]AppliedPromo, 0)
	var itemDiscountTotal int64

	// 1. Best ITEM_DISCOUNT per cart line.
	for i := range evalItems {
		it := &evalItems[i]
		lineGross := it.UnitPrice * it.Qty
		var bestAmt int64
		var bestPromo *Promotion
		for j := range active {
			p := &active[j]
			if p.PromoType != PromoItemDiscount || p.TargetProductID == nil || *p.TargetProductID != it.ProductID {
				continue
			}
			amt := calcDiscountAmount(lineGross, p.DiscountType, p.DiscountValue, p.MaxDiscount, it.Qty)
			if amt > bestAmt {
				bestAmt = amt
				bestPromo = p
			}
		}
		it.DiscountAmount = bestAmt
		if bestPromo != nil && bestAmt > 0 {
			itemDiscountTotal += bestAmt
			applied = append(applied, AppliedPromo{
				PromotionID: bestPromo.ID,
				Name:        bestPromo.Name,
				PromoType:   bestPromo.PromoType,
				Amount:      bestAmt,
			})
		}
	}

	var subtotal, tax int64
	remQty := make(map[int64]int64, len(evalItems))
	unitPriceByProd := make(map[int64]int64, len(evalItems))
	lineSubByProd := make(map[int64]int64, len(evalItems))
	for _, it := range evalItems {
		lineSub := it.UnitPrice*it.Qty - it.DiscountAmount
		if lineSub < 0 {
			lineSub = 0
		}
		subtotal += lineSub
		if it.IsTaxable {
			tax += int64(math.Round(float64(lineSub) * 0.11))
		}
		remQty[it.ProductID] += it.Qty
		unitPriceByProd[it.ProductID] = it.UnitPrice
		lineSubByProd[it.ProductID] += lineSub
	}

	// 2. Greedy BUNDLE matching sorted by highest saving per set.
	type bundleCandidate struct {
		promo        Promotion
		savingPerSet int64
	}
	bundles := make([]bundleCandidate, 0)
	for _, p := range active {
		if p.PromoType != PromoBundle || p.BundlePrice == nil || len(p.BundleItems) == 0 {
			continue
		}
		var normalPrice int64
		for _, bi := range p.BundleItems {
			normalPrice += unitPriceByProd[bi.ProductID] * bi.Qty
		}
		saving := normalPrice - *p.BundlePrice
		if saving > 0 {
			bundles = append(bundles, bundleCandidate{promo: p, savingPerSet: saving})
		}
	}
	sort.Slice(bundles, func(i, j int) bool {
		if bundles[i].savingPerSet != bundles[j].savingPerSet {
			return bundles[i].savingPerSet > bundles[j].savingPerSet
		}
		return bundles[i].promo.ID < bundles[j].promo.ID
	})

	var bundleDiscount int64
	for _, bc := range bundles {
		sets := int64(math.MaxInt64)
		for _, bi := range bc.promo.BundleItems {
			if bi.Qty <= 0 {
				sets = 0
				break
			}
			avail := remQty[bi.ProductID] / bi.Qty
			if avail < sets {
				sets = avail
			}
		}
		if sets <= 0 || sets == math.MaxInt64 {
			continue
		}
		for _, bi := range bc.promo.BundleItems {
			remQty[bi.ProductID] -= sets * bi.Qty
		}
		amt := sets * bc.savingPerSet
		bundleDiscount += amt
		applied = append(applied, AppliedPromo{
			PromotionID: bc.promo.ID,
			Name:        bc.promo.Name,
			PromoType:   bc.promo.PromoType,
			Amount:      amt,
		})
	}

	// 3. Best ORDER_DISCOUNT meeting MinSubtotal.
	remainingAfterBundle := subtotal - bundleDiscount
	if remainingAfterBundle < 0 {
		remainingAfterBundle = 0
	}
	var orderDiscount int64
	var bestOrderPromo *Promotion
	for j := range active {
		p := &active[j]
		if p.PromoType != PromoOrderDiscount || subtotal < p.MinSubtotal {
			continue
		}
		amt := calcDiscountAmount(remainingAfterBundle, p.DiscountType, p.DiscountValue, p.MaxDiscount, 1)
		if amt > orderDiscount {
			orderDiscount = amt
			bestOrderPromo = p
		}
	}
	if bestOrderPromo != nil && orderDiscount > 0 {
		applied = append(applied, AppliedPromo{
			PromotionID: bestOrderPromo.ID,
			Name:        bestOrderPromo.Name,
			PromoType:   bestOrderPromo.PromoType,
			Amount:      orderDiscount,
		})
	}

	// 4. Optional COUPON (per-struk or per-item).
	var (
		couponDiscount int64
		appliedCoupon  string
	)
	normCode := strings.ToUpper(strings.TrimSpace(couponCode))
	if normCode != "" {
		var match *Promotion
		for j := range active {
			p := &active[j]
			if p.PromoType == PromoCoupon && p.CouponCode != nil && strings.ToUpper(strings.TrimSpace(*p.CouponCode)) == normCode {
				match = p
				break
			}
		}
		if match == nil {
			return PromoEvaluation{}, fmt.Errorf("%w: kode kupon tidak ditemukan atau tidak aktif", ErrInvalidCoupon)
		}
		if subtotal < match.MinSubtotal {
			return PromoEvaluation{}, fmt.Errorf("%w: minimum belanja belum terpenuhi", ErrInvalidCoupon)
		}

		remaining := subtotal - bundleDiscount - orderDiscount
		if remaining < 0 {
			remaining = 0
		}
		if match.TargetProductID != nil {
			targetSub, ok := lineSubByProd[*match.TargetProductID]
			if !ok || targetSub <= 0 {
				return PromoEvaluation{}, fmt.Errorf("%w: produk syarat kupon tidak ada di keranjang", ErrInvalidCoupon)
			}
			var targetQty int64
			for _, it := range evalItems {
				if it.ProductID == *match.TargetProductID {
					targetQty += it.Qty
				}
			}
			couponDiscount = calcDiscountAmount(targetSub, match.DiscountType, match.DiscountValue, match.MaxDiscount, targetQty)
			if couponDiscount > remaining {
				couponDiscount = remaining
			}
		} else {
			couponDiscount = calcDiscountAmount(remaining, match.DiscountType, match.DiscountValue, match.MaxDiscount, 1)
		}
		appliedCoupon = normCode
		if couponDiscount > 0 {
			applied = append(applied, AppliedPromo{
				PromotionID: match.ID,
				Name:        match.Name,
				PromoType:   match.PromoType,
				Amount:      couponDiscount,
				CouponCode:  normCode,
			})
		}
	}

	totalOrderDiscount := bundleDiscount + orderDiscount + couponDiscount
	if totalOrderDiscount > subtotal {
		totalOrderDiscount = subtotal
	}
	total := subtotal - totalOrderDiscount + tax
	if total < 0 {
		total = 0
	}

	return PromoEvaluation{
		Items:              evalItems,
		Subtotal:           subtotal,
		ItemDiscount:       itemDiscountTotal,
		BundleDiscount:     bundleDiscount,
		OrderDiscount:      orderDiscount,
		CouponDiscount:     couponDiscount,
		TotalOrderDiscount: totalOrderDiscount,
		Tax:                tax,
		Total:              total,
		AppliedPromos:      applied,
		AppliedCoupon:      appliedCoupon,
	}, nil
}
