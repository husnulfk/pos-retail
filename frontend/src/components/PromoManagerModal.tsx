import { useCallback, useEffect, useState } from 'react'

import { catalogDb, type CatalogProduct } from '../db/catalogDb'
import {
  createPromotion,
  deletePromotion,
  listPromotions,
  updatePromotion,
  type DiscountType,
  type PromoType,
  type Promotion,
  type PromotionUpsertPayload,
} from '../lib/promoApi'
import { formatIDR, useAuthStore } from '../stores'

interface PromoManagerModalProps {
  onClose: () => void
  onChanged: () => void
}

const PROMO_TYPE_LABELS: Record<PromoType, string> = {
  ITEM_DISCOUNT: 'Diskon Item',
  ORDER_DISCOUNT: 'Diskon Struk',
  COUPON: 'Kupon',
  BUNDLE: 'Paket Bundle',
}

function toLocalInputValue(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

function defaultSchedule(): { start: string; end: string } {
  const now = new Date()
  const nextWeek = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000)
  return {
    start: toLocalInputValue(now.toISOString()),
    end: toLocalInputValue(nextWeek.toISOString()),
  }
}

export function PromoManagerModal({
  onClose,
  onChanged,
}: PromoManagerModalProps) {
  const token = useAuthStore((s) => s.token)
  const [promos, setPromos] = useState<Promotion[]>([])
  const [products, setProducts] = useState<CatalogProduct[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const [editingId, setEditingId] = useState<number | null>(null)
  const [name, setName] = useState('')
  const [promoType, setPromoType] = useState<PromoType>('ITEM_DISCOUNT')
  const [discountType, setDiscountType] = useState<DiscountType>('PERCENT')
  const [discountValue, setDiscountValue] = useState('10')
  const [bundlePrice, setBundlePrice] = useState('')
  const [targetProductId, setTargetProductId] = useState('')
  const [couponCode, setCouponCode] = useState('')
  const [minSubtotal, setMinSubtotal] = useState('0')
  const [maxDiscount, setMaxDiscount] = useState('')
  const [startsAt, setStartsAt] = useState(() => defaultSchedule().start)
  const [endsAt, setEndsAt] = useState(() => defaultSchedule().end)
  const [isActive, setIsActive] = useState(true)
  const [bundleItems, setBundleItems] = useState<
    { product_id: number; qty: number }[]
  >([])
  const [draftBundleProdId, setDraftBundleProdId] = useState('')
  const [draftBundleQty, setDraftBundleQty] = useState('1')

  const resetForm = useCallback(() => {
    const sched = defaultSchedule()
    setEditingId(null)
    setName('')
    setPromoType('ITEM_DISCOUNT')
    setDiscountType('PERCENT')
    setDiscountValue('10')
    setBundlePrice('')
    setTargetProductId('')
    setCouponCode('')
    setMinSubtotal('0')
    setMaxDiscount('')
    setStartsAt(sched.start)
    setEndsAt(sched.end)
    setIsActive(true)
    setBundleItems([])
    setError(null)
  }, [])

  const loadData = useCallback(async () => {
    if (!token) return
    setLoading(true)
    setError(null)
    try {
      const [promoRows, localProducts] = await Promise.all([
        listPromotions(token, false),
        catalogDb.products.orderBy('name').toArray(),
      ])
      setPromos(promoRows)
      setProducts(localProducts.filter((p) => p.is_active))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat data promo.')
    } finally {
      setLoading(false)
    }
  }, [token])

  useEffect(() => {
    void loadData()
  }, [loadData])

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape' && !saving) {
        e.preventDefault()
        onClose()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose, saving])

  function startEdit(p: Promotion) {
    setEditingId(p.id)
    setName(p.name)
    setPromoType(p.promo_type)
    setDiscountType(p.discount_type ?? 'PERCENT')
    setDiscountValue(String(p.discount_value || 0))
    setBundlePrice(p.bundle_price !== null ? String(p.bundle_price) : '')
    setTargetProductId(
      p.target_product_id !== null ? String(p.target_product_id) : '',
    )
    setCouponCode(p.coupon_code ?? '')
    setMinSubtotal(String(p.min_subtotal || 0))
    setMaxDiscount(p.max_discount !== null ? String(p.max_discount) : '')
    setStartsAt(toLocalInputValue(p.starts_at))
    setEndsAt(toLocalInputValue(p.ends_at))
    setIsActive(p.is_active)
    setBundleItems(
      p.bundle_items.map((bi) => ({ product_id: bi.product_id, qty: bi.qty })),
    )
    setError(null)
  }

  function addBundleRow() {
    const pid = Number.parseInt(draftBundleProdId, 10)
    const qty = Math.max(1, Number.parseInt(draftBundleQty, 10) || 1)
    if (!pid) return
    setBundleItems((prev) => {
      const exists = prev.find((i) => i.product_id === pid)
      if (exists) {
        return prev.map((i) =>
          i.product_id === pid ? { ...i, qty: i.qty + qty } : i,
        )
      }
      return [...prev, { product_id: pid, qty }]
    })
    setDraftBundleProdId('')
    setDraftBundleQty('1')
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!token || saving) return
    setSaving(true)
    setError(null)

    try {
      const startIso = new Date(startsAt).toISOString()
      const endIso = new Date(endsAt).toISOString()
      const parsedMin = Math.max(0, Number.parseInt(minSubtotal, 10) || 0)
      const parsedMax = maxDiscount.trim()
        ? Math.max(0, Number.parseInt(maxDiscount, 10) || 0)
        : null
      const parsedTarget = targetProductId.trim()
        ? Number.parseInt(targetProductId, 10)
        : null

      const payload: PromotionUpsertPayload = {
        name: name.trim(),
        promo_type: promoType,
        discount_type: promoType === 'BUNDLE' ? null : discountType,
        discount_value:
          promoType === 'BUNDLE'
            ? 0
            : Math.max(0, Number.parseInt(discountValue, 10) || 0),
        bundle_price:
          promoType === 'BUNDLE'
            ? Math.max(0, Number.parseInt(bundlePrice, 10) || 0)
            : null,
        target_product_id:
          promoType === 'ITEM_DISCOUNT' || promoType === 'COUPON'
            ? parsedTarget
            : null,
        coupon_code:
          promoType === 'COUPON' ? couponCode.trim().toUpperCase() : null,
        min_subtotal: parsedMin,
        max_discount: promoType === 'BUNDLE' ? null : parsedMax,
        starts_at: startIso,
        ends_at: endIso,
        is_active: isActive,
        bundle_items: promoType === 'BUNDLE' ? bundleItems : [],
      }

      if (editingId !== null) {
        await updatePromotion(token, editingId, payload)
      } else {
        await createPromotion(token, payload)
      }
      resetForm()
      await loadData()
      onChanged()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan promo.')
    } finally {
      setSaving(false)
    }
  }

  async function handleToggleActive(p: Promotion) {
    if (!token || saving) return
    setSaving(true)
    setError(null)
    try {
      await updatePromotion(token, p.id, {
        name: p.name,
        promo_type: p.promo_type,
        discount_type: p.discount_type,
        discount_value: p.discount_value,
        bundle_price: p.bundle_price,
        target_product_id: p.target_product_id,
        coupon_code: p.coupon_code,
        min_subtotal: p.min_subtotal,
        max_discount: p.max_discount,
        starts_at: p.starts_at,
        ends_at: p.ends_at,
        is_active: !p.is_active,
        bundle_items: p.bundle_items.map((bi) => ({
          product_id: bi.product_id,
          qty: bi.qty,
        })),
      })
      await loadData()
      onChanged()
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Gagal memperbarui status promo.',
      )
    } finally {
      setSaving(false)
    }
  }

  async function handleDelete(id: number) {
    if (!token || saving) return
    setSaving(true)
    setError(null)
    try {
      await deletePromotion(token, id)
      if (editingId === id) resetForm()
      await loadData()
      onChanged()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menghapus promo.')
    } finally {
      setSaving(false)
    }
  }

  const productName = (id: number | null) => {
    if (!id) return '-'
    return products.find((p) => p.id === id)?.name ?? `#${id}`
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-md-scrim/45 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="promo-manager-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !saving) onClose()
      }}
    >
      <div className="flex max-h-[90vh] w-full max-w-5xl flex-col overflow-hidden rounded-[28px] bg-md-surface-container-lowest shadow-xl">
        <div className="flex items-center justify-between border-b border-md-outline-variant/60 px-6 py-4">
          <h2
            id="promo-manager-title"
            className="text-lg font-medium text-md-on-surface"
          >
            Kelola Diskon, Kupon & Paket Bundle
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full px-3 py-1.5 text-xs font-medium text-md-on-surface-variant hover:bg-md-surface-container"
          >
            Esc
          </button>
        </div>

        <div className="grid flex-1 grid-cols-1 gap-5 overflow-y-auto p-6 lg:grid-cols-[380px_1fr]">
          {/* Left: Create/Edit Form */}
          <form
            onSubmit={(e) => void handleSubmit(e)}
            className="space-y-3 rounded-2xl border border-md-outline-variant/60 bg-md-surface-container-low p-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-md-on-surface">
                {editingId !== null ? `Edit Promo #${editingId}` : 'Promo Baru'}
              </h3>
              {editingId !== null && (
                <button
                  type="button"
                  onClick={resetForm}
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
                onChange={(e) => setName(e.target.value)}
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
                onChange={(e) => setPromoType(e.target.value as PromoType)}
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
                  onChange={(e) => setCouponCode(e.target.value.toUpperCase())}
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
                  onChange={(e) => setTargetProductId(e.target.value)}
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
                      setDiscountType(e.target.value as DiscountType)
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
                    onChange={(e) => setDiscountValue(e.target.value)}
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
                    onChange={(e) => setBundlePrice(e.target.value)}
                    className="h-10 w-full rounded-xl border border-md-outline bg-md-surface-container-lowest px-3 font-mono text-sm"
                  />
                </div>
                <div className="flex gap-1.5">
                  <select
                    aria-label="Pilih produk bundle"
                    value={draftBundleProdId}
                    onChange={(e) => setDraftBundleProdId(e.target.value)}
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
                    onChange={(e) => setDraftBundleQty(e.target.value)}
                    className="h-9 w-14 rounded-xl border border-md-outline bg-md-surface-container-lowest px-2 text-center font-mono text-xs"
                  />
                  <button
                    type="button"
                    onClick={addBundleRow}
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
                          onClick={() =>
                            setBundleItems((prev) =>
                              prev.filter((i) => i.product_id !== bi.product_id),
                            )
                          }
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
                    onChange={(e) => setMinSubtotal(e.target.value)}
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
                    onChange={(e) => setMaxDiscount(e.target.value)}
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
                  onChange={(e) => setStartsAt(e.target.value)}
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
                  onChange={(e) => setEndsAt(e.target.value)}
                  className="h-10 w-full rounded-xl border border-md-outline bg-md-surface-container-lowest px-2 text-xs"
                />
              </div>
            </div>

            <label className="flex items-center gap-2 text-xs font-medium text-md-on-surface">
              <input
                type="checkbox"
                checked={isActive}
                onChange={(e) => setIsActive(e.target.checked)}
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

          {/* Right: Existing Promotions List */}
          <div className="space-y-3">
            <h3 className="text-sm font-semibold text-md-on-surface">
              Daftar Promo ({promos.length})
            </h3>
            {loading ? (
              <p className="text-sm text-md-on-surface-variant">Memuat...</p>
            ) : promos.length === 0 ? (
              <p className="rounded-2xl bg-md-surface-container-low p-6 text-center text-sm text-md-on-surface-variant">
                Belum ada promo. Buat diskon, kupon, atau paket bundle di samping.
              </p>
            ) : (
              <div className="space-y-2">
                {promos.map((p) => (
                  <div
                    key={p.id}
                    className="flex flex-col gap-2 rounded-2xl border border-md-outline-variant/60 bg-md-surface-container-lowest p-4 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-medium text-md-on-surface">
                          {p.name}
                        </span>
                        <span className="rounded-full bg-md-secondary-container px-2 py-0.5 text-[11px] font-semibold text-md-on-secondary-container">
                          {PROMO_TYPE_LABELS[p.promo_type]}
                        </span>
                        {p.coupon_code && (
                          <span className="rounded-md bg-md-primary-container px-2 py-0.5 font-mono text-[11px] font-bold text-md-on-primary-container">
                            {p.coupon_code}
                          </span>
                        )}
                        <span
                          className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                            p.is_active
                              ? 'bg-md-primary-container/70 text-md-on-primary-container'
                              : 'bg-md-surface-container-high text-md-on-surface-variant'
                          }`}
                        >
                          {p.is_active ? 'Aktif' : 'Nonaktif'}
                        </span>
                      </div>
                      <p className="text-xs text-md-on-surface-variant">
                        {p.promo_type === 'BUNDLE'
                          ? `Harga paket ${formatIDR(p.bundle_price ?? 0)} · ${p.bundle_items
                              .map(
                                (bi) =>
                                  `${bi.qty}× ${bi.product_name ?? productName(bi.product_id)}`,
                              )
                              .join(' + ')}`
                          : `${
                              p.discount_type === 'PERCENT'
                                ? `${p.discount_value}%`
                                : formatIDR(p.discount_value)
                            }${
                              p.target_product_id
                                ? ` · ${productName(p.target_product_id)}`
                                : ' · per struk'
                            }${
                              p.min_subtotal > 0
                                ? ` · min ${formatIDR(p.min_subtotal)}`
                                : ''
                            }`}
                      </p>
                      <p className="font-mono text-[11px] text-md-on-surface-variant">
                        {new Date(p.starts_at).toLocaleString('id-ID')} –{' '}
                        {new Date(p.ends_at).toLocaleString('id-ID')}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => void handleToggleActive(p)}
                        className="h-8 rounded-full border border-md-outline-variant px-3 text-xs font-medium text-md-on-surface hover:bg-md-surface-container"
                      >
                        {p.is_active ? 'Nonaktifkan' : 'Aktifkan'}
                      </button>
                      <button
                        type="button"
                        onClick={() => startEdit(p)}
                        className="h-8 rounded-full border border-md-outline-variant px-3 text-xs font-medium text-md-primary hover:bg-md-surface-container"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDelete(p.id)}
                        className="h-8 rounded-full px-3 text-xs font-medium text-md-error hover:bg-md-error-container/60"
                      >
                        Hapus
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
