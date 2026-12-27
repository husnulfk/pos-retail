import { useEffect, useRef, useState } from 'react'

import { loginWithPassword } from '../lib/authApi'
import { useAuthStore, type AuthUser } from '../stores'

interface LoginPageProps {
  onLoggedIn: (user: AuthUser) => void
}

export function LoginPage({ onLoggedIn }: LoginPageProps) {
  const setSession = useAuthStore((s) => s.setSession)

  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const usernameRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const id = requestAnimationFrame(() => usernameRef.current?.focus())
    return () => cancelAnimationFrame(id)
  }, [])

  const canSubmit = !submitting && username.trim().length > 0 && password.length > 0

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!canSubmit) return
    setSubmitting(true)
    setError(null)
    try {
      const res = await loginWithPassword(username, password)
      setSession(res.access_token, res.user)
      onLoggedIn(res.user)
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Gagal masuk. Periksa username dan password Anda.',
      )
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-md-surface-container-low px-4 py-8 text-md-on-surface">
      <main className="w-full max-w-[420px]">
        <section
          aria-labelledby="login-heading"
          className="rounded-[28px] border border-md-outline-variant/70 bg-md-surface-container-lowest p-7 shadow-sm sm:p-8"
        >
          {/* Brand Header */}
          <div className="flex items-center gap-3.5">
            <div
              aria-hidden="true"
              className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-md-primary-container text-md-on-primary-container"
            >
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="h-6 w-6"
              >
                <rect x="3" y="4" width="18" height="12" rx="2" />
                <path d="M7 20h10" />
                <path d="M9 16v4" />
                <path d="M15 16v4" />
                <path d="M7 9h4" />
                <path d="M15 9h2" />
              </svg>
            </div>
            <div>
              <h1
                id="login-heading"
                className="text-[22px] leading-7 font-medium tracking-tight text-md-on-surface"
              >
                POS Retail
              </h1>
              <p className="text-sm text-md-on-surface-variant">
                Masuk untuk membuka layar kasir
              </p>
            </div>
          </div>

          <form
            onSubmit={(e) => void handleSubmit(e)}
            className="mt-7 space-y-5"
            noValidate
          >
            <div>
              <label
                htmlFor="login-username"
                className="mb-1.5 block text-xs font-medium tracking-wide text-md-on-surface-variant"
              >
                Username Kasir
              </label>
              <input
                id="login-username"
                ref={usernameRef}
                type="text"
                autoComplete="username"
                required
                disabled={submitting}
                value={username}
                onChange={(e) => {
                  setUsername(e.target.value)
                  if (error) setError(null)
                }}
                placeholder="Contoh: kasir01"
                className="h-12 w-full rounded-xl border border-md-outline bg-transparent px-4 text-base text-md-on-surface placeholder:text-md-on-surface-variant/60 transition-colors hover:border-md-on-surface focus:border-2 focus:border-md-primary focus:outline-none disabled:opacity-50"
              />
            </div>

            <div>
              <label
                htmlFor="login-password"
                className="mb-1.5 block text-xs font-medium tracking-wide text-md-on-surface-variant"
              >
                Password
              </label>
              <div className="relative">
                <input
                  id="login-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  required
                  disabled={submitting}
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value)
                    if (error) setError(null)
                  }}
                  placeholder="Masukkan password"
                  className="h-12 w-full rounded-xl border border-md-outline bg-transparent pr-20 pl-4 text-base text-md-on-surface placeholder:text-md-on-surface-variant/60 transition-colors hover:border-md-on-surface focus:border-2 focus:border-md-primary focus:outline-none disabled:opacity-50"
                />
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={
                    showPassword ? 'Sembunyikan password' : 'Tampilkan password'
                  }
                  className="absolute top-1/2 right-2 -translate-y-1/2 rounded-full px-3 py-1.5 text-xs font-medium text-md-primary transition-colors hover:bg-md-primary/8"
                >
                  {showPassword ? 'Tutup' : 'Lihat'}
                </button>
              </div>
            </div>

            {error && (
              <div
                role="alert"
                className="flex items-start gap-2.5 rounded-2xl bg-md-error-container px-4 py-3 text-sm text-md-on-error-container"
              >
                <svg
                  aria-hidden="true"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  className="mt-0.5 h-4 w-4 shrink-0"
                >
                  <circle cx="12" cy="12" r="10" />
                  <path d="M12 8v4" />
                  <path d="M12 16h.01" />
                </svg>
                <span>{error}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={!canSubmit}
              className="flex h-12 w-full items-center justify-center rounded-full bg-md-primary px-6 text-sm font-medium tracking-wide text-md-on-primary transition-colors hover:bg-md-primary/92 active:scale-[0.99] disabled:cursor-not-allowed disabled:bg-md-on-surface/12 disabled:text-md-on-surface/38"
            >
              {submitting ? 'Memverifikasi akun...' : 'Masuk ke Kasir'}
            </button>
          </form>

          <div className="mt-6 border-t border-md-outline-variant/60 pt-4 text-center text-xs text-md-on-surface-variant">
            Tekan <kbd className="rounded bg-md-surface-container-high px-1.5 py-0.5 font-mono text-[11px] font-medium text-md-on-surface">Enter</kbd> untuk masuk · Katalog disinkronkan otomatis setelah login
          </div>
        </section>
      </main>
    </div>
  )
}
