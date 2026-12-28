import type { CatalogProduct } from '../db/catalogDb'
import type { DiscountType, PromoType } from '../lib/promoApi'
import { formatIDR } from '../stores'

interface PromoFormProps {
  editingId: number | null
  products: CatalogProduct[]
  name: string
  promoType: PromoType
  discountType: DiscountType
  discountValue: string
  bundlePrice: string
  targetProductId: string
  couponCode: string
  minSubtotal: string
  maxDiscount: string
  startsAt: string
  endsAt: string
  isActive: boolean
  bundleItems: { product_id: number; qty: number }[]
  draftBundleProdId: string
  draftBundleQty: string
  saving: boolean
  error: string | null
  productName: (id: number | null) => string
  onReset: () => void
  onSubmit: (e: React.FormEvent) => void
  onChangeName: (v: string) => void
  onChangePromoType: (v: PromoType) => void
  onChangeDiscountType: (v: DiscountType) => void
  onChangeDiscountValue: (v: string) => void
  onChangeBundlePrice: (v: string) => void
  onChangeTargetProductId: (v: string) => void
  onChangeCouponCode: (v: string) => void
  onChangeMinSubtotal: (v: string) => void
  onChangeMaxDiscount: (v: string) => void
  onChangeStartsAt: (v: string) => void
  onChangeEndsAt: (v: string) => void
  onChangeIsActive: (v: boolean) => void
  onChangeDraftBundleProdId: (v: string) => void
  onChangeDraftBundleQty: (v: string) => void
  onAddBundleRow: () => void
  onRemoveBundleRow: (productId: number) => void
}

