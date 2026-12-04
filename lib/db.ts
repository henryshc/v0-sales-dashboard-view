import postgres from 'postgres'

// Base de datos de la app principal (Postgres de Neon, conectado desde Vercel → Storage).
// Vercel crea la variable DATABASE_URL al conectar la base al proyecto.

export class SinBase extends Error {
  constructor() {
    super('Falta conectar la base de datos: en Vercel → Storage → Neon (variable DATABASE_URL).')
  }
}

type Sql = ReturnType<typeof postgres>
let conexion: Sql | null = null

export function db(): Sql {
  if (!conexion) {
    const url = process.env.DATABASE_URL || process.env.POSTGRES_URL
    if (!url) throw new SinBase()
    const local = /@(localhost|127\.0\.0\.1)[:/]/.test(url)
    conexion = postgres(url, {
      max: 1, // una conexión por función: Neon recibe muchas funciones a la vez
      prepare: false, // el pooler de Neon no admite consultas preparadas
      idle_timeout: 20,
      connect_timeout: 10,
      ssl: local ? false : 'require',
    })
  }
  return conexion
}

const ESQUEMA = `
CREATE TABLE IF NOT EXISTS usuarios (
  id serial PRIMARY KEY,
  usuario text UNIQUE NOT NULL,
  nombre text NOT NULL,
  rol text NOT NULL DEFAULT 'vendedor',
  pin_hash text NOT NULL,
  activo boolean NOT NULL DEFAULT true,
  vendedor_a2 text,
  intentos int NOT NULL DEFAULT 0,
  bloqueado_hasta timestamptz,
  creado timestamptz NOT NULL DEFAULT now(),
  ultimo_acceso timestamptz
);
CREATE TABLE IF NOT EXISTS sesiones (
  token_hash text PRIMARY KEY,
  usuario_id int NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  creada timestamptz NOT NULL DEFAULT now(),
  expira timestamptz NOT NULL
);
CREATE TABLE IF NOT EXISTS leads_copia (
  id serial PRIMARY KEY,
  recibida timestamptz NOT NULL DEFAULT now(),
  datos_at timestamptz,
  enc text NOT NULL,
  datos text NOT NULL,
  clientes int,
  hechos int
);
CREATE TABLE IF NOT EXISTS leads_gestion (
  cli text PRIMARY KEY,
  estado text NOT NULL DEFAULT '',
  nota text NOT NULL DEFAULT '',
  usuario_id int REFERENCES usuarios(id) ON DELETE SET NULL,
  actualizado timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS leads_gestion_historial (
  id bigserial PRIMARY KEY,
  cli text NOT NULL,
  estado text,
  nota text,
  usuario_id int,
  en timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS leads_gestion_historial_cli ON leads_gestion_historial (cli, en DESC);
`

let listo: Promise<void> | null = null

/** Crea las tablas la primera vez (idempotente). */
export function esquema(): Promise<void> {
  if (!listo) {
    listo = (async () => {
      const sql = db()
      try {
        await sql.unsafe(ESQUEMA)
      } catch (e) {
        // Dos funciones creando tablas al mismo tiempo: la segunda puede chocar; reintentar una vez.
        await new Promise((r) => setTimeout(r, 300))
        await sql.unsafe(ESQUEMA)
      }
    })().catch((e) => {
      listo = null
      throw e
    })
  }
  return listo
}
