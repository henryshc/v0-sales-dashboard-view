// ============================================================================
// Nota (KPI) de cada vendedor — una sola fuente para toda la app
// ----------------------------------------------------------------------------
// La usan el panel, el reporte, Equipo, Historial y la IA, para que la nota
// sea la misma en todas partes.
//
// Vendedor de piso: nota = suma de (cumplimiento % de cada KPI × su peso).
//   KPIs: ventas, créditos, accesorios, chips, EPIN, Home y Pospago.
//   Los pesos se normalizan para que sumen 100 %. El peso de un KPI sin meta
//   se reparte entre los que sí tienen meta, en proporción a su peso.
// Vendedor TigoMoney: nota = promedio de cumplimiento de sus leads
//   (Crédito, Home, Pospago) con meta; las metas de venta son simbólicas.
// ============================================================================

/* eslint-disable @typescript-eslint/no-explicit-any */

export const METRIC_KEYS = ['sales', 'credits', 'accessories', 'chips', 'epin'] as const
export const LEAD_KEYS = ['home', 'pospago'] as const
export const WEIGHT_KEYS = [...METRIC_KEYS, ...LEAD_KEYS] as const

export type MetricKeyKpi = (typeof METRIC_KEYS)[number]
export type WeightKey = (typeof WEIGHT_KEYS)[number]

/** Home y Pospago empiezan en 0 %: no cambian la nota hasta que se les asigne peso. */
export const DEFAULT_WEIGHTS: Record<WeightKey, number> = {
  sales: 0.45, credits: 0.2, accessories: 0.2, chips: 0.15, epin: 0, home: 0, pospago: 0,
}

export const KPI_LABELS: Record<WeightKey, string> = {
  sales: 'Ventas', credits: 'Créditos', accessories: 'Accesorios', chips: 'Chips', epin: 'EPIN',
  home: 'Home', pospago: 'Pospago',
}

const num = (v: unknown): number => {
  const n = Number(v)
  return Number.isFinite(n) ? n : 0
}

/** Cumplimiento en % (sin tope). 0 si no hay meta. */
export const kpiPercent = (achieved: unknown, target: unknown): number => {
  const t = num(target)
  if (t <= 0) return 0
  return Math.max(0, (num(achieved) / t) * 100)
}

/** Logrado y meta de un KPI (Home/Pospago salen de leads). */
export function valoresKpi(seller: any, key: WeightKey): { achieved: number; target: number } {
  const fuente = (LEAD_KEYS as readonly string[]).includes(key) ? seller?.leads?.[key] : seller?.metrics?.[key]
  return { achieved: num(fuente?.achieved), target: num(fuente?.target) }
}

/** Pesos configurados normalizados a 1 (Home/Pospago incluidos). */
export function pesosConfigurados(seller: any): Record<WeightKey, number> {
  const conf: Record<WeightKey, number> = { ...DEFAULT_WEIGHTS }
  for (const k of WEIGHT_KEYS) {
    const v = seller?.weights?.[k]
    if (v !== undefined && v !== null && Number.isFinite(Number(v))) conf[k] = Math.max(0, Number(v))
  }
  const total = WEIGHT_KEYS.reduce((s, k) => s + conf[k], 0)
  const salida = {} as Record<WeightKey, number>
  for (const k of WEIGHT_KEYS) salida[k] = total > 0 ? conf[k] / total : 1 / WEIGHT_KEYS.length
  return salida
}

/** Pesos que de verdad usa la nota: los de KPIs sin meta pasan a los que tienen meta. */
export function pesosEfectivos(seller: any): Record<WeightKey, number> {
  const base = pesosConfigurados(seller)
  let muerto = 0
  let vivo = 0
  for (const k of WEIGHT_KEYS) {
    if (valoresKpi(seller, k).target <= 0) { muerto += base[k]; base[k] = 0 } else vivo += base[k]
  }
  if (muerto > 0 && vivo > 0) {
    const escala = (vivo + muerto) / vivo
    for (const k of WEIGHT_KEYS) if (base[k] > 0) base[k] *= escala
  }
  return base
}

/** Nota de un vendedor TigoMoney: promedio de sus leads con meta. */
export function notaLeads(seller: any): number {
  const partes = ['credito', 'home', 'pospago'].filter(k => num(seller?.leads?.[k]?.target) > 0)
  if (!partes.length) return 0
  return partes.reduce((s, k) => s + kpiPercent(seller.leads[k].achieved, seller.leads[k].target), 0) / partes.length
}

export function calcularNota(seller: any): number {
  if (seller?.sellerType === 'tigomoney') return notaLeads(seller)
  const w = pesosEfectivos(seller)
  return WEIGHT_KEYS.reduce((s, k) => {
    const v = valoresKpi(seller, k)
    return s + kpiPercent(v.achieved, v.target) * w[k]
  }, 0)
}

export type FilaDesglose = {
  key: WeightKey
  label: string
  achieved: number
  target: number
  cumplimiento: number   // %
  peso: number           // % configurado (normalizado)
  pesoEfectivo: number   // % que de verdad cuenta
  puntos: number         // aporte a la nota
  aviso: 'sin_meta' | 'sin_peso' | null
}

/** Cómo se arma la nota, KPI por KPI (para mostrarlo en la app). */
export function desgloseNota(seller: any): { filas: FilaDesglose[]; nota: number } {
  const conf = pesosConfigurados(seller)
  const efe = pesosEfectivos(seller)
  const filas = WEIGHT_KEYS.map(k => {
    const v = valoresKpi(seller, k)
    const cumplimiento = kpiPercent(v.achieved, v.target)
    const aviso: FilaDesglose['aviso'] = conf[k] > 0 && v.target <= 0 ? 'sin_meta' : conf[k] <= 0 && v.target > 0 ? 'sin_peso' : null
    return {
      key: k, label: KPI_LABELS[k], achieved: v.achieved, target: v.target, cumplimiento,
      peso: conf[k] * 100, pesoEfectivo: efe[k] * 100, puntos: cumplimiento * efe[k], aviso,
    }
  })
  return { filas, nota: calcularNota(seller) }
}
