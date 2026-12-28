package pos

import (
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"strings"
	"time"

	"github.com/jmoiron/sqlx"
	go_ora "github.com/sijms/go-ora/v2"
)

type Store interface {
	ListCategories(ctx context.Context) ([]Category, error)
	CreateCategory(ctx context.Context, req CategoryCreateRequest) (int64, error)

	ListProducts(ctx context.Context, filter ProductFilter) ([]Product, error)
	GetProduct(ctx context.Context, id int64) (Product, error)
	CreateProduct(ctx context.Context, req ProductUpsertRequest) (int64, error)
	UpdateProduct(ctx context.Context, id int64, req ProductUpsertRequest) error
	AddProductBarcode(ctx context.Context, productID int64, barcode string) (int64, error)
	SyncCatalog(ctx context.Context, updatedSince *time.Time, limit int) ([]Product, error)

	Checkout(ctx context.Context, idempotencyKey string, cashierID int64, req CheckoutRequest) (CheckoutResult, error)
	ListTransactions(ctx context.Context, filter TransactionFilter) ([]TransactionSummary, error)
	GetTransactionDetail(ctx context.Context, id int64) (TransactionDetail, error)
	VoidTransaction(ctx context.Context, id, approvedBy int64, reason string) (VoidTransactionResult, error)
	ReturnTransaction(ctx context.Context, id, approvedBy, processedBy int64, req ReturnTransactionRequest) (ReturnTransactionResult, error)

	RecordStockMovement(ctx context.Context, userID int64, req StockMovementRequest) (StockMovementResult, error)
	ListStockMovements(ctx context.Context, productID int64, movementType string, limit int) ([]StockMovement, error)

	GetActiveShift(ctx context.Context, cashierID int64) (*Shift, error)
	OpenShift(ctx context.Context, cashierID int64, req OpenShiftRequest) (Shift, error)
	CloseShift(ctx context.Context, cashierID int64, req CloseShiftRequest) (CloseShiftResult, error)
	ListShiftCashMovements(ctx context.Context, cashierID int64) (ShiftCashMovementsSummary, error)
	RecordShiftCashMovement(ctx context.Context, cashierID int64, req ShiftCashMovementRequest) (ShiftCashMovement, error)

	ListPromotions(ctx context.Context, activeOnly bool) ([]Promotion, error)
	GetPromotion(ctx context.Context, id int64) (Promotion, error)
	CreatePromotion(ctx context.Context, userID int64, req PromotionUpsertRequest) (int64, error)
	UpdatePromotion(ctx context.Context, id int64, req PromotionUpsertRequest) error
	DeletePromotion(ctx context.Context, id int64) error

	GetDailySalesReport(ctx context.Context, from, to time.Time) (DailySalesReport, error)
	GetProductMarginReport(ctx context.Context, from, to time.Time, limit int) (ProductMarginReport, error)
	GetPeakCashierReport(ctx context.Context, from, to time.Time) (PeakCashierReport, error)
}

type OracleStore struct {
	db *sqlx.DB
}

func NewOracleStore(db *sqlx.DB) *OracleStore {
	return &OracleStore{db: db}
}

func (s *OracleStore) ListCategories(ctx context.Context) ([]Category, error) {
	var rows []Category
	err := s.db.SelectContext(ctx, &rows,
		`SELECT id, code, name, is_active FROM categories WHERE is_active = 1 ORDER BY name ASC`,
	)
	if rows == nil {
		rows = []Category{}
	}
	return rows, err
}

func (s *OracleStore) CreateCategory(ctx context.Context, req CategoryCreateRequest) (int64, error) {
	var id int64
	_, err := s.db.ExecContext(ctx,
		`BEGIN sp_category_create(:1, :2, :3); END;`,
		req.Code, req.Name, sql.Out{Dest: &id},
	)
	return id, mapOracleErr(err)
}

func (s *OracleStore) ListProducts(ctx context.Context, f ProductFilter) ([]Product, error) {
	limit := clampLimit(f.Limit, 50, 200)
	var (
		conds []string
		args  []any
	)
	if q := strings.TrimSpace(f.Query); q != "" {
		like := "%" + strings.ToUpper(q) + "%"
		args = append(args, like, like, q)
		n := len(args)
		conds = append(conds, fmt.Sprintf("(UPPER(p.name) LIKE :%d OR UPPER(p.sku) LIKE :%d OR p.barcode = :%d)", n-2, n-1, n))
	}
	if f.CategoryID > 0 {
		args = append(args, f.CategoryID)
		conds = append(conds, fmt.Sprintf("p.category_id = :%d", len(args)))
	}
	if f.LowStock {
		conds = append(conds, "p.stock_qty <= p.min_stock_qty")
	}

	where := ""
	if len(conds) > 0 {
		where = "WHERE " + strings.Join(conds, " AND ")
	}
	args = append(args, limit)
	query := fmt.Sprintf(`
		SELECT p.id, p.category_id, p.sku, p.barcode, p.name, p.unit,
		       p.cost_price, p.price, p.stock_qty, p.min_stock_qty,
		       p.is_taxable, p.is_active, p.updated_at
		  FROM products p
		  %s
		 ORDER BY p.name ASC
		 FETCH FIRST :%d ROWS ONLY`, where, len(args))

	var rows []Product
	if err := s.db.SelectContext(ctx, &rows, query, args...); err != nil {
		return nil, err
	}
	if rows == nil {
		rows = []Product{}
	}
	return rows, nil
}

