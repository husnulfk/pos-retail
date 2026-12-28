package pos

import (
	"context"
	"strings"
	"time"

	"pos-retail/backend/internal/auth"
)

type stubStore struct {
	products map[int64]Product
	idem     map[string]CheckoutResult
	movs     []StockMovement
	shifts   map[int64]Shift
	cashMovs map[int64][]ShiftCashMovement
	promos   map[int64]Promotion
	trxs     map[int64]TransactionDetail
	nextTrx  int64
	lastChk  CheckoutRequest
}

type stubAuthStore struct {
	users  map[string]auth.User
	events []string
}

func newStubAuthStore() *stubAuthStore {
	spvHash, _ := auth.HashPassword("222222")
	adminHash, _ := auth.HashPassword("111111")
	cashierHash, _ := auth.HashPassword("123456")
	return &stubAuthStore{
		users: map[string]auth.User{
			"spv01":   {ID: 2, Username: "spv01", FullName: "Siti Rahma", PinHash: spvHash, Role: auth.RoleSupervisor, IsActive: true},
			"admin":   {ID: 1, Username: "admin", FullName: "Budi Santoso", PinHash: adminHash, Role: auth.RoleAdmin, IsActive: true},
			"kasir01": {ID: 3, Username: "kasir01", FullName: "Andi Pratama", PinHash: cashierHash, Role: auth.RoleCashier, IsActive: true},
		},
	}
}

func (s *stubAuthStore) GetUserByUsername(_ context.Context, username string) (auth.User, error) {
	u, ok := s.users[strings.ToLower(strings.TrimSpace(username))]
	if !ok {
		return auth.User{}, auth.ErrUserNotFound
	}
	return u, nil
}

func (s *stubAuthStore) LogAuthEvent(_ context.Context, _ int64, action, details string) error {
	s.events = append(s.events, action+":"+details)
	return nil
}

