// ============================================================================
// Tamaño de la base de datos en la nube
// ----------------------------------------------------------------------------
// La nube (Apps Script) guarda TODO el historial como texto en UNA celda de la
// hoja "DB Ventas Digimax" (Hoja 1!A2). Google Sheets acepta como máximo
// 50.000 caracteres por celda: si el texto pasa de ahí, el guardado falla
// sin avisar y la nube se queda con la versión anterior.
//
// El 28/11/2026 la celda tenía 49.054 caracteres. La app, al guardar, agrega
// campos vacíos a cada vendedor de cada mes (hireDate: null, notes: "",
// creditBreakdown en 0...) y el texto pasaba de 50.000, así que desde esa tarde
// ningún cambio hecho en la app llegaba a la nube (metas Home/Pospago, pesos...).
//
// compactarHistorial quita solo valores por defecto, que todas las versiones de
// la app vuelven a poner al leer. No cambia ningún número.
// ============================================================================

/* eslint-disable @typescript-eslint/no-explicit-any */

import { DEFAULT_WEIGHTS } from './kpi'

/** Máximo de Google Sheets por celda. */
export const LIMITE_CELDA = 50000
/** Margen de seguridad: por encima de esto no se intenta guardar. */
export const LIMITE_SEGURO = 49500
/** Desde aquí la app avisa que la base se está llenando. */
export const AVISO_LLENO = 45000

const VENDEDOR_POR_DEFECTO: Record<string, unknown> = {
  hireDate: null, exitDate: null, exitReason: null, suspendedUntil: null, notes: '',
  status: 'active', celularesCredito: 0, utility: 0, utilitySource: null, leadsUpdatedAt: null,
  sellerType: 'piso',
}

const esCero = (v: unknown) => v === 0 || v === null || v === undefined || v === '0'

function compactarVendedor(s: any): any {
  if (!s || typeof s !== 'object') return s
  const salida: any = {}
  for (const [k, v] of Object.entries(s)) {
    if (v === undefined) continue
    if (k in VENDEDOR_POR_DEFECTO && v === VENDEDOR_POR_DEFECTO[k]) continue
    salida[k] = v
  }
  // Desglose de créditos en cero
  if (salida.creditBreakdown && typeof salida.creditBreakdown === 'object' && Object.values(salida.creditBreakdown).every(esCero)) {
    delete salida.creditBreakdown
  }
  // Pesos iguales a los de por defecto
  if (salida.weights && typeof salida.weights === 'object') {
    const w: any = {}
    for (const [k, v] of Object.entries(salida.weights)) {
      if ((DEFAULT_WEIGHTS as any)[k] !== undefined && Number(v) === (DEFAULT_WEIGHTS as any)[k]) continue
      w[k] = v
    }
    if (Object.keys(w).length) salida.weights = w
    else delete salida.weights
  }
  // Métricas sin meta ni logro
  if (salida.metrics && typeof salida.metrics === 'object') {
    const m: any = {}
    for (const [k, v] of Object.entries<any>(salida.metrics)) {
      if (v && esCero(v.achieved) && esCero(v.target)) continue
      m[k] = v
    }
    salida.metrics = m
  }
  // Leads en cero de un vendedor de piso (TigoMoney tiene metas propias por defecto)
  if (salida.sellerType !== 'tigomoney' && !salida.leadsUpdatedAt && salida.leads && typeof salida.leads === 'object'
    && Object.values<any>(salida.leads).every(x => !x || (esCero(x.achieved) && esCero(x.target)))) {
    delete salida.leads
  }
  return salida
}

function compactarMes(m: any): any {
  if (!m || typeof m !== 'object') return m
  const salida: any = { ...m }
  if (Array.isArray(m.sellers)) salida.sellers = m.sellers.map(compactarVendedor)
  if (salida.isClosed === false) delete salida.isClosed
  if (salida.closedAt === null) delete salida.closedAt
  if (Array.isArray(salida.changeLog) && salida.changeLog.length === 0) delete salida.changeLog
  if (Array.isArray(salida.vacations) && salida.vacations.length === 0) delete salida.vacations
  return salida
}

/** Historial sin valores por defecto (no modifica el original). */
export function compactarHistorial(history: Record<string, any> | null | undefined): Record<string, any> {
  const salida: Record<string, any> = {}
  for (const [k, m] of Object.entries(history || {})) salida[k] = compactarMes(m)
  return salida
}

/** Texto exacto que se guarda en la celda. */
export function textoParaNube(datos: { history: any; globalTargets?: any; version?: any }): string {
  return JSON.stringify({ history: compactarHistorial(datos.history), globalTargets: datos.globalTargets ?? null, version: datos.version ?? null })
}
