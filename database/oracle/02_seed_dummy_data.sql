-- =============================================================================
-- Retail POS — Seeding Data Dummy SKU & Master Data (Toad for Oracle Ready)
-- Prasyarat : Jalankan 01_core_pos_schema.sql terlebih dahulu
-- Eksekusi  : Di Toad for Oracle, jalankan dengan F5 (Execute as Script)
-- Catatan   : Script bersifat IDEMPOTENT (aman dijalankan ulang tanpa ORA-00001).
--             User existing akan di-update pin_hash-nya ke PIN baru di bawah.
-- =============================================================================
-- Isi Seeding:
--   1. 3 User default (ADMIN, SUPERVISOR, CASHIER)
--   2. 6 Kategori produk minimarket
--   3. 25 SKU produk ritel Indonesia (termasuk 3 barang non-barcode & 3 low-stock)
--   4. 3 Barcode alternatif (kemasan lama / promo) di PRODUCT_BARCODES
--   5. Saldo awal stok di STOCK_MOVEMENTS agar sinkron 100% dengan PRODUCTS
--   6. 1 Shift dummy & 8 transaksi COMPLETED (3 hari terakhir) untuk Laporan
-- =============================================================================

SET DEFINE OFF;

-- =============================================================================
-- 1. SEED USERS (Login pakai PIN 6 digit — bcrypt cost 10)
--    admin   (ADMIN)      -> PIN: 111111
--    spv01   (SUPERVISOR) -> PIN: 222222
--    kasir01 (CASHIER)    -> PIN: 123456
--    Catatan: kolom password_hash tetap diisi hash dummy karena NOT NULL di schema.
-- =============================================================================
MERGE INTO users u
USING (
    SELECT 'admin'   AS username, 'Budi Santoso (Admin)'    AS full_name, '$2a$10$6HfbPhvLeaLQ3Bs2kHnaL.j3Jw0jqZqZZY8SK5g1e3aItac6pALE6' AS hash_val, 'ADMIN'      AS role FROM dual UNION ALL
    SELECT 'spv01'   AS username, 'Siti Rahma (Supervisor)' AS full_name, '$2a$10$dX/woZxfeZJlzIX.Av4lXO3D0Q4QARQIhx3nD/f94dBiKIRSYQ0cK' AS hash_val, 'SUPERVISOR' AS role FROM dual UNION ALL
    SELECT 'kasir01' AS username, 'Andi Pratama (Kasir 1)'  AS full_name, '$2a$10$JDjd54t/HVcs1AhNg7auVu7lxr2Ef8OAH.zD/PEsH0Hg9/.cesz6S' AS hash_val, 'CASHIER'    AS role FROM dual
) src
ON (u.username = src.username)
WHEN MATCHED THEN
    UPDATE SET u.full_name     = src.full_name,
               u.password_hash = src.hash_val,
               u.pin_hash      = src.hash_val,
               u.role          = src.role,
               u.is_active     = 1,
               u.updated_at    = SYSTIMESTAMP
WHEN NOT MATCHED THEN
    INSERT (username, full_name, password_hash, pin_hash, role, is_active)
    VALUES (src.username, src.full_name, src.hash_val, src.hash_val, src.role, 1);

-- =============================================================================
-- 2–4. SEED CATEGORIES, PRODUCTS (25 SKU), & ALT BARCODES (Idempotent)
-- =============================================================================
DECLARE
    PROCEDURE seed_category (p_code VARCHAR2, p_name VARCHAR2) IS
    BEGIN
        INSERT INTO categories (code, name, is_active)
        SELECT p_code, p_name, 1 FROM dual
         WHERE NOT EXISTS (SELECT 1 FROM categories WHERE code = p_code);
    END;

    PROCEDURE seed_product (
        p_cat_code  VARCHAR2,
        p_sku       VARCHAR2,
        p_barcode   VARCHAR2,
        p_name      VARCHAR2,
        p_unit      VARCHAR2,
        p_cost      NUMBER,
        p_price     NUMBER,
        p_stock     NUMBER,
        p_min_stock NUMBER,
        p_taxable   NUMBER
    ) IS
    BEGIN
        INSERT INTO products (category_id, sku, barcode, name, unit, cost_price, price, stock_qty, min_stock_qty, is_taxable, is_active)
        SELECT (SELECT id FROM categories WHERE code = p_cat_code),
               p_sku, p_barcode, p_name, p_unit, p_cost, p_price, p_stock, p_min_stock, p_taxable, 1
          FROM dual
         WHERE NOT EXISTS (SELECT 1 FROM products WHERE sku = p_sku);
    END;

    PROCEDURE seed_alt_barcode (p_sku VARCHAR2, p_barcode VARCHAR2) IS
    BEGIN
        INSERT INTO product_barcodes (product_id, barcode, is_primary)
        SELECT p.id, p_barcode, 0
          FROM products p
         WHERE p.sku = p_sku
           AND NOT EXISTS (SELECT 1 FROM product_barcodes pb WHERE pb.barcode = p_barcode);
    END;
