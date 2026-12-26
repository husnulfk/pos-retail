package db

import (
	"strings"
	"testing"
)

func TestConfigFromEnv_RequiresCredentials(t *testing.T) {
	t.Setenv("ORACLE_USER", "")
	t.Setenv("ORACLE_PASSWORD", "")

	if _, err := ConfigFromEnv(); err == nil {
		t.Fatal("expected error when credentials are missing")
	}
}

func TestConfigFromEnv_AndBuildDSN(t *testing.T) {
	t.Setenv("ORACLE_HOST", "127.0.0.1")
	t.Setenv("ORACLE_PORT", "1521")
	t.Setenv("ORACLE_SERVICE", "FREEPDB1")
	t.Setenv("ORACLE_USER", "pos_user")
	t.Setenv("ORACLE_PASSWORD", "p@ss#123")

	cfg, err := ConfigFromEnv()
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}

	dsn := BuildDSN(cfg)
	if !strings.HasPrefix(dsn, "oracle://") || !strings.Contains(dsn, "127.0.0.1:1521/FREEPDB1") {
		t.Fatalf("unexpected DSN: %s", dsn)
	}
}
