-- =============================================================================
-- Retail POS — Oracle Stored Procedures: Katalog, Checkout ACID & Stock Ledger
-- Prasyarat : Jalankan 01_core_pos_schema.sql terlebih dahulu
-- Eksekusi  : Di Toad for Oracle, jalankan dengan F5 (Execute as Script)
-- =============================================================================
-- Error Codes Aplikasi:
--   -20010 : SHIFT_NOT_OPEN
--   -20011 : INSUFFICIENT_STOCK
--   -20012 : INSUFFICIENT_PAYMENT
--   -20013 : PRODUCT_NOT_FOUND
--   -20014 : INVALID_MOVEMENT
-- =============================================================================

SET DEFINE OFF;

-- =============================================================================
-- 1. SP_CATEGORY_CREATE: Tambah kategori produk baru
-- =============================================================================
CREATE OR REPLACE PROCEDURE sp_category_create (
    p_code IN  VARCHAR2,
    p_name IN  VARCHAR2,
    p_id   OUT NUMBER
) AS
BEGIN
    INSERT INTO categories (code, name, is_active)
    VALUES (UPPER(TRIM(p_code)), TRIM(p_name), 1)
    RETURNING id INTO p_id;
    COMMIT;
END sp_category_create;
/

-- =============================================================================
-- 2. SP_PRODUCT_CREATE: Tambah produk baru + sinkronkan barcode utama
-- =============================================================================
CREATE OR REPLACE PROCEDURE sp_product_create (
    p_category_id   IN  NUMBER,
    p_sku           IN  VARCHAR2,
    p_barcode       IN  VARCHAR2,
    p_name          IN  VARCHAR2,
    p_unit          IN  VARCHAR2,
    p_cost_price    IN  NUMBER,
    p_price         IN  NUMBER,
    p_min_stock_qty IN  NUMBER,
    p_is_taxable    IN  NUMBER,
    p_id            OUT NUMBER
) AS
    v_barcode VARCHAR2(64) := NULLIF(TRIM(p_barcode), '');
BEGIN
    INSERT INTO products (
        category_id, sku, barcode, name, unit,
        cost_price, price, stock_qty, min_stock_qty, is_taxable, is_active
    ) VALUES (
        p_category_id, UPPER(TRIM(p_sku)), v_barcode, TRIM(p_name), NVL(UPPER(TRIM(p_unit)), 'PCS'),
        NVL(p_cost_price, 0), p_price, 0, NVL(p_min_stock_qty, 0), NVL(p_is_taxable, 1), 1
    )
    RETURNING id INTO p_id;

    IF v_barcode IS NOT NULL THEN
        INSERT INTO product_barcodes (product_id, barcode, is_primary)
        VALUES (p_id, v_barcode, 1);
    END IF;

    COMMIT;
END sp_product_create;
/

-- =============================================================================
-- 3. SP_PRODUCT_UPDATE: Ubah harga, SKU, barcode, atau status aktif produk
-- =============================================================================
CREATE OR REPLACE PROCEDURE sp_product_update (
    p_id            IN  NUMBER,
    p_category_id   IN  NUMBER,
    p_sku           IN  VARCHAR2,
    p_barcode       IN  VARCHAR2,
    p_name          IN  VARCHAR2,
    p_unit          IN  VARCHAR2,
    p_cost_price    IN  NUMBER,
    p_price         IN  NUMBER,
    p_min_stock_qty IN  NUMBER,
    p_is_taxable    IN  NUMBER,
    p_is_active     IN  NUMBER
) AS
    v_barcode VARCHAR2(64) := NULLIF(TRIM(p_barcode), '');
