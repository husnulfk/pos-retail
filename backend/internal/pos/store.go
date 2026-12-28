package pos

import (
	"context"
	"database/sql"
	"fmt"
	"strings"
	"time"

	"github.com/jmoiron/sqlx"
)

type Store interface {
	ListCategories(ctx context.Context) ([]Category, error)
	CreateCategory(ctx context.Context, req CategoryCreateRequest) (int64, error)

	ListProducts(ctx context.Context, filter ProductFilter) ([]Product, error)
	GetProduct(ctx context.Context, id int64) (Product, error)
	GetProductsByIDs(ctx context.Context, ids []int64) (map[int64]Product, error)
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

// GetProductsByIDs fetches multiple products in a single query to avoid N+1 lookups during promo evaluation.
func (s *OracleStore) GetProductsByIDs(ctx context.Context, ids []int64) (map[int64]Product, error) {
	out := make(map[int64]Product, len(ids))
	if len(ids) == 0 {
		return out, nil
	}
	seen := make(map[int64]struct{}, len(ids))
	placeholders := make([]string, 0, len(ids))
	args := make([]any, 0, len(ids))
	for _, id := range ids {
		if _, ok := seen[id]; ok {
			continue
		}
		seen[id] = struct{}{}
		args = append(args, id)
		placeholders = append(placeholders, fmt.Sprintf(":%d", len(args)))
	}
	query := fmt.Sprintf(`
		SELECT id, category_id, sku, barcode, name, unit,
		       cost_price, price, stock_qty, min_stock_qty,
		       is_taxable, is_active, updated_at
		  FROM products
		 WHERE id IN (%s)`, strings.Join(placeholders, ", "))

	var rows []Product
	if err := s.db.SelectContext(ctx, &rows, query, args...); err != nil {
		return nil, err
	}
	for _, p := range rows {
		out[p.ID] = p
	}
	return out, nil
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
