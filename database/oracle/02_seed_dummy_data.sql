-- =============================================================================
-- Retail POS — Seeding Data Dummy SKU & Master Data (Toad for Oracle Ready)
-- Prasyarat : Jalankan 01_core_pos_schema.sql terlebih dahulu
-- Eksekusi  : Di Toad for Oracle, jalankan dengan F5 (Execute as Script)
-- =============================================================================
-- Isi Seeding:
--   1. 3 User default (ADMIN, SUPERVISOR, CASHIER)
--   2. 6 Kategori produk minimarket
--   3. 25 SKU produk ritel Indonesia (termasuk 3 barang non-barcode & 3 low-stock)
--   4. 3 Barcode alternatif (kemasan lama / promo) di PRODUCT_BARCODES
--   5. Saldo awal stok di STOCK_MOVEMENTS agar sinkron 100% dengan PRODUCTS
-- =============================================================================

SET DEFINE OFF;

-- =============================================================================
-- 1. SEED USERS (Password dev: "password123", PIN dev: "123456" — bcrypt cost 10)
-- =============================================================================
INSERT INTO users (username, full_name, password_hash, pin_hash, role, is_active)
VALUES ('admin', 'Budi Santoso (Admin)', '$2a$10$7rC02T.fWo6aeMqGNg1lwu8l0W1BYC8iPywsJE9s1tRGnDzLcz8le', '$2a$10$1066A3LwSKHxXbqsgPf/1ucX.FokT/JRbyc7YK4BfnSYrSp.G.QTi', 'ADMIN', 1);

INSERT INTO users (username, full_name, password_hash, pin_hash, role, is_active)
VALUES ('spv01', 'Siti Rahma (Supervisor)', '$2a$10$7rC02T.fWo6aeMqGNg1lwu8l0W1BYC8iPywsJE9s1tRGnDzLcz8le', '$2a$10$1066A3LwSKHxXbqsgPf/1ucX.FokT/JRbyc7YK4BfnSYrSp.G.QTi', 'SUPERVISOR', 1);

INSERT INTO users (username, full_name, password_hash, pin_hash, role, is_active)
VALUES ('kasir01', 'Andi Pratama (Kasir 1)', '$2a$10$7rC02T.fWo6aeMqGNg1lwu8l0W1BYC8iPywsJE9s1tRGnDzLcz8le', '$2a$10$1066A3LwSKHxXbqsgPf/1ucX.FokT/JRbyc7YK4BfnSYrSp.G.QTi', 'CASHIER', 1);

-- =============================================================================
-- 2. SEED CATEGORIES
-- =============================================================================
INSERT INTO categories (code, name, is_active) VALUES ('MINUMAN',   'Minuman',                  1);
INSERT INTO categories (code, name, is_active) VALUES ('SNACK',     'Makanan Ringan',           1);
INSERT INTO categories (code, name, is_active) VALUES ('SEMBAKO',   'Sembako & Bahan Masak',    1);
INSERT INTO categories (code, name, is_active) VALUES ('PERAWATAN', 'Kebersihan & Perawatan',   1);
INSERT INTO categories (code, name, is_active) VALUES ('RUMAH',     'Kebutuhan Rumah Tangga',   1);
INSERT INTO categories (code, name, is_active) VALUES ('CURAH',     'Non-Barcode & Curah',      1);

-- =============================================================================
-- 3. SEED PRODUCTS (25 SKU Retail Minimarket)
-- =============================================================================
-- Kategori: MINUMAN
INSERT INTO products (category_id, sku, barcode, name, unit, cost_price, price, stock_qty, min_stock_qty, is_taxable, is_active)
VALUES ((SELECT id FROM categories WHERE code = 'MINUMAN'), 'MIN-001', '8992775210011', 'Aqua Air Mineral 600ml', 'BTL', 2800, 4000, 120, 24, 1, 1);