func newStubStore() *stubStore {
	bc := "8992775210011"
	return &stubStore{
		products: map[int64]Product{
			101: {ID: 101, CategoryID: 1, SKU: "MIN-001", Barcode: &bc, Name: "Aqua 600ml", Unit: "BTL", Price: 4000, StockQty: 10, IsTaxable: true, IsActive: true, UpdatedAt: time.Now()},
		},
		idem:     map[string]CheckoutResult{},
		shifts:   map[int64]Shift{},
		cashMovs: map[int64][]ShiftCashMovement{},
		promos:   map[int64]Promotion{},
		trxs:     map[int64]TransactionDetail{},
		nextTrx:  9001,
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
func (s *stubStore) GetProductsByIDs(_ context.Context, ids []int64) (map[int64]Product, error) {
	out := make(map[int64]Product, len(ids))
	for _, id := range ids {
		if p, ok := s.products[id]; ok {
			out[id] = p
		}
	}
	return out, nil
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
	res := CheckoutResult{TransactionID: s.nextTrx, ReceiptNo: "INV-TEST-01", SubtotalAmount: p.Price * req.Items[0].Qty, TotalAmount: total, ChangeAmount: req.PaidAmount - total}
	s.nextTrx++
	p.StockQty -= req.Items[0].Qty
	s.products[req.Items[0].ProductID] = p
	s.trxs[res.TransactionID] = TransactionDetail{
		TransactionSummary: TransactionSummary{
			ID: res.TransactionID, ReceiptNo: res.ReceiptNo, ShiftID: req.ShiftID, CashierID: 3, CashierName: "Andi Pratama",
			SubtotalAmount: res.SubtotalAmount, DiscountAmount: req.DiscountAmount, TaxAmount: 0, TotalAmount: total,
			PaidAmount: req.PaidAmount, ChangeAmount: res.ChangeAmount, PaymentMethod: req.PaymentMethod, Status: "COMPLETED", CreatedAt: time.Now(),
		},
		Items: []TransactionItem{
			{ID: 1, ProductID: p.ID, ProductName: p.Name, Qty: req.Items[0].Qty, UnitPrice: p.Price, DiscountAmount: req.Items[0].DiscountAmount, Subtotal: p.Price*req.Items[0].Qty - req.Items[0].DiscountAmount},
		},
		Returns: []TransactionReturnRecord{},
	}
	s.idem[key] = res
	return res, nil
}
func (s *stubStore) ListTransactions(_ context.Context, f TransactionFilter) ([]TransactionSummary, error) {
	out := []TransactionSummary{}
	for _, d := range s.trxs {
		if f.ShiftID > 0 && d.ShiftID != f.ShiftID {
			continue
		}
		if f.Status != "" && d.Status != f.Status {
			continue
		}
		if f.Search != "" && !strings.Contains(strings.ToUpper(d.ReceiptNo), strings.ToUpper(strings.TrimSpace(f.Search))) {
			continue
		}
		out = append(out, d.TransactionSummary)
	}
	return out, nil
}
func (s *stubStore) GetTransactionDetail(_ context.Context, id int64) (TransactionDetail, error) {
	d, ok := s.trxs[id]
	if !ok {
		return TransactionDetail{}, ErrNotFound
	}
	return d, nil
}
func (s *stubStore) VoidTransaction(_ context.Context, id, approvedBy int64, reason string) (VoidTransactionResult, error) {
	d, ok := s.trxs[id]
	if !ok {
		return VoidTransactionResult{}, ErrNotFound
	}
	if d.Status != "COMPLETED" || len(d.Returns) > 0 {
		return VoidTransactionResult{}, ErrInvalidTransactionStatus
	}
	now := time.Now()
	d.Status = "VOIDED"
	d.VoidedBy = &approvedBy
	d.VoidedAt = &now
	d.VoidReason = &reason
	for _, it := range d.Items {
		p := s.products[it.ProductID]
		p.StockQty += it.Qty
		s.products[it.ProductID] = p
	}
	s.trxs[id] = d
	return VoidTransactionResult{TransactionID: id, ReceiptNo: d.ReceiptNo, Status: "VOIDED", ApprovedBy: approvedBy, Reason: reason}, nil
}
func (s *stubStore) ReturnTransaction(_ context.Context, id, approvedBy, processedBy int64, req ReturnTransactionRequest) (ReturnTransactionResult, error) {
	d, ok := s.trxs[id]
	if !ok {
		return ReturnTransactionResult{}, ErrNotFound
	}
	if d.Status != "COMPLETED" {
		return ReturnTransactionResult{}, ErrInvalidTransactionStatus
	}
	var refund int64
	for _, ri := range req.Items {
		found := false
		for i := range d.Items {
			if d.Items[i].ProductID == ri.ProductID {
				found = true
				if d.Items[i].ReturnedQty+ri.Qty > d.Items[i].Qty {
					return ReturnTransactionResult{}, ErrInvalidMovement
				}
				d.Items[i].ReturnedQty += ri.Qty
				refund += (d.Items[i].Subtotal * ri.Qty) / d.Items[i].Qty
				p := s.products[ri.ProductID]
				p.StockQty += ri.Qty
				s.products[ri.ProductID] = p
				break
			}
		}
		if !found {
			return ReturnTransactionResult{}, ErrNotFound
		}
	}
	allReturned := true
	for _, it := range d.Items {
		if it.ReturnedQty < it.Qty {
			allReturned = false
		}
	}
	d.ReturnedAmount += refund
	retID := int64(len(d.Returns) + 1)
	d.Returns = append(d.Returns, TransactionReturnRecord{
		ID: retID, ApprovedBy: approvedBy, ApprovedByName: "Approver", ProcessedBy: processedBy,
		RefundAmount: refund, Reason: req.Reason, CreatedAt: time.Now(),
	})
	if allReturned {
		d.Status = "REFUNDED"
	}
	s.trxs[id] = d
	return ReturnTransactionResult{
		ReturnID: retID, TransactionID: id, ReceiptNo: d.ReceiptNo, RefundAmount: refund,
		Status: d.Status, ApprovedBy: approvedBy, Reason: req.Reason,
	}, nil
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
	var totalIn, totalOut int64
	for _, m := range s.cashMovs[sh.ID] {
		if m.MovementType == CashMovementIn {
			totalIn += m.Amount
		} else if m.MovementType == CashMovementOut {
			totalOut += m.Amount
		}
	}
	delete(s.shifts, cashierID)
	expected := sh.OpeningCash + totalIn - totalOut
	return CloseShiftResult{
		ID: sh.ID, CashierID: cashierID, OpenedAt: sh.OpenedAt, ClosedAt: time.Now(),
		OpeningCash: sh.OpeningCash, TotalCashIn: totalIn, TotalCashOut: totalOut,
		ExpectedCash: expected, ClosingCash: req.ClosingCash, CashVariance: req.ClosingCash - expected, Status: "CLOSED",
	}, nil
}
func (s *stubStore) ListShiftCashMovements(_ context.Context, cashierID int64) (ShiftCashMovementsSummary, error) {
	sh, ok := s.shifts[cashierID]
	if !ok {
		return ShiftCashMovementsSummary{}, ErrShiftNotOpen
	}
	rows := s.cashMovs[sh.ID]
	if rows == nil {
		rows = []ShiftCashMovement{}
	}
	var totalIn, totalOut int64
	for _, m := range rows {
		if m.MovementType == CashMovementIn {
			totalIn += m.Amount
		} else if m.MovementType == CashMovementOut {
			totalOut += m.Amount
		}
	}
	return ShiftCashMovementsSummary{ShiftID: sh.ID, TotalCashIn: totalIn, TotalCashOut: totalOut, NetCash: totalIn - totalOut, Movements: rows}, nil
}
func (s *stubStore) RecordShiftCashMovement(_ context.Context, cashierID int64, req ShiftCashMovementRequest) (ShiftCashMovement, error) {
	sh, ok := s.shifts[cashierID]
	if !ok {
		return ShiftCashMovement{}, ErrShiftNotOpen
	}
	rows := s.cashMovs[sh.ID]
	mov := ShiftCashMovement{ID: int64(len(rows) + 1), ShiftID: sh.ID, UserID: cashierID, MovementType: req.MovementType, Amount: req.Amount, Reason: req.Reason, CreatedAt: time.Now()}
	s.cashMovs[sh.ID] = append([]ShiftCashMovement{mov}, rows...)
	return mov, nil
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
	active := req.IsActive == nil || *req.IsActive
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
	active := req.IsActive == nil || *req.IsActive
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