func (s *OracleStore) GetProduct(ctx context.Context, id int64) (Product, error) {
	var p Product
	err := s.db.GetContext(ctx, &p, `
		SELECT id, category_id, sku, barcode, name, unit,
		       cost_price, price, stock_qty, min_stock_qty,
		       is_taxable, is_active, updated_at
		  FROM products WHERE id = :1`, id)
	if err == sql.ErrNoRows {
		return Product{}, ErrNotFound
	}
	if err != nil {
		return Product{}, err
	}

	var alts []string
	if err := s.db.SelectContext(ctx, &alts,
		`SELECT barcode FROM product_barcodes WHERE product_id = :1 AND is_primary = 0 ORDER BY id ASC`, id,
	); err != nil {
		return Product{}, err
	}
	p.AltBarcodes = alts
	return p, nil
}

func (s *OracleStore) CreateProduct(ctx context.Context, req ProductUpsertRequest) (int64, error) {
	var id int64
	_, err := s.db.ExecContext(ctx,
		`BEGIN sp_product_create(:1, :2, :3, :4, :5, :6, :7, :8, :9, :10); END;`,
		req.CategoryID, req.SKU, nullableStr(req.Barcode), req.Name, req.Unit,
		req.CostPrice, req.Price, req.MinStockQty, boolToInt(req.IsTaxable, true),
		sql.Out{Dest: &id},
	)
	return id, mapOracleErr(err)
}

func (s *OracleStore) UpdateProduct(ctx context.Context, id int64, req ProductUpsertRequest) error {
	_, err := s.db.ExecContext(ctx,
		`BEGIN sp_product_update(:1, :2, :3, :4, :5, :6, :7, :8, :9, :10, :11); END;`,
		id, req.CategoryID, req.SKU, nullableStr(req.Barcode), req.Name, req.Unit,
		req.CostPrice, req.Price, req.MinStockQty, boolToInt(req.IsTaxable, true), boolToInt(req.IsActive, true),
	)
	return mapOracleErr(err)
}

func (s *OracleStore) AddProductBarcode(ctx context.Context, productID int64, barcode string) (int64, error) {
	var id int64
	_, err := s.db.ExecContext(ctx,
		`BEGIN sp_product_add_barcode(:1, :2, :3); END;`,
		productID, barcode, sql.Out{Dest: &id},
	)
	return id, mapOracleErr(err)
}

func (s *OracleStore) SyncCatalog(ctx context.Context, updatedSince *time.Time, limit int) ([]Product, error) {
	limit = clampLimit(limit, 500, 2000)

	type syncRow struct {
		Product
		AltCSV sql.NullString `db:"ALT_BARCODES"`
	}

	var (
		rows []syncRow
		err  error
	)
	baseSQL := `
		SELECT p.id, p.category_id, p.sku, p.barcode, p.name, p.unit,
		       p.cost_price, p.price, p.stock_qty, p.min_stock_qty,
		       p.is_taxable, p.is_active, p.updated_at,
		       (SELECT LISTAGG(pb.barcode, ',') WITHIN GROUP (ORDER BY pb.id)
		          FROM product_barcodes pb
		         WHERE pb.product_id = p.id AND pb.is_primary = 0) AS alt_barcodes
		  FROM products p`

	if updatedSince != nil {
		err = s.db.SelectContext(ctx, &rows,
			baseSQL+` WHERE p.updated_at > :1 ORDER BY p.updated_at ASC FETCH FIRST :2 ROWS ONLY`,
			*updatedSince, limit,
		)
	} else {
		err = s.db.SelectContext(ctx, &rows,
			baseSQL+` ORDER BY p.updated_at ASC FETCH FIRST :1 ROWS ONLY`,
			limit,
		)
	}
	if err != nil {
		return nil, err
	}

	out := make([]Product, 0, len(rows))
	for _, r := range rows {
		p := r.Product
		if r.AltCSV.Valid && r.AltCSV.String != "" {
			p.AltBarcodes = strings.Split(r.AltCSV.String, ",")
		} else {
			p.AltBarcodes = []string{}
		}
		out = append(out, p)
	}
	return out, nil
}

func (s *OracleStore) Checkout(ctx context.Context, idempotencyKey string, cashierID int64, req CheckoutRequest) (CheckoutResult, error) {
	itemsJSON, err := json.Marshal(req.Items)
	if err != nil {
		return CheckoutResult{}, fmt.Errorf("marshal checkout items: %w", err)
	}

	var (
		res      CheckoutResult
		isReplay int64
	)
	_, err = s.db.ExecContext(ctx,
		`BEGIN sp_checkout_process(:1, :2, :3, :4, :5, :6, :7, :8, :9, :10, :11, :12, :13, :14, :15, :16); END;`,
		idempotencyKey, req.ShiftID, cashierID, req.PaymentMethod,
		req.PaidAmount, req.DiscountAmount, req.Notes, string(itemsJSON),
		sql.Out{Dest: &res.TransactionID},
		go_ora.Out{Dest: &res.ReceiptNo, Size: 64},
		sql.Out{Dest: &res.SubtotalAmount},
		sql.Out{Dest: &res.TaxAmount},
		sql.Out{Dest: &res.RoundingAmount},
		sql.Out{Dest: &res.TotalAmount},
		sql.Out{Dest: &res.ChangeAmount},
		sql.Out{Dest: &isReplay},
	)
	if err != nil {
		return CheckoutResult{}, mapOracleErr(err)
	}
	res.IsReplay = isReplay == 1
	return res, nil
}

