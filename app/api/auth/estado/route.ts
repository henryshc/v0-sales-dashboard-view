import { NextResponse } from 'next/server'
import { db, esquema, SinBase } from '@/lib/db'
import { usuarioDeSesion } from '@/lib/auth'

// ¿Está conectada la base? ¿Ya hay usuarios? ¿Quién soy?
export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

export async function GET(request: Request) {
  const h = { 'cache-control': 'no-store' }
  try {
    await esquema()
    const [{ n }] = await db()<{ n: number }[]>`SELECT count(*)::int AS n FROM usuarios`
    const usuario = await usuarioDeSesion(request)
    return NextResponse.json({ base: true, hayUsuarios: n > 0, usuario }, { headers: h })
  } catch (e) {
    return NextResponse.json({ base: false, error: e instanceof SinBase ? e.message : 'No se pudo conectar con la base de datos.' }, { headers: h })
  }
}
