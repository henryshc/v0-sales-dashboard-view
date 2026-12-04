import { NextResponse, type NextRequest } from 'next/server'

// Toda la app pide iniciar sesión. Aquí solo se revisa que exista la cookie;
// cada API valida la sesión contra la base de datos antes de entregar datos.

const PUBLICAS = [
  /^\/login(\/|$)/,
  /^\/api\/auth\//,
  /^\/api\/a2-sync(\/|$)/, // programa del servidor de A2 (usa su token)
  /^\/api\/leads-sync(\/|$)/, // programa del servidor de A2 (usa su token)
  /^\/api\/version(\/|$)/,
]

export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl
  if (PUBLICAS.some((r) => r.test(pathname))) return NextResponse.next()
  if (request.cookies.get('dgx_sesion')?.value) return NextResponse.next()
  if (pathname.startsWith('/api/')) {
    return NextResponse.json({ error: 'Inicia sesión', sesion: false }, { status: 401, headers: { 'cache-control': 'no-store' } })
  }
  const url = request.nextUrl.clone()
  url.pathname = '/login'
  url.search = pathname === '/' ? '' : `?volver=${encodeURIComponent(pathname + search)}`
  return NextResponse.redirect(url)
}

export const config = {
  // Todo menos los archivos internos de Next y las imágenes públicas.
  matcher: ['/((?!_next/static|_next/image|favicon.ico|logo.webp|icon.svg|placeholder).*)'],
}