func (s *OracleStore) ListTransactions(ctx context.Context, f TransactionFilter) ([]TransactionSummary, error) {
	limit := clampLimit(f.Limit, 50, 200)
	var (
		conds []string
		args  []any
	)
	if f.From != nil {
		args = append(args, *f.From)
		conds = append(conds, fmt.Sprintf("t.created_at >= :%d", len(args)))
	}
	if f.To != nil {
		args = append(args, *f.To)
		conds = append(conds, fmt.Sprintf("t.created_at < :%d", len(args)))
	}
	if f.ShiftID > 0 {
		args = append(args, f.ShiftID)
		conds = append(conds, fmt.Sprintf("t.shift_id = :%d", len(args)))
	}
	if st := strings.ToUpper(strings.TrimSpace(f.Status)); st != "" {
		args = append(args, st)
		conds = append(conds, fmt.Sprintf("t.status = :%d", len(args)))
	}
	if q := strings.TrimSpace(f.Search); q != "" {
		args = append(args, "%"+strings.ToUpper(q)+"%")
		conds = append(conds, fmt.Sprintf("UPPER(t.receipt_no) LIKE :%d", len(args)))
	}

	where := ""
	if len(conds) > 0 {
		where = "WHERE " + strings.Join(conds, " AND ")
	}
	args = append(args, limit)
	query := fmt.Sprintf(`
		SELECT t.id, t.receipt_no, t.shift_id, t.cashier_id, u.full_name AS cashier_name,
		       t.subtotal_amount, t.discount_amount, t.tax_amount, t.rounding_amount,
		       t.total_amount, t.paid_amount, t.change_amount, t.payment_method, t.status,
		       NVL((SELECT SUM(r.refund_amount) FROM transaction_returns r WHERE r.transaction_id = t.id), 0) AS returned_amount,
		       t.voided_by, t.voided_at, t.void_reason, t.notes, t.created_at
		  FROM transactions t
		  JOIN users u ON u.id = t.cashier_id
		  %s
		 ORDER BY t.created_at DESC, t.id DESC
		 FETCH FIRST :%d ROWS ONLY`, where, len(args))

	var rows []TransactionSummary
	if err := s.db.SelectContext(ctx, &rows, query, args...); err != nil {
		return nil, err
	}
	if rows == nil {
		rows = []TransactionSummary{}
	}
	return rows, nil
}

func (s *OracleStore) GetTransactionDetail(ctx context.Context, id int64) (TransactionDetail, error) {
	var header TransactionSummary
	err := s.db.GetContext(ctx, &header, `
		SELECT t.id, t.receipt_no, t.shift_id, t.cashier_id, u.full_name AS cashier_name,
		       t.subtotal_amount, t.discount_amount, t.tax_amount, t.rounding_amount,
		       t.total_amount, t.paid_amount, t.change_amount, t.payment_method, t.status,
		       NVL((SELECT SUM(r.refund_amount) FROM transaction_returns r WHERE r.transaction_id = t.id), 0) AS returned_amount,
		       t.voided_by, t.voided_at, t.void_reason, t.notes, t.created_at
		  FROM transactions t
		  JOIN users u ON u.id = t.cashier_id
		 WHERE t.id = :1`, id)
	if err == sql.ErrNoRows {
		return TransactionDetail{}, ErrNotFound
	}
	if err != nil {
		return TransactionDetail{}, err
	}

	var items []TransactionItem
	if err := s.db.SelectContext(ctx, &items, `
		SELECT ti.id, ti.product_id, ti.product_name_snapshot, ti.qty,
		       NVL((SELECT SUM(tri.qty)
		              FROM transaction_return_items tri
		             WHERE tri.transaction_id = ti.transaction_id
		               AND tri.product_id = ti.product_id), 0) AS returned_qty,
		       ti.unit_price_snapshot, ti.discount_amount, ti.tax_amount, ti.subtotal
		  FROM transaction_items ti
		 WHERE ti.transaction_id = :1
		 ORDER BY ti.id ASC`, id); err != nil {
		return TransactionDetail{}, err
	}
	if items == nil {
		items = []TransactionItem{}
	}

	var returns []TransactionReturnRecord
	if err := s.db.SelectContext(ctx, &returns, `
		SELECT r.id, r.approved_by, u.full_name AS approved_by_name, r.processed_by,
		       r.refund_amount, r.reason, r.created_at
		  FROM transaction_returns r
		  JOIN users u ON u.id = r.approved_by
		 WHERE r.transaction_id = :1
		 ORDER BY r.created_at DESC, r.id DESC`, id); err != nil {
		return TransactionDetail{}, err
	}
	if returns == nil {
		returns = []TransactionReturnRecord{}
	}

	return TransactionDetail{
		TransactionSummary: header,
		Items:              items,
		Returns:            returns,
	}, nil
}

func (s *OracleStore) VoidTransaction(ctx context.Context, id, approvedBy int64, reason string) (VoidTransactionResult, error) {
	var receiptNo string
	_, err := s.db.ExecContext(ctx,
		`BEGIN sp_transaction_void(:1, :2, :3, :4); END;`,
		id, approvedBy, strings.TrimSpace(reason),
		go_ora.Out{Dest: &receiptNo, Size: 64},
	)
	if err != nil {
		return VoidTransactionResult{}, mapOracleErr(err)
	}
	return VoidTransactionResult{
		TransactionID: id,
		ReceiptNo:     receiptNo,
		Status:        "VOIDED",
		ApprovedBy:    approvedBy,
		Reason:        strings.TrimSpace(reason),
	}, nil
}

