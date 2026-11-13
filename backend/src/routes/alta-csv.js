// routes/alta-csv.js
// Alta MASIVA de capturistas por CSV. Amigable para coordinadores (columnas legibles,
// no IDs). Modo ESTRICTO: si alguna fila tiene error, se rechaza TODO el archivo y se
// devuelven todos los errores; no se da de alta nada hasta que el archivo esté limpio.
//
// Flujo: parsear → validar todas las filas → si hay errores, devolverlos sin tocar la BD
//        → si todo OK, dar de alta todas (en una transacción) y devolver CSV con códigos.
//
// Columnas esperadas (encabezado, insensible a may/min y acentos):
//   Nombre | Apellido paterno | Apellido materno | Teléfono | Correo | Perfil | Secciones | Coordinador
//   - Correo y Coordinador son opcionales.
//   - Secciones: lista/rangos ("349-368", "349,360-365") o vacío = todo el ámbito.
import { Router } from "express";
import { pool, SCHEMA } from "../db.js";
import { requiereAuth, requierePermiso } from "../middleware/auth.js";

import { asignarContrasena, rolUsaTablero } from "../lib/credenciales.js";

const router = Router();

// Resuelve la campaña activa a partir del contexto. Sigue el patrón del sistema
// (como el geoportal): si el contexto trae campana_id se usa; si no, se deriva del
// ámbito con core.territorio_campana_activa(ambito). Devuelve { campana_id, ambito_id } o null.
async function resolverCampana(ctx) {
  let campanaId = ctx?.campana_id ?? null;
  const ambitoId = ctx?.ambito_id ?? null;
  if (!campanaId && ambitoId != null) {
    const r = await pool.query(`SELECT ${SCHEMA}.territorio_campana_activa($1) AS c`, [ambitoId]);
    campanaId = r.rows[0]?.c ?? null;
  }
  return campanaId ? { campana_id: campanaId, ambito_id: ambitoId } : null;
}

// — Utilidades de parseo —

// Normaliza encabezados: minúsculas, sin acentos, sin espacios extra.
function normalizaEncabezado(h) {
  return String(h || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();
}

// Mapa de encabezado normalizado → campo interno.
const COLUMNAS = {
  "nombre": "nombre",
  "apellido paterno": "apellido_pat",
  "apellido materno": "apellido_mat",
  "telefono": "telefono",
  "correo": "correo",
  "rol": "rol",
  "perfil": "perfil",           // compat: si viene "perfil", se ignora (el rol manda)
  "secciones": "secciones",
  "coordinador": "coordinador",
};

// Parseo de CSV simple y robusto (respeta comillas dobles y comas dentro de comillas).
function parseCSV(texto) {
  const filas = [];
  let campo = "", fila = [], enComillas = false;
  const s = texto.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (enComillas) {
      if (c === '"' && s[i + 1] === '"') { campo += '"'; i++; }
      else if (c === '"') enComillas = false;
      else campo += c;
    } else {
      if (c === '"') enComillas = true;
      else if (c === ",") { fila.push(campo); campo = ""; }
      else if (c === "\n") { fila.push(campo); filas.push(fila); fila = []; campo = ""; }
      else campo += c;
    }
  }
  if (campo.length || fila.length) { fila.push(campo); filas.push(fila); }
  return filas.filter((f) => f.some((x) => String(x).trim() !== "")); // sin filas vacías
}

// Expande "349-368, 372, 380-382" → [349,350,...,368,372,380,381,382]
function expandeSecciones(texto) {
  const out = new Set();
  for (const parte of String(texto || "").split(",")) {
    const t = parte.trim();
    if (!t) continue;
    const m = t.match(/^(\d+)\s*-\s*(\d+)$/);
    if (m) {
      let a = parseInt(m[1], 10), b = parseInt(m[2], 10);
      if (a > b) [a, b] = [b, a];
      for (let n = a; n <= b; n++) out.add(n);
    } else if (/^\d+$/.test(t)) {
      out.add(parseInt(t, 10));
    } else {
      return { error: `"${t}" no es una sección ni un rango válido` };
    }
  }
  return { secciones: [...out] };
}