INSERT INTO products (category_id, sku, barcode, name, unit, cost_price, price, stock_qty, min_stock_qty, is_taxable, is_active)
VALUES ((SELECT id FROM categories WHERE code = 'MINUMAN'), 'MIN-002', '8992775210028', 'Aqua Air Mineral 1500ml', 'BTL', 5200, 7000, 60, 12, 1, 1);

INSERT INTO products (category_id, sku, barcode, name, unit, cost_price, price, stock_qty, min_stock_qty, is_taxable, is_active)
VALUES ((SELECT id FROM categories WHERE code = 'MINUMAN'), 'MIN-003', '8996001600269', 'Teh Pucuk Harum 350ml', 'BTL', 2900, 4200, 96, 20, 1, 1);

INSERT INTO products (category_id, sku, barcode, name, unit, cost_price, price, stock_qty, min_stock_qty, is_taxable, is_active)
VALUES ((SELECT id FROM categories WHERE code = 'MINUMAN'), 'MIN-004', '8991002101128', 'Good Day Cappuccino 250ml', 'BTL', 5500, 7500, 48, 12, 1, 1);

INSERT INTO products (category_id, sku, barcode, name, unit, cost_price, price, stock_qty, min_stock_qty, is_taxable, is_active)
VALUES ((SELECT id FROM categories WHERE code = 'MINUMAN'), 'MIN-005', '8998009010224', 'Ultra Milk Full Cream 250ml', 'PCS', 5800, 7800, 72, 15, 1, 1);

-- Kategori: SNACK
INSERT INTO products (category_id, sku, barcode, name, unit, cost_price, price, stock_qty, min_stock_qty, is_taxable, is_active)
VALUES ((SELECT id FROM categories WHERE code = 'SNACK'), 'SNK-001', '8990800001014', 'Chitato Sapi Panggang 68g', 'PCS', 8500, 11500, 45, 10, 1, 1);

INSERT INTO products (category_id, sku, barcode, name, unit, cost_price, price, stock_qty, min_stock_qty, is_taxable, is_active)
VALUES ((SELECT id FROM categories WHERE code = 'SNACK'), 'SNK-002', '8992761136031', 'Oreo Original 119.6g', 'PCS', 7200, 9800, 50, 10, 1, 1);

INSERT INTO products (category_id, sku, barcode, name, unit, cost_price, price, stock_qty, min_stock_qty, is_taxable, is_active)
VALUES ((SELECT id FROM categories WHERE code = 'SNACK'), 'SNK-003', '8991001100115', 'SilverQueen Cashew 58g', 'PCS', 11500, 15500, 35, 10, 1, 1);

INSERT INTO products (category_id, sku, barcode, name, unit, cost_price, price, stock_qty, min_stock_qty, is_taxable, is_active)
VALUES ((SELECT id FROM categories WHERE code = 'SNACK'), 'SNK-004', '8992779123456', 'Beng-Beng Wafer 25g', 'PCS', 1800, 2500, 100, 25, 1, 1);

INSERT INTO products (category_id, sku, barcode, name, unit, cost_price, price, stock_qty, min_stock_qty, is_taxable, is_active)
VALUES ((SELECT id FROM categories WHERE code = 'SNACK'), 'SNK-005', '8992745610112', 'Sari Roti Tawar Kupas', 'PCS', 13500, 17000, 8, 10, 0, 1); -- Low stock untuk uji alert

-- Kategori: SEMBAKO
INSERT INTO products (category_id, sku, barcode, name, unit, cost_price, price, stock_qty, min_stock_qty, is_taxable, is_active)
VALUES ((SELECT id FROM categories WHERE code = 'SEMBAKO'), 'SMB-001', '8998866200578', 'Indomie Goreng Original 85g', 'PCS', 2700, 3500, 200, 40, 1, 1);