BEGIN
    UPDATE products
       SET category_id   = p_category_id,
           sku           = UPPER(TRIM(p_sku)),
           barcode       = v_barcode,
           name          = TRIM(p_name),
           unit          = NVL(UPPER(TRIM(p_unit)), 'PCS'),
           cost_price    = NVL(p_cost_price, 0),
           price         = p_price,
           min_stock_qty = NVL(p_min_stock_qty, 0),
           is_taxable    = NVL(p_is_taxable, 1),
           is_active     = NVL(p_is_active, 1),
           updated_at    = SYSTIMESTAMP
     WHERE id = p_id;

    IF SQL%ROWCOUNT = 0 THEN
        RAISE_APPLICATION_ERROR(-20013, 'PRODUCT_NOT_FOUND');
    END IF;

    DELETE FROM product_barcodes WHERE product_id = p_id AND is_primary = 1;
    IF v_barcode IS NOT NULL THEN
        INSERT INTO product_barcodes (product_id, barcode, is_primary)
        VALUES (p_id, v_barcode, 1);
    END IF;

    COMMIT;
END sp_product_update;
/

-- =============================================================================
-- 4. SP_PRODUCT_ADD_BARCODE: Tambah barcode alternatif & bump updated_at sync
-- =============================================================================
CREATE OR REPLACE PROCEDURE sp_product_add_barcode (
    p_product_id IN  NUMBER,
    p_barcode    IN  VARCHAR2,
    p_id         OUT NUMBER
) AS
BEGIN
    INSERT INTO product_barcodes (product_id, barcode, is_primary)
    VALUES (p_product_id, TRIM(p_barcode), 0)
    RETURNING id INTO p_id;

    UPDATE products
       SET updated_at = SYSTIMESTAMP
     WHERE id = p_product_id;

    COMMIT;
END sp_product_add_barcode;
/

-- =============================================================================
-- 5. SP_STOCK_RECORD_MOVEMENT: Immutable Stock Ledger (SALE/RETURN/OPNAME/RESTOCK)
--    Mengunci baris PRODUCTS dengan SELECT ... FOR UPDATE dalam 1 transaksi ACID
-- =============================================================================
CREATE OR REPLACE PROCEDURE sp_stock_record_movement (
    p_product_id    IN  NUMBER,
    p_ref_type      IN  VARCHAR2,
    p_ref_id        IN  NUMBER,
    p_movement_type IN  VARCHAR2,
    p_qty_delta     IN  NUMBER,
    p_created_by    IN  NUMBER,
    p_notes         IN  VARCHAR2,
    p_movement_id   OUT NUMBER,
    p_qty_after     OUT NUMBER
) AS
    v_qty_before NUMBER(12, 0);
BEGIN
    IF p_qty_delta IS NULL OR p_qty_delta = 0 THEN
        RAISE_APPLICATION_ERROR(-20014, 'INVALID_MOVEMENT: qty_delta tidak boleh 0');
    END IF;

    BEGIN
        SELECT stock_qty
          INTO v_qty_before
          FROM products
         WHERE id = p_product_id
           FOR UPDATE;
    EXCEPTION
        WHEN NO_DATA_FOUND THEN
            RAISE_APPLICATION_ERROR(-20013, 'PRODUCT_NOT_FOUND');
    END;

    p_qty_after := v_qty_before + p_qty_delta;
    IF p_qty_after < 0 THEN
        RAISE_APPLICATION_ERROR(-20011, 'INSUFFICIENT_STOCK: stok tidak mencukupi');
    END IF;

    UPDATE products
       SET stock_qty  = p_qty_after,
           updated_at = SYSTIMESTAMP
     WHERE id = p_product_id;

    INSERT INTO stock_movements (
        product_id, ref_type, ref_id, movement_type,
        qty_delta, qty_before, qty_after, created_by, notes
    ) VALUES (
        p_product_id, UPPER(TRIM(p_ref_type)), p_ref_id, UPPER(TRIM(p_movement_type)),
        p_qty_delta, v_qty_before, p_qty_after, p_created_by, p_notes
    )
    RETURNING id INTO p_movement_id;

    COMMIT;
END sp_stock_record_movement;
/

