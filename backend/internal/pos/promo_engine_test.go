package pos

import (
	"errors"
	"testing"
	"time"
)

func strPtr(s string) *string { return &s }
func i64Ptr(v int64) *int64   { return &v }

func TestValidatePromotionRequest(t *testing.T) {
	now := time.Now()
	later := now.Add(24 * time.Hour)

	tests := []struct {
		name    string
		req     PromotionUpsertRequest
		wantErr bool
	}{
		{
			name: "valid item discount percent",
			req: PromotionUpsertRequest{
				Name: "Diskon Minuman", PromoType: PromoItemDiscount,
				DiscountType: strPtr(DiscountPercent), DiscountValue: 10,
				TargetProductID: i64Ptr(101), StartsAt: now, EndsAt: later,
			},
		},
		{
			name: "item discount missing target",
			req: PromotionUpsertRequest{
				Name: "Diskon", PromoType: PromoItemDiscount,
				DiscountType: strPtr(DiscountNominal), DiscountValue: 500,
				StartsAt: now, EndsAt: later,
			},
			wantErr: true,
		},
		{
			name: "percent over 100 rejected",
			req: PromotionUpsertRequest{
				Name: "Terlalu besar", PromoType: PromoOrderDiscount,
				DiscountType: strPtr(DiscountPercent), DiscountValue: 120,
				StartsAt: now, EndsAt: later,
			},
			wantErr: true,
		},
		{
			name: "coupon missing code rejected",
			req: PromotionUpsertRequest{
				Name: "Kupon", PromoType: PromoCoupon,
				DiscountType: strPtr(DiscountNominal), DiscountValue: 5000,
				StartsAt: now, EndsAt: later,
			},
			wantErr: true,
		},
		{
			name: "bundle total qty < 2 rejected",
			req: PromotionUpsertRequest{
				Name: "Bundle", PromoType: PromoBundle,
				BundlePrice: i64Ptr(5000), BundleItems: []BundleItemInput{{ProductID: 101, Qty: 1}},
				StartsAt: now, EndsAt: later,
			},
			wantErr: true,
		},
		{
			name: "valid bundle",
			req: PromotionUpsertRequest{
				Name: "Paket Hemat", PromoType: PromoBundle,
				BundlePrice: i64Ptr(9000),
				BundleItems: []BundleItemInput{{ProductID: 101, Qty: 1}, {ProductID: 102, Qty: 1}},
				StartsAt:    now, EndsAt: later,
			},
		},
		{
			name: "schedule reversed rejected",
			req: PromotionUpsertRequest{
				Name: "Terbalik", PromoType: PromoOrderDiscount,
				DiscountType: strPtr(DiscountNominal), DiscountValue: 1000,
				StartsAt: later, EndsAt: now,
			},
			wantErr: true,
		},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			err := ValidatePromotionRequest(tc.req)
			if tc.wantErr && !errors.Is(err, ErrInvalidPromotion) {
				t.Fatalf("got err=%v, want ErrInvalidPromotion", err)
			}
			if !tc.wantErr && err != nil {
				t.Fatalf("unexpected err: %v", err)
			}
		})
	}
}

