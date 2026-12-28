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
import { PromoForm } from './PromoForm'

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
    try {
      const [promoRows, localProducts] = await Promise.all([
        listPromotions(token, false),
        catalogDb.products.orderBy('name').toArray(),
      ])
      setPromos(promoRows)
      setProducts(localProducts.filter((p) => p.is_active))
      setError(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat data promo.')
    } finally {
      setLoading(false)
    }
  }, [token])

  useEffect(() => {
    if (!token) return
    let active = true
    void Promise.all([
      listPromotions(token, false),
      catalogDb.products.orderBy('name').toArray(),
    ])
      .then(([promoRows, localProducts]) => {
        if (!active) return
        setPromos(promoRows)
        setProducts(localProducts.filter((p) => p.is_active))
        setError(null)
      })
      .catch((err: unknown) => {
        if (active) {
          setError(
            err instanceof Error ? err.message : 'Gagal memuat data promo.',
          )
        }
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [token])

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
      return exists
        ? prev.map((i) =>
            i.product_id === pid ? { ...i, qty: i.qty + qty } : i,
          )
        : [...prev, { product_id: pid, qty }]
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
            ? targetProductId.trim()
              ? Number.parseInt(targetProductId, 10)
              : null
            : null,
        coupon_code:
          promoType === 'COUPON' ? couponCode.trim().toUpperCase() : null,
        min_subtotal: Math.max(0, Number.parseInt(minSubtotal, 10) || 0),
        max_discount:
          promoType !== 'BUNDLE' && maxDiscount.trim()
            ? Math.max(0, Number.parseInt(maxDiscount, 10) || 0)
            : null,
        starts_at: new Date(startsAt).toISOString(),
        ends_at: new Date(endsAt).toISOString(),
        is_active: isActive,
        bundle_items: promoType === 'BUNDLE' ? bundleItems : [],
      }

      if (editingId !== null) await updatePromotion(token, editingId, payload)
      else await createPromotion(token, payload)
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

  const productName = (id: number | null) =>
    id ? (products.find((p) => p.id === id)?.name ?? `#${id}`) : '-'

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
          <PromoForm
            editingId={editingId}
            products={products}
            name={name}
            promoType={promoType}
            discountType={discountType}
            discountValue={discountValue}
            bundlePrice={bundlePrice}
            targetProductId={targetProductId}
            couponCode={couponCode}
            minSubtotal={minSubtotal}
            maxDiscount={maxDiscount}
            startsAt={startsAt}
            endsAt={endsAt}
            isActive={isActive}
            bundleItems={bundleItems}
            draftBundleProdId={draftBundleProdId}
            draftBundleQty={draftBundleQty}
            saving={saving}
            error={error}
            productName={productName}
            onReset={resetForm}
            onSubmit={(e) => void handleSubmit(e)}
            onChangeName={setName}
            onChangePromoType={setPromoType}
            onChangeDiscountType={setDiscountType}
            onChangeDiscountValue={setDiscountValue}
            onChangeBundlePrice={setBundlePrice}
            onChangeTargetProductId={setTargetProductId}
            onChangeCouponCode={setCouponCode}
            onChangeMinSubtotal={setMinSubtotal}
            onChangeMaxDiscount={setMaxDiscount}
            onChangeStartsAt={setStartsAt}
            onChangeEndsAt={setEndsAt}
            onChangeIsActive={setIsActive}
            onChangeDraftBundleProdId={setDraftBundleProdId}
            onChangeDraftBundleQty={setDraftBundleQty}
            onAddBundleRow={addBundleRow}
            onRemoveBundleRow={(pid) =>
              setBundleItems((prev) => prev.filter((i) => i.product_id !== pid))
            }
          />

          <div className="space-y-3">
            <h3 className="text-sm font-semibold text-md-on-surface">
              Daftar Promo ({promos.length})
            </h3>
            {loading ? (
              <p className="text-sm text-md-on-surface-variant">Memuat...</p>
            ) : promos.length === 0 ? (
              <p className="rounded-2xl bg-md-surface-container-low p-6 text-center text-sm text-md-on-surface-variant">
                Belum ada promo. Buat diskon, kupon, atau paket bundle di
                samping.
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
