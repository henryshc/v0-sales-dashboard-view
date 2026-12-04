import { NextResponse } from 'next/server'
import { cookieSesion, DIAS_SESION, errorBase, iniciarSesion } from '@/lib/auth'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

export async function POST(request: Request) {
  const h = { 'cache-control': 'no-store' }
  let b: any
  try { b = await request.json() } catch { return NextResponse.json({ error: 'Datos no válidos' }, { status: 400, headers: h }) }
  try {
    const r = await iniciarSesion(String(b?.usuario ?? ''), String(b?.pin ?? ''))
    if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status, headers: h })
    return NextResponse.json({ ok: true, usuario: r.usuario }, { headers: { ...h, 'set-cookie': cookieSesion(r.token, DIAS_SESION * 86400) } })
  } catch (e) {
    return errorBase(e)
  }
}