// — Endpoint: validar + dar de alta —
// Recibe { csv: "<texto del archivo>" }. Usa el contexto de sesión para campaña/ámbito.
router.post("/alta-csv",
  requiereAuth, requierePermiso("dar_alta"),
  async (req, res) => {
    const cc = await resolverCampana(req.contexto);
    if (!cc) return res.status(400).json({ ok: false, error: "No hay campaña activa para tu ámbito" });
    const ctx = { ...req.contexto, campana_id: cc.campana_id, ambito_id: cc.ambito_id };
    const texto = req.body?.csv;
    const soloValidar = req.body?.solo_validar === true; // true = validar sin dar de alta
    if (!texto || typeof texto !== "string") {
      return res.status(400).json({ ok: false, error: "Falta el contenido del CSV" });
    }

    try {
      // 1) Parsear
      const filas = parseCSV(texto);
      if (filas.length < 2) {
        return res.status(400).json({ ok: false, error: "El archivo no tiene filas de datos" });
      }

      // 2) Mapear encabezados
      const encabezados = filas[0].map(normalizaEncabezado).map((h) => COLUMNAS[h] || null);
      const faltantes = ["nombre", "apellido_pat", "rol"].filter((c) => !encabezados.includes(c));
      if (faltantes.length) {
        return res.status(400).json({ ok: false,
          error: `Faltan columnas obligatorias: ${faltantes.join(", ")}. Revisa el encabezado.` });
      }

      // 3) Catálogos para validar (una sola vez)
      const miRol = ctx.rol_sistema;
      const rolesAsignables = new Set(
        (await pool.query(`SELECT rol_creable FROM ${SCHEMA}.roles_que_puede_crear($1)`, [miRol]))
          .rows.map((r) => r.rol_creable)
      );
      const seccionesAmbito = new Map(
        (await pool.query(`SELECT seccion, seccion_id FROM ${SCHEMA}.secciones_de_ambito($1)`, [ctx.ambito_id]))
          .rows.map((r) => [Number(r.seccion), r.seccion_id])
      );
      // Coordinadores existentes (por nombre normalizado) para resolver la columna "Coordinador".
      const coordsPorNombre = new Map(
        (await pool.query(
          `SELECT u.nombre, m.id FROM ${SCHEMA}.membresia m JOIN ${SCHEMA}.usuarios u ON u.id=m.usuario_id
            WHERE m.campana_id=$1 AND m.rol_sistema='coordinador' AND m.activo`, [ctx.campana_id]
        )).rows.map((r) => [String(r.nombre).toUpperCase().trim(), r.id])
      );

      // 4) Validar TODAS las filas (modo estricto)
      const errores = [];
      const listos = [];
      for (let i = 1; i < filas.length; i++) {
        const cols = filas[i];
        const nfila = i + 1;
        const dato = {};
        encabezados.forEach((campo, j) => { if (campo) dato[campo] = (cols[j] ?? "").trim(); });

        if (!dato.nombre) errores.push(`Fila ${nfila}: falta el nombre`);
        if (!dato.apellido_pat) errores.push(`Fila ${nfila}: falta el apellido paterno`);

        // Rol: obligatorio y debe ser uno que YO pueda crear.
        const rol = (dato.rol || "").toLowerCase();
        if (!rol) errores.push(`Fila ${nfila}: falta el rol`);
        else if (!rolesAsignables.has(rol))
          errores.push(`Fila ${nfila}: no puedes dar de alta el rol "${dato.rol}" (o no existe)`);

        // Secciones: solo aplican a capturista.
        let seccionIds = null;
        if (rol === "capturista" && dato.secciones) {
          const exp = expandeSecciones(dato.secciones);
          if (exp.error) errores.push(`Fila ${nfila}: ${exp.error}`);
          else {
            const noValidas = exp.secciones.filter((s) => !seccionesAmbito.has(s));
            if (noValidas.length) errores.push(`Fila ${nfila}: secciones fuera del ámbito: ${noValidas.join(", ")}`);
            else seccionIds = exp.secciones.map((s) => seccionesAmbito.get(s));
          }
        }

        // Coordinador (opcional): si viene, debe existir como coordinador de la campaña.
        let reportaA = null;
        if (dato.coordinador) {
          const clave = dato.coordinador.toUpperCase().trim();
          if (!coordsPorNombre.has(clave))
            errores.push(`Fila ${nfila}: el coordinador "${dato.coordinador}" no existe en la campaña`);
          else reportaA = coordsPorNombre.get(clave);
        }

        listos.push({ nfila, dato, rol, seccionIds, reportaA });
      }

      // 5) Modo ESTRICTO
      if (errores.length) {
        return res.status(422).json({ ok: false, errores, total_filas: filas.length - 1 });
      }

      // Si solo se pidió validar, reportar que todo está bien SIN dar de alta.
      if (soloValidar) {
        const porRol = {};
        for (const it of listos) porRol[it.rol] = (porRol[it.rol] || 0) + 1;
        return res.json({
          ok: true, validado: true,
          total: listos.length,
          resumen: Object.entries(porRol).map(([rol, n]) => ({ rol, n })),
        });
      }

      // 6) Todo válido → dar de alta en una transacción.
      const creador = ctx.membresia_id ?? null;
      const cliente = await pool.connect();
      const resultados = [];
      try {
        await cliente.query("BEGIN");
        for (const item of listos) {
          const d = item.dato;
          const perfilDefecto = item.rol === "capturista" ? "brigadista" : "coord_territorial";
          const r = await cliente.query(
            `SELECT ${SCHEMA}.alta_capturista($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,NULL,$12) AS r`,
            [ctx.cliente_id ?? null, ctx.campana_id, ctx.ambito_id,
             d.nombre, d.apellido_pat, d.apellido_mat || null, d.telefono || null,
             perfilDefecto, item.seccionIds, item.reportaA, item.rol, creador]
          );
          const salida = r.rows[0].r;
          if (!salida.ok) {
            await cliente.query("ROLLBACK");
            return res.status(422).json({ ok: false, errores: [`Fila ${item.nfila}: ${salida.error}`] });
          }
          resultados.push({
            nombre: salida.nombre,
            telefono: d.telefono || "",
            rol: item.rol,
            codigo: salida.codigo,
            alcance: salida.alcance,
          });
        }
        await cliente.query("COMMIT");
      } catch (e) {
        await cliente.query("ROLLBACK");
        throw e;
      } finally {
        cliente.release();
      }

      // 7) Devolver los códigos (JSON + CSV listo para descargar y repartir)
      const csvSalida = [
        "Nombre,Teléfono,Rol,Código,Alcance",
        ...resultados.map((r) =>
          `"${r.nombre}","${r.telefono}","${r.rol}","${r.codigo}","${r.alcance}"`),
      ].join("\n");

      res.json({ ok: true, total: resultados.length, capturistas: resultados, csv_codigos: csvSalida });
    } catch (e) {
      console.error("✗ alta-csv:", e.message);
      res.status(500).json({ ok: false, error: "Error al procesar el archivo" });
    }
  }
);

