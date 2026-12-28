package pos

import (
	"context"
	"database/sql"
	"strings"
	"time"
)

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
	var err error
	if len(promos) == 1 {
		err = s.db.SelectContext(ctx, &rows, `
			SELECT bi.promotion_id, bi.product_id, p.name AS product_name, bi.qty
			  FROM promotion_bundle_items bi
			  JOIN products p ON p.id = bi.product_id
			 WHERE bi.promotion_id = :1
			 ORDER BY bi.id ASC`, promos[0].ID)
	} else {
		err = s.db.SelectContext(ctx, &rows, `
			SELECT bi.promotion_id, bi.product_id, p.name AS product_name, bi.qty
			  FROM promotion_bundle_items bi
			  JOIN products p ON p.id = bi.product_id
			 ORDER BY bi.promotion_id ASC, bi.id ASC`)
	}
	if err != nil {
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
