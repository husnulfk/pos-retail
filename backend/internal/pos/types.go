package pos

import (
	"errors"
	"time"
)

var (
	ErrNotFound            = errors.New("resource not found")
	ErrConflict            = errors.New("resource conflict")
	ErrShiftNotOpen        = errors.New("shift is not open")
	ErrInsufficientStock   = errors.New("insufficient stock")
	ErrInsufficientPayment = errors.New("insufficient payment")
	ErrInvalidMovement     = errors.New("invalid stock movement")
)

type Category struct {
	ID       int64  `db:"ID" json:"id"`
	Code     string `db:"CODE" json:"code"`
	Name     string `db:"NAME" json:"name"`
	IsActive bool   `db:"IS_ACTIVE" json:"is_active"`
}

type CategoryCreateRequest struct {
	Code string `json:"code" binding:"required"`
	Name string `json:"name" binding:"required"`
}

type Product struct {
	ID          int64     `db:"ID" json:"id"`
	CategoryID  int64     `db:"CATEGORY_ID" json:"category_id"`
	SKU         string    `db:"SKU" json:"sku"`
	Barcode     *string   `db:"BARCODE" json:"barcode"`
	AltBarcodes []string  `db:"-" json:"alt_barcodes"`
	Name        string    `db:"NAME" json:"name"`
	Unit        string    `db:"UNIT" json:"unit"`
	CostPrice   int64     `db:"COST_PRICE" json:"cost_price"`
	Price       int64     `db:"PRICE" json:"price"`
	StockQty    int64     `db:"STOCK_QTY" json:"stock_qty"`
	MinStockQty int64     `db:"MIN_STOCK_QTY" json:"min_stock_qty"`
	IsTaxable   bool      `db:"IS_TAXABLE" json:"is_taxable"`
	IsActive    bool      `db:"IS_ACTIVE" json:"is_active"`
	UpdatedAt   time.Time `db:"UPDATED_AT" json:"updated_at"`
}

type ProductUpsertRequest struct {
	CategoryID  int64   `json:"category_id" binding:"required"`
	SKU         string  `json:"sku" binding:"required"`
	Barcode     *string `json:"barcode"`
	Name        string  `json:"name" binding:"required"`
	Unit        string  `json:"unit" binding:"required"`
	CostPrice   int64   `json:"cost_price" binding:"gte=0"`
	Price       int64   `json:"price" binding:"gte=0"`
	MinStockQty int64   `json:"min_stock_qty" binding:"gte=0"`
	IsTaxable   *bool   `json:"is_taxable"`
	IsActive    *bool   `json:"is_active"`
}

type ProductFilter struct {
	Query      string
	CategoryID int64
	LowStock   bool
	Limit      int
}

type BarcodeCreateRequest struct {
	Barcode string `json:"barcode" binding:"required"`
}

type CheckoutItemRequest struct {
	ProductID      int64 `json:"product_id" binding:"required"`
	Qty            int64 `json:"qty" binding:"required,gt=0"`
	DiscountAmount int64 `json:"discount_amount" binding:"gte=0"`
}

type CheckoutRequest struct {
	ShiftID        int64                 `json:"shift_id" binding:"required"`
	PaymentMethod  string                `json:"payment_method" binding:"required,oneof=CASH QRIS DEBIT CREDIT EWALLET MIXED"`
	PaidAmount     int64                 `json:"paid_amount" binding:"gte=0"`
	DiscountAmount int64                 `json:"discount_amount" binding:"gte=0"`
	Notes          string                `json:"notes"`
	Items          []CheckoutItemRequest `json:"items" binding:"required,min=1,dive"`
}

type CheckoutResult struct {
	TransactionID  int64  `json:"id"`
	ReceiptNo      string `json:"receipt_no"`
	SubtotalAmount int64  `json:"subtotal_amount"`
	TaxAmount      int64  `json:"tax_amount"`
	RoundingAmount int64  `json:"rounding_amount"`
	TotalAmount    int64  `json:"total_amount"`
	ChangeAmount   int64  `json:"change_amount"`
	IsReplay       bool   `json:"-"`
}

type StockMovementRequest struct {
	ProductID    int64  `json:"product_id" binding:"required"`
	RefType      string `json:"ref_type" binding:"required,oneof=TRANSACTION OPNAME RESTOCK MANUAL"`
	RefID        *int64 `json:"ref_id"`
	MovementType string `json:"movement_type" binding:"required,oneof=SALE RETURN VOID RESTOCK OPNAME ADJUSTMENT"`
	QtyDelta     int64  `json:"qty_delta" binding:"required"`
	Notes        string `json:"notes"`
}

type StockMovement struct {
	ID           int64     `db:"ID" json:"id"`
	ProductID    int64     `db:"PRODUCT_ID" json:"product_id"`
	RefType      string    `db:"REF_TYPE" json:"ref_type"`
	RefID        *int64    `db:"REF_ID" json:"ref_id"`
	MovementType string    `db:"MOVEMENT_TYPE" json:"movement_type"`
	QtyDelta     int64     `db:"QTY_DELTA" json:"qty_delta"`
	QtyBefore    int64     `db:"QTY_BEFORE" json:"qty_before"`
	QtyAfter     int64     `db:"QTY_AFTER" json:"qty_after"`
	CreatedBy    int64     `db:"CREATED_BY" json:"created_by"`
	Notes        *string   `db:"NOTES" json:"notes"`
	CreatedAt    time.Time `db:"CREATED_AT" json:"created_at"`
}

type StockMovementResult struct {
	MovementID int64 `json:"id"`
	ProductID  int64 `json:"product_id"`
	QtyAfter   int64 `json:"qty_after"`
}

type Shift struct {
	ID          int64     `db:"ID" json:"id"`
	CashierID   int64     `db:"CASHIER_ID" json:"cashier_id"`
	OpenedAt    time.Time `db:"OPENED_AT" json:"opened_at"`
	OpeningCash int64     `db:"OPENING_CASH" json:"opening_cash"`
	Status      string    `db:"STATUS" json:"status"`
	Notes       *string   `db:"NOTES" json:"notes"`
}

type OpenShiftRequest struct {
	OpeningCash int64  `json:"opening_cash" binding:"gte=0"`
	Notes       string `json:"notes"`
}
