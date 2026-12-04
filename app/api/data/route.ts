import { NextResponse } from 'next/server'
import { exigirUsuario } from '@/lib/auth'
import { GOOGLE_SCRIPT_URL, leerNube, protegerCamposA2 } from '@/lib/a2-sync'
import { conservarLeads } from '@/lib/metas'
import { LIMITE_CELDA, LIMITE_SEGURO, textoParaNube } from '@/lib/compactar'

// Proxy server-side hacia Google Apps Script para evitar bloqueos de CORS
// que ocurren al hacer fetch directo desde el navegador en produccion.

export const dynamic = 'force-dynamic'
export const revalidate = 0

// GET: leer datos desde la nube
export async function GET(request: Request) {
  const u = await exigirUsuario(request)
  if (u instanceof NextResponse) return u
  try {
    const res = await fetch(GOOGLE_SCRIPT_URL, {
      redirect: 'follow',
      cache: 'no-store',
    })
    const text = await res.text()
    // Apps Script devuelve JSON; lo reenviamos tal cual
    return new NextResponse(text, {
      status: 200,
      headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
    })
  } catch (err) {
    console.log('[v0] Proxy GET error:', err instanceof Error ? err.message : String(err))
    return NextResponse.json({ history: {}, version: null, globalTargets: null }, { status: 200 })
  }
}

// POST: guardar datos en la nube
// La nube guarda todo el historial en UNA celda de Google Sheets (maximo 50.000
// caracteres). Si no cabe, Google no guarda y antes nadie se enteraba. Ahora:
//  1. se protegen los numeros de A2 y las metas Home/Pospago (ver lib/a2-sync y lib/metas),
//  2. se quitan los valores por defecto (lib/compactar),
//  3. si aun no cabe, no se envia y se responde el error,
//  4. despues de guardar se vuelve a leer la nube para confirmar que quedo guardado.
export async function POST(request: Request) {
  const u = await exigirUsuario(request)
  if (u instanceof NextResponse) return u
  // Las vistas de prueba (preview) leen los datos reales pero no los guardan:
  // asi un enlace de prueba viejo abierto en algun equipo no puede pisar la nube.
  if (process.env.VERCEL_ENV === 'preview') {
    return NextResponse.json({ success: false, soloLectura: true, error: 'Vista de prueba: los cambios no se guardan' }, { status: 403 })
  }
  const responder = (datos: Record<string, unknown>, status = 200) =>
    NextResponse.json(datos, { status, headers: { 'cache-control': 'no-store' } })
  try {
    let enviado: any
    try {
      enviado = JSON.parse(await request.text())
    } catch {
      return responder({ success: false, error: 'Datos no validos' }, 400)
    }
    if (!enviado || typeof enviado !== 'object' || !enviado.history || typeof enviado.history !== 'object') {
      return responder({ success: false, error: 'Falta el historial' }, 400)
    }
    try {
      const nube = await leerNube()
      enviado.history = protegerCamposA2(enviado.history, nube.history)
      enviado.history = conservarLeads(enviado.history, nube.history).history
    } catch (err) {
      console.log('[v0] Proteccion A2 omitida:', err instanceof Error ? err.message : String(err))
    }
    const body = textoParaNube(enviado)
    if (body.length > LIMITE_SEGURO) {
      console.log('[v0] Guardado rechazado: no cabe en la celda', body.length)
      return responder({ success: false, lleno: true, size: body.length, limite: LIMITE_CELDA, error: `La base de datos llego al limite de Google Sheets (${body.length} de ${LIMITE_CELDA} caracteres)` })
    }
    const res = await fetch(GOOGLE_SCRIPT_URL, {
      method: 'POST',
      redirect: 'follow',
      headers: { 'content-type': 'text/plain;charset=utf-8' },
      body,
    })
    const respuesta = (await res.text()).slice(0, 300)
    // Confirmar: la nube debe tener exactamente lo enviado (o algo mas nuevo de A2).
    let verificado = false
    try {
      const despues = await leerNube()
      const escrito = JSON.parse(body).history
      verificado = JSON.stringify(despues.history) === JSON.stringify(escrito)
        || Object.keys(escrito).some(k => new Date(despues.history?.[k]?.a2?.syncedAt || 0).getTime() > new Date(escrito[k]?.a2?.syncedAt || 0).getTime())
    } catch (err) {
      console.log('[v0] No se pudo confirmar el guardado:', err instanceof Error ? err.message : String(err))
    }
    if (!verificado) {
      console.log('[v0] La nube no guardo el cambio. Respuesta:', respuesta)
      return responder({ success: false, size: body.length, error: 'La nube no guardo el cambio', respuesta })
    }
    return responder({ success: true, size: body.length, limite: LIMITE_CELDA })
  } catch (err) {
    console.log('[v0] Proxy POST error:', err instanceof Error ? err.message : String(err))
    return responder({ success: false, error: err instanceof Error ? err.message : 'Error al guardar' })
  }
}
