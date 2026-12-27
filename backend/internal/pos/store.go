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

	RecordStockMovement(ctx context.Context, userID int64, req StockMovementRequest) (StockMovementResult, error)
	ListStockMovements(ctx context.Context, productID int64, movementType string, limit int) ([]StockMovement, error)

	GetActiveShift(ctx context.Context, cashierID int64) (*Shift, error)
	OpenShift(ctx context.Context, cashierID int64, req OpenShiftRequest) (Shift, error)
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
