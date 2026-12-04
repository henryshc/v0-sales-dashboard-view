import { NextResponse } from 'next/server'
import { cerrarSesion, cookieSesion } from '@/lib/auth'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

export async function POST(request: Request) {
  try { await cerrarSesion(request) } catch {}
  return NextResponse.json({ ok: true }, { headers: { 'cache-control': 'no-store', 'set-cookie': cookieSesion('', 0) } })
}