INSERT INTO products (category_id, sku, barcode, name, unit, cost_price, price, stock_qty, min_stock_qty, is_taxable, is_active)
VALUES ((SELECT id FROM categories WHERE code = 'SEMBAKO'), 'SMB-002', '8998866200325', 'Indomie Kuah Soto Mie 70g', 'PCS', 2600, 3300, 160, 40, 1, 1);

INSERT INTO products (category_id, sku, barcode, name, unit, cost_price, price, stock_qty, min_stock_qty, is_taxable, is_active)
VALUES ((SELECT id FROM categories WHERE code = 'SEMBAKO'), 'SMB-003', '8992727001018', 'Bimoli Minyak Goreng Pouch 1L', 'PCS', 16500, 19500, 30, 10, 1, 1);

INSERT INTO products (category_id, sku, barcode, name, unit, cost_price, price, stock_qty, min_stock_qty, is_taxable, is_active)
VALUES ((SELECT id FROM categories WHERE code = 'SEMBAKO'), 'SMB-004', '8993175530011', 'Gulaku Gula Pasir Premium 1kg', 'PCS', 15500, 18500, 40, 10, 0, 1);

INSERT INTO products (category_id, sku, barcode, name, unit, cost_price, price, stock_qty, min_stock_qty, is_taxable, is_active)
VALUES ((SELECT id FROM categories WHERE code = 'SEMBAKO'), 'SMB-005', '8999999001122', 'Beras Pandan Wangi 5kg', 'SAK', 68000, 76000, 15, 5, 0, 1);

INSERT INTO products (category_id, sku, barcode, name, unit, cost_price, price, stock_qty, min_stock_qty, is_taxable, is_active)
VALUES ((SELECT id FROM categories WHERE code = 'SEMBAKO'), 'SMB-006', '8999999002233', 'Kecap Bango Manis Refill 520ml', 'PCS', 21000, 25500, 24, 6, 1, 1);

-- Kategori: PERAWATAN
INSERT INTO products (category_id, sku, barcode, name, unit, cost_price, price, stock_qty, min_stock_qty, is_taxable, is_active)
VALUES ((SELECT id FROM categories WHERE code = 'PERAWATAN'), 'PRW-001', '8999999501013', 'Lifebuoy Sabun Cair Total 10 400ml', 'PCS', 22500, 28500, 25, 8, 1, 1);

INSERT INTO products (category_id, sku, barcode, name, unit, cost_price, price, stock_qty, min_stock_qty, is_taxable, is_active)
VALUES ((SELECT id FROM categories WHERE code = 'PERAWATAN'), 'PRW-002', '8999999502027', 'Pepsodent Pasta Gigi 190g', 'PCS', 11500, 15000, 40, 10, 1, 1);

INSERT INTO products (category_id, sku, barcode, name, unit, cost_price, price, stock_qty, min_stock_qty, is_taxable, is_active)
VALUES ((SELECT id FROM categories WHERE code = 'PERAWATAN'), 'PRW-003', '8999999503031', 'Clear Shampoo Anti Ketombe 160ml', 'BTL', 24000, 31000, 5, 8, 1, 1); -- Low stock untuk uji alert

-- Kategori: RUMAH
INSERT INTO products (category_id, sku, barcode, name, unit, cost_price, price, stock_qty, min_stock_qty, is_taxable, is_active)
VALUES ((SELECT id FROM categories WHERE code = 'RUMAH'), 'RMH-001', '8999999601010', 'Sunlight Cuci Piring Jeruk Nipis 650ml', 'PCS', 12000, 15500, 36, 10, 1, 1);

INSERT INTO products (category_id, sku, barcode, name, unit, cost_price, price, stock_qty, min_stock_qty, is_taxable, is_active)
VALUES ((SELECT id FROM categories WHERE code = 'RUMAH'), 'RMH-002', '8999999602024', 'Rinso Anti Noda Deterjen 770g', 'PCS', 18500, 23500, 28, 8, 1, 1);