-- =============================================================================
-- 6. SP_CHECKOUT_PROCESS: Checkout ACID + SELECT ... FOR UPDATE + Idempotency
--    p_items_json: [{"product_id":101,"qty":2,"discount_amount":0}, ...]
--    Mengunci produk berurutan berdasarkan product_id ASC untuk mencegah deadlock.
-- =============================================================================
CREATE OR REPLACE PROCEDURE sp_checkout_process (
    p_idempotency_key IN  VARCHAR2,
    p_shift_id        IN  NUMBER,
    p_cashier_id      IN  NUMBER,
    p_payment_method  IN  VARCHAR2,
    p_paid_amount     IN  NUMBER,
    p_discount_amount IN  NUMBER,
    p_notes           IN  VARCHAR2,
    p_items_json      IN  CLOB,
    p_transaction_id  OUT NUMBER,
    p_receipt_no      OUT VARCHAR2,
    p_subtotal        OUT NUMBER,
    p_tax             OUT NUMBER,
    p_rounding        OUT NUMBER,
    p_total           OUT NUMBER,
    p_change          OUT NUMBER,
    p_is_replay       OUT NUMBER
) AS
    v_shift_status  shifts.status%TYPE;
    v_prod_name     products.name%TYPE;
    v_cost_price    products.cost_price%TYPE;
    v_unit_price    products.price%TYPE;
    v_stock_qty     products.stock_qty%TYPE;
    v_is_taxable    products.is_taxable%TYPE;
    v_is_active     products.is_active%TYPE;
    v_line_subtotal NUMBER(15, 0);
    v_line_tax      NUMBER(15, 0);
    v_item_count    NUMBER := 0;

    CURSOR c_items IS
        SELECT jt.product_id,
               jt.qty,
               NVL(jt.discount_amount, 0) AS item_discount
          FROM JSON_TABLE(
                   p_items_json, '$[*]'
                   COLUMNS (
                       product_id      NUMBER(19, 0) PATH '$.product_id',
                       qty             NUMBER(12, 0) PATH '$.qty',
                       discount_amount NUMBER(15, 0) PATH '$.discount_amount'
                   )
               ) jt
         ORDER BY jt.product_id ASC;
