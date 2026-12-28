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
