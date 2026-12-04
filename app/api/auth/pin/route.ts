import { NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { errorBase, exigirUsuario, hashPin, pinCorrecto, pinValido } from '@/lib/auth'

// Cambiar mi propio PIN.
export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

export async function POST(request: Request) {
  const h = { 'cache-control': 'no-store' }
  const u = await exigirUsuario(request)
  if (u instanceof NextResponse) return u
  let b: any
  try { b = await request.json() } catch { return NextResponse.json({ error: 'Datos no válidos' }, { status: 400, headers: h }) }
  if (!pinValido(b?.nuevo)) return NextResponse.json({ error: 'El PIN nuevo debe tener de 4 a 8 números' }, { status: 400, headers: h })
  try {
    const sql = db()
    const [f] = await sql<{ pin_hash: string }[]>`SELECT pin_hash FROM usuarios WHERE id = ${u.id}`
    if (!f || !(await pinCorrecto(String(b?.actual ?? ''), f.pin_hash))) return NextResponse.json({ error: 'El PIN actual no es correcto' }, { status: 400, headers: h })
    await sql`UPDATE usuarios SET pin_hash = ${await hashPin(b.nuevo)} WHERE id = ${u.id}`
    return NextResponse.json({ ok: true }, { headers: h })
  } catch (e) {
    return errorBase(e)
  }
}
