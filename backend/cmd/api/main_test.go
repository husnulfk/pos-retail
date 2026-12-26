package main

import (
	"os"
	"path/filepath"
	"testing"
)

func TestLoadDotEnv(t *testing.T) {
	p := filepath.Join(t.TempDir(), ".env")
	content := "# comment\nTEST_DOTENV_A=hello\nTEST_DOTENV_B=\"quoted_val\"\r\n"
	if err := os.WriteFile(p, []byte(content), 0o600); err != nil {
		t.Fatal(err)
	}
	t.Setenv("TEST_DOTENV_A", "")
	t.Setenv("TEST_DOTENV_B", "")

	loadDotEnv(p)

	if got := os.Getenv("TEST_DOTENV_A"); got != "hello" {
		t.Fatalf("TEST_DOTENV_A = %q, want hello", got)
	}
	if got := os.Getenv("TEST_DOTENV_B"); got != "quoted_val" {
		t.Fatalf("TEST_DOTENV_B = %q, want quoted_val", got)
	}
}
