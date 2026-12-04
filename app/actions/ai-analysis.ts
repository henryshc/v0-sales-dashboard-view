'use server'

import { generateText, Output } from 'ai'
import { createGroq } from '@ai-sdk/groq'
import { z } from 'zod'
import { usuarioActual } from '@/lib/auth'

const groq = createGroq({ apiKey: process.env.GROQ_API_KEY })

const analysisSchema = z.object({
  resumen: z.string().describe('Un resumen ejecutivo de 2-3 frases sobre el estado general del equipo de ventas este mes.'),
  diagnostico: z.string().describe('Diagnostico del ritmo de ventas y si se alcanzara la meta, con cifras concretas.'),
  recomendaciones: z.array(z.object({
    titulo: z.string().describe('Titulo corto de la recomendacion'),
    detalle: z.string().describe('Explicacion accionable de la recomendacion'),
    prioridad: z.enum(['alta', 'media', 'baja']).describe('Prioridad de la accion'),
  })).describe('Entre 3 y 5 recomendaciones accionables especificas para mejorar resultados.'),
  vendedorDestacado: z.object({
    nombre: z.string(),
    motivo: z.string().describe('Por que destaca este vendedor'),
  }).describe('El vendedor con mejor desempeno y por que.'),
  vendedorEnRiesgo: z.object({
    nombre: z.string(),
    motivo: z.string().describe('Por que esta en riesgo y que deberia mejorar'),
  }).describe('El vendedor que necesita mas apoyo y por que.'),
  respuestaEscenario: z.string().describe('Respuesta directa al escenario o pregunta del gerente, con calculos concretos. Cadena vacia si no hubo escenario.'),
})

export type AIAnalysis = z.infer<typeof analysisSchema>

type Meta = { achieved: number; target: number }

type SellerInput = {
  name: string
  score: number
  sellerType?: string
  metrics: {
    sales: Meta
    credits: Meta
    accessories: Meta
    chips: Meta
    epin: Meta
  }
  celulares: number
  celularesCredito?: number               // celulares elegibles a credito (de A2)
  utility?: number                        // utilidad en % (de A2 si utilitySource = 'a2')
  utilitySource?: string | null
  leads?: { home?: Meta; pospago?: Meta; credito?: Meta }
  pesos?: Record<string, number>          // peso que cuenta en la nota, en % (Home/Pospago incluidos)
  historial?: { mes: string; nota: number; ventas: number; utilidad?: number }[] // meses anteriores
}

