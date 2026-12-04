import { createHash, randomBytes, scrypt as scryptCb, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import { NextResponse } from 'next/server'
import { cookies } from 'next/headers'
import { db, esquema, SinBase } from './db'

// Inicio de sesión con usuario y PIN. Las sesiones viven en la base de datos:
// el navegador solo guarda un token al azar en una cookie que JavaScript no puede leer.

const scrypt = promisify(scryptCb) as (pwd: string, salt: Buffer, len: number) => Promise<Buffer>

export const COOKIE = 'dgx_sesion'
export const DIAS_SESION = 30
const MAX_INTENTOS = 5
const MINUTOS_BLOQUEO = 15

export type Rol = 'admin' | 'vendedor'
export type Usuario = { id: number; usuario: string; nombre: string; rol: Rol; vendedor_a2: string | null }

export function pinValido(pin: unknown): pin is string {
  return typeof pin === 'string' && /^\d{4,8}$/.test(pin)
}
export function usuarioValido(u: unknown): u is string {
  return typeof u === 'string' && /^[a-z0-9._-]{2,30}$/.test(u)
}
export function normalizarUsuario(u: unknown): string {
  return String(u ?? '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/\s+/g, '.')
}

export async function hashPin(pin: string): Promise<string> {
  const sal = randomBytes(16)
  const h = await scrypt(pin, sal, 32)
  return `scrypt$${sal.toString('hex')}$${h.toString('hex')}`
}

export async function pinCorrecto(pin: string, guardado: string): Promise<boolean> {
  const [tipo, salHex, hHex] = guardado.split('$')
  if (tipo !== 'scrypt' || !salHex || !hHex) return false
  const h = await scrypt(pin, Buffer.from(salHex, 'hex'), 32)
  const esperado = Buffer.from(hHex, 'hex')
  return esperado.length === h.length && timingSafeEqual(esperado, h)
}

const sha = (t: string) => createHash('sha256').update(t).digest('hex')

function leerCookie(request: Request): string | null {
  const c = request.headers.get('cookie') || ''
  const m = c.match(new RegExp('(?:^|;\\s*)' + COOKIE + '=([^;]+)'))
  return m ? decodeURIComponent(m[1]) : null
}

export function cookieSesion(token: string, maxAge: number): string {
  const segura = process.env.NODE_ENV === 'production' ? '; Secure' : ''
  return `${COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${segura}`
}

export async function crearSesion(usuarioId: number): Promise<string> {
  await esquema()
  const sql = db()
  const token = randomBytes(32).toString('base64url')
  await sql`INSERT INTO sesiones (token_hash, usuario_id, expira) VALUES (${sha(token)}, ${usuarioId}, now() + ${DIAS_SESION + ' days'}::interval)`
  await sql`UPDATE usuarios SET ultimo_acceso = now() WHERE id = ${usuarioId}`
  // Limpieza de sesiones vencidas
  await sql`DELETE FROM sesiones WHERE expira < now()`
  return token
}

export async function cerrarSesion(request: Request): Promise<void> {
  const token = leerCookie(request)
  if (!token) return
  await esquema()
  await db()`DELETE FROM sesiones WHERE token_hash = ${sha(token)}`
}

export async function usuarioDeSesion(request: Request): Promise<Usuario | null> {
  const token = leerCookie(request)
  if (!token) return null
  await esquema()
  const filas = await db()<Usuario[]>`
    SELECT u.id, u.usuario, u.nombre, u.rol, u.vendedor_a2
    FROM sesiones s JOIN usuarios u ON u.id = s.usuario_id
    WHERE s.token_hash = ${sha(token)} AND s.expira > now() AND u.activo`
  return filas[0] ?? null
}

const sinCache = { 'cache-control': 'no-store' }

/** Devuelve el usuario o una respuesta 401/403/503 lista para devolver. */
export async function exigirUsuario(request: Request, rol?: Rol): Promise<Usuario | NextResponse> {
  try {
    const u = await usuarioDeSesion(request)
    if (!u) return NextResponse.json({ error: 'Inicia sesión', sesion: false }, { status: 401, headers: sinCache })
    if (rol && u.rol !== rol) return NextResponse.json({ error: 'Solo el administrador puede hacer esto' }, { status: 403, headers: sinCache })
    return u
  } catch (e) {
    return errorBase(e)
  }
}

export function errorBase(e: unknown): NextResponse {
  const msg = e instanceof SinBase ? e.message : 'No se pudo conectar con la base de datos.'
  console.log('[auth] error de base:', e instanceof Error ? e.message : String(e))
  return NextResponse.json({ error: msg, base: false }, { status: 503, headers: sinCache })
}

export type ResultadoLogin = { ok: true; usuario: Usuario; token: string } | { ok: false; error: string; status: number }

export async function iniciarSesion(usuarioTxt: string, pin: string): Promise<ResultadoLogin> {
  await esquema()
  const sql = db()
  const usuario = normalizarUsuario(usuarioTxt)
  const filas = await sql<(Usuario & { pin_hash: string; activo: boolean; intentos: number; bloqueado_hasta: Date | null })[]>`
    SELECT id, usuario, nombre, rol, vendedor_a2, pin_hash, activo, intentos, bloqueado_hasta FROM usuarios WHERE usuario = ${usuario}`
  const f = filas[0]
  const generico = { ok: false as const, error: 'Usuario o PIN incorrecto', status: 401 }
  if (!f || !f.activo || !pinValido(pin)) {
    // mismo tiempo de respuesta con o sin usuario
    await hashPin('0000')
    return generico
  }
  if (f.bloqueado_hasta && new Date(f.bloqueado_hasta).getTime() > Date.now()) {
    const min = Math.ceil((new Date(f.bloqueado_hasta).getTime() - Date.now()) / 60000)
    return { ok: false, error: `Demasiados intentos. Espera ${min} min o pide a tu administrador que cambie tu PIN.`, status: 429 }
  }
  if (!(await pinCorrecto(pin, f.pin_hash))) {
    const n = f.intentos + 1
    if (n >= MAX_INTENTOS) {
      await sql`UPDATE usuarios SET intentos = 0, bloqueado_hasta = now() + ${MINUTOS_BLOQUEO + ' minutes'}::interval WHERE id = ${f.id}`
      return { ok: false, error: `Demasiados intentos. Espera ${MINUTOS_BLOQUEO} min.`, status: 429 }
    }
    await sql`UPDATE usuarios SET intentos = ${n} WHERE id = ${f.id}`
    return generico
  }
  await sql`UPDATE usuarios SET intentos = 0, bloqueado_hasta = NULL WHERE id = ${f.id}`
  const token = await crearSesion(f.id)
  return { ok: true, token, usuario: { id: f.id, usuario: f.usuario, nombre: f.nombre, rol: f.rol, vendedor_a2: f.vendedor_a2 } }
}

/** Compara el código de instalación con el token del sincronizador de A2 sin filtrar su largo. */
export function codigoInstalacionValido(codigo: unknown): boolean {
  const esperado = process.env.A2_SYNC_TOKEN || ''
  if (!esperado || typeof codigo !== 'string') return false
  const a = createHash('sha256').update(codigo.trim()).digest()
  const b = createHash('sha256').update(esperado).digest()
  return timingSafeEqual(a, b)
}

/** Para acciones de servidor (sin Request): el usuario de la cookie actual o null. */
export async function usuarioActual(): Promise<Usuario | null> {
  const token = (await cookies()).get(COOKIE)?.value
  if (!token) return null
  return usuarioDeSesion(new Request('http://local/', { headers: { cookie: `${COOKIE}=${encodeURIComponent(token)}` } }))
}
