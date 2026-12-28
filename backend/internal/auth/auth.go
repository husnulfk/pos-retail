package auth

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/golang-jwt/jwt/v5"
	"github.com/jmoiron/sqlx"
	go_ora "github.com/sijms/go-ora/v2"
	"golang.org/x/crypto/bcrypt"
)

const (
	RoleCashier    = "CASHIER"
	RoleSupervisor = "SUPERVISOR"
	RoleAdmin      = "ADMIN"

	claimsContextKey = "auth_claims"
)

var (
	ErrUserNotFound      = errors.New("user not found")
	ErrInvalidToken      = errors.New("invalid or expired token")
	ErrInvalidOverride   = errors.New("invalid supervisor credentials")
	ErrOverrideForbidden = errors.New("supervisor or admin role required")
)

type User struct {
	ID       int64  `json:"id"`
	Username string `json:"username"`
	FullName string `json:"full_name"`
	PinHash  string `json:"-"`
	Role     string `json:"role"`
	IsActive bool   `json:"is_active"`
}

type Claims struct {
	UserID   int64  `json:"uid"`
	Username string `json:"username"`
	Role     string `json:"role"`
	jwt.RegisteredClaims
}

type Store interface {
	GetUserByUsername(ctx context.Context, username string) (User, error)
	LogAuthEvent(ctx context.Context, userID int64, action, details string) error
}

// OracleStore calls PL/SQL procedures defined in database/oracle/03_auth_procedures.sql.
type OracleStore struct {
	db *sqlx.DB
}

func NewOracleStore(db *sqlx.DB) *OracleStore {
	return &OracleStore{db: db}
}

func (s *OracleStore) GetUserByUsername(ctx context.Context, username string) (User, error) {
	var (
		id, isActive, found     int64
		fullName, pinHash, role string
	)
	// go-ora requires explicit Size on string OUT params to avoid ORA-06502 buffer too small.
	_, err := s.db.ExecContext(ctx,
		`BEGIN sp_auth_get_user(:1, :2, :3, :4, :5, :6, :7); END;`,
		username,
		sql.Out{Dest: &id},
		go_ora.Out{Dest: &fullName, Size: 255},
		go_ora.Out{Dest: &pinHash, Size: 255},
		go_ora.Out{Dest: &role, Size: 50},
		sql.Out{Dest: &isActive},
		sql.Out{Dest: &found},
	)
	if err != nil {
		return User{}, fmt.Errorf("call sp_auth_get_user: %w", err)
	}
	if found == 0 {
		return User{}, ErrUserNotFound
	}
	return User{
		ID:       id,
		Username: strings.TrimSpace(username),
		FullName: fullName,
		PinHash:  pinHash,
		Role:     role,
		IsActive: isActive == 1,
	}, nil
}

func (s *OracleStore) LogAuthEvent(ctx context.Context, userID int64, action, details string) error {
	_, err := s.db.ExecContext(ctx,
		`BEGIN sp_audit_log_auth(:1, :2, :3); END;`,
		userID, action, details,
	)
	if err != nil {
		return fmt.Errorf("call sp_audit_log_auth: %w", err)
	}
	return nil
}

// CheckRoleInDB calls sp_auth_check_role when an operation requires fresh DB-level RBAC verification.
func (s *OracleStore) CheckRoleInDB(ctx context.Context, userID int64, allowedRoles ...string) (bool, error) {
	var allowed int64
	_, err := s.db.ExecContext(ctx,
		`BEGIN sp_auth_check_role(:1, :2, :3); END;`,
		userID,
		strings.Join(allowedRoles, ","),
		sql.Out{Dest: &allowed},
	)
	if err != nil {
		return false, fmt.Errorf("call sp_auth_check_role: %w", err)
	}
	return allowed == 1, nil
}

type TokenManager struct {
	secret []byte
	ttl    time.Duration
}

func NewTokenManager(secret string, ttl time.Duration) (*TokenManager, error) {
	if len(secret) < 32 {
		return nil, errors.New("JWT_SECRET must be at least 32 characters")
	}
	if ttl <= 0 {
		ttl = 12 * time.Hour
	}
	return &TokenManager{secret: []byte(secret), ttl: ttl}, nil
}

