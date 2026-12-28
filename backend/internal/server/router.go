package server

import (
	"context"
	"net/http"
	"time"

	"github.com/gin-gonic/gin"

	"pos-retail/backend/internal/auth"
	"pos-retail/backend/internal/pos"
)

type Pinger interface {
	PingContext(ctx context.Context) error
}

func NewRouter(db Pinger, authStore auth.Store, posStore pos.Store, tokens *auth.TokenManager) *gin.Engine {
	r := gin.New()
	r.Use(gin.Logger(), gin.Recovery())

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
