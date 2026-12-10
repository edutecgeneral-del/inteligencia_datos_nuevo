// server.js — Punto de entrada del backend.
// Express + Supabase (patrón gam-ci): helmet, cors, morgan, rutas, manejo de errores.

import express from "express";
import cors from "cors";
import helmet from "helmet";
import morgan from "morgan";
import "dotenv/config";
import eventosRouter from './routes/eventos.js';
import serviciosUrbanosRouter from "./routes/servicios-urbanos.js";
import proteccionCivilRouter from "./routes/proteccion-civil.js";
import identidadRouter from "./routes/identidad.js";
import modulosElectoralesRouter from "./routes/modulos-electorales.js";
import authRouter from "./routes/auth.js";
import pilaresRouter from "./routes/pilares.js";
import diagnosticoRouter from "./routes/diagnostico.js";
import estrategiaRouter from "./routes/estrategia.js";
import seguridadRouter from "./routes/seguridad.js";
import electoralRouter from "./routes/electoral.js";
import encuestasRouter from "./routes/encuestas.js";
import geoportalRouter from "./routes/geoportal.js";    

import redesRouter from "./routes/redes.js";
import digitalRouter from "./routes/digital.js";
import conversacionRouter from "./routes/conversacion.js";

import { pool, SCHEMA } from "./db.js";
import { execSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname } from "node:path";
import coloniasRouter from "./routes/colonias.js";
import dashboardRouter from "./routes/dashboard.js";
import brigadeoRouter from "./routes/brigadeo.js";

import capturaRouter from "./routes/captura.js";
import { UPLOAD_DIR, UPLOAD_URL_BASE } from "./lib/fotos.js";
import accesoCodigoRouter from "./routes/acceso-codigo.js";
import capturaBrigadeoRouter from "./routes/captura-brigadeo.js";
import altaCsvRouter from "./routes/alta-csv.js";
import directorioRouter from "./routes/directorio.js";
import capturaActividadesRouter from "./routes/captura-actividades.js";
import { sesionOpcional } from "./middleware/auth.js";
import mediaticoRouter from "./routes/mediatico.js";
import legalRouter from "./routes/legal.js";
import agendaRouter from "./routes/agenda.js";
import focusRouter from "./routes/diagnostico_focus.js";
import adminRouter from "./routes/admin.js";
import limpiezaPruebaRouter from "./routes/limpieza-prueba.js";
import campanaConfigRouter from "./routes/campana-config.js";
import onclusiveRouter from "./routes/onclusive.js";
import subcampanasRouter from "./routes/subcampanas.js";
import informeRouter from "./routes/informe.js";
import territorioPlaneacionRouter from "./routes/territorio-planeacion.js";
import catalogosRouter from "./routes/campana-catalogos.js";
import archivosRouter from "./routes/archivos.js";
import defensaRouter from "./routes/defensa.js";
import capturaRevisionRouter from "./routes/captura-revision.js";
import campoCuestionarioRouter from "./routes/campo-cuestionario.js";
import campoResultadosRouter from "./routes/campo-resultados.js";

const app = express();
const PORT = process.env.PORT || 3001;

