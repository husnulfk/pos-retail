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

	// Shift Kasir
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

	// Immutable Stock Ledger (penjualan, retur, opname, restok)
	protected.GET("/stock/movements", h.ListStockMovements)
	protected.POST("/stock/movements", spvOrAdmin, h.RecordStockMovement)

	// Diskon, Kupon, & Paket Bundle
	protected.GET("/promotions", h.ListPromotions)
	protected.GET("/promotions/:id", h.GetPromotion)
	protected.POST("/promotions", adminOnly, h.CreatePromotion)
	protected.PUT("/promotions/:id", adminOnly, h.UpdatePromotion)
	protected.DELETE("/promotions/:id", adminOnly, h.DeletePromotion)
	protected.POST("/promotions/evaluate", h.EvaluatePromotions)

	// Laporan & Analitik (MVP)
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

func (h *Handler) Checkout(c *gin.Context) {
	idemKey := strings.TrimSpace(c.GetHeader("Idempotency-Key"))
	if idemKey == "" {
		c.JSON(http.StatusBadRequest, errBody("MISSING_IDEMPOTENCY_KEY", "header Idempotency-Key wajib diisi"))
		return
	}
	var req CheckoutRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, errBody("INVALID_REQUEST", err.Error()))
		return
	}

	claims := auth.CurrentClaims(c)
	promos, err := h.store.ListPromotions(c.Request.Context(), true)
	if err != nil {
		writeErr(c, err)
		return
	}
	if len(promos) > 0 || strings.TrimSpace(req.CouponCode) != "" {
		eval, err := h.evaluateCartItems(c, req.Items, promos, req.CouponCode)
		if err != nil {
			writeErr(c, err)
			return
		}
		for i := range req.Items {
			req.Items[i].DiscountAmount = eval.Items[i].DiscountAmount
		}
		req.DiscountAmount = eval.TotalOrderDiscount
		if eval.AppliedCoupon != "" {
			tag := "[KUPON: " + eval.AppliedCoupon + "]"
			if strings.TrimSpace(req.Notes) == "" {
				req.Notes = tag
			} else {
				req.Notes = strings.TrimSpace(req.Notes) + " " + tag
			}
		}
	}

	res, err := h.store.Checkout(c.Request.Context(), idemKey, claims.UserID, req)
	if err != nil {
		writeErr(c, err)
		return
	}

	status := http.StatusCreated
	if res.IsReplay {
		status = http.StatusOK
	}
	c.JSON(status, gin.H{"data": res})
}

func (h *Handler) resolveApprovalUser(c *gin.Context, supUser, supPin, actionDesc string) (int64, bool) {
	claims := auth.CurrentClaims(c)
	if claims.Role == auth.RoleSupervisor || claims.Role == auth.RoleAdmin {
		return claims.UserID, true
	}
	if strings.TrimSpace(supUser) == "" || strings.TrimSpace(supPin) == "" {
		c.JSON(http.StatusForbidden, errBody("SUPERVISOR_OVERRIDE_REQUIRED", "tindakan ini memerlukan otorisasi PIN Supervisor atau Admin"))
		return 0, false
	}
	if h.authStore == nil {
		c.JSON(http.StatusInternalServerError, errBody("AUTH_NOT_CONFIGURED", "verifikasi supervisor belum dikonfigurasi"))
		return 0, false
	}
	approver, err := auth.VerifySupervisorOverride(c.Request.Context(), h.authStore, supUser, supPin, actionDesc)
	if err != nil {
		switch {
		case errors.Is(err, auth.ErrInvalidOverride):
			c.JSON(http.StatusUnauthorized, errBody("INVALID_OVERRIDE", "username atau PIN supervisor salah"))
		case errors.Is(err, auth.ErrOverrideForbidden):
			c.JSON(http.StatusForbidden, errBody("OVERRIDE_FORBIDDEN", "akun tersebut tidak memiliki hak otorisasi Supervisor/Admin"))
		default:
			slog.Error("supervisor override check failed", "err", err)
			c.JSON(http.StatusInternalServerError, errBody("INTERNAL_ERROR", "gagal memverifikasi PIN supervisor"))
		}
		return 0, false
	}
	return approver.ID, true
}

