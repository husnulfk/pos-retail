import { Component, StrictMode, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'

class AppErrorBoundary extends Component<
  { children: ReactNode },
  { error: Error | null }
> {
  state: { error: Error | null } = { error: null }

  static getDerivedStateFromError(error: Error) {
    return { error }
  }

  render() {
    if (this.state.error) {
      return (
        <div className="flex min-h-screen items-center justify-center bg-md-surface p-6 text-md-on-surface">
          <div className="w-full max-w-md space-y-4 rounded-[24px] border border-md-outline-variant bg-md-surface-container-lowest p-6 shadow-sm">
            <h1 className="text-lg font-medium text-md-error">
              Terjadi kesalahan pada tampilan POS
            </h1>
            <p className="rounded-xl bg-md-error-container p-3 font-mono text-xs text-md-on-error-container">
              {this.state.error.message}
            </p>
            <button
              type="button"
              onClick={() => {
                localStorage.removeItem('pos-retail-auth')
                window.location.reload()
              }}
              className="h-11 w-full rounded-full bg-md-primary px-5 text-sm font-medium text-md-on-primary"
            >
              Reset Sesi &amp; Muat Ulang
            </button>
          </div>
        </div>
      )
    }
    return this.props.children
  }
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AppErrorBoundary>
      <App />
    </AppErrorBoundary>
  </StrictMode>,
)