// — Endpoint: lista de capturistas (directorio para desambiguar) —
// Devuelve todos los capturistas de la campaña con datos que los distinguen:
// nombre, código, teléfono, perfil, alcance (nº de secciones o "todo el ámbito"),
// y de quién dependen (coordinador). El front filtra/busca sobre esto.
router.get("/capturistas",
  requiereAuth, requierePermiso("dar_alta"),
  async (req, res) => {
    const cc = await resolverCampana(req.contexto);
    if (!cc) return res.status(400).json({ ok: false, error: "No hay campaña activa para tu ámbito" });
    const ctx = { ...req.contexto, campana_id: cc.campana_id, ambito_id: cc.ambito_id };
    try {
      const r = await pool.query(
        `SELECT m.id AS membresia_id, u.nombre, u.activo,
                m.codigo_acceso AS codigo, m.perfil, m.rol_sistema, m.telefono,
                (SELECT count(*) FROM ${SCHEMA}.membresia_seccion ms WHERE ms.membresia_id = m.id) AS n_secciones,
                coord.nombre AS coordinador
           FROM ${SCHEMA}.membresia m
           JOIN ${SCHEMA}.usuarios u ON u.id = m.usuario_id
           LEFT JOIN ${SCHEMA}.membresia mc ON mc.id = m.reporta_a
           LEFT JOIN ${SCHEMA}.usuarios coord ON coord.id = mc.usuario_id
          WHERE m.campana_id = $1 AND m.producto = 'campanas'
            AND m.codigo_acceso IS NOT NULL
          ORDER BY u.nombre`,
        [ctx.campana_id]
      );
      const capturistas = r.rows.map((x) => ({
        membresia_id: x.membresia_id,
        nombre: x.nombre,
        codigo: x.codigo,
        telefono: x.telefono || "",
        perfil: x.perfil,
        rol_sistema: x.rol_sistema,
        alcance: Number(x.n_secciones) > 0 ? `${x.n_secciones} secciones` : "Todo el ámbito",
        coordinador: x.coordinador || "—",
        activo: x.activo,
      }));
      res.json({ ok: true, total: capturistas.length, capturistas });
    } catch (e) {
      console.error("✗ capturistas:", e.message);
      res.status(500).json({ ok: false, error: "Error al cargar la lista" });
    }
  }
);

