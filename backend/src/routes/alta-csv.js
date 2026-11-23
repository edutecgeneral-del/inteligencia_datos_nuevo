// routes/alta-csv.js
// Alta MASIVA de capturistas por CSV. Amigable para coordinadores (columnas legibles,
// no IDs). Modo ESTRICTO: si alguna fila tiene error, se rechaza TODO el archivo y se
// devuelven todos los errores; no se da de alta nada hasta que el archivo esté limpio.
//
// Flujo: parsear → validar todas las filas → si hay errores, devolverlos sin tocar la BD
//        → si todo OK, dar de alta todas (en una transacción) y devolver CSV con accesos (código o usuario + contraseña según el rol).
//
// Columnas esperadas (encabezado, insensible a may/min y acentos):
//   Nombre | Apellido paterno | Apellido materno | Teléfono | Correo | Rol | Secciones | Coordinador | Casillas
//   - Correo, Coordinador y Casillas son opcionales.
//   - Secciones: lista/rangos ("349-368", "349,360-365") o vacío = todo el ámbito.
//   - Casillas (solo capturistas): las que representa el día de la jornada. Una casilla =
//     representante de casilla; varias = representante general ("398-B", "398-B; 399-C1", "398").
import { Router } from "express";
import { pool, SCHEMA } from "../db.js";
import { requiereAuth, requierePermiso } from "../middleware/auth.js";

import { asignarContrasena, rolUsaTablero } from "../lib/credenciales.js";
import { cargarIndiceCasillas, resolverConIndice, resolverCasillas, alcanceRepresentante } from "../lib/casillas.js";
import { rolEfectivo, excedeLimiteAdmins } from "../lib/roles.js";

const router = Router();

// La campaña es la elegida por el usuario (cabecera x-campana-id), ya validada por
// requierePermiso; el ámbito sale de esa campaña. Los datos son de la campaña, nunca
// del ámbito: dos clientes pueden trabajar el mismo ámbito. Devuelve null si no hay campaña.
async function resolverCampana(ctx) {
  const campanaId = ctx?.campana_id ?? null;
  return campanaId ? { campana_id: campanaId, ambito_id: ctx?.ambito_id ?? null } : null;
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
  "casillas": "casillas",
  "casilla": "casillas",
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
      const miRol = rolEfectivo(ctx);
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

      // Casillas del ámbito (solo si alguna fila trae la columna con datos).
      const iCasillas = encabezados.indexOf("casillas");
      const indiceCasillas = iCasillas >= 0 && filas.slice(1).some((f) => String(f[iCasillas] ?? "").trim())
        ? await cargarIndiceCasillas(pool, ctx.ambito_id) : null;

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

        // Casillas que representa (opcional, solo capturista).
        let casillas = null;
        if (dato.casillas) {
          if (rol && rol !== "capturista") errores.push(`Fila ${nfila}: las casillas solo se asignan a capturistas (representantes)`);
          else if (indiceCasillas) {
            const rc = resolverConIndice(indiceCasillas, dato.casillas);
            if (rc.errores.length) rc.errores.forEach((e) => errores.push(`Fila ${nfila}: casilla ${e}`));
            else casillas = rc.claves;
          }
        }

        listos.push({ nfila, dato, rol, seccionIds, reportaA, casillas });
      }

      // 5) Modo ESTRICTO
      // Límite de admins del cliente (si el archivo trae admins de cliente).
      const nAdmins = listos.filter((it) => it.rol === "admin_cliente").length;
      if (nAdmins && ctx.cliente_id != null) {
        const lim = await excedeLimiteAdmins(pool, ctx.cliente_id, nAdmins);
        if (lim) errores.push(`${lim}: el archivo trae ${nAdmins} admin(s) de cliente`);
      }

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
          representantes: {
            casilla: listos.filter((it) => it.casillas?.length === 1).length,
            general: listos.filter((it) => it.casillas?.length > 1).length,
          },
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
          if (item.casillas?.length) {
            await cliente.query(`SELECT ${SCHEMA}.representante_asignar($1, $2::text[])`,
              [salida.membresia_id, item.casillas]);
          }
          resultados.push({
            usuario_id: salida.usuario_id,
            nombre: salida.nombre,
            telefono: d.telefono || "",
            rol: item.rol,
            codigo: salida.codigo,
            alcance: alcanceRepresentante(item.casillas) || salida.alcance,
          });
        }
        await cliente.query("COMMIT");
      } catch (e) {
        await cliente.query("ROLLBACK");
        throw e;
      } finally {
        cliente.release();
      }

      // 7) Accesos: los capturistas entran a la app de campo con su CÓDIGO; coordinadores y
      //    administradores entran al tablero con USUARIO y CONTRASEÑA (se genera aquí y solo
      //    viaja en esta respuesta, igual que en el alta individual).
      const usaTablero = {};
      for (const r of resultados) {
        if (!(r.rol in usaTablero)) usaTablero[r.rol] = await rolUsaTablero(pool, r.rol);
        if (usaTablero[r.rol] && r.usuario_id) {
          const cred = await asignarContrasena(pool, r.usuario_id);
          r.usuario = cred.usuario; r.password = cred.password;
        }
        delete r.usuario_id;
      }
      const NOMBRE_ROL = { capturista: "Capturista", coordinador: "Coordinador", admin_cliente: "Administrador" };
      const celda = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
      const csvSalida = [
        "Nombre,Teléfono,Rol,Cómo entra,Código (app de campo),Usuario (tablero),Contraseña (tablero),Alcance",
        ...resultados.map((r) => [
          r.nombre, r.telefono, NOMBRE_ROL[r.rol] || r.rol,
          r.password ? "Tablero con usuario y contraseña" : "App de campo con código",
          r.password ? "" : r.codigo, r.usuario || "", r.password || "", r.alcance,
        ].map(celda).join(",")),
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
      // ¿Puede quien está en sesión dar de alta ese rol? (el superusuario, a todos)
      const asignable = (await pool.query(
        `SELECT 1 FROM ${SCHEMA}.roles_que_puede_crear($1) WHERE rol_creable = $2`, [rolEfectivo(ctx), b.rol])).rows.length;
      if (!asignable) return res.status(403).json({ ok: false, error: `No puedes dar de alta el rol «${b.rol}»` });
      if (b.rol === "admin_cliente" && ctx.cliente_id != null) {
        const lim = await excedeLimiteAdmins(pool, ctx.cliente_id);
        if (lim) return res.status(422).json({ ok: false, error: lim });
      }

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

      // Casillas que representa (opcional, solo capturista).
      let casillas = null;
      if (b.casillas && String(b.casillas).trim()) {
        if (b.rol !== "capturista") return res.status(422).json({ ok: false, error: "Las casillas solo se asignan a capturistas (representantes)" });
        const rc = await resolverCasillas(pool, ctx.ambito_id, b.casillas);
        if (rc.errores.length) return res.status(422).json({ ok: false, error: `Casillas: ${rc.errores.join("; ")}` });
        casillas = rc.claves;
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
      if (casillas?.length) {
        await pool.query(`SELECT ${SCHEMA}.representante_asignar($1, $2::text[])`, [salida.membresia_id, casillas]);
        salida.alcance = alcanceRepresentante(casillas);
        salida.casillas = casillas;
      }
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
    const miRol = rolEfectivo(req.contexto);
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
    const miRol = rolEfectivo(req.contexto);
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
