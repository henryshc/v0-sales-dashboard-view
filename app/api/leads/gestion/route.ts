import { NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { errorBase, exigirUsuario } from '@/lib/auth'

// Gestión de cada cliente (contactado, interesado, vendió…), compartida por todo el equipo.
// Cada cambio guarda quién lo hizo y queda en el historial.
export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
const h = { 'cache-control': 'no-store' }
const ESTADOS = ['', 'con', 'int', 'ven', 'no', 'mal']

type Fila = { cli: string; estado: string; nota: string; actualizado: Date; nombre: string | null }
// Fecha en hora de Honduras (una gestión a las 11 pm no debe quedar con fecha del día siguiente)
const diaHN = (d: Date) => new Date(d).toLocaleDateString('en-CA', { timeZone: 'America/Tegucigalpa' })
const entrada = (f: Fila) => ({ e: f.estado, n: f.nota, d: diaHN(f.actualizado), en: f.actualizado, por: f.nombre || '' })

export async function GET(request: Request) {
  const u = await exigirUsuario(request)
  if (u instanceof NextResponse) return u
  try {
    const desde = new URL(request.url).searchParams.get('desde')
    const filas = await db()<Fila[]>`SELECT g.cli, g.estado, g.nota, g.actualizado, u.nombre
      FROM leads_gestion g LEFT JOIN usuarios u ON u.id = g.usuario_id
      ${desde && !isNaN(Date.parse(desde)) ? db()`WHERE g.actualizado > ${new Date(desde)}` : db()``}`
    const gestion: Record<string, ReturnType<typeof entrada>> = {}
    for (const f of filas) gestion[f.cli] = entrada(f)
    return NextResponse.json({ gestion, yo: { nombre: u.nombre, rol: u.rol }, ahora: new Date().toISOString() }, { headers: h })
  } catch (e) { return errorBase(e) }
}

export async function POST(request: Request) {
  const u = await exigirUsuario(request)
  if (u instanceof NextResponse) return u
  let b: any
  try { b = await request.json() } catch { return NextResponse.json({ error: 'Datos no válidos' }, { status: 400, headers: h }) }
  const cli = String(b?.cli ?? '').trim().slice(0, 30)
  const estado = String(b?.e ?? '')
  const nota = String(b?.n ?? '').slice(0, 500)
  if (!cli) return NextResponse.json({ error: 'Falta el cliente' }, { status: 400, headers: h })
  if (!ESTADOS.includes(estado)) return NextResponse.json({ error: 'Estado no válido' }, { status: 400, headers: h })
  try {
    const sql = db()
    const [f] = await sql<Fila[]>`INSERT INTO leads_gestion (cli, estado, nota, usuario_id, actualizado)
      VALUES (${cli}, ${estado}, ${nota}, ${u.id}, now())
      ON CONFLICT (cli) DO UPDATE SET estado = EXCLUDED.estado, nota = EXCLUDED.nota, usuario_id = EXCLUDED.usuario_id, actualizado = now()
      RETURNING cli, estado, nota, actualizado, ${u.nombre}::text AS nombre`
    await sql`INSERT INTO leads_gestion_historial (cli, estado, nota, usuario_id) VALUES (${cli}, ${estado}, ${nota}, ${u.id})`
    return NextResponse.json({ ok: true, cli, g: entrada(f) }, { headers: h })
  } catch (e) { return errorBase(e) }
}
