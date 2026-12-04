import { NextResponse } from 'next/server'
import { db, esquema } from '@/lib/db'
import { codigoInstalacionValido, cookieSesion, crearSesion, DIAS_SESION, errorBase, hashPin, normalizarUsuario, pinValido, usuarioValido } from '@/lib/auth'

// Primera vez: crea el administrador. Solo funciona mientras no haya ningún usuario
// y pide como código de instalación el token del sincronizador de A2 (A2_SYNC_TOKEN).
export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

export async function POST(request: Request) {
  const h = { 'cache-control': 'no-store' }
  let b: any
  try { b = await request.json() } catch { return NextResponse.json({ error: 'Datos no válidos' }, { status: 400, headers: h }) }
  const usuario = normalizarUsuario(b?.usuario)
  const nombre = String(b?.nombre ?? '').trim().slice(0, 60)
  if (!codigoInstalacionValido(b?.codigo)) return NextResponse.json({ error: 'Código de instalación incorrecto' }, { status: 401, headers: h })
  if (!usuarioValido(usuario)) return NextResponse.json({ error: 'Usuario: 2 a 30 letras o números, sin espacios' }, { status: 400, headers: h })
  if (!nombre) return NextResponse.json({ error: 'Escribe tu nombre' }, { status: 400, headers: h })
  if (!pinValido(b?.pin)) return NextResponse.json({ error: 'El PIN debe tener de 4 a 8 números' }, { status: 400, headers: h })
  try {
    await esquema()
    const sql = db()
    const pin = await hashPin(b.pin)
    // Inserta solo si la tabla sigue vacía (evita dos instalaciones a la vez).
    const filas = await sql<{ id: number }[]>`
      INSERT INTO usuarios (usuario, nombre, rol, pin_hash)
      SELECT ${usuario}, ${nombre}, 'admin', ${pin}
      WHERE NOT EXISTS (SELECT 1 FROM usuarios) RETURNING id`
    if (!filas[0]) return NextResponse.json({ error: 'La app ya tiene administrador. Inicia sesión.' }, { status: 409, headers: h })
    const token = await crearSesion(filas[0].id)
    return NextResponse.json({ ok: true }, { headers: { ...h, 'set-cookie': cookieSesion(token, DIAS_SESION * 86400) } })
  } catch (e) {
    return errorBase(e)
  }
}
