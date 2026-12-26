import { useEffect, useRef } from 'react'

const MAX_INTER_KEY_MS = 50
const MIN_BARCODE_LENGTH = 4

export function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  const tag = target.tagName
  return (
    tag === 'INPUT' ||
    tag === 'TEXTAREA' ||
    tag === 'SELECT' ||
    target.isContentEditable
  )
}

interface UseBarcodeScannerOptions {
  enabled: boolean
  barcodeInputRef: React.RefObject<HTMLInputElement | null>
  onScan: (code: string) => void
}

/**
 * Global listener for USB/Bluetooth HID barcode scanners.
 * Captures rapid keystroke bursts (<50ms between keys) ending with Enter
 * even when focus is outside the barcode input.
 */
export function useBarcodeScanner({
  enabled,
  barcodeInputRef,
  onScan,
}: UseBarcodeScannerOptions): void {
  const bufferRef = useRef('')
  const lastKeyTimeRef = useRef(0)
  const onScanRef = useRef(onScan)

  useEffect(() => {
    onScanRef.current = onScan
  }, [onScan])

  useEffect(() => {
    if (!enabled) {
      bufferRef.current = ''
      return
    }

    function handleKeyDown(e: KeyboardEvent) {
      // Let the barcode input handle its own native Enter submit when already focused.
      if (e.target === barcodeInputRef.current) {
        bufferRef.current = ''
        return
      }

      if (isEditableElement(e.target)) return
      if (e.ctrlKey || e.metaKey || e.altKey) return

      const now = performance.now()
      const elapsed = now - lastKeyTimeRef.current

      if (e.key === 'Enter') {
        const scanned = bufferRef.current.trim()
        bufferRef.current = ''
        if (scanned.length >= MIN_BARCODE_LENGTH && elapsed <= MAX_INTER_KEY_MS * 2) {
          e.preventDefault()
          onScanRef.current(scanned)
        }
        return
      }

      if (e.key.length === 1) {
        if (elapsed > MAX_INTER_KEY_MS) {
          bufferRef.current = ''
        }
        bufferRef.current += e.key
        lastKeyTimeRef.current = now
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [enabled, barcodeInputRef])
}
