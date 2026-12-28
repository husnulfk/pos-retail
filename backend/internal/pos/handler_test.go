package pos

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/gin-gonic/gin"

	"pos-retail/backend/internal/auth"
)

const testSecret = "0123456789abcdef0123456789abcdef"

type stubStore struct {
	products map[int64]Product
	idem     map[string]CheckoutResult
	movs     []StockMovement
	shifts   map[int64]Shift
	promos   map[int64]Promotion
	lastChk  CheckoutRequest
}

func newStubStore() *stubStore {
	bc := "8992775210011"
	return &stubStore{
		products: map[int64]Product{
			101: {ID: 101, CategoryID: 1, SKU: "MIN-001", Barcode: &bc, Name: "Aqua 600ml", Unit: "BTL", Price: 4000, StockQty: 10, IsTaxable: true, IsActive: true, UpdatedAt: time.Now()},
		},
		idem:   map[string]CheckoutResult{},
		shifts: map[int64]Shift{},
		promos: map[int64]Promotion{},
	}
}

func (s *stubStore) ListCategories(context.Context) ([]Category, error) {
	return []Category{{ID: 1, Code: "MINUMAN", Name: "Minuman", IsActive: true}}, nil
}
func (s *stubStore) CreateCategory(_ context.Context, _ CategoryCreateRequest) (int64, error) { return 2, nil }
func (s *stubStore) ListProducts(_ context.Context, _ ProductFilter) ([]Product, error) {
	return []Product{s.products[101]}, nil
}
func (s *stubStore) GetProduct(_ context.Context, id int64) (Product, error) {
	p, ok := s.products[id]
	if !ok {
		return Product{}, ErrNotFound
	}
	return p, nil
}
func (s *stubStore) CreateProduct(_ context.Context, req ProductUpsertRequest) (int64, error) {
	if req.SKU == "MIN-001" {
		return 0, ErrConflict
	}
	return 102, nil
}
func (s *stubStore) UpdateProduct(_ context.Context, id int64, _ ProductUpsertRequest) error {
	if _, ok := s.products[id]; !ok {
		return ErrNotFound
	}
	return nil
}
func (s *stubStore) AddProductBarcode(_ context.Context, _ int64, _ string) (int64, error) { return 50, nil }
func (s *stubStore) SyncCatalog(_ context.Context, _ *time.Time, _ int) ([]Product, error) {
	return []Product{s.products[101]}, nil
}
func (s *stubStore) Checkout(_ context.Context, key string, _ int64, req CheckoutRequest) (CheckoutResult, error) {
	if prev, ok := s.idem[key]; ok {
		prev.IsReplay = true
		return prev, nil
	}
	s.lastChk = req
	p := s.products[req.Items[0].ProductID]
	if p.StockQty < req.Items[0].Qty {
		return CheckoutResult{}, ErrInsufficientStock
	}
	total := p.Price*req.Items[0].Qty - req.Items[0].DiscountAmount - req.DiscountAmount
	if total < 0 {
		total = 0
	}
	if req.PaidAmount < total {
		return CheckoutResult{}, ErrInsufficientPayment
	}
	res := CheckoutResult{TransactionID: 9001, ReceiptNo: "INV-TEST-01", SubtotalAmount: p.Price * req.Items[0].Qty, TotalAmount: total, ChangeAmount: req.PaidAmount - total}
	s.idem[key] = res
	return res, nil
}
func (s *stubStore) RecordStockMovement(_ context.Context, userID int64, req StockMovementRequest) (StockMovementResult, error) {
	p, ok := s.products[req.ProductID]
	if !ok {
		return StockMovementResult{}, ErrNotFound
	}
	after := p.StockQty + req.QtyDelta
	if after < 0 {
		return StockMovementResult{}, ErrInsufficientStock
	}
	p.StockQty = after
	s.products[req.ProductID] = p
	s.movs = append(s.movs, StockMovement{ID: int64(len(s.movs) + 1), ProductID: req.ProductID, MovementType: req.MovementType, QtyDelta: req.QtyDelta, QtyAfter: after, CreatedBy: userID})
	return StockMovementResult{MovementID: int64(len(s.movs)), ProductID: req.ProductID, QtyAfter: after}, nil
}
func (s *stubStore) ListStockMovements(_ context.Context, _ int64, _ string, _ int) ([]StockMovement, error) {
	return s.movs, nil
}
func (s *stubStore) GetActiveShift(_ context.Context, cashierID int64) (*Shift, error) {
	sh, ok := s.shifts[cashierID]
	if !ok {
		return nil, nil
	}
	return &sh, nil
}
func (s *stubStore) OpenShift(_ context.Context, cashierID int64, req OpenShiftRequest) (Shift, error) {
	if sh, ok := s.shifts[cashierID]; ok {
		return sh, nil
	}
	sh := Shift{ID: 12, CashierID: cashierID, OpenedAt: time.Now(), OpeningCash: req.OpeningCash, Status: "OPEN"}
	s.shifts[cashierID] = sh
	return sh, nil
}
func (s *stubStore) CloseShift(_ context.Context, cashierID int64, req CloseShiftRequest) (CloseShiftResult, error) {
	sh, ok := s.shifts[cashierID]
	if !ok {
		return CloseShiftResult{}, ErrShiftNotOpen
	}
	delete(s.shifts, cashierID)
	expected := sh.OpeningCash
	return CloseShiftResult{
		ID:           sh.ID,
		CashierID:    cashierID,
		OpenedAt:     sh.OpenedAt,
		ClosedAt:     time.Now(),
		OpeningCash:  sh.OpeningCash,
		ExpectedCash: expected,
		ClosingCash:  req.ClosingCash,
		CashVariance: req.ClosingCash - expected,
		Status:       "CLOSED",
	}, nil
}
func (s *stubStore) ListPromotions(_ context.Context, activeOnly bool) ([]Promotion, error) {
	now := time.Now()
	out := make([]Promotion, 0, len(s.promos))
	for _, p := range s.promos {
		if activeOnly && (!p.IsActive || now.Before(p.StartsAt) || now.After(p.EndsAt)) {
			continue
		}
		out = append(out, p)
	}
	return out, nil
}
func (s *stubStore) GetPromotion(_ context.Context, id int64) (Promotion, error) {
	p, ok := s.promos[id]
	if !ok {
		return Promotion{}, ErrNotFound
	}
	return p, nil
}
func (s *stubStore) CreatePromotion(_ context.Context, _ int64, req PromotionUpsertRequest) (int64, error) {
	id := int64(len(s.promos) + 1)
	active := true
	if req.IsActive != nil {
		active = *req.IsActive
	}
	s.promos[id] = Promotion{
		ID: id, Name: req.Name, PromoType: req.PromoType,
		DiscountType: req.DiscountType, DiscountValue: req.DiscountValue,
		BundlePrice: req.BundlePrice, TargetProductID: req.TargetProductID,
		CouponCode: req.CouponCode, MinSubtotal: req.MinSubtotal, MaxDiscount: req.MaxDiscount,
		StartsAt: req.StartsAt, EndsAt: req.EndsAt, IsActive: active,
	}
	return id, nil
}
func (s *stubStore) UpdatePromotion(_ context.Context, id int64, req PromotionUpsertRequest) error {
	if _, ok := s.promos[id]; !ok {
		return ErrNotFound
	}
	active := true
	if req.IsActive != nil {
		active = *req.IsActive
	}
	s.promos[id] = Promotion{
		ID: id, Name: req.Name, PromoType: req.PromoType,
		DiscountType: req.DiscountType, DiscountValue: req.DiscountValue,
		BundlePrice: req.BundlePrice, TargetProductID: req.TargetProductID,
		CouponCode: req.CouponCode, MinSubtotal: req.MinSubtotal, MaxDiscount: req.MaxDiscount,
		StartsAt: req.StartsAt, EndsAt: req.EndsAt, IsActive: active,
	}
	return nil
}
func (s *stubStore) DeletePromotion(_ context.Context, id int64) error {
	if _, ok := s.promos[id]; !ok {
		return ErrNotFound
	}
	delete(s.promos, id)
	return nil
}
func (s *stubStore) GetDailySalesReport(_ context.Context, from, to time.Time) (DailySalesReport, error) {
	return DailySalesReport{
		From: from.Format("2006-01-02"), To: to.AddDate(0, 0, -1).Format("2006-01-02"),
		TransactionCount: 2, GrossSales: 100000, TotalDiscount: 5000, TotalTax: 11000, NetSales: 106000, AverageBasket: 53000,
		ByPaymentMethod: []PaymentMethodBreakdown{{PaymentMethod: "CASH", TransactionCount: 1, NetSales: 56000}},
		DailySeries:     []DailySalesPoint{{SalesDate: from.Format("2006-01-02"), TransactionCount: 2, GrossSales: 100000, TotalDiscount: 5000, NetSales: 106000}},
	}, nil
}
func (s *stubStore) GetProductMarginReport(_ context.Context, from, to time.Time, _ int) (ProductMarginReport, error) {
	return ProductMarginReport{
		From: from.Format("2006-01-02"), To: to.AddDate(0, 0, -1).Format("2006-01-02"),
		TotalRevenue: 100000, TotalCOGS: 70000, GrossProfit: 30000, GrossMarginPct: 30, TotalUnitsSold: 10,
		TopProducts:        []ProductPerformanceRow{{ProductID: 101, SKU: "MIN-001", Name: "Aqua 600ml", QtySold: 10, Revenue: 100000, COGS: 70000, GrossProfit: 30000, MarginPct: 30}},
		SlowMovingProducts: []SlowMovingProductRow{{ProductID: 102, SKU: "SNK-001", Name: "Chitato", StockQty: 40, QtySold: 0, StockValue: 340000}},
	}, nil
}
func (s *stubStore) GetPeakCashierReport(_ context.Context, from, to time.Time) (PeakCashierReport, error) {
	peak := 12
	return PeakCashierReport{
		From: from.Format("2006-01-02"), To: to.AddDate(0, 0, -1).Format("2006-01-02"), PeakHour: &peak,
		HourlyTraffic: []HourlyTrafficRow{{Hour: 12, TransactionCount: 3, NetSales: 90000}},
		Cashiers:      []CashierPerformanceRow{{CashierID: 3, Username: "kasir01", FullName: "Andi", TransactionCount: 3, NetSales: 90000, AverageBasket: 30000}},
	}, nil
}

