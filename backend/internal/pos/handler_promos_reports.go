package pos

import (
	"errors"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/gin-gonic/gin"

	"pos-retail/backend/internal/auth"
)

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
	ids := make([]int64, len(items))
	for i, it := range items {
		ids[i] = it.ProductID
	}
	productsByID, err := h.store.GetProductsByIDs(c.Request.Context(), ids)
	if err != nil {
		return PromoEvaluation{}, err
	}
	evalItems := make([]PromoEvalItem, 0, len(items))
	for _, it := range items {
		p, ok := productsByID[it.ProductID]
		if !ok {
			return PromoEvaluation{}, ErrNotFound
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