// — Endpoint: alta individual (uno por uno) —
// Modelo de jerarquía: recibe el ROL a asignar; valida que el creador pueda crearlo
// (lo hace la función alta_capturista con p_creador_membresia) y ancla la pertenencia.
router.post("/alta-individual",
  requiereAuth, requierePermiso("dar_alta"),
  async (req, res) => {
    const cc = await resolverCampana(req.contexto);
    if (!cc) return res.status(400).json({ ok: false, error: "No hay campaña activa para tu ámbito" });
    const ctx = { ...req.contexto, campana_id: cc.campana_id, ambito_id: cc.ambito_id };
    const b = req.body || {};
    if (!b.nombre || !b.apellido_pat || !b.rol) {
      return res.status(400).json({ ok: false, error: "Faltan nombre, apellido paterno o rol" });
    }
    try {
      // Secciones: solo se resuelven para capturista (los demás son ámbito completo).
      let seccionIds = null;
      if (b.rol === "capturista" && b.secciones && String(b.secciones).trim()) {
        const exp = expandeSecciones(b.secciones);
        if (exp.error) return res.status(422).json({ ok: false, error: exp.error });
        const mapa = new Map(
          (await pool.query(`SELECT seccion, seccion_id FROM ${SCHEMA}.secciones_de_ambito($1)`, [ctx.ambito_id]))
            .rows.map((r) => [Number(r.seccion), r.seccion_id])
        );
        const noValidas = exp.secciones.filter((s) => !mapa.has(s));
        if (noValidas.length) return res.status(422).json({ ok: false, error: `Secciones fuera del ámbito: ${noValidas.join(", ")}` });
        seccionIds = exp.secciones.map((s) => mapa.get(s));
      }

      // Perfil por defecto (ya no se elige; el rol manda). Uno neutro por rol.
      const perfilDefecto = b.rol === "capturista" ? "brigadista"
        : b.rol === "coordinador" ? "coord_territorial" : "coord_territorial";

      // La membresía del creador (para pertenencia + validación de jerarquía).
      const creador = ctx.membresia_id ?? null;

      const r = await pool.query(
        `SELECT ${SCHEMA}.alta_capturista($1,$2,$3,$4,$5,$6,$7,$8,$9,NULL,$10,NULL,$11) AS r`,
        [ctx.cliente_id ?? null, ctx.campana_id, ctx.ambito_id,
         b.nombre, b.apellido_pat, b.apellido_mat || null, b.telefono || null,
         perfilDefecto, seccionIds, b.rol, creador]
      );
      const salida = r.rows[0].r;
      if (!salida.ok) return res.status(422).json(salida); // p.ej. "un coordinador no puede crear admin"
      // Fase 1: si el rol entra al tablero (coordinador, admin de cliente), se le genera
      // usuario y contraseña. Se devuelven UNA sola vez para entregarlos a la persona.
      let acceso_tablero = null;
      if (salida.usuario_id && (await rolUsaTablero(pool, b.rol))) {
        acceso_tablero = await asignarContrasena(pool, salida.usuario_id);
      }
      res.json({ ok: true, ...salida, acceso_tablero,
        nombre: `${b.nombre} ${b.apellido_pat} ${b.apellido_mat || ""}`.trim() });
    } catch (e) {
      console.error("✗ alta-individual:", e.message);
      res.status(500).json({ ok: false, error: "No se pudo dar de alta" });
    }
  }
);