// --- Middleware base ---
app.use(helmet());
app.use(
  cors({
    origin: process.env.CORS_ORIGIN || "http://localhost:5174",
    credentials: true,
    exposedHeaders: ["Content-Disposition"],   // nombre de los Word que se descargan (informe del Tracker)
  })
);
//app.use(express.json());
app.use(express.json({ limit: "12mb" }));
app.use(morgan("dev"));
app.use("/api", authRouter); // --- autenticación ---
app.use("/api", serviciosUrbanosRouter); 
app.use("/api", proteccionCivilRouter);
app.use("/api", pilaresRouter);
//app.use("/api", identidadRouter);
app.use("/api", modulosElectoralesRouter);
app.use("/api", diagnosticoRouter);
app.use("/api", estrategiaRouter);
app.use("/api", seguridadRouter);
app.use("/api", electoralRouter);
app.use("/api", encuestasRouter);
app.use("/api", redesRouter);
app.use("/api", digitalRouter);
app.use("/api", conversacionRouter);   // Onclusive O3: conversación general (Líneas de comunicación)
app.use("/api", geoportalRouter);  
app.use("/api", brigadeoRouter);
app.use("/api", accesoCodigoRouter); 
app.use("/api", capturaBrigadeoRouter);
app.use("/api", altaCsvRouter);
app.use("/api", directorioRouter);
app.use("/api", capturaActividadesRouter);
app.use("/api", sesionOpcional, identidadRouter);
app.use("/api", mediaticoRouter);
app.use("/api", capturaRouter);
app.use("/api", legalRouter);
app.use("/api", agendaRouter);
app.use("/api", focusRouter);
app.use("/api", adminRouter);   // fase 5: clientes y campañas (solo superusuario)
app.use("/api", limpiezaPruebaRouter);   // fase 5f-2: limpieza de datos de prueba (solo superusuario)
app.use("/api", campanaConfigRouter);   // fase 5: candidatos, temas, eventos y panel de la campaña
app.use("/api", onclusiveRouter);        // Onclusive: conexión por campaña y criterios de búsqueda
app.use("/api", subcampanasRouter);      // Tracker: subcampañas por campaña (palabras y etiquetas de Onclusive)
app.use("/api", informeRouter);          // Tracker: informe Word con la plantilla de la campaña
app.use("/api", territorioPlaneacionRouter);   // fase 5: metas de promoción y movilización, rutas de brigadas
app.use("/api", catalogosRouter);   // fase 5: listas editables por campaña (tipos de evento, áreas, rubros)
app.use("/api", archivosRouter);    // fase 5: archivos privados de la campaña (acuses, evidencias, comprobantes)
app.use("/api", defensaRouter);     // fase 6: defensa del voto (representantes, incidencias, actas)
app.use("/api", capturaRevisionRouter); // candado de GPS: contorno y revisión (fase 8 · 8b)
app.use("/api", campoCuestionarioRouter); // cuestionario de Inteligencia de campo (fase 8 · 8c)
app.use("/api", campoResultadosRouter); // resultados del cuestionario y calidad de captura (fase 8 · 8e)

if (UPLOAD_URL_BASE.startsWith("/")) {
  app.use(UPLOAD_URL_BASE, express.static(UPLOAD_DIR));
}

// --- Versión del código que está corriendo (sin BD ni sesión) ---
// El deploy la compara con el commit del repo para confirmar que el servidor que contesta
// (directo y a través de nginx) es el que acaba de arrancar con el código nuevo.
const CODIGO = (() => {
  let commit = process.env.INTELI_RELEASE_COMMIT || "desconocido";
  try {
    commit = execSync("git rev-parse --short HEAD", { cwd: dirname(fileURLToPath(import.meta.url)), stdio: ["ignore", "pipe", "ignore"] })
      .toString().trim() || commit;
  } catch { /* sin git: se reporta «desconocido» */ }
  return { commit, iniciado_en: new Date().toISOString(), pid: process.pid };
})();
app.get("/api/version", (_req, res) => res.json({ ok: true, ...CODIGO }));

// --- Healthcheck: confirma que el servidor y la BD responden ---
app.get("/api/health", async (req, res) => {
  try {
    const r = await pool.query(`SELECT COUNT(*)::int AS n FROM ${SCHEMA}.colonias;`);
    res.json({ ok: true, schema: SCHEMA, colonias: r.rows[0].n });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

// --- Rutas de la API ---
app.use("/api", coloniasRouter);
app.use("/api", dashboardRouter);
app.use('/api/eventos', eventosRouter);

// --- 404 ---
app.use((req, res) => {
  res.status(404).json({ error: "No encontrado", path: req.path });
});

// --- Manejo de errores centralizado ---
app.use((err, req, res, next) => {
  console.error("✗", err.message);
  res.status(500).json({ error: "Error interno", detalle: err.message });
});

 

app.listen(PORT, () => {
  console.log(`✓ Backend GAM Inteligencia en http://localhost:${PORT}`);
  console.log(`  Schema: ${SCHEMA}`);
  console.log(`  Health: http://localhost:${PORT}/api/health`);
  console.log(`  Colonias: http://localhost:${PORT}/api/colonias`);
});
