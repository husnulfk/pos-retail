-- =============================================================================
-- Retail POS — Oracle Stored Procedures untuk Autentikasi & RBAC
-- Prasyarat : Jalankan 01_core_pos_schema.sql terlebih dahulu
-- Eksekusi  : Di Toad for Oracle, jalankan dengan F5 (Execute as Script)
-- =============================================================================
-- Catatan Keamanan:
--   - Verifikasi hash bcrypt password/PIN dilakukan di backend Go (bukan plaintext di DB).
--   - Prosedur Oracle mengelola lookup user, pengecekan RBAC di DB, dan pencatatan audit login.
-- =============================================================================

SET DEFINE OFF;

-- Indeks fungsional agar lookup case-insensitive di SP_AUTH_GET_USER tidak full table scan
-- Idempotent: abaikan ORA-00955 jika indeks sudah ada saat skrip dijalankan ulang
BEGIN
    EXECUTE IMMEDIATE 'CREATE INDEX idx_users_username_lower ON users (LOWER(username))';
EXCEPTION
    WHEN OTHERS THEN
        IF SQLCODE <> -955 THEN
            RAISE;
        END IF;
END;
/

-- =============================================================================
-- 1. SP_AUTH_GET_USER: Ambil data user untuk login JWT berdasarkan username
-- =============================================================================
CREATE OR REPLACE PROCEDURE sp_auth_get_user (
    p_username      IN  VARCHAR2,
    p_id            OUT NUMBER,
    p_full_name     OUT VARCHAR2,
    p_pin_hash      OUT VARCHAR2,
    p_role          OUT VARCHAR2,
    p_is_active     OUT NUMBER,
    p_found         OUT NUMBER
) AS
BEGIN
    SELECT id, full_name, pin_hash, role, is_active
      INTO p_id, p_full_name, p_pin_hash, p_role, p_is_active
      FROM users
     WHERE LOWER(username) = LOWER(TRIM(p_username));

    p_found := 1;
EXCEPTION
    WHEN NO_DATA_FOUND THEN
        p_id        := 0;
        p_full_name := NULL;
        p_pin_hash  := NULL;
        p_role      := NULL;
        p_is_active := 0;
        p_found     := 0;
END sp_auth_get_user;
/

-- =============================================================================
-- 2. SP_AUTH_CHECK_ROLE: Verifikasi RBAC user aktif di level database
--    Contoh p_allowed_roles: 'ADMIN' atau 'SUPERVISOR,ADMIN'
-- =============================================================================
CREATE OR REPLACE PROCEDURE sp_auth_check_role (
    p_user_id       IN  NUMBER,
    p_allowed_roles IN  VARCHAR2,
    p_is_allowed    OUT NUMBER
) AS
    v_role      users.role%TYPE;
    v_is_active users.is_active%TYPE;
BEGIN
    SELECT role, is_active
      INTO v_role, v_is_active
      FROM users
     WHERE id = p_user_id;

    IF v_is_active = 1
       AND INSTR(',' || UPPER(REPLACE(p_allowed_roles, ' ', '')) || ',', ',' || UPPER(v_role) || ',') > 0
    THEN
        p_is_allowed := 1;
    ELSE
        p_is_allowed := 0;
    END IF;
EXCEPTION
    WHEN NO_DATA_FOUND THEN
        p_is_allowed := 0;
END sp_auth_check_role;
/

-- =============================================================================
-- 3. SP_AUDIT_LOG_AUTH: Catat event autentikasi ke tabel AUDIT_LOGS
-- =============================================================================
CREATE OR REPLACE PROCEDURE sp_audit_log_auth (
    p_user_id IN NUMBER,
    p_action  IN VARCHAR2,
    p_details IN VARCHAR2
) AS
    PRAGMA AUTONOMOUS_TRANSACTION;
BEGIN
    INSERT INTO audit_logs (user_id, action, entity_type, entity_id, details)
    VALUES (p_user_id, p_action, 'USER', p_user_id, p_details);
    COMMIT;
END sp_audit_log_auth;
/
