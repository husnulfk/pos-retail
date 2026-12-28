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
	ErrInvalidCoupon            = errors.New("invalid or expired coupon")
	ErrInvalidPromotion         = errors.New("invalid promotion")
	ErrInvalidTransactionStatus = errors.New("invalid transaction status")
)

const (
	PromoItemDiscount  = "ITEM_DISCOUNT"
	PromoOrderDiscount = "ORDER_DISCOUNT"
	PromoCoupon        = "COUPON"
	PromoBundle        = "BUNDLE"

	DiscountNominal = "NOMINAL"
	DiscountPercent = "PERCENT"

	CashMovementIn  = "CASH_IN"
	CashMovementOut = "CASH_OUT"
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
	CouponCode     string                `json:"coupon_code"`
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

type CloseShiftRequest struct {
	ClosingCash int64  `json:"closing_cash" binding:"gte=0"`
	Notes       string `json:"notes"`
}

type CloseShiftResult struct {
	ID               int64     `json:"id"`
	CashierID        int64     `json:"cashier_id"`
	OpenedAt         time.Time `json:"opened_at"`
	ClosedAt         time.Time `json:"closed_at"`
	OpeningCash      int64     `json:"opening_cash"`
	CashSales        int64     `json:"cash_sales"`
	QrisSales        int64     `json:"qris_sales"`
	TotalCashIn      int64     `json:"total_cash_in"`
	TotalCashOut     int64     `json:"total_cash_out"`
	TransactionCount int64     `json:"transaction_count"`
	ExpectedCash     int64     `json:"expected_cash"`
	ClosingCash      int64     `json:"closing_cash"`
	CashVariance     int64     `json:"cash_variance"`
	Status           string    `json:"status"`
}

type ShiftCashMovement struct {
	ID           int64     `db:"ID" json:"id"`
	ShiftID      int64     `db:"SHIFT_ID" json:"shift_id"`
	UserID       int64     `db:"CREATED_BY" json:"user_id"`
	MovementType string    `db:"MOVEMENT_TYPE" json:"movement_type"`
	Amount       int64     `db:"AMOUNT" json:"amount"`
	Reason       string    `db:"REASON" json:"reason"`
	CreatedAt    time.Time `db:"CREATED_AT" json:"created_at"`
}

type ShiftCashMovementRequest struct {
	MovementType string `json:"movement_type" binding:"required,oneof=CASH_IN CASH_OUT"`
	Amount       int64  `json:"amount" binding:"required,gt=0"`
	Reason       string `json:"reason" binding:"required"`
}

type ShiftCashMovementsSummary struct {
	ShiftID      int64               `json:"shift_id"`
	TotalCashIn  int64               `json:"total_cash_in"`
	TotalCashOut int64               `json:"total_cash_out"`
	NetCash      int64               `json:"net_cash"`
	Movements    []ShiftCashMovement `json:"movements"`
}

type BundleItem struct {
	ProductID   int64  `db:"PRODUCT_ID" json:"product_id"`
	ProductName string `db:"PRODUCT_NAME" json:"product_name,omitempty"`
	Qty         int64  `db:"QTY" json:"qty"`
}

type BundleItemInput struct {
	ProductID int64 `json:"product_id" binding:"required"`
	Qty       int64 `json:"qty" binding:"required,gt=0"`
}

type Promotion struct {
	ID              int64        `db:"ID" json:"id"`
	Name            string       `db:"NAME" json:"name"`
	PromoType       string       `db:"PROMO_TYPE" json:"promo_type"`
	DiscountType    *string      `db:"DISCOUNT_TYPE" json:"discount_type"`
	DiscountValue   int64        `db:"DISCOUNT_VALUE" json:"discount_value"`
	BundlePrice     *int64       `db:"BUNDLE_PRICE" json:"bundle_price"`
	TargetProductID *int64       `db:"TARGET_PRODUCT_ID" json:"target_product_id"`
	CouponCode      *string      `db:"COUPON_CODE" json:"coupon_code"`
	MinSubtotal     int64        `db:"MIN_SUBTOTAL" json:"min_subtotal"`
	MaxDiscount     *int64       `db:"MAX_DISCOUNT" json:"max_discount"`
	StartsAt        time.Time    `db:"STARTS_AT" json:"starts_at"`
	EndsAt          time.Time    `db:"ENDS_AT" json:"ends_at"`
	IsActive        bool         `db:"IS_ACTIVE" json:"is_active"`
	BundleItems     []BundleItem `db:"-" json:"bundle_items"`
	UpdatedAt       time.Time    `db:"UPDATED_AT" json:"updated_at"`
}

type PromotionUpsertRequest struct {
	Name            string            `json:"name" binding:"required"`
	PromoType       string            `json:"promo_type" binding:"required,oneof=ITEM_DISCOUNT ORDER_DISCOUNT COUPON BUNDLE"`
	DiscountType    *string           `json:"discount_type"`
	DiscountValue   int64             `json:"discount_value" binding:"gte=0"`
	BundlePrice     *int64            `json:"bundle_price"`
	TargetProductID *int64            `json:"target_product_id"`
	CouponCode      *string           `json:"coupon_code"`
	MinSubtotal     int64             `json:"min_subtotal" binding:"gte=0"`
	MaxDiscount     *int64            `json:"max_discount"`
	StartsAt        time.Time         `json:"starts_at" binding:"required"`
	EndsAt          time.Time         `json:"ends_at" binding:"required"`
	IsActive        *bool             `json:"is_active"`
	BundleItems     []BundleItemInput `json:"bundle_items"`
}

type PromoEvalItem struct {
	ProductID      int64 `json:"product_id"`
	Qty            int64 `json:"qty"`
	UnitPrice      int64 `json:"unit_price"`
	IsTaxable      bool  `json:"is_taxable"`
	DiscountAmount int64 `json:"discount_amount"`
}

type PromoEvalRequest struct {
	CouponCode string                `json:"coupon_code"`
	Items      []CheckoutItemRequest `json:"items" binding:"required,min=1,dive"`
}

type AppliedPromo struct {
	PromotionID int64  `json:"promotion_id"`
	Name        string `json:"name"`
	PromoType   string `json:"promo_type"`
	Amount      int64  `json:"amount"`
	CouponCode  string `json:"coupon_code,omitempty"`
}

type PromoEvaluation struct {
	Items              []PromoEvalItem `json:"items"`
	Subtotal           int64           `json:"subtotal"`
	ItemDiscount       int64           `json:"item_discount"`
	BundleDiscount     int64           `json:"bundle_discount"`
	OrderDiscount      int64           `json:"order_discount"`
	CouponDiscount     int64           `json:"coupon_discount"`
	TotalOrderDiscount int64           `json:"total_order_discount"`
	Tax                int64           `json:"tax"`
	Total              int64           `json:"total"`
	AppliedPromos      []AppliedPromo  `json:"applied_promos"`
	AppliedCoupon      string          `json:"applied_coupon,omitempty"`
}

type PaymentMethodBreakdown struct {
	PaymentMethod    string `db:"PAYMENT_METHOD" json:"payment_method"`
	TransactionCount int64  `db:"TRX_COUNT" json:"transaction_count"`
	NetSales         int64  `db:"NET_SALES" json:"net_sales"`
}

type DailySalesPoint struct {
	SalesDate        string `db:"SALES_DATE" json:"sales_date"`
	TransactionCount int64  `db:"TRX_COUNT" json:"transaction_count"`
	GrossSales       int64  `db:"GROSS_SALES" json:"gross_sales"`
	TotalDiscount    int64  `db:"TOTAL_DISCOUNT" json:"total_discount"`
	NetSales         int64  `db:"NET_SALES" json:"net_sales"`
}

type DailySalesReport struct {
	From             string                   `json:"from"`
	To               string                   `json:"to"`
	TransactionCount int64                    `json:"transaction_count"`
	GrossSales       int64                    `json:"gross_sales"`
	TotalDiscount    int64                    `json:"total_discount"`
	TotalTax         int64                    `json:"total_tax"`
	NetSales         int64                    `json:"net_sales"`
	AverageBasket    int64                    `json:"average_basket"`
	ByPaymentMethod  []PaymentMethodBreakdown `json:"by_payment_method"`
	DailySeries      []DailySalesPoint        `json:"daily_series"`
}

type ProductPerformanceRow struct {
	ProductID   int64   `db:"PRODUCT_ID" json:"product_id"`
	SKU         string  `db:"SKU" json:"sku"`
	Name        string  `db:"NAME" json:"name"`
	QtySold     int64   `db:"QTY_SOLD" json:"qty_sold"`
	Revenue     int64   `db:"REVENUE" json:"revenue"`
	COGS        int64   `db:"COGS" json:"cogs"`
	GrossProfit int64   `db:"GROSS_PROFIT" json:"gross_profit"`
	MarginPct   float64 `db:"-" json:"margin_pct"`
}

type SlowMovingProductRow struct {
	ProductID  int64  `db:"PRODUCT_ID" json:"product_id"`
	SKU        string `db:"SKU" json:"sku"`
	Name       string `db:"NAME" json:"name"`
	StockQty   int64  `db:"STOCK_QTY" json:"stock_qty"`
	QtySold    int64  `db:"QTY_SOLD" json:"qty_sold"`
	StockValue int64  `db:"STOCK_VALUE" json:"stock_value"`
}

type ProductMarginReport struct {
	From               string                  `json:"from"`
	To                 string                  `json:"to"`
	TotalRevenue       int64                   `json:"total_revenue"`
	TotalCOGS          int64                   `json:"total_cogs"`
	GrossProfit        int64                   `json:"gross_profit"`
	GrossMarginPct     float64                 `json:"gross_margin_pct"`
	TotalUnitsSold     int64                   `json:"total_units_sold"`
	TopProducts        []ProductPerformanceRow `json:"top_products"`
	SlowMovingProducts []SlowMovingProductRow  `json:"slow_moving_products"`
}

type HourlyTrafficRow struct {
	Hour             int   `db:"HOUR_OF_DAY" json:"hour"`
	TransactionCount int64 `db:"TRX_COUNT" json:"transaction_count"`
	NetSales         int64 `db:"NET_SALES" json:"net_sales"`
}

type CashierPerformanceRow struct {
	CashierID        int64  `db:"CASHIER_ID" json:"cashier_id"`
	Username         string `db:"USERNAME" json:"username"`
	FullName         string `db:"FULL_NAME" json:"full_name"`
	TransactionCount int64  `db:"TRX_COUNT" json:"transaction_count"`
	NetSales         int64  `db:"NET_SALES" json:"net_sales"`
	AverageBasket    int64  `db:"AVG_BASKET" json:"average_basket"`
}

type PeakCashierReport struct {
	From          string                  `json:"from"`
	To            string                  `json:"to"`
	PeakHour      *int                    `json:"peak_hour"`
	HourlyTraffic []HourlyTrafficRow      `json:"hourly_traffic"`
	Cashiers      []CashierPerformanceRow `json:"cashiers"`
}

type TransactionFilter struct {
	From    *time.Time
	To      *time.Time
	ShiftID int64
	Status  string
	Search  string
	Limit   int
}

type TransactionSummary struct {
	ID             int64      `db:"ID" json:"id"`
	ReceiptNo      string     `db:"RECEIPT_NO" json:"receipt_no"`
	ShiftID        int64      `db:"SHIFT_ID" json:"shift_id"`
	CashierID      int64      `db:"CASHIER_ID" json:"cashier_id"`
	CashierName    string     `db:"CASHIER_NAME" json:"cashier_name"`
	SubtotalAmount int64      `db:"SUBTOTAL_AMOUNT" json:"subtotal_amount"`
	DiscountAmount int64      `db:"DISCOUNT_AMOUNT" json:"discount_amount"`
	TaxAmount      int64      `db:"TAX_AMOUNT" json:"tax_amount"`
	RoundingAmount int64      `db:"ROUNDING_AMOUNT" json:"rounding_amount"`
	TotalAmount    int64      `db:"TOTAL_AMOUNT" json:"total_amount"`
	PaidAmount     int64      `db:"PAID_AMOUNT" json:"paid_amount"`
	ChangeAmount   int64      `db:"CHANGE_AMOUNT" json:"change_amount"`
	PaymentMethod  string     `db:"PAYMENT_METHOD" json:"payment_method"`
	Status         string     `db:"STATUS" json:"status"`
	ReturnedAmount int64      `db:"RETURNED_AMOUNT" json:"returned_amount"`
	VoidedBy       *int64     `db:"VOIDED_BY" json:"voided_by"`
	VoidedAt       *time.Time `db:"VOIDED_AT" json:"voided_at"`
	VoidReason     *string    `db:"VOID_REASON" json:"void_reason"`
	Notes          *string    `db:"NOTES" json:"notes"`
	CreatedAt      time.Time  `db:"CREATED_AT" json:"created_at"`
}

type TransactionItem struct {
	ID             int64  `db:"ID" json:"id"`
	ProductID      int64  `db:"PRODUCT_ID" json:"product_id"`
	ProductName    string `db:"PRODUCT_NAME_SNAPSHOT" json:"product_name"`
	Qty            int64  `db:"QTY" json:"qty"`
	ReturnedQty    int64  `db:"RETURNED_QTY" json:"returned_qty"`
	UnitPrice      int64  `db:"UNIT_PRICE_SNAPSHOT" json:"unit_price"`
	DiscountAmount int64  `db:"DISCOUNT_AMOUNT" json:"discount_amount"`
	TaxAmount      int64  `db:"TAX_AMOUNT" json:"tax_amount"`
	Subtotal       int64  `db:"SUBTOTAL" json:"subtotal"`
}

type TransactionReturnRecord struct {
	ID             int64     `db:"ID" json:"id"`
	ApprovedBy     int64     `db:"APPROVED_BY" json:"approved_by"`
	ApprovedByName string    `db:"APPROVED_BY_NAME" json:"approved_by_name"`
	ProcessedBy    int64     `db:"PROCESSED_BY" json:"processed_by"`
	RefundAmount   int64     `db:"REFUND_AMOUNT" json:"refund_amount"`
	Reason         string    `db:"REASON" json:"reason"`
	CreatedAt      time.Time `db:"CREATED_AT" json:"created_at"`
}

type TransactionDetail struct {
	TransactionSummary
	Items   []TransactionItem         `json:"items"`
	Returns []TransactionReturnRecord `json:"returns"`
}

type VoidTransactionRequest struct {
	Reason             string `json:"reason" binding:"required"`
	SupervisorUsername string `json:"supervisor_username"`
	SupervisorPin      string `json:"supervisor_pin"`
}

type VoidTransactionResult struct {
	TransactionID int64  `json:"id"`
	ReceiptNo     string `json:"receipt_no"`
	Status        string `json:"status"`
	ApprovedBy    int64  `json:"approved_by"`
	Reason        string `json:"reason"`
}

type ReturnItemRequest struct {
	ProductID int64 `json:"product_id" binding:"required"`
	Qty       int64 `json:"qty" binding:"required,gt=0"`
}

type ReturnTransactionRequest struct {
	Items              []ReturnItemRequest `json:"items" binding:"required,min=1,dive"`
	Reason             string              `json:"reason" binding:"required"`
	SupervisorUsername string              `json:"supervisor_username"`
	SupervisorPin      string              `json:"supervisor_pin"`
}

type ReturnTransactionResult struct {
	ReturnID      int64  `json:"return_id"`
	TransactionID int64  `json:"transaction_id"`
	ReceiptNo     string `json:"receipt_no"`
	RefundAmount  int64  `json:"refund_amount"`
	Status        string `json:"status"`
	ApprovedBy    int64  `json:"approved_by"`
	Reason        string `json:"reason"`
}
