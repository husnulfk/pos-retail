package pos

import (
	"errors"
	"log/slog"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/gin-gonic/gin"

	"pos-retail/backend/internal/auth"
)

type Handler struct {
	store     Store
	authStore auth.Store
}

func NewHandler(store Store, authStore ...auth.Store) *Handler {
	var as auth.Store
	if len(authStore) > 0 {
		as = authStore[0]
	}
	return &Handler{store: store, authStore: as}
}

func (h *Handler) RegisterRoutes(v1 *gin.RouterGroup, tokens *auth.TokenManager) {
	protected := v1.Group("", auth.RequireAuth(tokens))
	adminOnly := auth.RequireRoles(auth.RoleAdmin)
	spvOrAdmin := auth.RequireRoles(auth.RoleSupervisor, auth.RoleAdmin)
	cashierUp := auth.RequireRoles(auth.RoleCashier, auth.RoleSupervisor, auth.RoleAdmin)

	// Katalog, Kategori & Barcode
	protected.GET("/categories", h.ListCategories)
	protected.POST("/categories", adminOnly, h.CreateCategory)
	protected.GET("/catalog/sync", h.SyncCatalog)
	protected.GET("/products", h.ListProducts)
	protected.GET("/products/:id", h.GetProduct)
	protected.POST("/products", adminOnly, h.CreateProduct)
	protected.PUT("/products/:id", adminOnly, h.UpdateProduct)
	protected.POST("/products/:id/barcodes", adminOnly, h.AddProductBarcode)

	// Shift Kasir & Kas Laci
	protected.GET("/shifts/current", h.GetCurrentShift)
	protected.POST("/shifts/open", h.OpenShift)
	protected.POST("/shifts/close", h.CloseShift)
	protected.GET("/shifts/current/cash-movements", cashierUp, h.ListCurrentShiftCashMovements)
	protected.POST("/shifts/current/cash-movements", cashierUp, h.RecordCurrentShiftCashMovement)

	// Checkout ACID + Idempotency & Riwayat/Void/Retur
	protected.POST("/transactions/checkout", h.Checkout)
	protected.GET("/transactions", cashierUp, h.ListTransactions)
	protected.GET("/transactions/:id", cashierUp, h.GetTransactionDetail)
	protected.POST("/transactions/:id/void", cashierUp, h.VoidTransaction)
	protected.POST("/transactions/:id/return", cashierUp, h.ReturnTransaction)

	// Immutable Stock Ledger
	protected.GET("/stock/movements", h.ListStockMovements)
	protected.POST("/stock/movements", spvOrAdmin, h.RecordStockMovement)

	// Diskon, Kupon, & Paket Bundle
	protected.GET("/promotions", h.ListPromotions)
	protected.GET("/promotions/:id", h.GetPromotion)
	protected.POST("/promotions", adminOnly, h.CreatePromotion)
	protected.PUT("/promotions/:id", adminOnly, h.UpdatePromotion)
	protected.DELETE("/promotions/:id", adminOnly, h.DeletePromotion)
	protected.POST("/promotions/evaluate", h.EvaluatePromotions)

	// Laporan & Analitik
	protected.GET("/reports/daily-sales", spvOrAdmin, h.GetDailySalesReport)
	protected.GET("/reports/product-margin", spvOrAdmin, h.GetProductMarginReport)
	protected.GET("/reports/peak-cashiers", spvOrAdmin, h.GetPeakCashierReport)
}

func (h *Handler) ListCategories(c *gin.Context) {
	rows, err := h.store.ListCategories(c.Request.Context())
	if err != nil {
		writeErr(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"data": rows})
}

func (h *Handler) CreateCategory(c *gin.Context) {
	var req CategoryCreateRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, errBody("INVALID_REQUEST", err.Error()))
		return
	}
	id, err := h.store.CreateCategory(c.Request.Context(), req)
	if err != nil {
		writeErr(c, err)
		return
	}
	c.JSON(http.StatusCreated, gin.H{"data": gin.H{"id": id, "code": strings.ToUpper(strings.TrimSpace(req.Code)), "name": req.Name}})
}