export function PromoForm(props: PromoFormProps) {
  const {
    editingId,
    products,
    name,
    promoType,
    discountType,
    discountValue,
    bundlePrice,
    targetProductId,
    couponCode,
    minSubtotal,
    maxDiscount,
    startsAt,
    endsAt,
    isActive,
    bundleItems,
    draftBundleProdId,
    draftBundleQty,
    saving,
    error,
    productName,
  } = props

  return (
    <form
      onSubmit={props.onSubmit}
      className="space-y-3 rounded-2xl border border-md-outline-variant/60 bg-md-surface-container-low p-4"
    >
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold text-md-on-surface">
          {editingId !== null ? `Edit Promo #${editingId}` : 'Promo Baru'}
        </h3>
        {editingId !== null && (
          <button
            type="button"
            onClick={props.onReset}
            className="text-xs font-medium text-md-primary"
          >
            Batal Edit
          </button>
        )}
      </div>

      <div>
        <label
          htmlFor="promo-name"
          className="mb-1 block text-xs font-medium text-md-on-surface-variant"
        >
          Nama Promo
        </label>
        <input
          id="promo-name"
          type="text"
          required
          value={name}
          onChange={(e) => props.onChangeName(e.target.value)}
          placeholder="Misal: Promo Akhir Tahun"
          className="h-10 w-full rounded-xl border border-md-outline bg-md-surface-container-lowest px-3 text-sm"
        />
      </div>

      <div>
        <label
          htmlFor="promo-type"
          className="mb-1 block text-xs font-medium text-md-on-surface-variant"
        >
          Jenis Promo
        </label>
        <select
          id="promo-type"
          value={promoType}
          onChange={(e) => props.onChangePromoType(e.target.value as PromoType)}
          className="h-10 w-full rounded-xl border border-md-outline bg-md-surface-container-lowest px-3 text-sm"
        >
          <option value="ITEM_DISCOUNT">Diskon per Item</option>
          <option value="ORDER_DISCOUNT">Diskon per Struk</option>
          <option value="COUPON">Kode Kupon</option>
          <option value="BUNDLE">Paket Bundle</option>
        </select>
      </div>

      {promoType === 'COUPON' && (
        <div>
          <label
            htmlFor="promo-coupon"
            className="mb-1 block text-xs font-medium text-md-on-surface-variant"
          >
            Kode Kupon
          </label>
          <input
            id="promo-coupon"
            type="text"
            required
            value={couponCode}
            onChange={(e) => props.onChangeCouponCode(e.target.value.toUpperCase())}
            placeholder="HEMAT10"
            className="h-10 w-full rounded-xl border border-md-outline bg-md-surface-container-lowest px-3 font-mono text-sm uppercase"
          />
        </div>
      )}

      {(promoType === 'ITEM_DISCOUNT' || promoType === 'COUPON') && (
        <div>
          <label
            htmlFor="promo-target-prod"
            className="mb-1 block text-xs font-medium text-md-on-surface-variant"
          >
            Produk Target{' '}
            {promoType === 'COUPON' ? '(kosong = per struk)' : ''}
          </label>
          <select
            id="promo-target-prod"
            required={promoType === 'ITEM_DISCOUNT'}
            value={targetProductId}
            onChange={(e) => props.onChangeTargetProductId(e.target.value)}
            className="h-10 w-full rounded-xl border border-md-outline bg-md-surface-container-lowest px-3 text-sm"
          >
            <option value="">
              {promoType === 'COUPON'
                ? '-- Semua item (per struk) --'
                : '-- Pilih produk --'}
            </option>
            {products.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} ({formatIDR(p.price)})
              </option>
            ))}
          </select>
        </div>
      )}

      {promoType !== 'BUNDLE' ? (
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label
              htmlFor="promo-disc-type"
              className="mb-1 block text-xs font-medium text-md-on-surface-variant"
            >
              Tipe Potongan
            </label>
            <select
              id="promo-disc-type"
              value={discountType}
              onChange={(e) =>
                props.onChangeDiscountType(e.target.value as DiscountType)
              }
              className="h-10 w-full rounded-xl border border-md-outline bg-md-surface-container-lowest px-3 text-sm"
            >
              <option value="PERCENT">Persen (%)</option>
              <option value="NOMINAL">Nominal (Rp)</option>
            </select>
          </div>
          <div>
            <label
              htmlFor="promo-disc-val"
              className="mb-1 block text-xs font-medium text-md-on-surface-variant"
            >
              Nilai Potongan
            </label>
            <input
              id="promo-disc-val"
              type="number"
              min={1}
              max={discountType === 'PERCENT' ? 100 : undefined}
              required
              value={discountValue}
              onChange={(e) => props.onChangeDiscountValue(e.target.value)}
              className="h-10 w-full rounded-xl border border-md-outline bg-md-surface-container-lowest px-3 font-mono text-sm"
            />
          </div>
        </div>
      ) : (
        <div className="space-y-2">
          <div>
            <label
              htmlFor="promo-bundle-price"
              className="mb-1 block text-xs font-medium text-md-on-surface-variant"
            >
              Harga Paket Bundle (Rp)
            </label>
            <input
              id="promo-bundle-price"
              type="number"
              min={0}
              required
              value={bundlePrice}
              onChange={(e) => props.onChangeBundlePrice(e.target.value)}
              className="h-10 w-full rounded-xl border border-md-outline bg-md-surface-container-lowest px-3 font-mono text-sm"
            />
          </div>
          <div className="flex gap-1.5">
            <select
              aria-label="Pilih produk bundle"
              value={draftBundleProdId}
              onChange={(e) => props.onChangeDraftBundleProdId(e.target.value)}
              className="h-9 min-w-0 flex-1 rounded-xl border border-md-outline bg-md-surface-container-lowest px-2 text-xs"
            >
              <option value="">+ Produk...</option>
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            <input
              aria-label="Qty bundle"
              type="number"
              min={1}
              value={draftBundleQty}
              onChange={(e) => props.onChangeDraftBundleQty(e.target.value)}
              className="h-9 w-14 rounded-xl border border-md-outline bg-md-surface-container-lowest px-2 text-center font-mono text-xs"
            />
            <button
              type="button"
              onClick={props.onAddBundleRow}
              className="h-9 rounded-xl bg-md-secondary-container px-3 text-xs font-medium text-md-on-secondary-container"
            >
              Tambah
            </button>
          </div>
          {bundleItems.length > 0 && (
            <ul className="space-y-1 text-xs">
              {bundleItems.map((bi) => (
                <li
                  key={bi.product_id}
                  className="flex items-center justify-between rounded-lg bg-md-surface-container-lowest px-2.5 py-1.5"
                >
                  <span className="truncate">
                    {bi.qty}× {productName(bi.product_id)}
                  </span>
                  <button
                    type="button"
                    onClick={() => props.onRemoveBundleRow(bi.product_id)}
                    className="ml-2 text-md-error"
                  >
                    ×
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {(promoType === 'ORDER_DISCOUNT' || promoType === 'COUPON') && (
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label
              htmlFor="promo-min-sub"
              className="mb-1 block text-xs font-medium text-md-on-surface-variant"
            >
              Min. Belanja (Rp)
            </label>
            <input
              id="promo-min-sub"
              type="number"
              min={0}
              value={minSubtotal}
              onChange={(e) => props.onChangeMinSubtotal(e.target.value)}
              className="h-10 w-full rounded-xl border border-md-outline bg-md-surface-container-lowest px-3 font-mono text-sm"
            />
          </div>
          <div>
            <label
              htmlFor="promo-max-disc"
              className="mb-1 block text-xs font-medium text-md-on-surface-variant"
            >
              Maks. Diskon (opsional)
            </label>
            <input
              id="promo-max-disc"
              type="number"
              min={0}
              value={maxDiscount}
              onChange={(e) => props.onChangeMaxDiscount(e.target.value)}
              placeholder="-"
              className="h-10 w-full rounded-xl border border-md-outline bg-md-surface-container-lowest px-3 font-mono text-sm"
            />
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <div>
          <label
            htmlFor="promo-start"
            className="mb-1 block text-xs font-medium text-md-on-surface-variant"
          >
            Mulai Aktif
          </label>
          <input
            id="promo-start"
            type="datetime-local"
            required
            value={startsAt}
            onChange={(e) => props.onChangeStartsAt(e.target.value)}
            className="h-10 w-full rounded-xl border border-md-outline bg-md-surface-container-lowest px-2 text-xs"
          />
        </div>
        <div>
          <label
            htmlFor="promo-end"
            className="mb-1 block text-xs font-medium text-md-on-surface-variant"
          >
            Berakhir
          </label>
          <input
            id="promo-end"
            type="datetime-local"
            required
            value={endsAt}
            onChange={(e) => props.onChangeEndsAt(e.target.value)}
            className="h-10 w-full rounded-xl border border-md-outline bg-md-surface-container-lowest px-2 text-xs"
          />
        </div>
      </div>

      <label className="flex items-center gap-2 text-xs font-medium text-md-on-surface">
        <input
          type="checkbox"
          checked={isActive}
          onChange={(e) => props.onChangeIsActive(e.target.checked)}
        />
        Aktif
      </label>

      {error && (
        <p
          role="alert"
          className="rounded-xl bg-md-error-container px-3 py-2 text-xs font-medium text-md-on-error-container"
        >
          {error}
        </p>
      )}

      <button
        type="submit"
        disabled={saving}
        className="h-11 w-full rounded-full bg-md-primary text-sm font-medium text-md-on-primary transition-colors hover:bg-md-primary/92 disabled:opacity-50"
      >
        {saving
          ? 'Menyimpan...'
          : editingId !== null
            ? 'Simpan Perubahan'
            : 'Buat Promo'}
      </button>
    </form>
  )
}
