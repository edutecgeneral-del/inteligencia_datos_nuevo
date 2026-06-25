// db.js — Pool de conexiones a Postgres (Supabase).
// Usa la cadena del pooler en DATABASE_URL. El pool reutiliza conexiones,
// importante con el pooler de Supabase (no abrir una por request).

import pg from "pg";
import "dotenv/config";

const { Pool } = pg;

if (!process.env.DATABASE_URL) {
  console.error("✗ Falta DATABASE_URL en el entorno (.env). Ver .env.example");
  process.exit(1);
}

export const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  // Supabase exige SSL; el pooler lo acepta sin verificación estricta de CA.
  ssl: { rejectUnauthorized: false },
  max: 10,
  idleTimeoutMillis: 30000,
});

export const SCHEMA = process.env.DB_SCHEMA || "core";

// Helper de consulta con manejo de errores uniforme.
export async function query(text, params) {
  const client = await pool.connect();
  try {
    return await client.query(text, params);
  } finally {
    client.release();
  }
}