func (s *OracleStore) ReturnTransaction(ctx context.Context, id, approvedBy, processedBy int64, req ReturnTransactionRequest) (ReturnTransactionResult, error) {
	itemsJSON, err := json.Marshal(req.Items)
	if err != nil {
		return ReturnTransactionResult{}, fmt.Errorf("marshal return items: %w", err)
	}

	var (
		returnID     int64
		receiptNo    string
		refundAmount int64
		newStatus    string
	)
	_, err = s.db.ExecContext(ctx,
		`BEGIN sp_transaction_return(:1, :2, :3, :4, :5, :6, :7, :8, :9); END;`,
		id, approvedBy, processedBy, strings.TrimSpace(req.Reason), string(itemsJSON),
		sql.Out{Dest: &returnID},
		go_ora.Out{Dest: &receiptNo, Size: 64},
		sql.Out{Dest: &refundAmount},
		go_ora.Out{Dest: &newStatus, Size: 32},
	)
	if err != nil {
		return ReturnTransactionResult{}, mapOracleErr(err)
	}
	return ReturnTransactionResult{
		ReturnID:      returnID,
		TransactionID: id,
		ReceiptNo:     receiptNo,
		RefundAmount:  refundAmount,
		Status:        newStatus,
		ApprovedBy:    approvedBy,
		Reason:        strings.TrimSpace(req.Reason),
	}, nil
}

func (s *OracleStore) RecordStockMovement(ctx context.Context, userID int64, req StockMovementRequest) (StockMovementResult, error) {
	var (
		movID    int64
		qtyAfter int64
		refID    any
	)
	if req.RefID != nil {
		refID = *req.RefID
	}
	_, err := s.db.ExecContext(ctx,
		`BEGIN sp_stock_record_movement(:1, :2, :3, :4, :5, :6, :7, :8, :9); END;`,
		req.ProductID, req.RefType, refID, req.MovementType, req.QtyDelta, userID, req.Notes,
		sql.Out{Dest: &movID},
		sql.Out{Dest: &qtyAfter},
	)
	if err != nil {
		return StockMovementResult{}, mapOracleErr(err)
	}
	return StockMovementResult{MovementID: movID, ProductID: req.ProductID, QtyAfter: qtyAfter}, nil
}

func (s *OracleStore) ListStockMovements(ctx context.Context, productID int64, movementType string, limit int) ([]StockMovement, error) {
	limit = clampLimit(limit, 50, 200)
	var (
		conds []string
		args  []any
	)
	if productID > 0 {
		args = append(args, productID)
		conds = append(conds, fmt.Sprintf("product_id = :%d", len(args)))
	}
	if mt := strings.TrimSpace(movementType); mt != "" {
		args = append(args, strings.ToUpper(mt))
		conds = append(conds, fmt.Sprintf("movement_type = :%d", len(args)))
	}
	where := ""
	if len(conds) > 0 {
		where = "WHERE " + strings.Join(conds, " AND ")
	}
	args = append(args, limit)
	query := fmt.Sprintf(`
		SELECT id, product_id, ref_type, ref_id, movement_type,
		       qty_delta, qty_before, qty_after, created_by, notes, created_at
		  FROM stock_movements
		  %s
		 ORDER BY created_at DESC
		 FETCH FIRST :%d ROWS ONLY`, where, len(args))

	var rows []StockMovement
	err := s.db.SelectContext(ctx, &rows, query, args...)
	if rows == nil {
		rows = []StockMovement{}
	}
	return rows, err
}

