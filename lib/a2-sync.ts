// ============================================================================
// Sincronización con A2 (sistema de facturación)
// ----------------------------------------------------------------------------
// Un programa en el servidor de A2 calcula lo logrado por cada vendedor y lo
// envía a /api/a2-sync. Aquí se mezcla con los datos de la nube (Apps Script).
//
// Campos que vienen de A2 (lo LOGRADO, nunca las metas):
//   metrics.sales / credits / accessories / chips / epin .achieved,
//   celulares, celularesCredito (elegibles a credito), creditBreakdown { ola, krediya, oi }
//   y utility (utilidad %, con
//   utilitySource = 'a2' para que la tarjeta la muestre como dato de A2).
// El estado de la sincronización vive en cada mes, en `a2`.
// ============================================================================

/* eslint-disable @typescript-eslint/no-explicit-any */

export const GOOGLE_SCRIPT_URL =
  process.env.GOOGLE_SCRIPT_URL ||
  'https://script.google.com/macros/s/AKfycbxufMWqOv5-cv_DUe4HThGywEMg1CwoJk7a0TH9zZwt44ViJaC3xOHYyd09BFNUQU7B/exec'

export type A2Estado = {
  syncedAt?: string | null     // cuándo se aplicaron los últimos números de A2
  dataAt?: string | null       // hora de la copia de A2 que se usó
  requestedAt?: string | null  // cuándo se presionó "Actualizar"
  error?: string | null
  errorAt?: string | null
  motivo?: string | null
  vendedores?: string[]        // vendedores cuyos números maneja A2
  noEncontrados?: string[]     // nombres que mandó A2 y que no coinciden con ningún vendedor del mes
  equivalencias?: Record<string, string> // vendedor de la app -> nombre en A2, cuando no son idénticos
}

export type FilaA2 = {
  vendedor: string
  sales: number
  celulares: number
  celularesCredito?: number // celulares elegibles a credito (para la tasa de conversion)
  credits: number
  creditBreakdown: Record<string, number>
  accessories: number
  chips: number
  epin: number
  utility?: number // utilidad % sin E-PIN (venta - costo) / venta, con un decimal
}

export type EnvioA2 = {
  source?: string
  motivo?: string
  requestedAt?: string | null
  generatedAt?: string
  dataAt?: string | null
  months?: Record<string, FilaA2[]>
  error?: string
}

const METRICAS_A2 = ['sales', 'credits', 'accessories', 'chips', 'epin'] as const

