# POS Retail

Aplikasi Point of Sale (POS) retail full-stack dengan Oracle Database, Go (Gin + `go-ora/v2`), dan React + TypeScript + Tailwind CSS.

## 1. Setup Database Oracle

Jalankan skrip di `database/oracle/` secara berurutan (`F5` di Toad for Oracle / SQL*Plus):

1. `01_core_pos_schema.sql` — Skema inti, partisi bulanan, trigger immutable `stock_movements`
2. `02_seed_dummy_data.sql` — Data dummy (3 akun default, 6 kategori, 25 SKU, 8 transaksi contoh)
3. `03_auth_procedures.sql` — Prosedur autentikasi & audit log
4. `04_pos_core_procedures.sql` — Prosedur katalog, stok, & `sp_checkout_process`
5. `05_promotions_schema.sql` — Tabel promo, kupon, & bundle
6. `06_analytics_procedures.sql` — Prosedur laporan penjualan & margin
7. `07_shift_cash_movements.sql` — Kas masuk/keluar shift (idempotent)
8. `08_void_return_procedures.sql` — Void & retur dengan reversing stock ledger (idempotent)

Akun dummy default (`02_seed_dummy_data.sql`):
- `admin` (`ADMIN`) — PIN: `111111`
- `spv01` (`SUPERVISOR`) — PIN: `222222`
- `kasir01` (`CASHIER`) — PIN: `123456`

## 2. Development Lokal

```powershell
# Backend (port 8080)
Copy-Item backend\.env.example backend\.env
cd backend; go run ./cmd/api

# Frontend (port 5173, proxy /api -> localhost:8080)
cd frontend; npm ci; npm run dev
```

## 3. Deploy ke Windows Server

1. Siapkan `backend\.env` dari `backend\.env.example`:
   - Ganti `JWT_SECRET` dengan string acak minimal 32 karakter.
   - Set `GIN_MODE=release`.
   - Sesuaikan `ORACLE_HOST`, `ORACLE_PORT`, `ORACLE_SERVICE`, `ORACLE_USER`, `ORACLE_PASSWORD`.
2. Build binary backend & static bundle frontend:
   ```powershell
   cd backend; go build -trimpath -ldflags="-s -w" -o bin\pos-api.exe ./cmd/api
   cd ..\frontend; npm ci; npm run build
   ```
3. Jalankan `backend\bin\pos-api.exe` (disarankan sebagai Windows Service, mis. via NSSM, dengan working directory `backend\`).
4. Sajikan folder `frontend\dist\` lewat Nginx for Windows (gunakan contoh di `frontend\nginx.conf` yang sudah proxy `/api/` ke `http://127.0.0.1:8080/api/`) atau IIS dengan reverse proxy `/api/` ke `http://127.0.0.1:8080`.
5. Cek kesehatan layanan:
   ```powershell
   Invoke-RestMethod http://localhost/api/v1/health
   ```

## 4. Verifikasi & Test

```powershell
cd backend; go test ./...
cd ..\frontend; npm run lint; npm test; npm run build
```