BEGIN
    -- Kategori
    seed_category('MINUMAN',   'Minuman');
    seed_category('SNACK',     'Makanan Ringan');
    seed_category('SEMBAKO',   'Sembako & Bahan Masak');
    seed_category('PERAWATAN', 'Kebersihan & Perawatan');
    seed_category('RUMAH',     'Kebutuhan Rumah Tangga');
    seed_category('CURAH',     'Non-Barcode & Curah');

    -- MINUMAN
    seed_product('MINUMAN', 'MIN-001', '8992775210011', 'Aqua Air Mineral 600ml',           'BTL', 2800,  4000, 120, 24, 1);
    seed_product('MINUMAN', 'MIN-002', '8992775210028', 'Aqua Air Mineral 1500ml',          'BTL', 5200,  7000,  60, 12, 1);
    seed_product('MINUMAN', 'MIN-003', '8996001600269', 'Teh Pucuk Harum 350ml',            'BTL', 2900,  4200,  96, 20, 1);
    seed_product('MINUMAN', 'MIN-004', '8991002101128', 'Good Day Cappuccino 250ml',        'BTL', 5500,  7500,  48, 12, 1);
    seed_product('MINUMAN', 'MIN-005', '8998009010224', 'Ultra Milk Full Cream 250ml',      'PCS', 5800,  7800,  72, 15, 1);

    -- SNACK
    seed_product('SNACK',   'SNK-001', '8990800001014', 'Chitato Sapi Panggang 68g',        'PCS', 8500, 11500,  45, 10, 1);
    seed_product('SNACK',   'SNK-002', '8992761136031', 'Oreo Original 119.6g',             'PCS', 7200,  9800,  50, 10, 1);
    seed_product('SNACK',   'SNK-003', '8991001100115', 'SilverQueen Cashew 58g',           'PCS',11500, 15500,  35, 10, 1);
    seed_product('SNACK',   'SNK-004', '8992779123456', 'Beng-Beng Wafer 25g',              'PCS', 1800,  2500, 100, 25, 1);
    seed_product('SNACK',   'SNK-005', '8992745610112', 'Sari Roti Tawar Kupas',            'PCS',13500, 17000,   8, 10, 0);

    -- SEMBAKO
    seed_product('SEMBAKO', 'SMB-001', '8998866200578', 'Indomie Goreng Original 85g',      'PCS', 2700,  3500, 200, 40, 1);
    seed_product('SEMBAKO', 'SMB-002', '8998866200325', 'Indomie Kuah Soto Mie 70g',        'PCS', 2600,  3300, 160, 40, 1);
    seed_product('SEMBAKO', 'SMB-003', '8992727001018', 'Bimoli Minyak Goreng Pouch 1L',    'PCS',16500, 19500,  30, 10, 1);
    seed_product('SEMBAKO', 'SMB-004', '8993175530011', 'Gulaku Gula Pasir Premium 1kg',    'PCS',15500, 18500,  40, 10, 0);
    seed_product('SEMBAKO', 'SMB-005', '8999999001122', 'Beras Pandan Wangi 5kg',           'SAK',68000, 76000,  15,  5, 0);
    seed_product('SEMBAKO', 'SMB-006', '8999999002233', 'Kecap Bango Manis Refill 520ml',   'PCS',21000, 25500,  24,  6, 1);

    -- PERAWATAN
    seed_product('PERAWATAN','PRW-001','8999999501013', 'Lifebuoy Sabun Cair Total 10 400ml','PCS',22500,28500,  25,  8, 1);
    seed_product('PERAWATAN','PRW-002','8999999502027', 'Pepsodent Pasta Gigi 190g',        'PCS',11500, 15000,  40, 10, 1);
    seed_product('PERAWATAN','PRW-003','8999999503031', 'Clear Shampoo Anti Ketombe 160ml', 'BTL',24000, 31000,   5,  8, 1);

    -- RUMAH
    seed_product('RUMAH',   'RMH-001', '8999999601010', 'Sunlight Cuci Piring Jeruk Nipis 650ml','PCS',12000,15500,36,10, 1);
    seed_product('RUMAH',   'RMH-002', '8999999602024', 'Rinso Anti Noda Deterjen 770g',    'PCS',18500, 23500,  28,  8, 1);
    seed_product('RUMAH',   'RMH-003', '8992772110019', 'Paseo Facial Tissue 250 Sheets',   'PCS',13000, 16500,   4, 10, 1);

    -- CURAH / NON-BARCODE
    seed_product('CURAH',   'CRH-001', NULL,            'Aqua Galon Isi Ulang 19L',         'GLN',17500, 21000,  35, 10, 1);
    seed_product('CURAH',   'CRH-002', NULL,            'Es Batu Kristal 1kg',              'PCK', 2000,  4000,  40, 10, 0);
    seed_product('CURAH',   'CRH-003', NULL,            'Telur Ayam Negeri Curah (per Butir)','BTR',1800, 2300, 150, 30, 0);

    -- Barcode utama (skip jika sudah ada)
    INSERT INTO product_barcodes (product_id, barcode, is_primary)
    SELECT p.id, p.barcode, 1
      FROM products p
     WHERE p.barcode IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM product_barcodes pb WHERE pb.barcode = p.barcode);

    -- Barcode alternatif (kemasan promo / lama)
    seed_alt_barcode('SMB-001', '8998866200999');
    seed_alt_barcode('MIN-001', '8992775219991');
    seed_alt_barcode('SNK-001', '8990800009997');