func (h *Handler) ListTransactions(c *gin.Context) {
	var f TransactionFilter
	now := time.Now()
	if rawFrom := strings.TrimSpace(c.Query("from")); rawFrom != "" {
		t, err := time.ParseInLocation("2006-01-02", rawFrom, now.Location())
		if err != nil {
			c.JSON(http.StatusBadRequest, errBody("INVALID_REQUEST", "parameter from harus berformat YYYY-MM-DD"))
			return
		}
		f.From = &t
	}
	if rawTo := strings.TrimSpace(c.Query("to")); rawTo != "" {
		t, err := time.ParseInLocation("2006-01-02", rawTo, now.Location())
		if err != nil {
			c.JSON(http.StatusBadRequest, errBody("INVALID_REQUEST", "parameter to harus berformat YYYY-MM-DD"))
			return
		}
		end := t.AddDate(0, 0, 1)
		f.To = &end
	}
	if f.From != nil && f.To != nil && !f.From.Before(*f.To) {
		c.JSON(http.StatusBadRequest, errBody("INVALID_REQUEST", "tanggal from tidak boleh melebihi to"))
		return
	}
	if rawShift := strings.TrimSpace(c.Query("shift_id")); rawShift != "" {
		sid, err := strconv.ParseInt(rawShift, 10, 64)
		if err != nil || sid <= 0 {
			c.JSON(http.StatusBadRequest, errBody("INVALID_REQUEST", "shift_id tidak valid"))
			return
		}
		f.ShiftID = sid
	}
	if st := strings.ToUpper(strings.TrimSpace(c.Query("status"))); st != "" {
		if st != "COMPLETED" && st != "VOIDED" && st != "REFUNDED" {
			c.JSON(http.StatusBadRequest, errBody("INVALID_REQUEST", "status harus COMPLETED, VOIDED, atau REFUNDED"))
			return
		}
		f.Status = st
	}
	f.Search = c.Query("search")
	f.Limit, _ = strconv.Atoi(c.Query("limit"))

	rows, err := h.store.ListTransactions(c.Request.Context(), f)
	if err != nil {
		writeErr(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"data": rows})
}

func (h *Handler) GetTransactionDetail(c *gin.Context) {
	id, err := parseIDParam(c, "id")
	if err != nil {
		c.JSON(http.StatusBadRequest, errBody("INVALID_ID", "id transaksi tidak valid"))
		return
	}
	detail, err := h.store.GetTransactionDetail(c.Request.Context(), id)
	if err != nil {
		writeErr(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"data": detail})
}

func (h *Handler) VoidTransaction(c *gin.Context) {
	id, err := parseIDParam(c, "id")
	if err != nil {
		c.JSON(http.StatusBadRequest, errBody("INVALID_ID", "id transaksi tidak valid"))
		return
	}
	var req VoidTransactionRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, errBody("INVALID_REQUEST", err.Error()))
		return
	}
	req.Reason = strings.TrimSpace(req.Reason)
	if req.Reason == "" {
		c.JSON(http.StatusBadRequest, errBody("INVALID_REQUEST", "alasan void wajib diisi"))
		return
	}

	claims := auth.CurrentClaims(c)
	approvedBy, ok := h.resolveApprovalUser(
		c,
		req.SupervisorUsername,
		req.SupervisorPin,
		"void trx #"+strconv.FormatInt(id, 10)+" by "+claims.Username+": "+req.Reason,
	)
	if !ok {
		return
	}

	res, err := h.store.VoidTransaction(c.Request.Context(), id, approvedBy, req.Reason)
	if err != nil {
		writeErr(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"data": res})
}

func (h *Handler) ReturnTransaction(c *gin.Context) {
	id, err := parseIDParam(c, "id")
	if err != nil {
		c.JSON(http.StatusBadRequest, errBody("INVALID_ID", "id transaksi tidak valid"))
		return
	}
	var req ReturnTransactionRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, errBody("INVALID_REQUEST", err.Error()))
		return
	}
	req.Reason = strings.TrimSpace(req.Reason)
	if req.Reason == "" {
		c.JSON(http.StatusBadRequest, errBody("INVALID_REQUEST", "alasan retur wajib diisi"))
		return
	}

	claims := auth.CurrentClaims(c)
	approvedBy, ok := h.resolveApprovalUser(
		c,
		req.SupervisorUsername,
		req.SupervisorPin,
		"return trx #"+strconv.FormatInt(id, 10)+" by "+claims.Username+": "+req.Reason,
	)
	if !ok {
		return
	}

	res, err := h.store.ReturnTransaction(c.Request.Context(), id, approvedBy, claims.UserID, req)
	if err != nil {
		writeErr(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"data": res})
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

func (h *Handler) ListPromotions(c *gin.Context) {
	rows, err := h.store.ListPromotions(c.Request.Context(), c.Query("active_only") == "true")
	if err != nil {
		writeErr(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"data": rows})
}

func (h *Handler) GetPromotion(c *gin.Context) {
	id, err := parseIDParam(c, "id")
	if err != nil {
		c.JSON(http.StatusBadRequest, errBody("INVALID_ID", "id promo tidak valid"))
		return
	}
	p, err := h.store.GetPromotion(c.Request.Context(), id)
	if err != nil {
		writeErr(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"data": p})
}

func (h *Handler) CreatePromotion(c *gin.Context) {
	var req PromotionUpsertRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, errBody("INVALID_REQUEST", err.Error()))
		return
	}
	if err := ValidatePromotionRequest(req); err != nil {
		writeErr(c, err)
		return
	}
	claims := auth.CurrentClaims(c)
	id, err := h.store.CreatePromotion(c.Request.Context(), claims.UserID, req)
	if err != nil {
		writeErr(c, err)
		return
	}
	c.JSON(http.StatusCreated, gin.H{"data": gin.H{"id": id, "name": strings.TrimSpace(req.Name)}})
}

