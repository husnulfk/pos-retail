export interface PaymentMethodBreakdown {
  payment_method: string
  transaction_count: number
  net_sales: number
}

export interface DailySalesPoint {
  sales_date: string
  transaction_count: number
  gross_sales: number
  total_discount: number
  net_sales: number
}

export interface DailySalesReport {
  from: string
  to: string
  transaction_count: number
  gross_sales: number
  total_discount: number
  total_tax: number
  net_sales: number
  average_basket: number
  by_payment_method: PaymentMethodBreakdown[]
  daily_series: DailySalesPoint[]
}

export interface ProductPerformanceRow {
  product_id: number
  sku: string
  name: string
  qty_sold: number
  revenue: number
  cogs: number
  gross_profit: number
  margin_pct: number
}

export interface SlowMovingProductRow {
  product_id: number
  sku: string
  name: string
  stock_qty: number
  qty_sold: number
  stock_value: number
}

export interface ProductMarginReport {
  from: string
  to: string
  total_revenue: number
  total_cogs: number
  gross_profit: number
  gross_margin_pct: number
  total_units_sold: number
  top_products: ProductPerformanceRow[]
  slow_moving_products: SlowMovingProductRow[]
}

export interface HourlyTrafficRow {
  hour: number
  transaction_count: number
  net_sales: number
}

export interface CashierPerformanceRow {
  cashier_id: number
  username: string
  full_name: string
  transaction_count: number
  net_sales: number
  average_basket: number
}

export interface PeakCashierReport {
  from: string
  to: string
  peak_hour: number | null
  hourly_traffic: HourlyTrafficRow[]
  cashiers: CashierPerformanceRow[]
}

async function fetchReport<T>(
  path: string,
  token: string,
  from: string,
  to: string,
  baseUrl = '/api/v1',
): Promise<T> {
  const params = new URLSearchParams({ from, to })
  const res = await fetch(`${baseUrl}${path}?${params.toString()}`, {
    headers: { Authorization: `Bearer ${token}` },
  })
  if (!res.ok) {
    let message = `Gagal memuat laporan (HTTP ${res.status})`
    try {
      const body = (await res.json()) as {
        error?: { code?: string; message?: string }
      }
      if (body.error?.message) {
        message = body.error.code
          ? `[${body.error.code}] ${body.error.message}`
          : body.error.message
      }
    } catch {
      // Keep fallback message.
    }
    throw new Error(message)
  }
  const body = (await res.json()) as { data: T }
  return body.data
}

export function getDailySalesReport(token: string, from: string, to: string) {
  return fetchReport<DailySalesReport>('/reports/daily-sales', token, from, to)
}

export function getProductMarginReport(
  token: string,
  from: string,
  to: string,
) {
  return fetchReport<ProductMarginReport>(
    '/reports/product-margin',
    token,
    from,
    to,
  )
}

export function getPeakCashierReport(token: string, from: string, to: string) {
  return fetchReport<PeakCashierReport>(
    '/reports/peak-cashiers',
    token,
    from,
    to,
  )
}
