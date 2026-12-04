import { NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { errorBase, exigirUsuario, hashPin, normalizarUsuario, pinValido, usuarioValido, type Rol } from '@/lib/auth'

// Administración de usuarios (solo administrador).
export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
const h = { 'cache-control': 'no-store' }
const ROLES: Rol[] = ['admin', 'vendedor']

export async function GET(request: Request) {
  const u = await exigirUsuario(request, 'admin')
  if (u instanceof NextResponse) return u
  try {
    const filas = await db()`SELECT id, usuario, nombre, rol, activo, vendedor_a2, creado, ultimo_acceso,
      (bloqueado_hasta IS NOT NULL AND bloqueado_hasta > now()) AS bloqueado FROM usuarios ORDER BY activo DESC, nombre`
    return NextResponse.json({ usuarios: filas, yo: u.id }, { headers: h })
  } catch (e) { return errorBase(e) }
}

export async function POST(request: Request) {
  const u = await exigirUsuario(request, 'admin')
  if (u instanceof NextResponse) return u
  let b: any
  try { b = await request.json() } catch { return NextResponse.json({ error: 'Datos no válidos' }, { status: 400, headers: h }) }
  const usuario = normalizarUsuario(b?.usuario)
  const nombre = String(b?.nombre ?? '').trim().slice(0, 60)
  const rol: Rol = ROLES.includes(b?.rol) ? b.rol : 'vendedor'
  const vend = String(b?.vendedor_a2 ?? '').trim().slice(0, 10) || null
  if (!usuarioValido(usuario)) return NextResponse.json({ error: 'Usuario: 2 a 30 letras o números, sin espacios' }, { status: 400, headers: h })
  if (!nombre) return NextResponse.json({ error: 'Escribe el nombre' }, { status: 400, headers: h })
  if (!pinValido(b?.pin)) return NextResponse.json({ error: 'El PIN debe tener de 4 a 8 números' }, { status: 400, headers: h })
  try {
    const filas = await db()`INSERT INTO usuarios (usuario, nombre, rol, pin_hash, vendedor_a2)
      VALUES (${usuario}, ${nombre}, ${rol}, ${await hashPin(b.pin)}, ${vend}) ON CONFLICT (usuario) DO NOTHING RETURNING id`
    if (!filas[0]) return NextResponse.json({ error: `Ya existe el usuario «${usuario}»` }, { status: 409, headers: h })
    return NextResponse.json({ ok: true, id: filas[0].id }, { headers: h })
  } catch (e) { return errorBase(e) }
}

export async function PATCH(request: Request) {
  const u = await exigirUsuario(request, 'admin')
  if (u instanceof NextResponse) return u
  let b: any
  try { b = await request.json() } catch { return NextResponse.json({ error: 'Datos no válidos' }, { status: 400, headers: h }) }
  const id = Number(b?.id)
  if (!Number.isInteger(id)) return NextResponse.json({ error: 'Falta el usuario' }, { status: 400, headers: h })
  if (id === u.id && (b?.activo === false || (b?.rol && b.rol !== 'admin'))) {
    return NextResponse.json({ error: 'No puedes desactivarte ni quitarte el rol de administrador' }, { status: 400, headers: h })
  }
  try {
    const sql = db()
    const [actual] = await sql`SELECT id FROM usuarios WHERE id = ${id}`
    if (!actual) return NextResponse.json({ error: 'No existe ese usuario' }, { status: 404, headers: h })
    if (b?.nombre !== undefined) {
      const nombre = String(b.nombre).trim().slice(0, 60)
      if (!nombre) return NextResponse.json({ error: 'Escribe el nombre' }, { status: 400, headers: h })
      await sql`UPDATE usuarios SET nombre = ${nombre} WHERE id = ${id}`
    }
    if (b?.rol !== undefined) {
      if (!ROLES.includes(b.rol)) return NextResponse.json({ error: 'Rol no válido' }, { status: 400, headers: h })
      await sql`UPDATE usuarios SET rol = ${b.rol} WHERE id = ${id}`
    }
    if (b?.vendedor_a2 !== undefined) await sql`UPDATE usuarios SET vendedor_a2 = ${String(b.vendedor_a2 || '').trim().slice(0, 10) || null} WHERE id = ${id}`
    if (b?.pin !== undefined) {
      if (!pinValido(b.pin)) return NextResponse.json({ error: 'El PIN debe tener de 4 a 8 números' }, { status: 400, headers: h })
      await sql`UPDATE usuarios SET pin_hash = ${await hashPin(b.pin)}, intentos = 0, bloqueado_hasta = NULL WHERE id = ${id}`
      await sql`DELETE FROM sesiones WHERE usuario_id = ${id}` // con PIN nuevo vuelve a iniciar sesión
    }
    if (b?.activo !== undefined) {
      await sql`UPDATE usuarios SET activo = ${!!b.activo} WHERE id = ${id}`
      if (!b.activo) await sql`DELETE FROM sesiones WHERE usuario_id = ${id}` // sale de inmediato
    }
    return NextResponse.json({ ok: true }, { headers: h })
  } catch (e) { return errorBase(e) }
}
