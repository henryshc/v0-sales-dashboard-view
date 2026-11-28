// ============================================================================
// Mes que se muestra por defecto en Reporte, Equipo e Historial
// ----------------------------------------------------------------------------
// Antes se abria el ultimo mes guardado, que puede ser un mes futuro vacio
// (por ejemplo diciembre cuando todavia es noviembre). Ahora se abre el mes
// actual de Honduras, igual que el panel principal.
// ============================================================================

/* eslint-disable @typescript-eslint/no-explicit-any */

const TZ = 'America/Tegucigalpa'

/** Mes actual en Honduras, 'AAAA-MM'. */
export function mesActualHN(fecha: Date = new Date()): string {
  const partes = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit' }).formatToParts(fecha)
  const y = partes.find(p => p.type === 'year')?.value
  const m = partes.find(p => p.type === 'month')?.value
  return `${y}-${m}`
}

const tieneDatos = (mes: any): boolean =>
  Array.isArray(mes?.sellers) && mes.sellers.some((s: any) => Object.values(s?.metrics || {}).some((m: any) => Number(m?.achieved) > 0))

/** El mes actual si existe; si no, el ultimo mes con datos que no sea futuro. */
export function mesPorDefecto(history: Record<string, any> | null | undefined, hoy: Date = new Date()): string {
  const meses = Object.keys(history || {}).filter(k => /^\d{4}-\d{2}$/.test(k)).sort()
  if (!meses.length) return ''
  const actual = mesActualHN(hoy)
  if (meses.includes(actual)) return actual
  const pasados = meses.filter(k => k <= actual)
  const conDatos = pasados.filter(k => tieneDatos(history![k]))
  return conDatos[conDatos.length - 1] || pasados[pasados.length - 1] || meses[meses.length - 1]
}