func (h *Handler) SyncCatalog(c *gin.Context) {
	var since *time.Time
	if raw := c.Query("updated_since"); raw != "" {
		t, err := time.Parse(time.RFC3339, raw)
		if err != nil {
			c.JSON(http.StatusBadRequest, errBody("INVALID_REQUEST", "updated_since harus berformat RFC3339"))
			return
		}
		since = &t
	}
	limit, _ := strconv.Atoi(c.Query("limit"))
	limit = clampLimit(limit, 500, 2000)

	products, err := h.store.SyncCatalog(c.Request.Context(), since, limit)
	if err != nil {
		writeErr(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{
		"data": products,
		"meta": gin.H{
			"synced_at": time.Now().Format(time.RFC3339),
			"count":     len(products),
			"has_more":  len(products) == limit,
		},
	})
}

func (h *Handler) ListProducts(c *gin.Context) {
	catID, _ := strconv.ParseInt(c.Query("category_id"), 10, 64)
	limit, _ := strconv.Atoi(c.Query("limit"))
	rows, err := h.store.ListProducts(c.Request.Context(), ProductFilter{
		Query:      c.Query("q"),
		CategoryID: catID,
		LowStock:   c.Query("low_stock") == "true",
		Limit:      limit,
	})
	if err != nil {
		writeErr(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"data": rows})
}

func (h *Handler) GetProduct(c *gin.Context) {
	id, err := parseIDParam(c, "id")
	if err != nil {
		c.JSON(http.StatusBadRequest, errBody("INVALID_ID", "id produk tidak valid"))
		return
	}
	p, err := h.store.GetProduct(c.Request.Context(), id)
	if err != nil {
		writeErr(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"data": p})
}

func (h *Handler) CreateProduct(c *gin.Context) {
	var req ProductUpsertRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, errBody("INVALID_REQUEST", err.Error()))
		return
	}
	id, err := h.store.CreateProduct(c.Request.Context(), req)
	if err != nil {
		writeErr(c, err)
		return
	}
	c.JSON(http.StatusCreated, gin.H{"data": gin.H{"id": id, "sku": req.SKU}})
}

func (h *Handler) UpdateProduct(c *gin.Context) {
	id, err := parseIDParam(c, "id")
	if err != nil {
		c.JSON(http.StatusBadRequest, errBody("INVALID_ID", "id produk tidak valid"))
		return
	}
	var req ProductUpsertRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, errBody("INVALID_REQUEST", err.Error()))
		return
	}
	if err := h.store.UpdateProduct(c.Request.Context(), id, req); err != nil {
		writeErr(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"data": gin.H{"id": id, "sku": req.SKU}})
}

func (h *Handler) AddProductBarcode(c *gin.Context) {
	productID, err := parseIDParam(c, "id")
	if err != nil {
		c.JSON(http.StatusBadRequest, errBody("INVALID_ID", "id produk tidak valid"))
		return
	}
	var req BarcodeCreateRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, errBody("INVALID_REQUEST", err.Error()))
		return
	}
	id, err := h.store.AddProductBarcode(c.Request.Context(), productID, req.Barcode)
	if err != nil {
		writeErr(c, err)
		return
	}
	c.JSON(http.StatusCreated, gin.H{"data": gin.H{"id": id, "product_id": productID, "barcode": req.Barcode}})
}

func (h *Handler) GetCurrentShift(c *gin.Context) {
	claims := auth.CurrentClaims(c)
	sh, err := h.store.GetActiveShift(c.Request.Context(), claims.UserID)
	if err != nil {
		writeErr(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"data": sh})
}

func (h *Handler) OpenShift(c *gin.Context) {
	var req OpenShiftRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, errBody("INVALID_REQUEST", err.Error()))
		return
	}
	claims := auth.CurrentClaims(c)
	sh, err := h.store.OpenShift(c.Request.Context(), claims.UserID, req)
	if err != nil {
		writeErr(c, err)
		return
	}
	c.JSON(http.StatusCreated, gin.H{"data": sh})
}

func (h *Handler) CloseShift(c *gin.Context) {
	var req CloseShiftRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, errBody("INVALID_REQUEST", err.Error()))
		return
	}
	claims := auth.CurrentClaims(c)
	res, err := h.store.CloseShift(c.Request.Context(), claims.UserID, req)
	if err != nil {
		writeErr(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"data": res})
}