func TestEvaluatePromotions(t *testing.T) {
	now := time.Date(2026, 12, 27, 12, 0, 0, 0, time.UTC)
	past := now.Add(-24 * time.Hour)
	future := now.Add(24 * time.Hour)

	items := []PromoEvalItem{
		{ProductID: 101, Qty: 2, UnitPrice: 10000, IsTaxable: true},  // 20000
		{ProductID: 102, Qty: 1, UnitPrice: 15000, IsTaxable: false}, // 15000
	}

	promos := []Promotion{
		{
			ID: 1, Name: "Item 101 -1000", PromoType: PromoItemDiscount,
			DiscountType: strPtr(DiscountNominal), DiscountValue: 1000,
			TargetProductID: i64Ptr(101), StartsAt: past, EndsAt: future, IsActive: true,
		},
		{
			ID: 2, Name: "Item 101 -5% (kalah)", PromoType: PromoItemDiscount,
			DiscountType: strPtr(DiscountPercent), DiscountValue: 5,
			TargetProductID: i64Ptr(101), StartsAt: past, EndsAt: future, IsActive: true,
		},
		{
			ID: 3, Name: "Paket Hemat 101+102", PromoType: PromoBundle,
			BundlePrice: i64Ptr(20000),
			BundleItems: []BundleItem{{ProductID: 101, Qty: 1}, {ProductID: 102, Qty: 1}},
			StartsAt:    past, EndsAt: future, IsActive: true,
		},
		{
			ID: 4, Name: "Diskon Struk 10% max 2500", PromoType: PromoOrderDiscount,
			DiscountType: strPtr(DiscountPercent), DiscountValue: 10,
			MinSubtotal: 20000, MaxDiscount: i64Ptr(2500),
			StartsAt: past, EndsAt: future, IsActive: true,
		},
		{
			ID: 5, Name: "Kupon HEMAT3K", PromoType: PromoCoupon,
			DiscountType: strPtr(DiscountNominal), DiscountValue: 3000,
			CouponCode: strPtr("HEMAT3K"), MinSubtotal: 10000,
			StartsAt: past, EndsAt: future, IsActive: true,
		},
		{
			ID: 6, Name: "Kupon EXPIRED", PromoType: PromoCoupon,
			DiscountType: strPtr(DiscountNominal), DiscountValue: 5000,
			CouponCode: strPtr("OLD"), StartsAt: past.Add(-48 * time.Hour), EndsAt: past, IsActive: true,
		},
		{
			ID: 7, Name: "Kupon ITEM102", PromoType: PromoCoupon,
			DiscountType: strPtr(DiscountPercent), DiscountValue: 20,
			CouponCode: strPtr("DRINK20"), TargetProductID: i64Ptr(102),
			StartsAt: past, EndsAt: future, IsActive: true,
		},
	}

	// Item 101 picks best nominal (2000 vs 1000) -> lineSub 18000, tax round(18000*0.11)=1980.
	// Subtotal = 18000 + 15000 = 33000.
	// Bundle 101+102 normal = 10000+15000 = 25000, price 20000 -> saving 5000.
	// Remaining = 28000. Order 10% = 2800 -> capped at 2500.
	// Coupon HEMAT3K = 3000.
	// TotalOrderDiscount = 5000 + 2500 + 3000 = 10500.
	// Total = 33000 - 10500 + 1980 = 24480.
	eval, err := EvaluatePromotions(items, promos, "hemat3k", now)
	if err != nil {
		t.Fatalf("unexpected err: %v", err)
	}
	if eval.ItemDiscount != 2000 || eval.BundleDiscount != 5000 || eval.OrderDiscount != 2500 || eval.CouponDiscount != 3000 {
		t.Fatalf("unexpected discounts: item=%d bundle=%d order=%d coupon=%d", eval.ItemDiscount, eval.BundleDiscount, eval.OrderDiscount, eval.CouponDiscount)
	}
	if eval.Subtotal != 33000 || eval.Tax != 1980 || eval.Total != 24480 {
		t.Fatalf("unexpected totals: sub=%d tax=%d total=%d", eval.Subtotal, eval.Tax, eval.Total)
	}
	if eval.AppliedCoupon != "HEMAT3K" {
		t.Fatalf("applied coupon = %q, want HEMAT3K", eval.AppliedCoupon)
	}

	// Item-targeted coupon DRINK20: 20% of product 102 (15000) = 3000.
	itemCouponEval, err := EvaluatePromotions(items, promos, "DRINK20", now)
	if err != nil {
		t.Fatalf("item coupon err: %v", err)
	}
	if itemCouponEval.CouponDiscount != 3000 {
		t.Fatalf("item coupon discount = %d, want 3000", itemCouponEval.CouponDiscount)
	}

	// Expired coupon rejected.
	if _, err := EvaluatePromotions(items, promos, "OLD", now); !errors.Is(err, ErrInvalidCoupon) {
		t.Fatalf("expired coupon err=%v, want ErrInvalidCoupon", err)
	}
	// Missing coupon rejected.
	if _, err := EvaluatePromotions(items, promos, "NOPE", now); !errors.Is(err, ErrInvalidCoupon) {
		t.Fatalf("unknown coupon err=%v, want ErrInvalidCoupon", err)
	}
}

func TestEvaluatePromotionsBundleGreedyNoOverlap(t *testing.T) {
	now := time.Date(2026, 12, 27, 12, 0, 0, 0, time.UTC)
	items := []PromoEvalItem{
		{ProductID: 101, Qty: 2, UnitPrice: 10000, IsTaxable: false},
		{ProductID: 102, Qty: 1, UnitPrice: 10000, IsTaxable: false},
	}
	promos := []Promotion{
		{
			ID: 10, Name: "Hemat Kecil", PromoType: PromoBundle,
			BundlePrice: i64Ptr(18000), // saving 2000
			BundleItems: []BundleItem{{ProductID: 101, Qty: 1}, {ProductID: 102, Qty: 1}},
			StartsAt:    now.Add(-time.Hour), EndsAt: now.Add(time.Hour), IsActive: true,
		},
		{
			ID: 11, Name: "Hemat Besar", PromoType: PromoBundle,
			BundlePrice: i64Ptr(15000), // saving 5000 (picked first, consumes 101+102)
			BundleItems: []BundleItem{{ProductID: 101, Qty: 1}, {ProductID: 102, Qty: 1}},
			StartsAt:    now.Add(-time.Hour), EndsAt: now.Add(time.Hour), IsActive: true,
		},
	}

	eval, err := EvaluatePromotions(items, promos, "", now)
	if err != nil {
		t.Fatalf("unexpected err: %v", err)
	}
	if eval.BundleDiscount != 5000 {
		t.Fatalf("bundle discount = %d, want 5000 (no double counting)", eval.BundleDiscount)
	}
}