func (s *OracleStore) GetActiveShift(ctx context.Context, cashierID int64) (*Shift, error) {
	var sh Shift
	err := s.db.GetContext(ctx, &sh, `
		SELECT id, cashier_id, opened_at, opening_cash, status, notes
		  FROM shifts
		 WHERE cashier_id = :1 AND status = 'OPEN'
		 ORDER BY opened_at DESC
		 FETCH FIRST 1 ROWS ONLY`, cashierID)
	if err == sql.ErrNoRows {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &sh, nil
}

func (s *OracleStore) OpenShift(ctx context.Context, cashierID int64, req OpenShiftRequest) (Shift, error) {
	if existing, err := s.GetActiveShift(ctx, cashierID); err != nil {
		return Shift{}, err
	} else if existing != nil {
		return *existing, nil
	}

	var id int64
	_, err := s.db.ExecContext(ctx,
		`INSERT INTO shifts (cashier_id, opening_cash, status, notes)
		 VALUES (:1, :2, 'OPEN', :3)
		 RETURNING id INTO :4`,
		cashierID, req.OpeningCash, nullableStr(&req.Notes), sql.Out{Dest: &id},
	)
	if err != nil {
		return Shift{}, mapOracleErr(err)
	}

	var sh Shift
	if err := s.db.GetContext(ctx, &sh, `
		SELECT id, cashier_id, opened_at, opening_cash, status, notes
		  FROM shifts WHERE id = :1`, id); err != nil {
		return Shift{}, err
	}
	return sh, nil
}

func (s *OracleStore) CloseShift(ctx context.Context, cashierID int64, req CloseShiftRequest) (CloseShiftResult, error) {
	sh, err := s.GetActiveShift(ctx, cashierID)
	if err != nil {
		return CloseShiftResult{}, err
	}
	if sh == nil {
		return CloseShiftResult{}, ErrShiftNotOpen
	}

	var stats struct {
		CashSales int64 `db:"CASH_SALES"`
		QrisSales int64 `db:"QRIS_SALES"`
		TrxCount  int64 `db:"TRX_COUNT"`
	}
	if err := s.db.GetContext(ctx, &stats, `
		SELECT NVL(SUM(CASE WHEN payment_method = 'CASH' THEN total_amount ELSE 0 END), 0) AS cash_sales,
		       NVL(SUM(CASE WHEN payment_method = 'QRIS' THEN total_amount ELSE 0 END), 0) AS qris_sales,
		       COUNT(*) AS trx_count
		  FROM transactions
		 WHERE shift_id = :1 AND status = 'COMPLETED'`, sh.ID); err != nil {
		return CloseShiftResult{}, err
	}

	var cashMov struct {
		TotalCashIn  int64 `db:"TOTAL_CASH_IN"`
		TotalCashOut int64 `db:"TOTAL_CASH_OUT"`
	}
	if err := s.db.GetContext(ctx, &cashMov, `
		SELECT NVL(SUM(CASE WHEN movement_type = 'CASH_IN' THEN amount ELSE 0 END), 0) AS total_cash_in,
		       NVL(SUM(CASE WHEN movement_type = 'CASH_OUT' THEN amount ELSE 0 END), 0) AS total_cash_out
		  FROM shift_cash_movements
		 WHERE shift_id = :1`, sh.ID); err != nil {
		return CloseShiftResult{}, err
	}

	expectedCash := sh.OpeningCash + stats.CashSales + cashMov.TotalCashIn - cashMov.TotalCashOut
	variance := req.ClosingCash - expectedCash
	closedAt := time.Now()

	res, err := s.db.ExecContext(ctx, `
		UPDATE shifts
		   SET closed_at     = SYSTIMESTAMP,
		       closing_cash  = :1,
		       expected_cash = :2,
		       cash_variance = :3,
		       status        = 'CLOSED',
		       notes         = NVL(:4, notes)
		 WHERE id = :5 AND status = 'OPEN'`,
		req.ClosingCash, expectedCash, variance, nullableStr(&req.Notes), sh.ID,
	)
	if err != nil {
		return CloseShiftResult{}, mapOracleErr(err)
	}
	if rows, _ := res.RowsAffected(); rows == 0 {
		return CloseShiftResult{}, ErrShiftNotOpen
	}

	return CloseShiftResult{
		ID:               sh.ID,
		CashierID:        sh.CashierID,
		OpenedAt:         sh.OpenedAt,
		ClosedAt:         closedAt,
		OpeningCash:      sh.OpeningCash,
		CashSales:        stats.CashSales,
		QrisSales:        stats.QrisSales,
		TotalCashIn:      cashMov.TotalCashIn,
		TotalCashOut:     cashMov.TotalCashOut,
		TransactionCount: stats.TrxCount,
		ExpectedCash:     expectedCash,
		ClosingCash:      req.ClosingCash,
		CashVariance:     variance,
		Status:           "CLOSED",
	}, nil
}

func (s *OracleStore) ListShiftCashMovements(ctx context.Context, cashierID int64) (ShiftCashMovementsSummary, error) {
	sh, err := s.GetActiveShift(ctx, cashierID)
	if err != nil {
		return ShiftCashMovementsSummary{}, err
	}
	if sh == nil {
		return ShiftCashMovementsSummary{}, ErrShiftNotOpen
	}

	var rows []ShiftCashMovement
	if err := s.db.SelectContext(ctx, &rows, `
		SELECT id, shift_id, created_by, movement_type, amount, reason, created_at
		  FROM shift_cash_movements
		 WHERE shift_id = :1
		 ORDER BY created_at DESC, id DESC`, sh.ID); err != nil {
		return ShiftCashMovementsSummary{}, err
	}
	if rows == nil {
		rows = []ShiftCashMovement{}
	}

	var totalIn, totalOut int64
	for _, r := range rows {
		if r.MovementType == CashMovementIn {
			totalIn += r.Amount
		} else if r.MovementType == CashMovementOut {
			totalOut += r.Amount
		}
	}

	return ShiftCashMovementsSummary{
		ShiftID:      sh.ID,
		TotalCashIn:  totalIn,
		TotalCashOut: totalOut,
		NetCash:      totalIn - totalOut,
		Movements:    rows,
	}, nil
}

func (s *OracleStore) RecordShiftCashMovement(ctx context.Context, cashierID int64, req ShiftCashMovementRequest) (ShiftCashMovement, error) {
	sh, err := s.GetActiveShift(ctx, cashierID)
	if err != nil {
		return ShiftCashMovement{}, err
	}
	if sh == nil {
		return ShiftCashMovement{}, ErrShiftNotOpen
	}

	var movID int64
	_, err = s.db.ExecContext(ctx,
		`BEGIN sp_shift_record_cash_movement(:1, :2, :3, :4, :5, :6); END;`,
		sh.ID,
		cashierID,
		strings.ToUpper(strings.TrimSpace(req.MovementType)),
		req.Amount,
		strings.TrimSpace(req.Reason),
		sql.Out{Dest: &movID},
	)
	if err != nil {
		return ShiftCashMovement{}, mapOracleErr(err)
	}

	var mov ShiftCashMovement
	if err := s.db.GetContext(ctx, &mov, `
		SELECT id, shift_id, created_by, movement_type, amount, reason, created_at
		  FROM shift_cash_movements
		 WHERE id = :1`, movID); err != nil {
		return ShiftCashMovement{}, err
	}
	return mov, nil
}

func mapOracleErr(err error) error {
	if err == nil {
		return nil
	}
	msg := err.Error()
	switch {
	case strings.Contains(msg, "ORA-20010"):
		return ErrShiftNotOpen
	case strings.Contains(msg, "ORA-20011"):
		return ErrInsufficientStock
	case strings.Contains(msg, "ORA-20012"):
		return ErrInsufficientPayment
	case strings.Contains(msg, "ORA-20013"):
		return ErrNotFound
	case strings.Contains(msg, "ORA-20014"):
		return ErrInvalidMovement
	case strings.Contains(msg, "ORA-20015"):
		return ErrInvalidTransactionStatus
	case strings.Contains(msg, "ORA-00001"):
		return ErrConflict
	default:
		return err
	}
}

func clampLimit(v, def, max int) int {
	if v <= 0 {
		return def
	}
	if v > max {
		return max
	}
	return v
}

func boolToInt(v *bool, def bool) int {
	b := def
	if v != nil {
		b = *v
	}
	if b {
		return 1
	}
	return 0
}

func nullableStr(v *string) any {
	if v == nil || strings.TrimSpace(*v) == "" {
		return nil
	}
	return strings.TrimSpace(*v)
}

func nullableUpperStr(v *string) any {
	if v == nil || strings.TrimSpace(*v) == "" {
		return nil
	}
	return strings.ToUpper(strings.TrimSpace(*v))
}

func nullableInt64(v *int64) any {
	if v == nil {
		return nil
	}
	return *v
}

const promoSelectCols = `
	id, name, promo_type, discount_type, discount_value, bundle_price,
	target_product_id, coupon_code, min_subtotal, max_discount,
	starts_at, ends_at, is_active, updated_at`

func (s *OracleStore) attachBundleItems(ctx context.Context, promos []Promotion) error {
	if len(promos) == 0 {
		return nil
	}
	hasBundle := false
	for i := range promos {
		if promos[i].BundleItems == nil {
			promos[i].BundleItems = []BundleItem{}
		}
		if promos[i].PromoType == PromoBundle {
			hasBundle = true
		}
	}
	if !hasBundle {
		return nil
	}

	type row struct {
		PromotionID int64  `db:"PROMOTION_ID"`
		ProductID   int64  `db:"PRODUCT_ID"`
		ProductName string `db:"PRODUCT_NAME"`
		Qty         int64  `db:"QTY"`
	}
	var rows []row
	if err := s.db.SelectContext(ctx, &rows, `
		SELECT bi.promotion_id, bi.product_id, p.name AS product_name, bi.qty
		  FROM promotion_bundle_items bi
		  JOIN products p ON p.id = bi.product_id
		 ORDER BY bi.promotion_id ASC, bi.id ASC`); err != nil {
		return err
	}

	byPromo := make(map[int64][]BundleItem)
	for _, r := range rows {
		byPromo[r.PromotionID] = append(byPromo[r.PromotionID], BundleItem{
			ProductID:   r.ProductID,
			ProductName: r.ProductName,
			Qty:         r.Qty,
		})
	}
	for i := range promos {
		if items, ok := byPromo[promos[i].ID]; ok {
			promos[i].BundleItems = items
		}
	}
	return nil
}

func (s *OracleStore) ListPromotions(ctx context.Context, activeOnly bool) ([]Promotion, error) {
	query := `SELECT ` + promoSelectCols + ` FROM promotions`
	if activeOnly {
		query += ` WHERE is_active = 1 AND starts_at <= SYSTIMESTAMP AND ends_at >= SYSTIMESTAMP`
	}
	query += ` ORDER BY updated_at DESC, id DESC`

	var rows []Promotion
	if err := s.db.SelectContext(ctx, &rows, query); err != nil {
		return nil, err
	}
	if rows == nil {
		rows = []Promotion{}
	}
	if err := s.attachBundleItems(ctx, rows); err != nil {
		return nil, err
	}
	return rows, nil
}

func (s *OracleStore) GetPromotion(ctx context.Context, id int64) (Promotion, error) {
	var p Promotion
	err := s.db.GetContext(ctx, &p, `SELECT `+promoSelectCols+` FROM promotions WHERE id = :1`, id)
	if err == sql.ErrNoRows {
		return Promotion{}, ErrNotFound
	}
	if err != nil {
		return Promotion{}, err
	}
	rows := []Promotion{p}
	if err := s.attachBundleItems(ctx, rows); err != nil {
		return Promotion{}, err
	}
	return rows[0], nil
}

func (s *OracleStore) CreatePromotion(ctx context.Context, userID int64, req PromotionUpsertRequest) (int64, error) {
	tx, err := s.db.BeginTxx(ctx, nil)
	if err != nil {
		return 0, err
	}
	defer func() { _ = tx.Rollback() }()

	var id int64
	_, err = tx.ExecContext(ctx, `
		INSERT INTO promotions (
			name, promo_type, discount_type, discount_value, bundle_price,
			target_product_id, coupon_code, min_subtotal, max_discount,
			starts_at, ends_at, is_active, created_by
		) VALUES (:1, :2, :3, :4, :5, :6, :7, :8, :9, :10, :11, :12, :13)
		RETURNING id INTO :14`,
		strings.TrimSpace(req.Name), req.PromoType, nullableUpperStr(req.DiscountType),
		req.DiscountValue, nullableInt64(req.BundlePrice), nullableInt64(req.TargetProductID),
		nullableUpperStr(req.CouponCode), req.MinSubtotal, nullableInt64(req.MaxDiscount),
		req.StartsAt, req.EndsAt, boolToInt(req.IsActive, true), userID,
		sql.Out{Dest: &id},
	)
	if err != nil {
		return 0, mapOracleErr(err)
	}

	if req.PromoType == PromoBundle {
		for _, bi := range req.BundleItems {
			if _, err := tx.ExecContext(ctx,
				`INSERT INTO promotion_bundle_items (promotion_id, product_id, qty) VALUES (:1, :2, :3)`,
				id, bi.ProductID, bi.Qty,
			); err != nil {
				return 0, mapOracleErr(err)
			}
		}
	}

	if err := tx.Commit(); err != nil {
		return 0, mapOracleErr(err)
	}
	return id, nil
}

func (s *OracleStore) UpdatePromotion(ctx context.Context, id int64, req PromotionUpsertRequest) error {
	tx, err := s.db.BeginTxx(ctx, nil)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()

	res, err := tx.ExecContext(ctx, `
		UPDATE promotions
		   SET name              = :1,
		       promo_type        = :2,
		       discount_type     = :3,
		       discount_value    = :4,
		       bundle_price      = :5,
		       target_product_id = :6,
		       coupon_code       = :7,
		       min_subtotal      = :8,
		       max_discount      = :9,
		       starts_at         = :10,
		       ends_at           = :11,
		       is_active         = :12,
		       updated_at        = SYSTIMESTAMP
		 WHERE id = :13`,
		strings.TrimSpace(req.Name), req.PromoType, nullableUpperStr(req.DiscountType),
		req.DiscountValue, nullableInt64(req.BundlePrice), nullableInt64(req.TargetProductID),
		nullableUpperStr(req.CouponCode), req.MinSubtotal, nullableInt64(req.MaxDiscount),
		req.StartsAt, req.EndsAt, boolToInt(req.IsActive, true), id,
	)
	if err != nil {
		return mapOracleErr(err)
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return ErrNotFound
	}

	if _, err := tx.ExecContext(ctx, `DELETE FROM promotion_bundle_items WHERE promotion_id = :1`, id); err != nil {
		return mapOracleErr(err)
	}
	if req.PromoType == PromoBundle {
		for _, bi := range req.BundleItems {
			if _, err := tx.ExecContext(ctx,
				`INSERT INTO promotion_bundle_items (promotion_id, product_id, qty) VALUES (:1, :2, :3)`,
				id, bi.ProductID, bi.Qty,
			); err != nil {
				return mapOracleErr(err)
			}
		}
	}

	return mapOracleErr(tx.Commit())
}

func (s *OracleStore) DeletePromotion(ctx context.Context, id int64) error {
	res, err := s.db.ExecContext(ctx, `DELETE FROM promotions WHERE id = :1`, id)
	if err != nil {
		return mapOracleErr(err)
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return ErrNotFound
	}
	return nil
}

func roundPct(num, den int64) float64 {
	if den <= 0 {
		return 0
	}
	return float64(int64(float64(num)/float64(den)*1000+0.5)) / 10
}

func (s *OracleStore) GetDailySalesReport(ctx context.Context, from, to time.Time) (DailySalesReport, error) {
	rep := DailySalesReport{
		From:            from.Format("2006-01-02"),
		To:              to.AddDate(0, 0, -1).Format("2006-01-02"),
		ByPaymentMethod: []PaymentMethodBreakdown{},
		DailySeries:     []DailySalesPoint{},
	}

	_, err := s.db.ExecContext(ctx,
		`BEGIN sp_report_daily_summary(:1, :2, :3, :4, :5, :6, :7, :8); END;`,
		from, to,
		sql.Out{Dest: &rep.TransactionCount},
		sql.Out{Dest: &rep.GrossSales},
		sql.Out{Dest: &rep.TotalDiscount},
		sql.Out{Dest: &rep.TotalTax},
		sql.Out{Dest: &rep.NetSales},
		sql.Out{Dest: &rep.AverageBasket},
	)
	if err != nil {
		return DailySalesReport{}, mapOracleErr(err)
	}

	if err := s.db.SelectContext(ctx, &rep.ByPaymentMethod, `
		SELECT payment_method,
		       COUNT(*) AS trx_count,
		       NVL(SUM(total_amount), 0) AS net_sales
		  FROM transactions
		 WHERE status = 'COMPLETED'
		   AND created_at >= :1 AND created_at < :2
		 GROUP BY payment_method
		 ORDER BY net_sales DESC`, from, to); err != nil {
		return DailySalesReport{}, err
	}

	if err := s.db.SelectContext(ctx, &rep.DailySeries, `
		SELECT TO_CHAR(created_at, 'YYYY-MM-DD') AS sales_date,
		       COUNT(*) AS trx_count,
		       NVL(SUM(subtotal_amount), 0) AS gross_sales,
		       NVL(SUM(discount_amount), 0) AS total_discount,
		       NVL(SUM(total_amount), 0) AS net_sales
		  FROM transactions
		 WHERE status = 'COMPLETED'
		   AND created_at >= :1 AND created_at < :2
		 GROUP BY TO_CHAR(created_at, 'YYYY-MM-DD')
		 ORDER BY sales_date ASC`, from, to); err != nil {
		return DailySalesReport{}, err
	}

	return rep, nil
}

func (s *OracleStore) GetProductMarginReport(ctx context.Context, from, to time.Time, limit int) (ProductMarginReport, error) {
	limit = clampLimit(limit, 10, 50)
	rep := ProductMarginReport{
		From:               from.Format("2006-01-02"),
		To:                 to.AddDate(0, 0, -1).Format("2006-01-02"),
		TopProducts:        []ProductPerformanceRow{},
		SlowMovingProducts: []SlowMovingProductRow{},
	}

	_, err := s.db.ExecContext(ctx,
		`BEGIN sp_report_margin_summary(:1, :2, :3, :4, :5, :6); END;`,
		from, to,
		sql.Out{Dest: &rep.TotalRevenue},
		sql.Out{Dest: &rep.TotalCOGS},
		sql.Out{Dest: &rep.GrossProfit},
		sql.Out{Dest: &rep.TotalUnitsSold},
	)
	if err != nil {
		return ProductMarginReport{}, mapOracleErr(err)
	}
	rep.GrossMarginPct = roundPct(rep.GrossProfit, rep.TotalRevenue)

	if err := s.db.SelectContext(ctx, &rep.TopProducts, `
		SELECT ti.product_id,
		       p.sku,
		       p.name,
		       SUM(ti.qty) AS qty_sold,
		       NVL(SUM(ti.subtotal), 0) AS revenue,
		       NVL(SUM(ti.cost_price_snapshot * ti.qty), 0) AS cogs,
		       NVL(SUM(ti.subtotal - (ti.cost_price_snapshot * ti.qty)), 0) AS gross_profit
		  FROM transaction_items ti
		  JOIN transactions t ON t.id = ti.transaction_id
		  JOIN products p ON p.id = ti.product_id
		 WHERE t.status = 'COMPLETED'
		   AND t.created_at >= :1 AND t.created_at < :2
		 GROUP BY ti.product_id, p.sku, p.name
		 ORDER BY revenue DESC, qty_sold DESC
		 FETCH FIRST :3 ROWS ONLY`, from, to, limit); err != nil {
		return ProductMarginReport{}, err
	}
	for i := range rep.TopProducts {
		rep.TopProducts[i].MarginPct = roundPct(rep.TopProducts[i].GrossProfit, rep.TopProducts[i].Revenue)
	}

	if err := s.db.SelectContext(ctx, &rep.SlowMovingProducts, `
		SELECT p.id AS product_id,
		       p.sku,
		       p.name,
		       p.stock_qty,
		       NVL(sold.qty_sold, 0) AS qty_sold,
		       (p.stock_qty * p.cost_price) AS stock_value
		  FROM products p
		  LEFT JOIN (
		      SELECT ti.product_id, SUM(ti.qty) AS qty_sold
		        FROM transaction_items ti
		        JOIN transactions t ON t.id = ti.transaction_id
		       WHERE t.status = 'COMPLETED'
		         AND t.created_at >= :1 AND t.created_at < :2
		       GROUP BY ti.product_id
		  ) sold ON sold.product_id = p.id
		 WHERE p.is_active = 1
		   AND p.stock_qty > 0
		 ORDER BY NVL(sold.qty_sold, 0) ASC, (p.stock_qty * p.cost_price) DESC
		 FETCH FIRST :3 ROWS ONLY`, from, to, limit); err != nil {
		return ProductMarginReport{}, err
	}

	return rep, nil
}

func (s *OracleStore) GetPeakCashierReport(ctx context.Context, from, to time.Time) (PeakCashierReport, error) {
	rep := PeakCashierReport{
		From:          from.Format("2006-01-02"),
		To:            to.AddDate(0, 0, -1).Format("2006-01-02"),
		HourlyTraffic: []HourlyTrafficRow{},
		Cashiers:      []CashierPerformanceRow{},
	}

	if err := s.db.SelectContext(ctx, &rep.HourlyTraffic, `
		SELECT TO_NUMBER(TO_CHAR(created_at, 'HH24')) AS hour_of_day,
		       COUNT(*) AS trx_count,
		       NVL(SUM(total_amount), 0) AS net_sales
		  FROM transactions
		 WHERE status = 'COMPLETED'
		   AND created_at >= :1 AND created_at < :2
		 GROUP BY TO_NUMBER(TO_CHAR(created_at, 'HH24'))
		 ORDER BY hour_of_day ASC`, from, to); err != nil {
		return PeakCashierReport{}, err
	}

	var maxTrx int64
	for i := range rep.HourlyTraffic {
		if rep.HourlyTraffic[i].TransactionCount > maxTrx {
			maxTrx = rep.HourlyTraffic[i].TransactionCount
			h := rep.HourlyTraffic[i].Hour
			rep.PeakHour = &h
		}
	}

	if err := s.db.SelectContext(ctx, &rep.Cashiers, `
		SELECT t.cashier_id,
		       u.username,
		       u.full_name,
		       COUNT(*) AS trx_count,
		       NVL(SUM(t.total_amount), 0) AS net_sales,
		       CASE WHEN COUNT(*) > 0 THEN ROUND(SUM(t.total_amount) / COUNT(*)) ELSE 0 END AS avg_basket
		  FROM transactions t
		  JOIN users u ON u.id = t.cashier_id
		 WHERE t.status = 'COMPLETED'
		   AND t.created_at >= :1 AND t.created_at < :2
		 GROUP BY t.cashier_id, u.username, u.full_name
		 ORDER BY net_sales DESC`, from, to); err != nil {
		return PeakCashierReport{}, err
	}

	return rep, nil
}
