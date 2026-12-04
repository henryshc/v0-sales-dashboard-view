'use client'

import { useEffect, useState } from 'react'

type Estado = { base: boolean; hayUsuarios?: boolean; usuario?: { nombre: string } | null; error?: string }

function destino() {
  if (typeof window === 'undefined') return '/'
  const v = new URLSearchParams(window.location.search).get('volver') || '/'
  return v.startsWith('/') && !v.startsWith('//') ? v : '/'
}

const campo = 'w-full rounded-xl border border-slate-200 bg-white px-4 py-3 text-base outline-none focus:border-slate-400 focus:ring-2 focus:ring-slate-200'
const boton = 'w-full rounded-xl bg-slate-900 px-4 py-3 font-semibold text-white disabled:opacity-50'

export default function LoginPage() {
  const [estado, setEstado] = useState<Estado | null>(null)
  const [usuario, setUsuario] = useState('')
  const [pin, setPin] = useState('')
  const [pin2, setPin2] = useState('')
  const [nombre, setNombre] = useState('')
  const [codigo, setCodigo] = useState('')
  const [error, setError] = useState('')
  const [enviando, setEnviando] = useState(false)

  useEffect(() => {
    fetch('/api/auth/estado', { cache: 'no-store' })
      .then((r) => r.json())
      .then((e: Estado) => {
        if (e.usuario) window.location.replace(destino())
        else setEstado(e)
      })
      .catch(() => setEstado({ base: false, error: 'No hay conexión con la app.' }))
  }, [])

  async function enviar(url: string, body: object) {
    setError('')
    setEnviando(true)
    try {
      const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
      const j = await r.json().catch(() => ({}))
      if (!r.ok || !j.ok) throw new Error(j.error || 'No se pudo entrar')
      window.location.replace(destino())
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
      setEnviando(false)
    }
  }

  const instalar = !!estado?.base && estado.hayUsuarios === false

  return (
    <main className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
      <div className="w-full max-w-sm rounded-3xl bg-white p-7 shadow-xl shadow-slate-900/5 border border-slate-100">
        <div className="flex items-center gap-3 mb-6">
          <img src="/logo.webp" alt="" className="h-10 w-10 rounded-xl object-contain" />
          <div>
            <h1 className="text-lg font-bold text-slate-900 leading-tight">Digimax</h1>
            <p className="text-sm text-slate-500">{instalar ? 'Crear el administrador' : 'Ventas, leads y referidos'}</p>
          </div>
        </div>

        {!estado && <p className="text-slate-500 text-sm">Cargando…</p>}

        {estado && !estado.base && (
          <p className="rounded-xl bg-amber-50 p-4 text-sm text-amber-800">{estado.error || 'La base de datos no está conectada.'}</p>
        )}

        {estado?.base && !instalar && (
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault()
              enviar('/api/auth/login', { usuario, pin })
            }}
          >
            <label className="block text-sm font-medium text-slate-700">
              Usuario
              <input className={campo + ' mt-1'} value={usuario} onChange={(e) => setUsuario(e.target.value)} autoComplete="username" autoCapitalize="none" autoFocus required />
            </label>
            <label className="block text-sm font-medium text-slate-700">
              PIN
              <input className={campo + ' mt-1 tracking-[0.4em]'} value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 8))} type="password" inputMode="numeric" autoComplete="current-password" required />
            </label>
            {error && <p className="text-sm text-red-600">{error}</p>}
            <button className={boton} disabled={enviando || !usuario || pin.length < 4}>{enviando ? 'Entrando…' : 'Entrar'}</button>
            <p className="text-xs text-slate-400 text-center pt-1">¿Olvidaste tu PIN? Pídele a tu administrador que lo cambie.</p>
          </form>
        )}

        {instalar && (
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault()
              if (pin !== pin2) return setError('Los dos PIN no coinciden')
              enviar('/api/auth/instalar', { codigo, nombre, usuario, pin })
            }}
          >
            <p className="text-sm text-slate-600">Primera vez: crea tu usuario de administrador. El código de instalación es el token del sincronizador de A2 (<code>A2_SYNC_TOKEN</code>).</p>
            <input className={campo} placeholder="Código de instalación" value={codigo} onChange={(e) => setCodigo(e.target.value)} type="password" required />
            <input className={campo} placeholder="Tu nombre" value={nombre} onChange={(e) => setNombre(e.target.value)} required />
            <input className={campo} placeholder="Usuario (ej. henry)" value={usuario} onChange={(e) => setUsuario(e.target.value)} autoCapitalize="none" required />
            <input className={campo + ' tracking-[0.4em]'} placeholder="PIN (4 a 8 números)" value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 8))} type="password" inputMode="numeric" required />
            <input className={campo + ' tracking-[0.4em]'} placeholder="Repite el PIN" value={pin2} onChange={(e) => setPin2(e.target.value.replace(/\D/g, '').slice(0, 8))} type="password" inputMode="numeric" required />
            {error && <p className="text-sm text-red-600">{error}</p>}
            <button className={boton} disabled={enviando}>{enviando ? 'Creando…' : 'Crear administrador'}</button>
          </form>
        )}
      </div>
    </main>
  )
}
