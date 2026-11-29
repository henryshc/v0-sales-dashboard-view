// ============================================================================
// Metas Home / Pospago (leads) y datos de A2 que no deben perderse
// ----------------------------------------------------------------------------
// Las metas y logros de Home/Pospago/Crédito se escriben a mano en la app.
// Una copia vieja de la app (una pestaña abierta antes de una actualización o
// un enlace de prueba) vuelve a guardar los vendedores SIN esos campos. Por eso:
//
//  1. Cada cambio guarda `leadsUpdatedAt` en el vendedor.
//  2. Además se guarda una copia en el mes, en globalTargets._metasLeads
//     (por nombre de vendedor). Todas las versiones de la app conservan
//     globalTargets tal cual, así que esa copia sobrevive a las versiones viejas.
//  3. Al leer, se usa la versión más reciente entre el vendedor y la copia.
//  4. Al juntar dos historiales (guardar, recargar), por vendedor gana la más reciente.
//
// La utilidad de A2: si el mes dice que A2 maneja al vendedor (a2.vendedores),
// su utilidad se marca como de A2 aunque una copia vieja haya borrado la marca.
// ============================================================================

/* eslint-disable @typescript-eslint/no-explicit-any */

import { nombreClave } from './a2-sync'

export const CLAVE_ESPEJO = '_metasLeads'

type Leads = Record<string, { achieved: number; target: number }>
type Entrada = { leads: Leads; leadsUpdatedAt: string | null }

const tiempo = (iso: unknown): number => {
  const t = new Date(String(iso ?? '')).getTime()
  return Number.isFinite(t) ? t : 0
}

const clonar = <T,>(x: T): T => JSON.parse(JSON.stringify(x))

const esLeads = (x: any): x is Leads => !!x && typeof x === 'object' && !Array.isArray(x)

/** Copia de respaldo del mes: { NOMBRE: { leads, leadsUpdatedAt } }. */
export function espejo(mes: any): Record<string, Entrada> {
  const e = mes?.globalTargets?.[CLAVE_ESPEJO]
  return e && typeof e === 'object' && !Array.isArray(e) ? e : {}
}

/** Las metas vigentes de un vendedor: la más reciente entre el vendedor y la copia del mes. */
export function leadsVigentes(mes: any, seller: any): Entrada | null {
  const propia: Entrada | null = esLeads(seller?.leads) ? { leads: seller.leads, leadsUpdatedAt: seller.leadsUpdatedAt ?? null } : null
  const e = espejo(mes)[nombreClave(seller?.name)]
  const copia: Entrada | null = e && esLeads(e.leads) ? { leads: e.leads, leadsUpdatedAt: e.leadsUpdatedAt ?? null } : null
  if (!propia) return copia
  if (!copia) return propia
  return tiempo(copia.leadsUpdatedAt) > tiempo(propia.leadsUpdatedAt) ? copia : propia
}

/** Rehace la copia de respaldo del mes a partir de sus vendedores (se modifica el mes). */
export function actualizarEspejo(mes: any): any {
  if (!mes || !Array.isArray(mes.sellers)) return mes
  const nuevo: Record<string, Entrada> = { ...espejo(mes) }
  for (const s of mes.sellers) {
    // Solo metas escritas a mano (con fecha): las de por defecto se vuelven a crear solas
    // y asi la copia ocupa poco espacio en la nube (que tiene limite de tamano).
    if (!s || !esLeads(s.leads) || !s.leadsUpdatedAt) continue
    const k = nombreClave(s.name)
    const previa = nuevo[k]
    if (previa && tiempo(previa.leadsUpdatedAt) > tiempo(s.leadsUpdatedAt)) continue
    nuevo[k] = { leads: clonar(s.leads), leadsUpdatedAt: s.leadsUpdatedAt ?? null }
  }
  if (Object.keys(nuevo).length === 0) return mes
  mes.globalTargets = { ...(mes.globalTargets || {}), [CLAVE_ESPEJO]: nuevo }
  return mes
}

/**
 * Normaliza un mes tal como llega de la nube (para pantallas de solo lectura y
 * para el panel): metas vigentes en cada vendedor y marca de utilidad de A2.
 * No modifica el objeto original.
 */
export function normalizarMes(mesOriginal: any): any {
  if (!mesOriginal || !Array.isArray(mesOriginal.sellers)) return mesOriginal
  const mes = clonar(mesOriginal)
  const deA2 = new Set((mes.a2?.vendedores || []).map((n: string) => nombreClave(n)))
  mes.sellers = mes.sellers.map((s: any) => {
    if (!s) return s
    const v = leadsVigentes(mesOriginal, s)
    const salida = { ...s }
    if (v) { salida.leads = clonar(v.leads); salida.leadsUpdatedAt = v.leadsUpdatedAt }
    if (!salida.utilitySource && deA2.has(nombreClave(s.name)) && salida.utility !== undefined) salida.utilitySource = 'a2'
    return salida
  })
  return mes
}

/** normalizarMes para todo el historial. */
export function normalizarHistorial(history: Record<string, any> | null | undefined): Record<string, any> {
  const salida: Record<string, any> = {}
  for (const [k, m] of Object.entries(history || {})) salida[k] = normalizarMes(m)
  return salida
}

/**
 * Junta dos copias del historial: en cada vendedor de `base` quedan las metas
 * (leads) más recientes entre `base` y `otra` (vendedor o copia del mes). Si una
 * copia no trae leads, se conservan los de la otra. Al final rehace la copia de
 * respaldo de cada mes de `base`. Modifica y devuelve `base`.
 */
export function conservarLeads(base: Record<string, any>, otra: Record<string, any> | null | undefined): { history: Record<string, any>; cambios: number } {
  let cambios = 0
  if (!base || typeof base !== 'object') return { history: base, cambios }
  for (const [mes, mb] of Object.entries(base)) {
    if (!mb || !Array.isArray(mb.sellers)) continue
    const mo = otra?.[mes]
    for (const s of mb.sellers) {
      if (!s) continue
      const propia = leadsVigentes(mb, s)
      let mejor = propia
      if (mo && Array.isArray(mo.sellers)) {
        const o = mo.sellers.find((x: any) => x && x.id === s.id && nombreClave(x.name) === nombreClave(s.name))
          || mo.sellers.find((x: any) => x && nombreClave(x.name) === nombreClave(s.name))
        const ajena = o ? leadsVigentes(mo, o) : (espejo(mo)[nombreClave(s.name)] || null)
        if (ajena && (!mejor || tiempo(ajena.leadsUpdatedAt) > tiempo(mejor.leadsUpdatedAt))) mejor = ajena
      }
      if (!mejor) continue
      const igual = esLeads(s.leads) && JSON.stringify(s.leads) === JSON.stringify(mejor.leads) && (s.leadsUpdatedAt ?? null) === (mejor.leadsUpdatedAt ?? null)
      if (!igual) {
        s.leads = clonar(mejor.leads)
        s.leadsUpdatedAt = mejor.leadsUpdatedAt ?? null
        cambios++
      }
    }
    actualizarEspejo(mb)
  }
  return { history: base, cambios }
}