func (tm *TokenManager) Sign(u User) (string, int64, error) {
	now := time.Now()
	claims := Claims{
		UserID:   u.ID,
		Username: u.Username,
		Role:     u.Role,
		RegisteredClaims: jwt.RegisteredClaims{
			Subject:   fmt.Sprintf("%d", u.ID),
			IssuedAt:  jwt.NewNumericDate(now),
			ExpiresAt: jwt.NewNumericDate(now.Add(tm.ttl)),
		},
	}
	tok, err := jwt.NewWithClaims(jwt.SigningMethodHS256, claims).SignedString(tm.secret)
	if err != nil {
		return "", 0, fmt.Errorf("sign jwt: %w", err)
	}
	return tok, int64(tm.ttl.Seconds()), nil
}

func (tm *TokenManager) Parse(tokenStr string) (*Claims, error) {
	tok, err := jwt.ParseWithClaims(tokenStr, &Claims{}, func(t *jwt.Token) (any, error) {
		if t.Method != jwt.SigningMethodHS256 {
			return nil, ErrInvalidToken
		}
		return tm.secret, nil
	})
	if err != nil || !tok.Valid {
		return nil, ErrInvalidToken
	}
	claims, ok := tok.Claims.(*Claims)
	if !ok {
		return nil, ErrInvalidToken
	}
	return claims, nil
}

func HashPassword(plain string) (string, error) {
	b, err := bcrypt.GenerateFromPassword([]byte(plain), bcrypt.DefaultCost)
	return string(b), err
}

func VerifyPassword(hash, plain string) bool {
	return bcrypt.CompareHashAndPassword([]byte(hash), []byte(plain)) == nil
}

// VerifySupervisorOverride checks supervisor/admin credentials without altering the cashier session JWT.
func VerifySupervisorOverride(ctx context.Context, store Store, username, pin, details string) (User, error) {
	username = strings.TrimSpace(username)
	pin = strings.TrimSpace(pin)
	if username == "" || !isValidPin(pin) {
		return User{}, ErrInvalidOverride
	}

	user, err := store.GetUserByUsername(ctx, username)
	if err != nil {
		if errors.Is(err, ErrUserNotFound) {
			return User{}, ErrInvalidOverride
		}
		return User{}, err
	}

	if !user.IsActive {
		_ = store.LogAuthEvent(ctx, user.ID, "SUPERVISOR_OVERRIDE_BLOCKED", details)
		return User{}, ErrOverrideForbidden
	}

	if user.Role != RoleSupervisor && user.Role != RoleAdmin {
		_ = store.LogAuthEvent(ctx, user.ID, "SUPERVISOR_OVERRIDE_DENIED", details)
		return User{}, ErrOverrideForbidden
	}

	if user.PinHash == "" || !VerifyPassword(user.PinHash, pin) {
		_ = store.LogAuthEvent(ctx, user.ID, "SUPERVISOR_OVERRIDE_FAILED", details)
		return User{}, ErrInvalidOverride
	}

	_ = store.LogAuthEvent(ctx, user.ID, "SUPERVISOR_OVERRIDE_SUCCESS", details)
	return user, nil
}

type Handler struct {
	store  Store
	tokens *TokenManager
}

func NewHandler(store Store, tokens *TokenManager) *Handler {
	return &Handler{store: store, tokens: tokens}
}

type loginRequest struct {
	Username string `json:"username" binding:"required"`
	Pin      string `json:"pin" binding:"required"`
}

func isValidPin(pin string) bool {
	if len(pin) < 4 || len(pin) > 8 {
		return false
	}
	for _, r := range pin {
		if r < '0' || r > '9' {
			return false
		}
	}
	return true
}

