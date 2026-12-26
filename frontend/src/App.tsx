import { useCartStore } from './stores'

const SAMPLE_ITEM = {
  productId: 1,
  sku: 'SKU-001',
  name: 'Sample Retail Item',
  price: 25000,
}

export default function App() {
  const items = useCartStore((state) => state.items)
  const addItem = useCartStore((state) => state.addItem)
  const clearCart = useCartStore((state) => state.clearCart)

  const totalItems = items.reduce((sum, item) => sum + item.quantity, 0)
  const subtotal = items.reduce(
    (sum, item) => sum + item.price * item.quantity,
    0,
  )

  return (
    <main className="min-h-screen bg-slate-50 text-slate-900 flex items-center justify-center p-6">
      <section className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-sm space-y-5">
        <header className="space-y-1">
          <p className="text-xs font-semibold uppercase tracking-wider text-emerald-600">
            POS Retail Frontend
          </p>
          <h1 className="text-2xl font-bold tracking-tight">
            React + TypeScript + Tailwind + Zustand
          </h1>
          <p className="text-sm text-slate-600">
            Project setup is ready for POS Retail modules.
          </p>
        </header>

        <div className="rounded-lg bg-slate-50 border border-slate-200 p-4 flex items-center justify-between">
          <div>
            <p className="text-xs text-slate-500">Cart Store (Zustand)</p>
            <p className="text-sm font-medium">
              {totalItems} item(s) — Rp {subtotal.toLocaleString('id-ID')}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => addItem(SAMPLE_ITEM)}
              className="rounded-md bg-slate-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-slate-800 transition-colors cursor-pointer"
            >
              + Add
            </button>
            {totalItems > 0 && (
              <button
                type="button"
                onClick={clearCart}
                className="rounded-md border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
              >
                Clear
              </button>
            )}
          </div>
        </div>
      </section>
    </main>
  )
}
