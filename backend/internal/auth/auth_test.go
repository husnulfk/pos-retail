package auth

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
)

const testSecret = "0123456789abcdef0123456789abcdef"

type memStore struct {
	users map[string]User
	logs  []string
}

func (m *memStore) GetUserByUsername(_ context.Context, username string) (User, error) {
	u, ok := m.users[username]
	if !ok {
		return User{}, ErrUserNotFound
	}
	return u, nil
}

func (m *memStore) LogAuthEvent(_ context.Context, _ int64, action, _ string) error {
	m.logs = append(m.logs, action)
	return nil
}

func TestTokenManager_SignAndParse(t *testing.T) {
	tm, err := NewTokenManager(testSecret, time.Hour)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}

	tok, _, err := tm.Sign(User{ID: 7, Username: "kasir01", Role: RoleCashier})
	if err != nil {
		t.Fatalf("sign failed: %v", err)
	}

	claims, err := tm.Parse(tok)
	if err != nil {
		t.Fatalf("parse failed: %v", err)
	}
	if claims.UserID != 7 || claims.Role != RoleCashier {
		t.Fatalf("unexpected claims: %+v", claims)
	}

	other, _ := NewTokenManager("fedcba9876543210fedcba9876543210", time.Hour)
	if _, err := other.Parse(tok); err == nil {
		t.Fatal("expected error when parsing with wrong secret")
	}
}

func TestLoginAndRBAC(t *testing.T) {
	gin.SetMode(gin.TestMode)

	hash, err := HashPassword("123456")
	if err != nil {
		t.Fatalf("hash failed: %v", err)
	}

	store := &memStore{
		users: map[string]User{
			"kasir01":  {ID: 3, Username: "kasir01", FullName: "Andi", PinHash: hash, Role: RoleCashier, IsActive: true},
			"spv01":    {ID: 2, Username: "spv01", FullName: "Siti", PinHash: hash, Role: RoleSupervisor, IsActive: true},
			"admin":    {ID: 1, Username: "admin", FullName: "Budi", PinHash: hash, Role: RoleAdmin, IsActive: true},
			"inactive": {ID: 9, Username: "inactive", FullName: "Nonaktif", PinHash: hash, Role: RoleCashier, IsActive: false},
		},
	}

	tm, _ := NewTokenManager(testSecret, time.Hour)
	h := NewHandler(store, tm)

	r := gin.New()
	r.POST("/login", h.Login)
	r.GET("/me", RequireAuth(tm), h.Me)
	r.POST("/void", RequireAuth(tm), RequireRoles(RoleSupervisor, RoleAdmin), func(c *gin.Context) {
		c.Status(http.StatusOK)
	})
	r.POST("/products", RequireAuth(tm), RequireRoles(RoleAdmin), func(c *gin.Context) {
		c.Status(http.StatusOK)
	})

	login := func(username, pin string) *httptest.ResponseRecorder {
		body, _ := json.Marshal(map[string]string{"username": username, "pin": pin})
		req := httptest.NewRequest(http.MethodPost, "/login", bytes.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		rec := httptest.NewRecorder()
		r.ServeHTTP(rec, req)
		return rec
	}

	if rec := login("kasir01", "abc"); rec.Code != http.StatusBadRequest {
		t.Fatalf("non-digit pin: got %d, want 400", rec.Code)
	}
	if rec := login("kasir01", "999999"); rec.Code != http.StatusUnauthorized {
		t.Fatalf("wrong pin: got %d, want 401", rec.Code)
	}
	if rec := login("inactive", "123456"); rec.Code != http.StatusForbidden {
		t.Fatalf("inactive user: got %d, want 403", rec.Code)
	}

	// Obtain tokens for each role
	tokenFor := func(username string) string {
		rec := login(username, "123456")
		if rec.Code != http.StatusOK {
			t.Fatalf("login %s: got %d, want 200", username, rec.Code)
		}
		var resp struct {
			Data struct {
				AccessToken string `json:"access_token"`
			} `json:"data"`
		}
		if err := json.Unmarshal(rec.Body.Bytes(), &resp); err != nil || resp.Data.AccessToken == "" {
			t.Fatalf("missing token in response: %s", rec.Body.String())
		}
		return resp.Data.AccessToken
	}

	cashierTok := tokenFor("kasir01")
	spvTok := tokenFor("spv01")
	adminTok := tokenFor("admin")

	cases := []struct {
		name     string
		method   string
		path     string
		token    string
		wantCode int
	}{
		{"no token on /me", http.MethodGet, "/me", "", http.StatusUnauthorized},
		{"cashier on /me", http.MethodGet, "/me", cashierTok, http.StatusOK},
		{"cashier blocked on /void", http.MethodPost, "/void", cashierTok, http.StatusForbidden},
		{"supervisor allowed on /void", http.MethodPost, "/void", spvTok, http.StatusOK},
		{"supervisor blocked on /products", http.MethodPost, "/products", spvTok, http.StatusForbidden},
		{"admin allowed on /products", http.MethodPost, "/products", adminTok, http.StatusOK},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			req := httptest.NewRequest(tc.method, tc.path, nil)
			if tc.token != "" {
				req.Header.Set("Authorization", "Bearer "+tc.token)
			}
			rec := httptest.NewRecorder()
			r.ServeHTTP(rec, req)
			if rec.Code != tc.wantCode {
				t.Fatalf("got %d, want %d", rec.Code, tc.wantCode)
			}
		})
	}
}