func (h *Handler) UpdatePromotion(c *gin.Context) {
	id, err := parseIDParam(c, "id")
	if err != nil {
		c.JSON(http.StatusBadRequest, errBody("INVALID_ID", "id promo tidak valid"))
		return
	}
	var req PromotionUpsertRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, errBody("INVALID_REQUEST", err.Error()))
		return
	}
	if err := ValidatePromotionRequest(req); err != nil {
		writeErr(c, err)
		return
	}
	if err := h.store.UpdatePromotion(c.Request.Context(), id, req); err != nil {
		writeErr(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"data": gin.H{"id": id, "name": strings.TrimSpace(req.Name)}})
}

func (h *Handler) DeletePromotion(c *gin.Context) {
	id, err := parseIDParam(c, "id")
	if err != nil {
		c.JSON(http.StatusBadRequest, errBody("INVALID_ID", "id promo tidak valid"))
		return
	}
	if err := h.store.DeletePromotion(c.Request.Context(), id); err != nil {
		writeErr(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"data": gin.H{"deleted": true, "id": id}})
}

func (h *Handler) EvaluatePromotions(c *gin.Context) {
	var req PromoEvalRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, errBody("INVALID_REQUEST", err.Error()))
		return
	}
	promos, err := h.store.ListPromotions(c.Request.Context(), true)
	if err != nil {
		writeErr(c, err)
		return
	}
	eval, err := h.evaluateCartItems(c, req.Items, promos, req.CouponCode)
	if err != nil {
		writeErr(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"data": eval})
}

func (h *Handler) evaluateCartItems(c *gin.Context, items []CheckoutItemRequest, promos []Promotion, couponCode string) (PromoEvaluation, error) {
	evalItems := make([]PromoEvalItem, 0, len(items))
	for _, it := range items {
		p, err := h.store.GetProduct(c.Request.Context(), it.ProductID)
		if err != nil {
			return PromoEvaluation{}, err
		}
		evalItems = append(evalItems, PromoEvalItem{
			ProductID: p.ID,
			Qty:       it.Qty,
			UnitPrice: p.Price,
			IsTaxable: p.IsTaxable,
		})
	}
	return EvaluatePromotions(evalItems, promos, couponCode, time.Now())
}

func parseReportDateRange(c *gin.Context) (time.Time, time.Time, error) {
	now := time.Now()
	today := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, now.Location())
	from := today.AddDate(0, 0, -6)
	to := today.AddDate(0, 0, 1)

	if rawFrom := strings.TrimSpace(c.Query("from")); rawFrom != "" {
		t, err := time.ParseInLocation("2006-01-02", rawFrom, now.Location())
		if err != nil {
			return time.Time{}, time.Time{}, errors.New("parameter from harus berformat YYYY-MM-DD")
		}
		from = t
	}
	if rawTo := strings.TrimSpace(c.Query("to")); rawTo != "" {
		t, err := time.ParseInLocation("2006-01-02", rawTo, now.Location())
		if err != nil {
			return time.Time{}, time.Time{}, errors.New("parameter to harus berformat YYYY-MM-DD")
		}
		to = t.AddDate(0, 0, 1)
	}
	if !from.Before(to) {
		return time.Time{}, time.Time{}, errors.New("tanggal from tidak boleh melebihi to")
	}
	return from, to, nil
}

func (h *Handler) GetDailySalesReport(c *gin.Context) {
	from, to, err := parseReportDateRange(c)
	if err != nil {
		c.JSON(http.StatusBadRequest, errBody("INVALID_REQUEST", err.Error()))
		return
	}
	rep, err := h.store.GetDailySalesReport(c.Request.Context(), from, to)
	if err != nil {
		writeErr(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"data": rep})
}

func (h *Handler) GetProductMarginReport(c *gin.Context) {
	from, to, err := parseReportDateRange(c)
	if err != nil {
		c.JSON(http.StatusBadRequest, errBody("INVALID_REQUEST", err.Error()))
		return
	}
	limit, _ := strconv.Atoi(c.Query("limit"))
	rep, err := h.store.GetProductMarginReport(c.Request.Context(), from, to, limit)
	if err != nil {
		writeErr(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"data": rep})
}

func (h *Handler) GetPeakCashierReport(c *gin.Context) {
	from, to, err := parseReportDateRange(c)
	if err != nil {
		c.JSON(http.StatusBadRequest, errBody("INVALID_REQUEST", err.Error()))
		return
	}
	rep, err := h.store.GetPeakCashierReport(c.Request.Context(), from, to)
	if err != nil {
		writeErr(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"data": rep})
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
