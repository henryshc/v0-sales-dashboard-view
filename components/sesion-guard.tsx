'use client'

import { useEffect } from 'react'

// Si la sesión venció (o un administrador desactivó al usuario), cualquier llamada a la API
// responde 401: entonces se vuelve a la pantalla de inicio de sesión.
export function SesionGuard() {
  useEffect(() => {
    const w = window as typeof window & { __dgxFetch?: boolean }
    if (w.__dgxFetch || window.location.pathname.startsWith('/login')) return
    w.__dgxFetch = true
    const original = window.fetch.bind(window)
    window.fetch = async (input, init) => {
      const r = await original(input, init)
      try {
        const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
        const ruta = new URL(url, window.location.href)
        if (r.status === 401 && ruta.origin === window.location.origin && ruta.pathname.startsWith('/api/') && !ruta.pathname.startsWith('/api/auth/')) {
          window.location.href = '/login?volver=' + encodeURIComponent(window.location.pathname + window.location.search)
        }
      } catch {}
      return r
    }
  }, [])
  return null
}
