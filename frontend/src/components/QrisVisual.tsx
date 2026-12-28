import { useMemo } from 'react'

/** Deterministic local QR grid visual for QRIS checkout reference. */
export function QrisVisual({ seed }: { seed: string }) {
  const size = 21
  const cells = useMemo(() => {
    let hash = 2166136261
    for (let i = 0; i < seed.length; i++) {
      hash ^= seed.charCodeAt(i)
      hash = Math.imul(hash, 16777619)
    }
    const grid: boolean[] = []
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        const inFinder =
          (r < 7 && c < 7) ||
          (r < 7 && c >= size - 7) ||
          (r >= size - 7 && c < 7)
        if (inFinder) {
          const lr = r >= size - 7 ? r - (size - 7) : r
          const lc = c >= size - 7 ? c - (size - 7) : c
          const border = lr === 0 || lr === 6 || lc === 0 || lc === 6
          const core = lr >= 2 && lr <= 4 && lc >= 2 && lc <= 4
          grid.push(border || core)
        } else {
          hash = Math.imul(hash ^ (r * 31 + c * 17), 16777619)
          grid.push((hash & 1) === 1)
        }
      }
    }
    return grid
  }, [seed])

  return (
    <svg
      viewBox={`0 0 ${size} ${size}`}
      className="h-44 w-44 rounded-2xl border border-md-outline-variant bg-md-surface-container-lowest p-2.5"
      role="img"
      aria-label={`Kode QRIS referensi ${seed}`}
    >
      {cells.map((filled, idx) =>
        filled ? (
          <rect
            key={idx}
            x={idx % size}
            y={Math.floor(idx / size)}
            width={1}
            height={1}
            fill="#161d1c"
          />
        ) : null,
      )}
    </svg>
  )
}
