package pos

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/gin-gonic/gin"

	"pos-retail/backend/internal/auth"
)

const testSecret = "0123456789abcdef0123456789abcdef"

func TestPOSHandlers(t *testing.T) {
	gin.SetMode(gin.TestMode)
	tm, _ := auth.NewTokenManager(testSecret, time.Hour)
	cashierTok, _, _ := tm.Sign(auth.User{ID: 3, Username: "kasir01", Role: auth.RoleCashier})
	spvTok, _, _ := tm.Sign(auth.User{ID: 2, Username: "spv01", Role: auth.RoleSupervisor})
	adminTok, _, _ := tm.Sign(auth.User{ID: 1, Username: "admin", Role: auth.RoleAdmin})

	r := gin.New()
	store := newStubStore()
	authStore := newStubAuthStore()
	NewHandler(store, authStore).RegisterRoutes(r.Group("/api/v1"), tm)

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

	// 1. Shift open, current, cash movements & close
	if rec := doReq(http.MethodGet, "/api/v1/shifts/current", cashierTok, "", nil); rec.Code != http.StatusOK {
		t.Fatalf("get current shift: got %d, want 200", rec.Code)
	}
	if rec := doReq(http.MethodGet, "/api/v1/shifts/current/cash-movements", cashierTok, "", nil); rec.Code != http.StatusConflict {
		t.Fatalf("cash movements without open shift: got %d, want 409", rec.Code)
	}
	if rec := doReq(http.MethodGet, "/api/v1/shifts/current/cash-movements", "", "", nil); rec.Code != http.StatusUnauthorized {
		t.Fatalf("cash movements without token: got %d, want 401", rec.Code)
	}
	if rec := doReq(http.MethodPost, "/api/v1/shifts/open", cashierTok, "", map[string]any{"opening_cash": 200000}); rec.Code != http.StatusCreated {
		t.Fatalf("open shift: got %d, want 201 (%s)", rec.Code, rec.Body.String())
	}
	for _, bad := range []map[string]any{
		{"movement_type": "DROP", "amount": 10000, "reason": "Salah tipe"},
		{"movement_type": "CASH_IN", "amount": 0, "reason": "Nol"},
		{"movement_type": "CASH_OUT", "amount": 5000, "reason": "   "},
	} {
		if rec := doReq(http.MethodPost, "/api/v1/shifts/current/cash-movements", cashierTok, "", bad); rec.Code != http.StatusBadRequest {
			t.Fatalf("invalid cash movement %v: got %d, want 400 (%s)", bad, rec.Code, rec.Body.String())
		}
	}
	if rec := doReq(http.MethodPost, "/api/v1/shifts/current/cash-movements", cashierTok, "", map[string]any{"movement_type": "CASH_IN", "amount": 50000, "reason": "Tambah kembalian"}); rec.Code != http.StatusCreated {
		t.Fatalf("cash in: got %d, want 201 (%s)", rec.Code, rec.Body.String())
	}
	if rec := doReq(http.MethodPost, "/api/v1/shifts/current/cash-movements", spvTok, "", map[string]any{"movement_type": "CASH_OUT", "amount": 10000, "reason": "Spv test"}); rec.Code != http.StatusConflict {
		t.Fatalf("spv without own open shift: got %d, want 409", rec.Code)
	}
	if rec := doReq(http.MethodPost, "/api/v1/shifts/current/cash-movements", cashierTok, "", map[string]any{"movement_type": "CASH_OUT", "amount": 15000, "reason": "Beli kantong plastik"}); rec.Code != http.StatusCreated {
		t.Fatalf("cash out: got %d, want 201 (%s)", rec.Code, rec.Body.String())
	}
	if rec := doReq(http.MethodGet, "/api/v1/shifts/current/cash-movements", cashierTok, "", nil); rec.Code != http.StatusOK {
		t.Fatalf("list cash movements: got %d, want 200 (%s)", rec.Code, rec.Body.String())
	} else {
		var body struct {
			Data ShiftCashMovementsSummary `json:"data"`
		}
		if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
			t.Fatalf("decode cash movements: %v", err)
		}
		if body.Data.TotalCashIn != 50000 || body.Data.TotalCashOut != 15000 || body.Data.NetCash != 35000 || len(body.Data.Movements) != 2 {
			t.Fatalf("unexpected cash movement summary: %+v", body.Data)
		}
	}
	if rec := doReq(http.MethodPost, "/api/v1/shifts/close", cashierTok, "", map[string]any{"closing_cash": 230000}); rec.Code != http.StatusOK {
		t.Fatalf("close shift: got %d, want 200 (%s)", rec.Code, rec.Body.String())
	} else {
		var body struct {
			Data CloseShiftResult `json:"data"`
		}
		if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
			t.Fatalf("decode close shift: %v", err)
		}
		if body.Data.TotalCashIn != 50000 || body.Data.TotalCashOut != 15000 || body.Data.ExpectedCash != 235000 || body.Data.CashVariance != -5000 {
			t.Fatalf("unexpected close shift result: %+v", body.Data)
		}
	}
	if rec := doReq(http.MethodPost, "/api/v1/shifts/close", cashierTok, "", map[string]any{"closing_cash": 200000}); rec.Code != http.StatusConflict {
		t.Fatalf("close shift when none open: got %d, want 409", rec.Code)
	}
	for _, tok := range []string{spvTok, adminTok} {
		if rec := doReq(http.MethodPost, "/api/v1/shifts/open", tok, "", map[string]any{"opening_cash": 100000}); rec.Code != http.StatusCreated {
			t.Fatalf("role open shift: got %d, want 201", rec.Code)
		}
		if rec := doReq(http.MethodPost, "/api/v1/shifts/current/cash-movements", tok, "", map[string]any{"movement_type": "CASH_IN", "amount": 5000, "reason": "Tes role"}); rec.Code != http.StatusCreated {
			t.Fatalf("role cash movement: got %d, want 201", rec.Code)
		}
		if rec := doReq(http.MethodGet, "/api/v1/shifts/current/cash-movements", tok, "", nil); rec.Code != http.StatusOK {
			t.Fatalf("role list cash movements: got %d, want 200", rec.Code)
		}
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

	// 3. Checkout ACID + Idempotency Key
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

	// 4. Stock Ledger + RBAC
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

	// 5. Promotions RBAC, Evaluate & Checkout Coupon Enforcement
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

	// 6. Reports RBAC & Date Range Validation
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

	// 7. Transaction History, Void/Return & Supervisor PIN Override
	if rec := doReq(http.MethodGet, "/api/v1/transactions?shift_id=12&search=INV-TEST", cashierTok, "", nil); rec.Code != http.StatusOK {
		t.Fatalf("list transactions: got %d, want 200 (%s)", rec.Code, rec.Body.String())
	}
	if rec := doReq(http.MethodGet, "/api/v1/transactions/9001", cashierTok, "", nil); rec.Code != http.StatusOK {
		t.Fatalf("get transaction detail: got %d, want 200 (%s)", rec.Code, rec.Body.String())
	}
	if rec := doReq(http.MethodPost, "/api/v1/transactions/9001/void", cashierTok, "", map[string]any{"reason": "Salah scan"}); rec.Code != http.StatusForbidden {
		t.Fatalf("cashier void without override: got %d, want 403", rec.Code)
	}
	if rec := doReq(http.MethodPost, "/api/v1/transactions/9001/void", cashierTok, "", map[string]any{"reason": "Salah scan", "supervisor_username": "spv01", "supervisor_pin": "999999"}); rec.Code != http.StatusUnauthorized {
		t.Fatalf("cashier void wrong pin: got %d, want 401", rec.Code)
	}
	if rec := doReq(http.MethodPost, "/api/v1/transactions/9001/void", cashierTok, "", map[string]any{"reason": "Salah scan", "supervisor_username": "kasir01", "supervisor_pin": "123456"}); rec.Code != http.StatusForbidden {
		t.Fatalf("cashier void non-spv override: got %d, want 403", rec.Code)
	}

	stockBeforeRet := store.products[101].StockQty
	if rec := doReq(http.MethodPost, "/api/v1/transactions/9001/return", cashierTok, "", map[string]any{
		"reason": "Rusak 1", "supervisor_username": "spv01", "supervisor_pin": "222222",
		"items": []map[string]any{{"product_id": 101, "qty": 1}},
	}); rec.Code != http.StatusOK {
		t.Fatalf("partial return with override: got %d, want 200 (%s)", rec.Code, rec.Body.String())
	}
	if store.products[101].StockQty != stockBeforeRet+1 || store.trxs[9001].Status != "COMPLETED" {
		t.Fatalf("unexpected state after partial return: stock=%d status=%s", store.products[101].StockQty, store.trxs[9001].Status)
	}
	if rec := doReq(http.MethodPost, "/api/v1/transactions/9001/return", spvTok, "", map[string]any{
		"reason": "Kelebihan", "items": []map[string]any{{"product_id": 101, "qty": 2}},
	}); rec.Code != http.StatusBadRequest {
		t.Fatalf("over return: got %d, want 400", rec.Code)
	}
	if rec := doReq(http.MethodPost, "/api/v1/transactions/9001/void", spvTok, "", map[string]any{"reason": "Telat void"}); rec.Code != http.StatusConflict {
		t.Fatalf("void after return: got %d, want 409", rec.Code)
	}
	if rec := doReq(http.MethodPost, "/api/v1/transactions/9001/return", spvTok, "", map[string]any{
		"reason": "Retur sisa", "items": []map[string]any{{"product_id": 101, "qty": 1}},
	}); rec.Code != http.StatusOK {
		t.Fatalf("full remaining return: got %d, want 200 (%s)", rec.Code, rec.Body.String())
	}
	if store.trxs[9001].Status != "REFUNDED" {
		t.Fatalf("status after full return = %s, want REFUNDED", store.trxs[9001].Status)
	}

	stockBeforeVoid := store.products[101].StockQty
	if rec := doReq(http.MethodPost, "/api/v1/transactions/9002/void", cashierTok, "", map[string]any{
		"reason": "Batal beli", "supervisor_username": "spv01", "supervisor_pin": "222222",
	}); rec.Code != http.StatusOK {
		t.Fatalf("cashier void valid override: got %d, want 200 (%s)", rec.Code, rec.Body.String())
	}
	if store.products[101].StockQty != stockBeforeVoid+2 {
		t.Fatalf("stock after void = %d, want %d", store.products[101].StockQty, stockBeforeVoid+2)
	}
	if rec := doReq(http.MethodPost, "/api/v1/transactions/9002/void", adminTok, "", map[string]any{"reason": "Double void"}); rec.Code != http.StatusConflict {
		t.Fatalf("double void: got %d, want 409", rec.Code)
	}
}