export const nombreClave = (s: unknown): string =>
  String(s ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .replace(/\s+/g, ' ')
    .trim()

// ----------------------------------------------------------------------------
// Cruce de nombres A2 <-> app
// ----------------------------------------------------------------------------

/**
 * Nombres con que A2 puede traer a un vendedor de la app, cuando no se parecen.
 * Clave: nombre en la app. Valores: como aparece en A2. Las variantes de
 * escritura (JOCELYN / JOSSELYN / YOSELIN, con o sin apellido) ya se reconocen solas.
 */
export const ALIAS_A2: Record<string, string[]> = {
  JOSSELYN: ['JOCELYN', 'JOSELYN', 'JOSSELIN', 'JOSELIN', 'YOSSELIN', 'YOSELIN', 'YOCELIN'],
}

const palabras = (s: unknown): string[] => nombreClave(s).replace(/[^A-Z ]/g, ' ').split(' ').filter(Boolean)

/** Escritura simplificada de una palabra: JOSSELYN, JOCELYN y YOSELIN quedan igual. */
const sonido = (w: string): string =>
  w
    .replace(/CH/g, 'X')
    .replace(/H/g, '')
    .replace(/QU/g, 'K')
    .replace(/C(?=[EI])/g, 'S')
    .replace(/C/g, 'K')
    .replace(/Z/g, 'S')
    .replace(/V/g, 'B')
    .replace(/LL/g, 'I')
    .replace(/Y/g, 'I')
    .replace(/^J(?=[AEIOU])/, 'I')
    .replace(/(.)\1+/g, '$1')

/** Una lista de palabras es el inicio de la otra ("JOSSELYN" y "JOSSELYN MEJIA"). */
const esInicio = (a: string[], b: string[]): boolean => {
  if (!a.length || !b.length) return false
  const [corta, larga] = a.length <= b.length ? [a, b] : [b, a]
  return corta.every((w, i) => w === larga[i])
}

type Criterio = (nombreA2: string, vendedorApp: string) => boolean

const CRITERIOS: Criterio[] = [
  // 1. Alias escritos a mano
  (a2, app) => (ALIAS_A2[nombreClave(app)] || []).some(x => nombreClave(x) === nombreClave(a2)),
  // 2. Mismo nombre con o sin apellido
  (a2, app) => esInicio(palabras(a2), palabras(app)),
  // 3. Mismo nombre escrito distinto
  (a2, app) => esInicio(palabras(a2).map(sonido), palabras(app).map(sonido)),
]

/**
 * Empareja cada fila de A2 con un vendedor del mes. Primero los nombres idénticos;
 * después los parecidos, y solo si hay un único candidato libre (nunca se adivina
 * entre dos vendedores).
 */
export function emparejar<T extends { name?: unknown }>(filas: FilaA2[], sellers: T[]): { pares: Array<{ fila: FilaA2; seller: T }>; noEncontrados: string[] } {
  const libres = new Set(sellers)
  const pares: Array<{ fila: FilaA2; seller: T }> = []
  let pendientesFilas: FilaA2[] = []
  for (const f of filas) {
    const s = sellers.find(x => libres.has(x) && nombreClave(x?.name) === nombreClave(f.vendedor))
    if (s) { pares.push({ fila: f, seller: s }); libres.delete(s) } else pendientesFilas.push(f)
  }
  for (const criterio of CRITERIOS) {
    const quedan: FilaA2[] = []
    for (const f of pendientesFilas) {
      const candidatos = [...libres].filter(x => criterio(f.vendedor, String(x?.name ?? '')))
      if (candidatos.length === 1) { pares.push({ fila: f, seller: candidatos[0] }); libres.delete(candidatos[0]) } else quedan.push(f)
    }
    pendientesFilas = quedan
  }
  return { pares, noEncontrados: pendientesFilas.map(f => String(f.vendedor ?? '')) }
}

const tiempo = (iso: unknown): number => {
  const t = new Date(String(iso ?? '')).getTime()
  return Number.isFinite(t) ? t : 0
}

const masReciente = (a?: string | null, b?: string | null): string | null => {
  if (!a) return b ?? null
  if (!b) return a
  return tiempo(a) >= tiempo(b) ? a : b
}

const entero = (v: unknown): number => {
  const n = Number(v)
  return Number.isFinite(n) ? Math.round(n) : 0
}

/** Porcentaje con un decimal, o null si no es un número válido. */
const porcentaje = (v: unknown): number | null => {
  if (v === null || v === undefined || v === '') return null
  const n = Number(v)
  return Number.isFinite(n) && Math.abs(n) <= 1000 ? Math.round(n * 10) / 10 : null
}

const clonar = <T,>(x: T): T => JSON.parse(JSON.stringify(x))

// ----------------------------------------------------------------------------
// Nube (Apps Script)
// ----------------------------------------------------------------------------

export async function leerNube(): Promise<any> {
  const res = await fetch(GOOGLE_SCRIPT_URL, { redirect: 'follow', cache: 'no-store' })
  if (!res.ok) throw new Error(`La nube respondió ${res.status}`)
  const datos = JSON.parse(await res.text())
  if (!datos || typeof datos !== 'object' || !datos.history || typeof datos.history !== 'object') {
    throw new Error('La nube no devolvió el historial')
  }
  return datos
}

export async function escribirNube(datos: any): Promise<string> {
  const res = await fetch(GOOGLE_SCRIPT_URL, {
    method: 'POST',
    redirect: 'follow',
    headers: { 'content-type': 'text/plain;charset=utf-8' },
    body: JSON.stringify(datos),
  })
  if (!res.ok) throw new Error(`La nube respondió ${res.status} al guardar`)
  return res.text()
}

// ----------------------------------------------------------------------------
// Estado
// ----------------------------------------------------------------------------

/** Meses con un "Actualizar" pendiente (pedido después del último envío o error). */
export function pendientes(history: Record<string, any>): { pending: boolean; requestedAt: string | null; meses: string[]; lastSyncAt: string | null } {
  const meses: string[] = []
  let requestedAt: string | null = null
  let lastSyncAt: string | null = null
  for (const [mes, m] of Object.entries(history || {})) {
    const a2: A2Estado = m?.a2 || {}
    lastSyncAt = masReciente(lastSyncAt, a2.syncedAt ?? null)
    if (!a2.requestedAt || m?.isClosed) continue
    const atendido = Math.max(tiempo(a2.syncedAt), tiempo(a2.errorAt))
    if (tiempo(a2.requestedAt) > atendido) {
      meses.push(mes)
      requestedAt = masReciente(requestedAt, a2.requestedAt)
    }
  }
  return { pending: meses.length > 0, requestedAt, meses: meses.sort(), lastSyncAt }
}

/** Mes en curso en Honduras (UTC-6), como "2026-11". */
export function mesActual(ahora = new Date()): string {
  const hn = new Date(ahora.getTime() - 6 * 3600 * 1000)
  return `${hn.getUTCFullYear()}-${String(hn.getUTCMonth() + 1).padStart(2, '0')}`
}

/**
 * Vendedores que la app necesita de A2, por mes (los pedidos y el mes en curso).
 * Así el programa de A2 sabe a quién buscar: un vendedor nuevo en la app
 * (por ejemplo JOSSELYN) aparece aquí sin tocar nada más.
 */
export function vendedoresPedidos(history: Record<string, any>, meses: string[]): Record<string, string[]> {
  const salida: Record<string, string[]> = {}
  for (const mes of new Set(meses)) {
    const m = history?.[mes]
    if (!m || m.isClosed) continue
    salida[mes] = (Array.isArray(m.sellers) ? m.sellers : [])
      .filter((s: any) => s?.status !== 'inactive' && String(s?.name ?? '').trim())
      .map((s: any) => nombreClave(s.name))
  }
  return salida
}

// ----------------------------------------------------------------------------
// Aplicar lo que envía el servidor de A2
// ----------------------------------------------------------------------------

export type ResumenMes = { mes: string; estado: 'actualizado' | 'sin_mes' | 'cerrado'; vendedores?: string[]; noEncontrados?: string[] }

export function aplicarEnvio(historyOriginal: Record<string, any>, envio: EnvioA2, ahora: string): { history: Record<string, any>; resumen: ResumenMes[] } {
  const history = clonar(historyOriginal || {})
  const resumen: ResumenMes[] = []
  const solicitados = new Set(pendientes(history).meses)

  if (envio.error) {
    // Error leyendo A2: se anota en los meses pedidos (o el mes en curso) para que el botón lo muestre.
    const meses = solicitados.size ? [...solicitados] : Object.keys(envio.months || {})
    for (const mes of meses) {
      if (!history[mes]) continue
      history[mes].a2 = { ...(history[mes].a2 || {}), error: String(envio.error).slice(0, 300), errorAt: ahora }
    }
    return { history, resumen }
  }

  for (const [mes, filas] of Object.entries(envio.months || {})) {
    const m = history[mes]
    if (!m) { resumen.push({ mes, estado: 'sin_mes' }); continue }
    if (m.isClosed) {
      if (solicitados.has(mes)) m.a2 = { ...(m.a2 || {}), error: 'El mes está cerrado', errorAt: ahora }
      resumen.push({ mes, estado: 'cerrado' })
      continue
    }
    const sellers: any[] = Array.isArray(m.sellers) ? m.sellers : []
    const actualizados: string[] = []
    const equivalencias: Record<string, string> = {}
    const { pares, noEncontrados } = emparejar(filas || [], sellers)
    for (const { fila: f, seller: s } of pares) {
      if (nombreClave(s.name) !== nombreClave(f.vendedor)) equivalencias[nombreClave(s.name)] = nombreClave(f.vendedor)
      s.metrics = s.metrics || {}
      const valores: Record<(typeof METRICAS_A2)[number], number> = {
        sales: entero(f.sales),
        credits: entero(f.credits),
        accessories: entero(f.accessories),
        chips: entero(f.chips),
        epin: entero(f.epin),
      }
      for (const k of METRICAS_A2) {
        s.metrics[k] = { target: 0, ...(s.metrics[k] || {}), achieved: valores[k] }
      }
      s.celulares = entero(f.celulares)
      if (f.celularesCredito !== undefined && f.celularesCredito !== null) s.celularesCredito = entero(f.celularesCredito)
      const desglose: Record<string, number> = {}
      for (const [fin, n] of Object.entries(f.creditBreakdown || {})) desglose[fin] = entero(n)
      s.creditBreakdown = { ola: 0, krediya: 0, oi: 0, ...(s.creditBreakdown || {}), ...desglose }
      const utilidad = porcentaje(f.utility)
      if (utilidad !== null) {
        s.utility = utilidad
        s.utilitySource = 'a2'
      }
      actualizados.push(nombreClave(s.name))
    }
    m.a2 = {
      ...(m.a2 || {}),
      syncedAt: ahora,
      dataAt: envio.dataAt ?? null,
      motivo: envio.motivo ?? null,
      error: null,
      errorAt: null,
      vendedores: actualizados,
      noEncontrados,
      equivalencias,
    }
    resumen.push({ mes, estado: 'actualizado', vendedores: actualizados, noEncontrados })
  }
  return { history, resumen }
}

// ----------------------------------------------------------------------------
// Protección al guardar desde la app
// ----------------------------------------------------------------------------

/**
 * Si un navegador guarda con números de A2 más viejos que los de la nube (por ejemplo,
 * una pestaña abierta desde hace horas), se conservan los de la nube en los vendedores
 * que maneja A2. Metas, pesos y todo lo demás se guarda tal cual lo mandó la app.
 */
export function protegerCamposA2(historyCliente: Record<string, any>, historyNube: Record<string, any>): Record<string, any> {
  if (!historyCliente || typeof historyCliente !== 'object' || !historyNube) return historyCliente
  for (const [mes, c] of Object.entries(historyCliente)) {
    const n = historyNube[mes]
    const a2Nube: A2Estado | undefined = n?.a2
    if (!c || !a2Nube?.syncedAt) continue
    const a2Cliente: A2Estado = c.a2 || {}
    if (tiempo(a2Cliente.syncedAt) >= tiempo(a2Nube.syncedAt)) continue
    const manejados = new Set((a2Nube.vendedores || []).map(nombreClave))
    const nubePorNombre = new Map<string, any>((n.sellers || []).map((s: any) => [nombreClave(s?.name), s]))
    for (const s of Array.isArray(c.sellers) ? c.sellers : []) {
      const clave = nombreClave(s?.name)
      const ns = nubePorNombre.get(clave)
      if (!ns || !manejados.has(clave)) continue
      s.metrics = s.metrics || {}
      for (const k of METRICAS_A2) {
        const achieved = ns.metrics?.[k]?.achieved
        if (achieved === undefined) continue
        s.metrics[k] = { target: 0, ...(s.metrics[k] || {}), achieved }
      }
      if (ns.celulares !== undefined) s.celulares = ns.celulares
      if (ns.celularesCredito !== undefined) s.celularesCredito = ns.celularesCredito
      if (ns.creditBreakdown) s.creditBreakdown = { ...(s.creditBreakdown || {}), ...ns.creditBreakdown }
      if (ns.utilitySource === 'a2' && ns.utility !== undefined) {
        s.utility = ns.utility
        s.utilitySource = 'a2'
      }
    }
    c.a2 = { ...a2Nube, requestedAt: masReciente(a2Cliente.requestedAt ?? null, a2Nube.requestedAt ?? null) }
  }
  return historyCliente
}

// ----------------------------------------------------------------------------
// Metas Home / Pospago (leads): nunca se pierden por una copia vieja
// ----------------------------------------------------------------------------

/**
 * Las metas y logros de Home/Pospago/Crédito (`leads`) se escriben a mano en la app.
 * Cada cambio guarda `leadsUpdatedAt`. Al juntar dos copias del historial, en cada
 * vendedor se queda la versión de `leads` más reciente; si una copia no trae `leads`
 * (por ejemplo, una pestaña abierta con una versión anterior de la app), se conservan
 * los de la otra.
 *
 *   base:  la copia que se va a guardar o mostrar (se modifica y se devuelve).
 *   otra:  la copia con la que se compara.
 */
export function conservarLeads(base: Record<string, any>, otra: Record<string, any> | null | undefined): { history: Record<string, any>; cambios: number } {
  let cambios = 0
  if (!base || typeof base !== 'object' || !otra || typeof otra !== 'object') return { history: base, cambios }
  for (const [mes, mb] of Object.entries(base)) {
    const mo = otra[mes]
    if (!mb || !Array.isArray(mb.sellers) || !mo || !Array.isArray(mo.sellers)) continue
    for (const s of mb.sellers) {
      if (!s) continue
      const o = mo.sellers.find((x: any) => x && x.id === s.id && nombreClave(x.name) === nombreClave(s.name))
        || mo.sellers.find((x: any) => x && nombreClave(x.name) === nombreClave(s.name))
      if (!o || !o.leads || typeof o.leads !== 'object') continue
      const masNueva = tiempo(o.leadsUpdatedAt) > tiempo(s.leadsUpdatedAt)
      if (!s.leads || masNueva) {
        if (s.leads && JSON.stringify(s.leads) === JSON.stringify(o.leads) && s.leadsUpdatedAt === o.leadsUpdatedAt) continue
        s.leads = clonar(o.leads)
        s.leadsUpdatedAt = o.leadsUpdatedAt ?? s.leadsUpdatedAt ?? null
        cambios++
      }
    }
  }
  return { history: base, cambios }
}

// ----------------------------------------------------------------------------
// Seguridad
// ----------------------------------------------------------------------------

export function tokenValido(request: Request): boolean | 'sin_configurar' {
  const esperado = process.env.A2_SYNC_TOKEN
  if (!esperado) return 'sin_configurar'
  const recibido = (request.headers.get('authorization') || '').replace(/^Bearer\s+/i, '')
  if (recibido.length !== esperado.length) return false
  let diff = 0
  for (let i = 0; i < esperado.length; i++) diff |= esperado.charCodeAt(i) ^ recibido.charCodeAt(i)
  return diff === 0
}