INSERT INTO products (category_id, sku, barcode, name, unit, cost_price, price, stock_qty, min_stock_qty, is_taxable, is_active)
VALUES ((SELECT id FROM categories WHERE code = 'RUMAH'), 'RMH-003', '8992772110019', 'Paseo Facial Tissue 250 Sheets', 'PCS', 13000, 16500, 4, 10, 1, 1); -- Low stock untuk uji alert

-- Kategori: CURAH / NON-BARCODE (barcode NULL — diakses via tombol cepat / F2)
INSERT INTO products (category_id, sku, barcode, name, unit, cost_price, price, stock_qty, min_stock_qty, is_taxable, is_active)
VALUES ((SELECT id FROM categories WHERE code = 'CURAH'), 'CRH-001', NULL, 'Aqua Galon Isi Ulang 19L', 'GLN', 17500, 21000, 35, 10, 1, 1);

INSERT INTO products (category_id, sku, barcode, name, unit, cost_price, price, stock_qty, min_stock_qty, is_taxable, is_active)
VALUES ((SELECT id FROM categories WHERE code = 'CURAH'), 'CRH-002', NULL, 'Es Batu Kristal 1kg', 'PCK', 2000, 4000, 40, 10, 0, 1);

INSERT INTO products (category_id, sku, barcode, name, unit, cost_price, price, stock_qty, min_stock_qty, is_taxable, is_active)
VALUES ((SELECT id FROM categories WHERE code = 'CURAH'), 'CRH-003', NULL, 'Telur Ayam Negeri Curah (per Butir)', 'BTR', 1800, 2300, 150, 30, 0, 1);

-- =============================================================================
-- 4. SEED PRODUCT_BARCODES (Multi-barcode: utama + alternatif kemasan promo)
-- =============================================================================
-- Salin barcode utama dari PRODUCTS ke PRODUCT_BARCODES
INSERT INTO product_barcodes (product_id, barcode, is_primary)
SELECT id, barcode, 1
FROM products
WHERE barcode IS NOT NULL;

-- Tambah 3 barcode alternatif (misal kemasan promo / edisi lama)
INSERT INTO product_barcodes (product_id, barcode, is_primary)
VALUES ((SELECT id FROM products WHERE sku = 'SMB-001'), '8998866200999', 0);

INSERT INTO product_barcodes (product_id, barcode, is_primary)
VALUES ((SELECT id FROM products WHERE sku = 'MIN-001'), '8992775219991', 0);

INSERT INTO product_barcodes (product_id, barcode, is_primary)
VALUES ((SELECT id FROM products WHERE sku = 'SNK-001'), '8990800009997', 0);

-- =============================================================================
-- 5. SEED STOCK_MOVEMENTS (Ledger Saldo Awal — Sinkron dengan PRODUCTS)
-- =============================================================================
INSERT INTO stock_movements (
    product_id,
    ref_type,
    ref_id,
    movement_type,
    qty_delta,
    qty_before,
    qty_after,
    created_by,
    notes
)
SELECT
    p.id,
    'RESTOCK',
    NULL,
    'RESTOCK',
    p.stock_qty,
    0,
    p.stock_qty,
    (SELECT id FROM users WHERE username = 'admin'),
    'Initial seeding stok development'
FROM products p
WHERE p.stock_qty > 0;

COMMIT;

-- =============================================================================
-- 6. VERIFIKASI HASIL SEEDING
-- =============================================================================
SELECT 'USERS'            AS tabel, COUNT(*) AS total_baris FROM users
UNION ALL
SELECT 'CATEGORIES'       AS tabel, COUNT(*) AS total_baris FROM categories
UNION ALL
SELECT 'PRODUCTS'         AS tabel, COUNT(*) AS total_baris FROM products
UNION ALL
SELECT 'PRODUCT_BARCODES' AS tabel, COUNT(*) AS total_baris FROM product_barcodes
UNION ALL
SELECT 'STOCK_MOVEMENTS'  AS tabel, COUNT(*) AS total_baris FROM stock_movements;
