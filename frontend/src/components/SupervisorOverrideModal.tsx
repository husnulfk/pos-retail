import { useEffect, useRef, useState } from 'react'

import type { SupervisorOverrideCreds } from '../lib/transactionApi'

interface SupervisorOverrideModalProps {
  title: string
  description: string
  confirmLabel?: string
  onCancel: () => void
  onConfirm: (creds: SupervisorOverrideCreds) => Promise<void>
}

export function SupervisorOverrideModal({
  title,
  description,
  confirmLabel = 'Verifikasi & Lanjutkan',
  onCancel,
  onConfirm,
}: SupervisorOverrideModalProps) {
  const [username, setUsername] = useState('')
  const [pin, setPin] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const userRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const id = requestAnimationFrame(() => {
      userRef.current?.focus()
    })
    return () => cancelAnimationFrame(id)
  }, [])

  useEffect(() => {
    function onWindowKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape' && !submitting) {
        e.preventDefault()
        onCancel()
      }
    }
    window.addEventListener('keydown', onWindowKeyDown)
    return () => window.removeEventListener('keydown', onWindowKeyDown)
  }, [onCancel, submitting])

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (submitting) return
    const trimmedUser = username.trim()
    const cleanPin = pin.replace(/\D/g, '')
    if (!trimmedUser) {
      setError('Username Supervisor atau Admin wajib diisi.')
      return
    }
    if (cleanPin.length < 4 || cleanPin.length > 8) {
      setError('PIN harus berupa 4–8 digit angka.')
      return
    }

    setSubmitting(true)
    setError(null)
    try {
      await onConfirm({
        supervisor_username: trimmedUser,
        supervisor_pin: cleanPin,
      })
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Otorisasi supervisor gagal.',
      )
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-md-scrim/55 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="supervisor-override-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !submitting) onCancel()
      }}
    >
      <div className="w-full max-w-sm overflow-hidden rounded-[28px] bg-md-surface-container-lowest shadow-2xl">
        <div className="flex items-center justify-between border-b border-md-outline-variant/60 px-6 py-4">
          <h2
            id="supervisor-override-title"
            className="text-base font-medium text-md-on-surface"
          >
            {title}
          </h2>
          <button
            type="button"
            disabled={submitting}
            onClick={onCancel}
            className="rounded-full px-2.5 py-1 text-xs font-medium text-md-on-surface-variant hover:bg-md-surface-container disabled:opacity-40"
          >
            Esc
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4 p-6">
          <p className="text-xs leading-relaxed text-md-on-surface-variant">
            {description}
          </p>

          <div>
            <label
              htmlFor="override-username"
              className="mb-1.5 block text-xs font-medium text-md-on-surface-variant"
            >
              Username Supervisor / Admin
            </label>
            <input
              id="override-username"
              ref={userRef}
              type="text"
              autoComplete="off"
              disabled={submitting}
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="spv01"
              className="h-11 w-full rounded-xl border border-md-outline bg-transparent px-3.5 text-sm text-md-on-surface focus:border-2 focus:border-md-primary focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="override-pin"
              className="mb-1.5 block text-xs font-medium text-md-on-surface-variant"
            >
              PIN Otorisasi (4–8 digit)
            </label>
            <input
              id="override-pin"
              type="password"
              inputMode="numeric"
              autoComplete="off"
              maxLength={8}
              disabled={submitting}
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
              placeholder="••••••"
              className="h-11 w-full rounded-xl border border-md-outline bg-transparent px-3.5 font-mono text-lg tracking-[0.25em] text-md-on-surface focus:border-2 focus:border-md-primary focus:outline-none"
            />
          </div>

          {error && (
            <p
              role="alert"
              className="rounded-2xl bg-md-error-container px-3.5 py-2.5 text-xs font-medium text-md-on-error-container"
            >
              {error}
            </p>
          )}

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              disabled={submitting}
              onClick={onCancel}
              className="h-10 rounded-full px-4 text-xs font-medium text-md-primary hover:bg-md-primary/8 disabled:opacity-40"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="h-10 rounded-full bg-md-error px-5 text-xs font-medium text-md-on-error hover:bg-md-error/92 disabled:opacity-50"
            >
              {submitting ? 'Memverifikasi...' : confirmLabel}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