BEGIN
    p_is_replay := 0;
    p_subtotal  := 0;
    p_tax       := 0;
    p_rounding  := 0;

    -- 1. Cek Idempotency Key (replay aman jika jaringan retry)
    BEGIN
        SELECT id, receipt_no, subtotal_amount, tax_amount, rounding_amount, total_amount, change_amount
          INTO p_transaction_id, p_receipt_no, p_subtotal, p_tax, p_rounding, p_total, p_change
          FROM transactions
         WHERE idempotency_key = p_idempotency_key;

        p_is_replay := 1;
        RETURN;
    EXCEPTION
        WHEN NO_DATA_FOUND THEN
            NULL;
    END;

    -- 2. Validasi shift masih OPEN
    BEGIN
        SELECT status INTO v_shift_status FROM shifts WHERE id = p_shift_id;
        IF v_shift_status <> 'OPEN' THEN
            RAISE_APPLICATION_ERROR(-20010, 'SHIFT_NOT_OPEN');
        END IF;
    EXCEPTION
        WHEN NO_DATA_FOUND THEN
            RAISE_APPLICATION_ERROR(-20010, 'SHIFT_NOT_OPEN');
    END;

    -- 3. Kunci baris produk (product_id ASC) & hitung total sebelum insert header
    FOR rec IN c_items LOOP
        v_item_count := v_item_count + 1;
        IF rec.qty IS NULL OR rec.qty <= 0 THEN
            RAISE_APPLICATION_ERROR(-20014, 'INVALID_MOVEMENT: qty harus > 0');
        END IF;

        BEGIN
            SELECT name, cost_price, price, stock_qty, is_taxable, is_active
              INTO v_prod_name, v_cost_price, v_unit_price, v_stock_qty, v_is_taxable, v_is_active
              FROM products
             WHERE id = rec.product_id
               FOR UPDATE;
        EXCEPTION
            WHEN NO_DATA_FOUND THEN
                RAISE_APPLICATION_ERROR(-20013, 'PRODUCT_NOT_FOUND');
        END;

        IF v_is_active <> 1 OR v_stock_qty < rec.qty THEN
            RAISE_APPLICATION_ERROR(-20011, 'INSUFFICIENT_STOCK: product_id=' || rec.product_id);
        END IF;

        v_line_subtotal := GREATEST((v_unit_price * rec.qty) - rec.item_discount, 0);
        v_line_tax      := CASE WHEN v_is_taxable = 1 THEN ROUND(v_line_subtotal * 0.11) ELSE 0 END;

        p_subtotal := p_subtotal + v_line_subtotal;
        p_tax      := p_tax + v_line_tax;
    END LOOP;

    IF v_item_count = 0 THEN
        RAISE_APPLICATION_ERROR(-20014, 'INVALID_MOVEMENT: keranjang kosong');
    END IF;

    p_total := GREATEST(p_subtotal - NVL(p_discount_amount, 0) + p_tax + p_rounding, 0);
    IF p_paid_amount < p_total THEN
        RAISE_APPLICATION_ERROR(-20012, 'INSUFFICIENT_PAYMENT');
    END IF;
    p_change := p_paid_amount - p_total;

    -- 4. Simpan header transaksi
    p_receipt_no := 'INV-' || TO_CHAR(SYSTIMESTAMP, 'YYYYMMDDHH24MISSFF3');
    INSERT INTO transactions (
        receipt_no, idempotency_key, shift_id, cashier_id,
        subtotal_amount, discount_amount, tax_amount, rounding_amount,
        total_amount, paid_amount, change_amount, payment_method, status, notes
    ) VALUES (
        p_receipt_no, p_idempotency_key, p_shift_id, p_cashier_id,
        p_subtotal, NVL(p_discount_amount, 0), p_tax, p_rounding,
        p_total, p_paid_amount, p_change, UPPER(TRIM(p_payment_method)), 'COMPLETED', p_notes
    )
    RETURNING id INTO p_transaction_id;

    -- 5. Simpan detail item, potong stok, dan tulis immutable STOCK_MOVEMENTS
    FOR rec IN c_items LOOP
        SELECT name, cost_price, price, stock_qty, is_taxable
          INTO v_prod_name, v_cost_price, v_unit_price, v_stock_qty, v_is_taxable
          FROM products
         WHERE id = rec.product_id;

        v_line_subtotal := GREATEST((v_unit_price * rec.qty) - rec.item_discount, 0);
        v_line_tax      := CASE WHEN v_is_taxable = 1 THEN ROUND(v_line_subtotal * 0.11) ELSE 0 END;

        INSERT INTO transaction_items (
            transaction_id, product_id, product_name_snapshot, qty,
            cost_price_snapshot, unit_price_snapshot, discount_amount, tax_amount, subtotal
        ) VALUES (
            p_transaction_id, rec.product_id, v_prod_name, rec.qty,
            v_cost_price, v_unit_price, rec.item_discount, v_line_tax, v_line_subtotal
        );

        UPDATE products
           SET stock_qty  = v_stock_qty - rec.qty,
               updated_at = SYSTIMESTAMP
         WHERE id = rec.product_id;

        INSERT INTO stock_movements (
            product_id, ref_type, ref_id, movement_type,
            qty_delta, qty_before, qty_after, created_by, notes
        ) VALUES (
            rec.product_id, 'TRANSACTION', p_transaction_id, 'SALE',
            -rec.qty, v_stock_qty, v_stock_qty - rec.qty, p_cashier_id, p_receipt_no
        );
    END LOOP;

    COMMIT;
EXCEPTION
    WHEN DUP_VAL_ON_INDEX THEN
        ROLLBACK;
        -- Tangani race condition idempotency_key dari 2 request paralel identik
        SELECT id, receipt_no, subtotal_amount, tax_amount, rounding_amount, total_amount, change_amount
          INTO p_transaction_id, p_receipt_no, p_subtotal, p_tax, p_rounding, p_total, p_change
          FROM transactions
         WHERE idempotency_key = p_idempotency_key;
        p_is_replay := 1;
    WHEN OTHERS THEN
        ROLLBACK;
        RAISE;
END sp_checkout_process;
/
