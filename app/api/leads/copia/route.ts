import { NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { errorBase, exigirUsuario } from '@/lib/auth'

// Última copia de A2 para el módulo de leads. Con ?tengo=<id> responde {igual:true} si no hay una nueva.
export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

export async function GET(request: Request) {
  const h = { 'cache-control': 'no-store' }
  const u = await exigirUsuario(request)
  if (u instanceof NextResponse) return u
  try {
    const sql = db()
    const tengo = Number(new URL(request.url).searchParams.get('tengo') || 0)
    const [ult] = await sql<{ id: number }[]>`SELECT id FROM leads_copia ORDER BY id DESC LIMIT 1`
    if (!ult) return NextResponse.json({ vacia: true }, { headers: h })
    if (tengo && tengo === ult.id) return NextResponse.json({ igual: true, id: ult.id }, { headers: h })
    const [c] = await sql`SELECT id, recibida, datos_at, enc, datos FROM leads_copia WHERE id = ${ult.id}`
    return NextResponse.json({ id: c.id, at: c.datos_at || c.recibida, recibida: c.recibida, enc: c.enc, datos: c.datos }, { headers: h })
  } catch (e) { return errorBase(e) }
}