func (h *Handler) Login(c *gin.Context) {
	var req loginRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{
			"error": gin.H{"code": "INVALID_REQUEST", "message": "username dan PIN wajib diisi"},
		})
		return
	}
	pin := strings.TrimSpace(req.Pin)
	if !isValidPin(pin) {
		c.JSON(http.StatusBadRequest, gin.H{
			"error": gin.H{"code": "INVALID_REQUEST", "message": "PIN harus berupa 4-8 digit angka"},
		})
		return
	}

	user, err := h.store.GetUserByUsername(c.Request.Context(), req.Username)
	if err != nil {
		if errors.Is(err, ErrUserNotFound) {
			c.JSON(http.StatusUnauthorized, gin.H{
				"error": gin.H{"code": "INVALID_CREDENTIALS", "message": "username atau PIN salah"},
			})
			return
		}
		slog.Error("auth login lookup failed", "username", req.Username, "err", err)
		c.JSON(http.StatusInternalServerError, gin.H{
			"error": gin.H{"code": "AUTH_ERROR", "message": "gagal memverifikasi akun"},
		})
		return
	}

	if !user.IsActive {
		_ = h.store.LogAuthEvent(c.Request.Context(), user.ID, "LOGIN_BLOCKED", "akun nonaktif")
		c.JSON(http.StatusForbidden, gin.H{
			"error": gin.H{"code": "USER_INACTIVE", "message": "akun tidak aktif"},
		})
		return
	}

	if user.PinHash == "" || !VerifyPassword(user.PinHash, pin) {
		_ = h.store.LogAuthEvent(c.Request.Context(), user.ID, "LOGIN_FAILED", "pin salah")
		c.JSON(http.StatusUnauthorized, gin.H{
			"error": gin.H{"code": "INVALID_CREDENTIALS", "message": "username atau PIN salah"},
		})
		return
	}

	token, expiresIn, err := h.tokens.Sign(user)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{
			"error": gin.H{"code": "TOKEN_ERROR", "message": "gagal membuat token"},
		})
		return
	}

	// Best-effort audit log; do not block cashier login if audit insert fails.
	_ = h.store.LogAuthEvent(c.Request.Context(), user.ID, "LOGIN_SUCCESS", "jwt issued")

	c.JSON(http.StatusOK, gin.H{
		"data": gin.H{
			"access_token": token,
			"token_type":   "Bearer",
			"expires_in":   expiresIn,
			"user":         user,
		},
	})
}

func (h *Handler) Me(c *gin.Context) {
	claims := CurrentClaims(c)
	c.JSON(http.StatusOK, gin.H{
		"data": gin.H{
			"id":       claims.UserID,
			"username": claims.Username,
			"role":     claims.Role,
		},
	})
}

func RequireAuth(tokens *TokenManager) gin.HandlerFunc {
	return func(c *gin.Context) {
		raw := c.GetHeader("Authorization")
		if !strings.HasPrefix(raw, "Bearer ") {
			c.AbortWithStatusJSON(http.StatusUnauthorized, gin.H{
				"error": gin.H{"code": "UNAUTHORIZED", "message": "token Bearer tidak ditemukan"},
			})
			return
		}

		claims, err := tokens.Parse(strings.TrimPrefix(raw, "Bearer "))
		if err != nil {
			c.AbortWithStatusJSON(http.StatusUnauthorized, gin.H{
				"error": gin.H{"code": "UNAUTHORIZED", "message": "token tidak valid atau kedaluwarsa"},
			})
			return
		}

		c.Set(claimsContextKey, claims)
		c.Next()
	}
}

func RequireRoles(allowed ...string) gin.HandlerFunc {
	set := make(map[string]struct{}, len(allowed))
	for _, r := range allowed {
		set[r] = struct{}{}
	}
	return func(c *gin.Context) {
		claims := CurrentClaims(c)
		if claims == nil {
			c.AbortWithStatusJSON(http.StatusUnauthorized, gin.H{
				"error": gin.H{"code": "UNAUTHORIZED", "message": "autentikasi diperlukan"},
			})
			return
		}
		if _, ok := set[claims.Role]; !ok {
			c.AbortWithStatusJSON(http.StatusForbidden, gin.H{
				"error": gin.H{"code": "FORBIDDEN", "message": "peran tidak memiliki izin akses"},
			})
			return
		}
		c.Next()
	}
}

func CurrentClaims(c *gin.Context) *Claims {
	v, ok := c.Get(claimsContextKey)
	if !ok {
		return nil
	}
	claims, _ := v.(*Claims)
	return claims
}