func TestPOSHandlers(t *testing.T) {
	gin.SetMode(gin.TestMode)
	tm, _ := auth.NewTokenManager(testSecret, time.Hour)
	cashierTok, _, _ := tm.Sign(auth.User{ID: 3, Username: "kasir01", Role: auth.RoleCashier})
	spvTok, _, _ := tm.Sign(auth.User{ID: 2, Username: "spv01", Role: auth.RoleSupervisor})
	adminTok, _, _ := tm.Sign(auth.User{ID: 1, Username: "admin", Role: auth.RoleAdmin})

	r := gin.New()
	store := newStubStore()
	NewHandler(store).RegisterRoutes(r.Group("/api/v1"), tm)

	doReq := func(method, path, token, idemKey string, payload any) *httptest.ResponseRecorder {
		var body bytes.Buffer
		if payload != nil {
			_ = json.NewEncoder(&body).Encode(payload)
		}
		req := httptest.NewRequest(method, path, &body)
		req.Header.Set("Content-Type", "application/json")
		if token != "" {
			req.Header.Set("Authorization", "Bearer "+token)
		}
		if idemKey != "" {
			req.Header.Set("Idempotency-Key", idemKey)
		}
		rec := httptest.NewRecorder()
		r.ServeHTTP(rec, req)
		return rec
	}

	// 1. Shift open, current & close
	if rec := doReq(http.MethodGet, "/api/v1/shifts/current", cashierTok, "", nil); rec.Code != http.StatusOK {
		t.Fatalf("get current shift: got %d, want 200", rec.Code)
	}
	if rec := doReq(http.MethodPost, "/api/v1/shifts/open", cashierTok, "", map[string]any{"opening_cash": 200000}); rec.Code != http.StatusCreated {
		t.Fatalf("open shift: got %d, want 201 (%s)", rec.Code, rec.Body.String())
	}
	if rec := doReq(http.MethodPost, "/api/v1/shifts/close", cashierTok, "", map[string]any{"closing_cash": 200000}); rec.Code != http.StatusOK {
		t.Fatalf("close shift: got %d, want 200 (%s)", rec.Code, rec.Body.String())
	}
	if rec := doReq(http.MethodPost, "/api/v1/shifts/close", cashierTok, "", map[string]any{"closing_cash": 200000}); rec.Code != http.StatusConflict {
		t.Fatalf("close shift when none open: got %d, want 409", rec.Code)
	}

	// 2. Catalog sync & Product RBAC
	if rec := doReq(http.MethodGet, "/api/v1/catalog/sync", cashierTok, "", nil); rec.Code != http.StatusOK {
		t.Fatalf("catalog sync: got %d, want 200", rec.Code)
	}
	prodReq := map[string]any{"category_id": 1, "sku": "MIN-002", "name": "Aqua 1.5L", "unit": "BTL", "price": 7000}
	if rec := doReq(http.MethodPost, "/api/v1/products", cashierTok, "", prodReq); rec.Code != http.StatusForbidden {
		t.Fatalf("cashier create product: got %d, want 403", rec.Code)
	}
	if rec := doReq(http.MethodPost, "/api/v1/products", adminTok, "", prodReq); rec.Code != http.StatusCreated {
		t.Fatalf("admin create product: got %d, want 201", rec.Code)
	}

	// 2. Checkout ACID + Idempotency Key
	chkReq := map[string]any{
		"shift_id": 12, "payment_method": "CASH", "paid_amount": 10000,
		"items": []map[string]any{{"product_id": 101, "qty": 2}},
	}
	if rec := doReq(http.MethodPost, "/api/v1/transactions/checkout", cashierTok, "", chkReq); rec.Code != http.StatusBadRequest {
		t.Fatalf("missing idempotency key: got %d, want 400", rec.Code)
	}
	if rec := doReq(http.MethodPost, "/api/v1/transactions/checkout", cashierTok, "uuid-1", chkReq); rec.Code != http.StatusCreated {
		t.Fatalf("first checkout: got %d, want 201 (%s)", rec.Code, rec.Body.String())
	}
	if rec := doReq(http.MethodPost, "/api/v1/transactions/checkout", cashierTok, "uuid-1", chkReq); rec.Code != http.StatusOK {
		t.Fatalf("idempotent replay: got %d, want 200", rec.Code)
	}
	lowPay := map[string]any{
		"shift_id": 12, "payment_method": "CASH", "paid_amount": 1000,
		"items": []map[string]any{{"product_id": 101, "qty": 2}},
	}
	if rec := doReq(http.MethodPost, "/api/v1/transactions/checkout", cashierTok, "uuid-2", lowPay); rec.Code != http.StatusUnprocessableEntity {
		t.Fatalf("insufficient payment: got %d, want 422", rec.Code)
	}

	// 3. Stock Ledger (Opname / Return) + RBAC
	movReq := map[string]any{"product_id": 101, "ref_type": "OPNAME", "movement_type": "OPNAME", "qty_delta": 5, "notes": "Opname bulanan"}
	if rec := doReq(http.MethodPost, "/api/v1/stock/movements", cashierTok, "", movReq); rec.Code != http.StatusForbidden {
		t.Fatalf("cashier stock opname: got %d, want 403", rec.Code)
	}
	if rec := doReq(http.MethodPost, "/api/v1/stock/movements", spvTok, "", movReq); rec.Code != http.StatusCreated {
		t.Fatalf("supervisor stock opname: got %d, want 201 (%s)", rec.Code, rec.Body.String())
	}
	if rec := doReq(http.MethodGet, "/api/v1/stock/movements?product_id=101", spvTok, "", nil); rec.Code != http.StatusOK {
		t.Fatalf("list stock movements: got %d, want 200", rec.Code)
	}

	// 4. Promotions RBAC, Evaluate & Checkout Coupon Enforcement
	promoReq := map[string]any{
		"name": "Kupon Hemat 2K", "promo_type": "COUPON",
		"discount_type": "NOMINAL", "discount_value": 2000,
		"coupon_code": "HEMAT2K", "min_subtotal": 4000,
		"starts_at": time.Now().Add(-time.Hour).Format(time.RFC3339),
		"ends_at":   time.Now().Add(time.Hour).Format(time.RFC3339),
	}
	if rec := doReq(http.MethodPost, "/api/v1/promotions", cashierTok, "", promoReq); rec.Code != http.StatusForbidden {
		t.Fatalf("cashier create promo: got %d, want 403", rec.Code)
	}
	if rec := doReq(http.MethodPost, "/api/v1/promotions", adminTok, "", promoReq); rec.Code != http.StatusCreated {
		t.Fatalf("admin create promo: got %d, want 201 (%s)", rec.Code, rec.Body.String())
	}
	if rec := doReq(http.MethodGet, "/api/v1/promotions?active_only=true", cashierTok, "", nil); rec.Code != http.StatusOK {
		t.Fatalf("list active promos: got %d, want 200", rec.Code)
	}
	evalReq := map[string]any{"coupon_code": "HEMAT2K", "items": []map[string]any{{"product_id": 101, "qty": 2}}}
	if rec := doReq(http.MethodPost, "/api/v1/promotions/evaluate", cashierTok, "", evalReq); rec.Code != http.StatusOK {
		t.Fatalf("evaluate promo: got %d, want 200 (%s)", rec.Code, rec.Body.String())
	}
	badCouponChk := map[string]any{
		"shift_id": 12, "payment_method": "CASH", "paid_amount": 10000, "coupon_code": "INVALID",
		"items": []map[string]any{{"product_id": 101, "qty": 2}},
	}
	if rec := doReq(http.MethodPost, "/api/v1/transactions/checkout", cashierTok, "uuid-bad-cpn", badCouponChk); rec.Code != http.StatusUnprocessableEntity {
		t.Fatalf("invalid coupon checkout: got %d, want 422 (%s)", rec.Code, rec.Body.String())
	}
	goodCouponChk := map[string]any{
		"shift_id": 12, "payment_method": "CASH", "paid_amount": 10000, "coupon_code": "HEMAT2K",
		"items": []map[string]any{{"product_id": 101, "qty": 2}},
	}
	if rec := doReq(http.MethodPost, "/api/v1/transactions/checkout", cashierTok, "uuid-good-cpn", goodCouponChk); rec.Code != http.StatusCreated {
		t.Fatalf("valid coupon checkout: got %d, want 201 (%s)", rec.Code, rec.Body.String())
	}
	if store.lastChk.DiscountAmount != 2000 {
		t.Fatalf("checkout discount = %d, want 2000", store.lastChk.DiscountAmount)
	}

	// 5. Reports RBAC & Date Range Validation
	if rec := doReq(http.MethodGet, "/api/v1/reports/daily-sales", cashierTok, "", nil); rec.Code != http.StatusForbidden {
		t.Fatalf("cashier daily sales report: got %d, want 403", rec.Code)
	}
	if rec := doReq(http.MethodGet, "/api/v1/reports/daily-sales?from=2026-12-27&to=2026-12-20", adminTok, "", nil); rec.Code != http.StatusBadRequest {
		t.Fatalf("invalid date range: got %d, want 400", rec.Code)
	}
	for _, p := range []string{"/api/v1/reports/daily-sales", "/api/v1/reports/product-margin", "/api/v1/reports/peak-cashiers"} {
		if rec := doReq(http.MethodGet, p, spvTok, "", nil); rec.Code != http.StatusOK {
			t.Fatalf("supervisor GET %s: got %d, want 200 (%s)", p, rec.Code, rec.Body.String())
		}
		if rec := doReq(http.MethodGet, p, adminTok, "", nil); rec.Code != http.StatusOK {
			t.Fatalf("admin GET %s: got %d, want 200 (%s)", p, rec.Code, rec.Body.String())
		}
	}
}
