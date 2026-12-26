package db

import (
	"context"
	"fmt"
	"os"
	"strconv"
	"time"

	"github.com/jmoiron/sqlx"
	go_ora "github.com/sijms/go-ora/v2"
)

type Config struct {
	Host     string
	Port     int
	Service  string
	User     string
	Password string
}

func ConfigFromEnv() (Config, error) {
	port := 1521
	if raw := os.Getenv("ORACLE_PORT"); raw != "" {
		p, err := strconv.Atoi(raw)
		if err != nil || p <= 0 {
			return Config{}, fmt.Errorf("invalid ORACLE_PORT %q", raw)
		}
		port = p
	}

	cfg := Config{
		Host:     envOr("ORACLE_HOST", "localhost"),
		Port:     port,
		Service:  envOr("ORACLE_SERVICE", "FREEPDB1"),
		User:     os.Getenv("ORACLE_USER"),
		Password: os.Getenv("ORACLE_PASSWORD"),
	}
	if cfg.User == "" || cfg.Password == "" {
		return Config{}, fmt.Errorf("ORACLE_USER and ORACLE_PASSWORD must be set")
	}
	return cfg, nil
}

func BuildDSN(cfg Config) string {
	return go_ora.BuildUrl(cfg.Host, cfg.Port, cfg.Service, cfg.User, cfg.Password, map[string]string{
		"CONNECTION TIMEOUT": "10",
	})
}

func Connect(ctx context.Context, cfg Config) (*sqlx.DB, error) {
	db, err := sqlx.Open("oracle", BuildDSN(cfg))
	if err != nil {
		return nil, fmt.Errorf("open oracle connection: %w", err)
	}

	// Tuned for single-store POS checkout concurrency; adjust if running multiple instances.
	db.SetMaxOpenConns(25)
	db.SetMaxIdleConns(10)
	db.SetConnMaxLifetime(30 * time.Minute)
	db.SetConnMaxIdleTime(5 * time.Minute)

	pingCtx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	if err := db.PingContext(pingCtx); err != nil {
		_ = db.Close()
		return nil, fmt.Errorf("ping oracle (%s:%d/%s): %w", cfg.Host, cfg.Port, cfg.Service, err)
	}
	return db, nil
}

func envOr(key, fallback string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return fallback
}
