-- =============================================================================
-- Retail POS — Oracle Stored Procedures: Laporan & Analitik (MVP)
-- Prasyarat : Jalankan 01_core_pos_schema.sql terlebih dahulu
-- Eksekusi  : Di Toad for Oracle, jalankan dengan F5 (Execute as Script)
-- =============================================================================

SET DEFINE OFF;

-- =============================================================================
-- 1. SP_REPORT_DAILY_SUMMARY: KPI Penjualan Harian pada rentang [p_from, p_to)
-- =============================================================================
CREATE OR REPLACE PROCEDURE sp_report_daily_summary (
    p_from           IN  TIMESTAMP,
    p_to             IN  TIMESTAMP,
    p_trx_count      OUT NUMBER,
    p_gross_sales    OUT NUMBER,
    p_total_discount OUT NUMBER,
    p_total_tax      OUT NUMBER,
    p_net_sales      OUT NUMBER,
    p_avg_basket     OUT NUMBER
) AS
BEGIN
    SELECT COUNT(*),
           NVL(SUM(subtotal_amount), 0),
           NVL(SUM(discount_amount), 0),
           NVL(SUM(tax_amount), 0),
           NVL(SUM(total_amount), 0),
           CASE WHEN COUNT(*) > 0 THEN ROUND(SUM(total_amount) / COUNT(*)) ELSE 0 END
      INTO p_trx_count,
           p_gross_sales,
           p_total_discount,
           p_total_tax,
           p_net_sales,
           p_avg_basket
      FROM transactions
     WHERE status = 'COMPLETED'
       AND created_at >= p_from
       AND created_at <  p_to;
END sp_report_daily_summary;
/

-- =============================================================================
-- 2. SP_REPORT_MARGIN_SUMMARY: KPI HPP (COGS), Omzet Produk, & Laba Kotor
-- =============================================================================
CREATE OR REPLACE PROCEDURE sp_report_margin_summary (
    p_from          IN  TIMESTAMP,
    p_to            IN  TIMESTAMP,
    p_total_revenue OUT NUMBER,
    p_total_cogs    OUT NUMBER,
    p_gross_profit  OUT NUMBER,
    p_total_units   OUT NUMBER
) AS
BEGIN
    SELECT NVL(SUM(ti.subtotal), 0),
           NVL(SUM(ti.cost_price_snapshot * ti.qty), 0),
           NVL(SUM(ti.subtotal - (ti.cost_price_snapshot * ti.qty)), 0),
           NVL(SUM(ti.qty), 0)
      INTO p_total_revenue,
           p_total_cogs,
           p_gross_profit,
           p_total_units
      FROM transaction_items ti
      JOIN transactions t ON t.id = ti.transaction_id
     WHERE t.status = 'COMPLETED'
       AND t.created_at >= p_from
       AND t.created_at <  p_to;
END sp_report_margin_summary;
/

-- =============================================================================
-- 3. SP_REFRESH_DAILY_SALES_MV: Refresh Materialized View ringkasan harian
-- =============================================================================
CREATE OR REPLACE PROCEDURE sp_refresh_daily_sales_mv AS
BEGIN
    DBMS_MVIEW.REFRESH('MV_DAILY_SALES_SUMMARY', 'C');
END sp_refresh_daily_sales_mv;
/
