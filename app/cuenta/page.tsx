'use client'

import Link from 'next/link'
import { useCallback, useEffect, useState } from 'react'
import { ArrowLeft, LogOut, UserPlus } from 'lucide-react'

type Yo = { id: number; usuario: string; nombre: string; rol: 'admin' | 'vendedor'; vendedor_a2: string | null }
type Fila = Yo & { activo: boolean; creado: string; ultimo_acceso: string | null; bloqueado: boolean }

const campo = 'w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-slate-400'
const boton = 'rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50'
const botonSec = 'rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50'

async function pedir(url: string, method = 'GET', body?: object) {
  const r = await fetch(url, { method, cache: 'no-store', headers: body ? { 'content-type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined })
  const j = await r.json().catch(() => ({}))
  if (!r.ok || j.error) throw new Error(j.error || 'No se pudo completar')
  return j
}

function fecha(s: string | null) {
  if (!s) return 'nunca'
  const d = new Date(s)
  return d.toLocaleDateString('es-HN', { day: '2-digit', month: 'short' }) + ' ' + d.toLocaleTimeString('es-HN', { hour: '2-digit', minute: '2-digit' })
}

export default function CuentaPage() {
  const [yo, setYo] = useState<Yo | null>(null)
  const [msg, setMsg] = useState('')
  const [actual, setActual] = useState('')
  const [nuevo, setNuevo] = useState('')
  const [lista, setLista] = useState<Fila[]>([])
  const [n, setN] = useState({ nombre: '', usuario: '', pin: '', rol: 'vendedor', vendedor_a2: '' })
  const [aviso, setAviso] = useState('')
  const [ocupado, setOcupado] = useState(false)

  const cargar = useCallback(async () => {
    const e = await pedir('/api/auth/estado')
    if (!e.usuario) return (window.location.href = '/login?volver=/cuenta')
    setYo(e.usuario)
    if (e.usuario.rol === 'admin') setLista((await pedir('/api/usuarios')).usuarios)
  }, [])
  useEffect(() => { cargar().catch((e) => setAviso(e.message)) }, [cargar])

  async function hacer(f: () => Promise<unknown>, ok: string) {
    setAviso('')
    setOcupado(true)
    try { await f(); setAviso(ok); await cargar() } catch (e) { setAviso(e instanceof Error ? e.message : String(e)) }
    setOcupado(false)
  }

  async function salir() {
    await fetch('/api/auth/salir', { method: 'POST' })
    window.location.href = '/login'
  }

  if (!yo) return <main className="p-6 text-slate-500">Cargando…</main>

  return (
    <main className="min-h-screen bg-slate-50 pb-16">
      <div className="mx-auto max-w-3xl p-4 space-y-4">
        <header className="flex items-center gap-3">
          <Link href="/" className="p-2 rounded-lg hover:bg-slate-100"><ArrowLeft className="w-5 h-5" /></Link>
          <h1 className="text-xl font-bold text-slate-900 flex-1">Mi cuenta</h1>
          <button onClick={salir} className={botonSec + ' flex items-center gap-1.5'}><LogOut className="w-3.5 h-3.5" /> Salir</button>
        </header>

        {aviso && <p className="rounded-xl bg-slate-900 text-white text-sm px-4 py-2.5">{aviso}</p>}

        <section className="rounded-2xl bg-white border border-slate-100 p-5">
          <p className="text-lg font-semibold text-slate-900">{yo.nombre}</p>
          <p className="text-sm text-slate-500">Usuario <b>{yo.usuario}</b> · {yo.rol === 'admin' ? 'Administrador' : 'Vendedor'}{yo.vendedor_a2 ? ` · código A2 ${yo.vendedor_a2}` : ''}</p>
          <form className="mt-4 grid gap-2 sm:grid-cols-3" onSubmit={(e) => { e.preventDefault(); hacer(() => pedir('/api/auth/pin', 'POST', { actual, nuevo }), 'PIN cambiado').then(() => { setActual(''); setNuevo('') }) }}>
            <input className={campo} type="password" inputMode="numeric" placeholder="PIN actual" value={actual} onChange={(e) => setActual(e.target.value.replace(/\D/g, '').slice(0, 8))} />
            <input className={campo} type="password" inputMode="numeric" placeholder="PIN nuevo (4 a 8 números)" value={nuevo} onChange={(e) => setNuevo(e.target.value.replace(/\D/g, '').slice(0, 8))} />
            <button className={boton} disabled={ocupado || actual.length < 4 || nuevo.length < 4}>Cambiar mi PIN</button>
          </form>
        </section>

        {yo.rol === 'admin' && (
          <section className="rounded-2xl bg-white border border-slate-100 p-5 space-y-4">
            <h2 className="font-semibold text-slate-900">Usuarios</h2>
            <form className="grid gap-2 sm:grid-cols-6" onSubmit={(e) => { e.preventDefault(); hacer(() => pedir('/api/usuarios', 'POST', n), `Usuario «${n.usuario}» creado`).then(() => setN({ nombre: '', usuario: '', pin: '', rol: 'vendedor', vendedor_a2: '' })) }}>
              <input className={campo + ' sm:col-span-2'} placeholder="Nombre (ej. Nicole Posas)" value={n.nombre} onChange={(e) => setN({ ...n, nombre: e.target.value })} />
              <input className={campo} placeholder="Usuario" autoCapitalize="none" value={n.usuario} onChange={(e) => setN({ ...n, usuario: e.target.value })} />
              <input className={campo} placeholder="PIN" inputMode="numeric" value={n.pin} onChange={(e) => setN({ ...n, pin: e.target.value.replace(/\D/g, '').slice(0, 8) })} />
              <select className={campo} value={n.rol} onChange={(e) => setN({ ...n, rol: e.target.value })}>
                <option value="vendedor">Vendedor</option>
                <option value="admin">Administrador</option>
              </select>
              <input className={campo} placeholder="Código A2 (opcional)" value={n.vendedor_a2} onChange={(e) => setN({ ...n, vendedor_a2: e.target.value })} />
              <button className={boton + ' sm:col-span-6 flex items-center justify-center gap-2'} disabled={ocupado || !n.nombre || !n.usuario || n.pin.length < 4}><UserPlus className="w-4 h-4" /> Agregar usuario</button>
            </form>
            <p className="text-xs text-slate-500">Dale a cada vendedor su usuario y PIN en persona. El PIN se guarda cifrado: nadie lo puede ver, solo cambiar.</p>
            <div className="divide-y divide-slate-100">
              {lista.map((f) => (
                <div key={f.id} className={'py-3 flex flex-wrap items-center gap-2 ' + (f.activo ? '' : 'opacity-50')}>
                  <div className="flex-1 min-w-[180px]">
                    <p className="font-medium text-slate-900 text-sm">{f.nombre} {f.id === yo.id && <span className="text-xs text-slate-400">(tú)</span>}</p>
                    <p className="text-xs text-slate-500">{f.usuario} · {f.rol === 'admin' ? 'Administrador' : 'Vendedor'}{f.vendedor_a2 ? ` · A2 ${f.vendedor_a2}` : ''} · último acceso {fecha(f.ultimo_acceso)}{f.bloqueado ? ' · bloqueado por intentos' : ''}{!f.activo ? ' · desactivado' : ''}</p>
                  </div>
                  <button className={botonSec} disabled={ocupado} onClick={() => { const p = window.prompt(`PIN nuevo para ${f.nombre} (4 a 8 números)`); if (p) hacer(() => pedir('/api/usuarios', 'PATCH', { id: f.id, pin: p.trim() }), `PIN de ${f.nombre} cambiado`) }}>Cambiar PIN</button>
                  {f.id !== yo.id && (
                    <button className={botonSec} disabled={ocupado} onClick={() => hacer(() => pedir('/api/usuarios', 'PATCH', { id: f.id, activo: !f.activo }), f.activo ? `${f.nombre} ya no puede entrar` : `${f.nombre} puede entrar de nuevo`)}>{f.activo ? 'Desactivar' : 'Activar'}</button>
                  )}
                </div>
              ))}
            </div>
          </section>
        )}
      </div>
    </main>
  )
}
