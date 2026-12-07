'use client'

import { useEffect, useState } from 'react'

export function useWorkbenchWidth(minimum = 640) {
  const [element, setElement] = useState<HTMLDivElement | null>(null)
  const [wide, setWide] = useState(false)

  useEffect(() => {
    if (!element) return
    const observer = new ResizeObserver(([entry]) => {
      const { width } = entry.contentRect
      // The tab shell keeps background tools mounted with display: none.
      if (width > 0) setWide(width >= minimum)
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [element, minimum])

  return { ref: setElement, wide }
}
