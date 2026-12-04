import { NextResponse } from 'next/server'
import { db, esquema } from '@/lib/db'
import { tokenValido } from '@/lib/a2-sync'
import { errorBase } from '@/lib/auth'

// El programa del servidor de A2 envía aquí la copia de clientes, resumen de ventas
// e indicadores para el módulo de leads (mismo token que /api/a2-sync).
//  GET  -> cuándo llegó la última copia
//  POST -> { at, enc: 'gz' | 'json', datos, clientes, hechos }
export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
const h = { 'cache-control': 'no-store' }

function autorizar(request: Request) {
  const ok = tokenValido(request)
  if (ok === 'sin_configurar') return NextResponse.json({ error: 'Falta configurar A2_SYNC_TOKEN en Vercel' }, { status: 503, headers: h })
  if (!ok) return NextResponse.json({ error: 'No autorizado' }, { status: 401, headers: h })
  return null
}

export async function GET(request: Request) {
  const r = autorizar(request)
  if (r) return r
  try {
    await esquema()
    const [u] = await db()`SELECT id, recibida, datos_at, clientes, hechos, length(datos) AS largo FROM leads_copia ORDER BY id DESC LIMIT 1`
    return NextResponse.json({ ultima: u ?? null }, { headers: h })
  } catch (e) { return errorBase(e) }
}

export async function POST(request: Request) {
  if (process.env.VERCEL_ENV === 'preview') return NextResponse.json({ error: 'Vista de prueba: no recibe datos de A2' }, { status: 403, headers: h })
  const r = autorizar(request)
  if (r) return r
  let b: any
  try { b = await request.json() } catch { return NextResponse.json({ error: 'Cuerpo no válido' }, { status: 400, headers: h }) }
  const enc = b?.enc === 'gz' ? 'gz' : b?.enc === 'json' ? 'json' : null
  if (!enc || typeof b?.datos !== 'string' || b.datos.length < 20) return NextResponse.json({ error: 'Faltan los datos' }, { status: 400, headers: h })
  const at = b?.at && !isNaN(Date.parse(b.at)) ? new Date(b.at) : new Date()
  try {
    await esquema()
    const sql = db()
    const [f] = await sql<{ id: number }[]>`INSERT INTO leads_copia (datos_at, enc, datos, clientes, hechos)
      VALUES (${at}, ${enc}, ${b.datos}, ${Number(b.clientes) || null}, ${Number(b.hechos) || null}) RETURNING id`
    await sql`DELETE FROM leads_copia WHERE id NOT IN (SELECT id FROM leads_copia ORDER BY id DESC LIMIT 3)`
    return NextResponse.json({ ok: true, id: f.id, largo: b.datos.length }, { headers: h })
  } catch (e) { return errorBase(e) }
}
