package main

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"strconv"
	"strings"
	"syscall"
	"time"

	"github.com/gin-gonic/gin"

	"pos-retail/backend/internal/auth"
	"pos-retail/backend/internal/db"
	"pos-retail/backend/internal/pos"
	"pos-retail/backend/internal/server"
)

func main() {
	logger := slog.New(slog.NewJSONHandler(os.Stdout, nil))
	slog.SetDefault(logger)

	loadDotEnv(".env")
	if mode := strings.TrimSpace(os.Getenv("GIN_MODE")); mode != "" {
		gin.SetMode(mode)
	}

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	ttlHours := 12
	if raw := os.Getenv("JWT_TTL_HOURS"); raw != "" {
		if h, err := strconv.Atoi(raw); err == nil && h > 0 {
			ttlHours = h
		}
	}
	tokens, err := auth.NewTokenManager(os.Getenv("JWT_SECRET"), time.Duration(ttlHours)*time.Hour)
	if err != nil {
		slog.Error("invalid jwt config", "err", err)
		os.Exit(1)
	}

	dbCfg, err := db.ConfigFromEnv()
	if err != nil {
		slog.Error("invalid database config", "err", err)
		os.Exit(1)
	}

	oracleDB, err := db.Connect(ctx, dbCfg)
	if err != nil {
		slog.Error("failed to connect to oracle", "err", err)
		os.Exit(1)
	}
	defer func() { _ = oracleDB.Close() }()

	port := os.Getenv("PORT")
	if port == "" {
		port = "8080"
	}

	authStore := auth.NewOracleStore(oracleDB)
	posStore := pos.NewOracleStore(oracleDB)
	srv := &http.Server{
		Addr:              ":" + port,
		Handler:           server.NewRouter(oracleDB, authStore, posStore, tokens),
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       15 * time.Second,
		WriteTimeout:      30 * time.Second,
		IdleTimeout:       60 * time.Second,
		MaxHeaderBytes:    1 << 20,
	}

	go func() {
		slog.Info("api server started", "addr", srv.Addr)
		if err := srv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			slog.Error("server error", "err", err)
			stop()
		}
	}()

	<-ctx.Done()
	slog.Info("shutting down api server")

	shutdownCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	if err := srv.Shutdown(shutdownCtx); err != nil {
		slog.Error("graceful shutdown failed", "err", err)
		os.Exit(1)
	}
}

func loadDotEnv(path string) {
	b, err := os.ReadFile(path)
	if err != nil {
		return
	}
	for _, line := range strings.Split(string(b), "\n") {
		line = strings.TrimSpace(line)
		if line == "" || strings.HasPrefix(line, "#") {
			continue
		}
		k, v, ok := strings.Cut(line, "=")
		if !ok {
			continue
		}
		k = strings.TrimSpace(k)
		v = strings.Trim(strings.TrimSpace(v), `"'`)
		if k != "" && os.Getenv(k) == "" {
			_ = os.Setenv(k, v)
		}
	}
}
