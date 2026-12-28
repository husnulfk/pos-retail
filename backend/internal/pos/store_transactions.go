package pos

import (
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"strings"
	"time"

	go_ora "github.com/sijms/go-ora/v2"
)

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
