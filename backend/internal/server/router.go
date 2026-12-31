package server

import (
	"context"
	"net/http"
	"os"
	"strings"
	"time"

	"github.com/gin-gonic/gin"

	"pos-retail/backend/internal/auth"
	"pos-retail/backend/internal/pos"
)

const maxRequestBodyBytes = 2 << 20 // 2 MiB

type Pinger interface {
	PingContext(ctx context.Context) error
}

func NewRouter(db Pinger, authStore auth.Store, posStore pos.Store, tokens *auth.TokenManager) *gin.Engine {
	r := gin.New()
	r.Use(gin.Logger(), gin.Recovery(), securityHeaders(), bodyLimit(maxRequestBodyBytes))

	if origins := parseCSVEnv("CORS_ALLOWED_ORIGINS"); len(origins) > 0 {
		r.Use(corsMiddleware(origins))
	}

	if proxies := parseCSVEnv("TRUSTED_PROXIES"); len(proxies) > 0 {
		_ = r.SetTrustedProxies(proxies)
	} else {
		_ = r.SetTrustedProxies(nil)
	}

	v1 := r.Group("/api/v1")
	v1.GET("/health", func(c *gin.Context) {
		ctx, cancel := context.WithTimeout(c.Request.Context(), 2*time.Second)
		defer cancel()

		if err := db.PingContext(ctx); err != nil {
			c.JSON(http.StatusServiceUnavailable, gin.H{
				"error": gin.H{
					"code":    "DB_UNAVAILABLE",
					"message": "database ping failed",
				},
			})
			return
		}
		c.JSON(http.StatusOK, gin.H{
			"data": gin.H{"status": "ok", "database": "oracle"},
		})
	})

	if authStore != nil && tokens != nil {
		authHandler := auth.NewHandler(authStore, tokens)
		authGroup := v1.Group("/auth")
		authGroup.POST("/login", authHandler.Login)
		authGroup.GET("/me", auth.RequireAuth(tokens), authHandler.Me)
	}

	if posStore != nil && tokens != nil {
		pos.NewHandler(posStore, authStore).RegisterRoutes(v1, tokens)
	}

	return r
}

func parseCSVEnv(key string) []string {
	raw := strings.TrimSpace(os.Getenv(key))
	if raw == "" {
		return nil
	}
	var out []string
	for _, item := range strings.Split(raw, ",") {
		if v := strings.TrimSpace(item); v != "" {
			out = append(out, v)
		}
	}
	return out
}

func securityHeaders() gin.HandlerFunc {
	return func(c *gin.Context) {
		h := c.Writer.Header()
		h.Set("X-Content-Type-Options", "nosniff")
		h.Set("X-Frame-Options", "DENY")
		h.Set("Referrer-Policy", "no-referrer")
		c.Next()
	}
}

func bodyLimit(limit int64) gin.HandlerFunc {
	return func(c *gin.Context) {
		if c.Request.Body != nil {
			c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, limit)
		}
		c.Next()
	}
}

func corsMiddleware(allowed []string) gin.HandlerFunc {
	set := make(map[string]struct{}, len(allowed))
	for _, o := range allowed {
		set[o] = struct{}{}
	}
	return func(c *gin.Context) {
		origin := c.GetHeader("Origin")
		if _, ok := set[origin]; ok {
			h := c.Writer.Header()
			h.Set("Access-Control-Allow-Origin", origin)
			h.Set("Vary", "Origin")
			h.Set("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS")
			h.Set("Access-Control-Allow-Headers", "Authorization, Content-Type, Idempotency-Key")
			if c.Request.Method == http.MethodOptions {
				c.AbortWithStatus(http.StatusNoContent)
				return
			}
		}
		c.Next()
	}
}