export async function generateAIAnalysis(payload: {
  monthName: string
  sellers: SellerInput[]
  globalStats: {
    sales: { achieved: number; target: number }
    credits: { achieved: number; target: number }
    acc: { achieved: number; target: number }
    chips: { achieved: number; target: number }
    epin: { achieved: number; target: number }
  }
  pace: { pace: number; projected: number; daysLeft: number; dailyNeeded: number; dailyAvg: number; dayOfMonth?: number; daysInMonth?: number; expectedPct?: number; isCurrentMonth?: boolean }
  escenario?: string                      // pregunta o escenario libre del gerente
}): Promise<{ ok: true; data: AIAnalysis } | { ok: false; error: string }> {
  if (!(await usuarioActual())) return { ok: false, error: 'Inicia sesión para usar la IA' }
  try {
    if (!process.env.GROQ_API_KEY) {
      return { ok: false, error: 'Falta configurar la clave GROQ_API_KEY. Agregala en la configuracion del proyecto.' }
    }
    const { monthName, sellers, globalStats, pace } = payload
    const escenario = String(payload.escenario || '').trim().slice(0, 1200)

    const pct = (a: number, t: number) => (t > 0 ? ((a / t) * 100).toFixed(0) + '%' : 'sin meta')
    const sellersText = sellers.map(s => {
      const home = s.leads?.home
      const pos = s.leads?.pospago
      const elegibles = s.celularesCredito || 0
      const conversion = elegibles > 0 ? `${((s.metrics.credits.achieved / elegibles) * 100).toFixed(0)}% (${s.metrics.credits.achieved} creditos de ${elegibles} celulares elegibles)` : 'sin dato de elegibles'
      const pesos = s.pesos
        ? Object.entries(s.pesos).filter(([, v]) => v > 0).map(([k, v]) => `${k} ${v.toFixed(0)}%`).join(', ')
        : ''
      const hist = (s.historial || []).length
        ? ` Meses anteriores: ${(s.historial || []).map(h => `${h.mes} nota ${h.nota.toFixed(1)}% ventas L.${h.ventas.toLocaleString()}${h.utilidad ? ` utilidad ${h.utilidad.toFixed(1)}%` : ''}`).join('; ')}.`
        : ''
      return `- ${s.name}${s.sellerType === 'tigomoney' ? ' (TigoMoney/EPIN: su nota es el promedio de sus leads)' : ''}: Nota ${s.score.toFixed(1)}%. ` +
        `Ventas L.${s.metrics.sales.achieved.toLocaleString()}/${s.metrics.sales.target.toLocaleString()} (${pct(s.metrics.sales.achieved, s.metrics.sales.target)}), ` +
        `Creditos ${s.metrics.credits.achieved}/${s.metrics.credits.target} (${pct(s.metrics.credits.achieved, s.metrics.credits.target)}), ` +
        `Accesorios ${s.metrics.accessories.achieved}/${s.metrics.accessories.target} (${pct(s.metrics.accessories.achieved, s.metrics.accessories.target)}), ` +
        `Chips ${s.metrics.chips.achieved}/${s.metrics.chips.target} (${pct(s.metrics.chips.achieved, s.metrics.chips.target)}), ` +
        `EPIN L.${s.metrics.epin.achieved.toLocaleString()}/${s.metrics.epin.target.toLocaleString()}, ` +
        (home && (home.target || home.achieved) ? `Home ${home.achieved}/${home.target} (${pct(home.achieved, home.target)}), ` : '') +
        (pos && (pos.target || pos.achieved) ? `Pospago ${pos.achieved}/${pos.target} (${pct(pos.achieved, pos.target)}), ` : '') +
        `${s.celulares} celulares vendidos, conversion a credito ${conversion}` +
        (Number(s.utility) > 0 ? `, utilidad ${Number(s.utility).toFixed(1)}%${s.utilitySource === 'a2' ? ' (A2)' : ''}` : '') +
        (pesos && s.sellerType !== 'tigomoney' ? `. Pesos en su nota: ${pesos}` : '') +
        `.${hist}`
    }).join('\n')

    const totalElegibles = sellers.reduce((a, s) => a + (s.celularesCredito || 0), 0)
    const totalCreditos = sellers.reduce((a, s) => a + (s.metrics.credits.achieved || 0), 0)
    const utilidades = sellers.map(s => Number(s.utility) || 0).filter(u => u > 0)
    const sumaLead = (k: 'home' | 'pospago') => sellers.reduce((acc, s) => ({ a: acc.a + (s.leads?.[k]?.achieved || 0), t: acc.t + (s.leads?.[k]?.target || 0) }), { a: 0, t: 0 })
    const homeEq = sumaLead('home')
    const posEq = sumaLead('pospago')

    const dayOfMonth = pace.dayOfMonth || 0
    const daysInMonth = pace.daysInMonth || 0
    const expectedPct = pace.expectedPct || 0
    const isClosed = !pace.isCurrentMonth
    const dateLine = isClosed
      ? `El mes de ${monthName} esta CERRADO (los ${daysInMonth} dias ya transcurrieron). Evalua los resultados como definitivos.`
      : `HOY es el dia ${dayOfMonth} de ${daysInMonth} del mes. Han transcurrido ${dayOfMonth} dias y quedan ${pace.daysLeft}. ` +
        `El avance ESPERADO para este dia es ~${expectedPct.toFixed(0)}% de cada meta (asumiendo ritmo lineal). ` +
        `IMPORTANTE: NO evalues el desempeno de forma absoluta. Un vendedor al ${expectedPct.toFixed(0)}% va EN RITMO, no atrasado. ` +
        `Solo considera "en riesgo" a quien este claramente por debajo de ~${expectedPct.toFixed(0)}% para hoy. ` +
        `No es justo exigir 100% de la meta cuando el mes aun no termina.`

    const prompt = `Eres un analista experto de ventas para una tienda de telefonia movil en Honduras (moneda Lempiras, L.). ` +
      `Analiza el desempeno del equipo del mes de ${monthName} y entrega un analisis profesional, concreto y accionable en espanol.\n\n` +
      `CONTEXTO TEMPORAL (CRITICO):\n${dateLine}\n\n` +
      `META GLOBAL DE TIENDA:\n` +
      `- Ventas: L.${globalStats.sales.achieved.toLocaleString()} de L.${globalStats.sales.target.toLocaleString()} (${globalStats.sales.target > 0 ? ((globalStats.sales.achieved / globalStats.sales.target) * 100).toFixed(1) : 0}%)\n` +
      `- Creditos: ${globalStats.credits.achieved} de ${globalStats.credits.target}\n` +
      `- Accesorios: ${globalStats.acc.achieved} de ${globalStats.acc.target}\n` +
      `- Chips: ${globalStats.chips.achieved} de ${globalStats.chips.target}\n` +
      `- EPIN: L.${globalStats.epin.achieved.toLocaleString()} de L.${globalStats.epin.target.toLocaleString()}\n` +
      (homeEq.t || homeEq.a ? `- Home (suma de vendedores): ${homeEq.a} de ${homeEq.t}\n` : '') +
      (posEq.t || posEq.a ? `- Pospago (suma de vendedores): ${posEq.a} de ${posEq.t}\n` : '') +
      (totalElegibles > 0 ? `- Conversion a credito del equipo: ${((totalCreditos / totalElegibles) * 100).toFixed(1)}% (${totalCreditos} creditos de ${totalElegibles} celulares elegibles; BMOBILE y modelos por debajo del ZTE A37E no aplican)\n` : '') +
      (utilidades.length ? `- Utilidad promedio de los vendedores: ${(utilidades.reduce((a, b) => a + b, 0) / utilidades.length).toFixed(1)}%\n` : '') +
      `\nCOMO SE CALCULA LA NOTA: suma de (cumplimiento % de cada KPI x su peso). Los pesos de cada vendedor suman 100 %; ` +
      `el peso de un KPI sin meta se reparte entre los que si tienen meta. El cumplimiento no tiene tope (puede pasar de 100 %).\n\n` +
      `RITMO:\n` +
      `- El equipo va ${pace.pace >= 0 ? pace.pace.toFixed(1) + '% por encima' : Math.abs(pace.pace).toFixed(1) + '% por debajo'} del ritmo esperado para hoy.\n` +
      `- Proyeccion de cierre: L.${pace.projected.toLocaleString()}\n` +
      `- Dias restantes: ${pace.daysLeft}\n` +
      `- Venta diaria necesaria para meta: L.${pace.dailyNeeded.toLocaleString()}\n` +
      `- Venta diaria promedio actual: L.${pace.dailyAvg.toLocaleString()}\n\n` +
      `DESEMPENO POR VENDEDOR (los porcentajes son sobre la meta TOTAL del mes):\n${sellersText}\n\n` +
      (isClosed
        ? `Evalua los porcentajes como resultados finales del mes.`
        : `Recuerda: compara cada porcentaje contra el ~${expectedPct.toFixed(0)}% esperado para el dia ${dayOfMonth}, NO contra el 100%. ` +
          `Quien va sobre ${expectedPct.toFixed(0)}% va adelantado; quien va muy por debajo esta en riesgo.`) +
      ` Da recomendaciones especificas mencionando nombres de vendedores y cifras concretas. ` +
      `Usa tambien la utilidad, la conversion a credito, Home/Pospago y la tendencia de meses anteriores cuando aporten. ` +
      `Se directo y orientado a la accion. No inventes datos que no esten arriba.` +
      (escenario
        ? `\n\nESCENARIO O PREGUNTA DEL GERENTE:\n«${escenario}»\n` +
          `Responde este escenario en el campo respuestaEscenario: calcula el efecto con los datos de arriba ` +
          `(por ejemplo, como cambiaria la nota de un vendedor con su formula de pesos, o cuanto falta para una meta), ` +
          `muestra los numeros y di que supuestos usaste. Si los datos no alcanzan para responder, dilo. ` +
          `Ajusta tambien el resto del analisis a ese escenario.`
        : `\n\nNo hay escenario: deja respuestaEscenario como cadena vacia.`)

    const { experimental_output } = await generateText({
      model: groq('openai/gpt-oss-20b'),
      prompt,
      experimental_output: Output.object({ schema: analysisSchema }),
    })

    return { ok: true, data: experimental_output }
  } catch (err) {
    console.error('[v0] AI analysis error:', err)
    return { ok: false, error: err instanceof Error ? err.message : 'Error desconocido al generar el analisis.' }
  }
}