// — Endpoint: qué roles puede crear el usuario actual (para vista diferenciada) —
// Devuelve la lista de roles asignables según el rol del usuario en sesión.
router.get("/roles-asignables",
  requiereAuth, requierePermiso("dar_alta"),
  async (req, res) => {
    const cc = await resolverCampana(req.contexto);
    if (!cc) return res.status(400).json({ ok: false, error: "No hay campaña activa para tu ámbito" });
    const miRol = req.contexto?.rol_sistema;
    try {
      const r = await pool.query(
        `SELECT rol_creable AS clave, nombre, orden FROM ${SCHEMA}.roles_que_puede_crear($1)`,
        [miRol]
      );
      res.json({ ok: true, mi_rol: miRol, roles: r.rows });
    } catch (e) {
      console.error("✗ roles-asignables:", e.message);
      res.status(500).json({ ok: false, error: "Error al cargar roles" });
    }
  }
);

// — Endpoint: cambiar el rol de una persona ya registrada —
// Valida que el rol nuevo sea uno que el usuario en sesión pueda asignar (jerarquía).
router.post("/cambiar-rol",
  requiereAuth, requierePermiso("dar_alta"),
  async (req, res) => {
    const cc = await resolverCampana(req.contexto);
    if (!cc) return res.status(400).json({ ok: false, error: "No hay campaña activa para tu ámbito" });
    const miRol = req.contexto?.rol_sistema;
    const { membresia_id, rol_nuevo } = req.body || {};
    if (!membresia_id || !rol_nuevo) {
      return res.status(400).json({ ok: false, error: "Faltan datos (membresía o rol)" });
    }
    try {
      // ¿Puedo asignar ese rol? (según lo que mi rol puede crear)
      const asignables = new Set(
        (await pool.query(`SELECT rol_creable FROM ${SCHEMA}.roles_que_puede_crear($1)`, [miRol]))
          .rows.map((r) => r.rol_creable)
      );
      if (!asignables.has(rol_nuevo)) {
        return res.status(403).json({ ok: false, error: `No puedes asignar el rol "${rol_nuevo}"` });
      }
      // La membresía debe ser de la misma campaña (no tocar gente de otra campaña).
      const m = await pool.query(
        `SELECT id, campana_id, rol_sistema FROM ${SCHEMA}.membresia WHERE id = $1`, [membresia_id]
      );
      if (!m.rows.length) return res.status(404).json({ ok: false, error: "Persona no encontrada" });
      if (Number(m.rows[0].campana_id) !== Number(cc.campana_id)) {
        return res.status(403).json({ ok: false, error: "Esa persona no es de tu campaña" });
      }
      await pool.query(`UPDATE ${SCHEMA}.membresia SET rol_sistema = $1 WHERE id = $2`,
        [rol_nuevo, membresia_id]);
      res.json({ ok: true, membresia_id, rol_nuevo, rol_anterior: m.rows[0].rol_sistema });
    } catch (e) {
      console.error("✗ cambiar-rol:", e.message);
      res.status(500).json({ ok: false, error: "No se pudo cambiar el rol" });
    }
  }
);

export default router;
