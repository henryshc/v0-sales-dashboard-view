// Convierte leads/app.html en app/leads/pagina.ts (la página se sirve tras iniciar sesión).
// Uso: node scripts/leads-html.mjs   (correrlo cada vez que cambie leads/app.html)
import { readFileSync, writeFileSync } from 'node:fs'
const html = readFileSync(new URL('../leads/app.html', import.meta.url), 'utf8')
writeFileSync(new URL('../app/leads/pagina.ts', import.meta.url),
  '// Generado por scripts/leads-html.mjs a partir de leads/app.html. No editar a mano.\nexport const PAGINA_LEADS = ' + JSON.stringify(html) + '\n')
console.log('app/leads/pagina.ts', html.length, 'caracteres')