END;
/

-- =============================================================================
-- 5. SEED STOCK_MOVEMENTS (Ledger Saldo Awal — hanya jika produk belum punya ledger)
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
WHERE p.stock_qty > 0
  AND NOT EXISTS (SELECT 1 FROM stock_movements sm WHERE sm.product_id = p.id);

-- =============================================================================
-- 6. SEED DUMMY SHIFT & TRANSAKSI (3 hari terakhir, untuk uji Laporan & Analitik)
--    Idempotent: reuse shift dummy & skip transaksi jika idempotency_key sudah ada.
-- =============================================================================
DECLARE
    v_shift_id  NUMBER(19, 0);
    v_kasir_id  NUMBER(19, 0);
    v_spv_id    NUMBER(19, 0);
    v_trx_id    NUMBER(19, 0);

    PROCEDURE add_seed_trx (
        p_receipt   VARCHAR2,
        p_idem      VARCHAR2,
        p_cashier   NUMBER,
        p_method    VARCHAR2,
        p_disc      NUMBER,
        p_created   TIMESTAMP,
        p_sku1      VARCHAR2,
        p_qty1      NUMBER,
        p_sku2      VARCHAR2 DEFAULT NULL,
        p_qty2      NUMBER   DEFAULT 0
    ) IS
        v_exists NUMBER := 0;
        v_p1     products%ROWTYPE;
        v_p2     products%ROWTYPE;
        v_sub1   NUMBER(15,0) := 0;
        v_tax1   NUMBER(15,0) := 0;
        v_sub2   NUMBER(15,0) := 0;
        v_tax2   NUMBER(15,0) := 0;
        v_sub    NUMBER(15,0);
        v_tax    NUMBER(15,0);
        v_tot    NUMBER(15,0);
    BEGIN
        SELECT COUNT(*) INTO v_exists FROM transactions WHERE idempotency_key = p_idem;
        IF v_exists > 0 THEN
            RETURN;
        END IF;

        SELECT * INTO v_p1 FROM products WHERE sku = p_sku1;
        v_sub1 := v_p1.price * p_qty1;
        v_tax1 := CASE WHEN v_p1.is_taxable = 1 THEN ROUND(v_sub1 * 0.11) ELSE 0 END;

        IF p_sku2 IS NOT NULL AND p_qty2 > 0 THEN
            SELECT * INTO v_p2 FROM products WHERE sku = p_sku2;
            v_sub2 := v_p2.price * p_qty2;
            v_tax2 := CASE WHEN v_p2.is_taxable = 1 THEN ROUND(v_sub2 * 0.11) ELSE 0 END;
        END IF;

        v_sub := v_sub1 + v_sub2;
        v_tax := v_tax1 + v_tax2;
        v_tot := GREATEST(v_sub - p_disc + v_tax, 0);

        INSERT INTO transactions (
            receipt_no, idempotency_key, shift_id, cashier_id,
            subtotal_amount, discount_amount, tax_amount, rounding_amount,
            total_amount, paid_amount, change_amount, payment_method, status,
            notes, created_at
        ) VALUES (
            p_receipt, p_idem, v_shift_id, p_cashier,
            v_sub, p_disc, v_tax, 0,
            v_tot, v_tot, 0, p_method, 'COMPLETED',
            'Seed laporan analitik', p_created
        ) RETURNING id INTO v_trx_id;

        INSERT INTO transaction_items (
            transaction_id, product_id, product_name_snapshot, qty,
            cost_price_snapshot, unit_price_snapshot, discount_amount, tax_amount, subtotal, created_at
        ) VALUES (
            v_trx_id, v_p1.id, v_p1.name, p_qty1,
            v_p1.cost_price, v_p1.price, 0, v_tax1, v_sub1, p_created
        );

        IF p_sku2 IS NOT NULL AND p_qty2 > 0 THEN
            INSERT INTO transaction_items (
                transaction_id, product_id, product_name_snapshot, qty,
                cost_price_snapshot, unit_price_snapshot, discount_amount, tax_amount, subtotal, created_at
            ) VALUES (
                v_trx_id, v_p2.id, v_p2.name, p_qty2,
                v_p2.cost_price, v_p2.price, 0, v_tax2, v_sub2, p_created
            );
        END IF;
    END;