func (h *Handler) ListCurrentShiftCashMovements(c *gin.Context) {
	claims := auth.CurrentClaims(c)
	summary, err := h.store.ListShiftCashMovements(c.Request.Context(), claims.UserID)
	if err != nil {
		writeErr(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"data": summary})
}

func (h *Handler) RecordCurrentShiftCashMovement(c *gin.Context) {
	var req ShiftCashMovementRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, errBody("INVALID_REQUEST", err.Error()))
		return
	}
	req.Reason = strings.TrimSpace(req.Reason)
	if req.Reason == "" {
		c.JSON(http.StatusBadRequest, errBody("INVALID_REQUEST", "alasan kas masuk/keluar wajib diisi"))
		return
	}
	claims := auth.CurrentClaims(c)
	mov, err := h.store.RecordShiftCashMovement(c.Request.Context(), claims.UserID, req)
	if err != nil {
		writeErr(c, err)
		return
	}
	c.JSON(http.StatusCreated, gin.H{"data": mov})
}

func (h *Handler) RecordStockMovement(c *gin.Context) {
	var req StockMovementRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, errBody("INVALID_REQUEST", err.Error()))
		return
	}
	claims := auth.CurrentClaims(c)
	res, err := h.store.RecordStockMovement(c.Request.Context(), claims.UserID, req)
	if err != nil {
		writeErr(c, err)
		return
	}
	c.JSON(http.StatusCreated, gin.H{"data": res})
}

func (h *Handler) ListStockMovements(c *gin.Context) {
	productID, _ := strconv.ParseInt(c.Query("product_id"), 10, 64)
	limit, _ := strconv.Atoi(c.Query("limit"))
	rows, err := h.store.ListStockMovements(c.Request.Context(), productID, c.Query("movement_type"), limit)
	if err != nil {
		writeErr(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"data": rows})
}

func parseIDParam(c *gin.Context, key string) (int64, error) {
	id, err := strconv.ParseInt(c.Param(key), 10, 64)
	if err != nil || id <= 0 {
		return 0, errors.New("invalid id")
	}
	return id, nil
}

func errBody(code, msg string) gin.H {
	return gin.H{"error": gin.H{"code": code, "message": msg}}
}

func writeErr(c *gin.Context, err error) {
	switch {
	case errors.Is(err, ErrNotFound):
		c.JSON(http.StatusNotFound, errBody("NOT_FOUND", "produk atau data tidak ditemukan di database"))
	case errors.Is(err, ErrConflict):
		c.JSON(http.StatusConflict, errBody("CONFLICT", "data duplikat atau konflik status"))
	case errors.Is(err, ErrShiftNotOpen):
		c.JSON(http.StatusConflict, errBody("SHIFT_NOT_OPEN", "shift kasir belum dibuka"))
	case errors.Is(err, ErrInsufficientStock):
		c.JSON(http.StatusConflict, errBody("INSUFFICIENT_STOCK", "stok produk tidak mencukupi"))
	case errors.Is(err, ErrInsufficientPayment):
		c.JSON(http.StatusUnprocessableEntity, errBody("INSUFFICIENT_PAYMENT", "nominal pembayaran kurang"))
	case errors.Is(err, ErrInvalidMovement):
		c.JSON(http.StatusBadRequest, errBody("INVALID_MOVEMENT", err.Error()))
	case errors.Is(err, ErrInvalidTransactionStatus):
		c.JSON(http.StatusConflict, errBody("INVALID_TRANSACTION_STATUS", err.Error()))
	case errors.Is(err, ErrInvalidPromotion):
		c.JSON(http.StatusBadRequest, errBody("INVALID_PROMOTION", err.Error()))
	case errors.Is(err, ErrInvalidCoupon):
		c.JSON(http.StatusUnprocessableEntity, errBody("INVALID_COUPON", err.Error()))
	default:
		slog.Error("pos handler internal error", "err", err)
		c.JSON(http.StatusInternalServerError, errBody("INTERNAL_ERROR", "terjadi kesalahan pada server"))
	}
}
