import { NextResponse } from 'next/server'
import { exigirUsuario } from '@/lib/auth'
import { PAGINA_LEADS } from './pagina'

// Módulo de leads: clientes de A2, segmentos, ficha, WhatsApp, LTV, reportes y gestión del equipo.
export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

export async function GET(request: Request) {
  const u = await exigirUsuario(request)
  if (u instanceof NextResponse) {
    if (u.status === 401) return NextResponse.redirect(new URL('/login?volver=/leads', request.url))
    return u
  }
  return new NextResponse(PAGINA_LEADS, {
    headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-frame-options': 'DENY' },
  })
}