BEGIN
    SELECT id INTO v_kasir_id FROM users WHERE username = 'kasir01';
    SELECT id INTO v_spv_id   FROM users WHERE username = 'spv01';

    BEGIN
        SELECT id INTO v_shift_id
          FROM shifts
         WHERE notes = 'Shift dummy laporan'
         FETCH FIRST 1 ROWS ONLY;
    EXCEPTION
        WHEN NO_DATA_FOUND THEN
            INSERT INTO shifts (cashier_id, opened_at, closed_at, opening_cash, expected_cash, closing_cash, cash_variance, status, notes)
            VALUES (
                v_kasir_id,
                CAST(TRUNC(SYSDATE) - 2 AS TIMESTAMP) + INTERVAL '8' HOUR,
                CAST(TRUNC(SYSDATE) AS TIMESTAMP) + INTERVAL '22' HOUR,
                200000, 200000, 200000, 0, 'CLOSED', 'Shift dummy laporan'
            ) RETURNING id INTO v_shift_id;
    END;

    add_seed_trx('SEED-001', 'seed-idem-001', v_kasir_id, 'CASH', 0,    CAST(TRUNC(SYSDATE) - 2 AS TIMESTAMP) + INTERVAL '9'  HOUR, 'SMB-001', 10, 'MIN-001', 6);
    add_seed_trx('SEED-002', 'seed-idem-002', v_kasir_id, 'QRIS', 2000, CAST(TRUNC(SYSDATE) - 2 AS TIMESTAMP) + INTERVAL '12' HOUR, 'SMB-005', 2,  'SMB-003', 3);
    add_seed_trx('SEED-003', 'seed-idem-003', v_spv_id,   'CASH', 0,    CAST(TRUNC(SYSDATE) - 2 AS TIMESTAMP) + INTERVAL '17' HOUR, 'SNK-001', 4,  'MIN-003', 8);
    add_seed_trx('SEED-004', 'seed-idem-004', v_kasir_id, 'QRIS', 0,    CAST(TRUNC(SYSDATE) - 1 AS TIMESTAMP) + INTERVAL '9'  HOUR, 'SMB-001', 8,  'MIN-004', 5);
    add_seed_trx('SEED-005', 'seed-idem-005', v_kasir_id, 'CASH', 5000, CAST(TRUNC(SYSDATE) - 1 AS TIMESTAMP) + INTERVAL '12' HOUR, 'SMB-005', 1,  'SMB-004', 4);
    add_seed_trx('SEED-006', 'seed-idem-006', v_spv_id,   'QRIS', 0,    CAST(TRUNC(SYSDATE) - 1 AS TIMESTAMP) + INTERVAL '17' HOUR, 'SNK-003', 3,  'MIN-005', 4);
    add_seed_trx('SEED-007', 'seed-idem-007', v_kasir_id, 'CASH', 0,    CAST(TRUNC(SYSDATE)     AS TIMESTAMP) + INTERVAL '12' HOUR, 'SMB-001', 12, 'SNK-002', 3);
    add_seed_trx('SEED-008', 'seed-idem-008', v_spv_id,   'QRIS', 3000, CAST(TRUNC(SYSDATE)     AS TIMESTAMP) + INTERVAL '17' HOUR, 'PRW-001', 2,  'MIN-001', 10);
END;
/

COMMIT;

-- =============================================================================
-- 7. VERIFIKASI HASIL SEEDING
-- =============================================================================
SELECT 'USERS'             AS tabel, COUNT(*) AS total_baris FROM users
UNION ALL
SELECT 'CATEGORIES'        AS tabel, COUNT(*) AS total_baris FROM categories
UNION ALL
SELECT 'PRODUCTS'          AS tabel, COUNT(*) AS total_baris FROM products
UNION ALL
SELECT 'PRODUCT_BARCODES'  AS tabel, COUNT(*) AS total_baris FROM product_barcodes
UNION ALL
SELECT 'STOCK_MOVEMENTS'   AS tabel, COUNT(*) AS total_baris FROM stock_movements
UNION ALL
SELECT 'TRANSACTIONS'      AS tabel, COUNT(*) AS total_baris FROM transactions
UNION ALL
SELECT 'TRANSACTION_ITEMS' AS tabel, COUNT(*) AS total_baris FROM transaction_items;
