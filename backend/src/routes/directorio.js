// routes/directorio.js
// Acciones sobre la tabla de personas (directorio): listar con todos los campos,
// editar, eliminar (baja lógica), activar/inactivar, y versiones en lote.
// Todo respeta la jerarquía: solo se toca a quien el rol del usuario puede ver/asignar.
import { Router } from "express";
import { pool, SCHEMA } from "../db.js";
import { requiereAuth, requierePermiso } from "../middleware/auth.js";
import { asignarContrasena, rolUsaTablero } from "../lib/credenciales.js";
import { resolverCasillas } from "../lib/casillas.js";
import { rolEfectivo } from "../lib/roles.js";

const router = Router();

// La campaña es la elegida por el usuario (cabecera x-campana-id), ya validada por
// requierePermiso; el ámbito sale de esa campaña. Los datos son de la campaña, nunca
// del ámbito: dos clientes pueden trabajar el mismo ámbito. Devuelve null si no hay campaña.
async function resolverCampana(ctx) {
  const campanaId = ctx?.campana_id ?? null;
  return campanaId ? { campana_id: campanaId, ambito_id: ctx?.ambito_id ?? null } : null;
}

// ¿El usuario puede tocar (ver/editar) a alguien con este rol? (roles por debajo del suyo)
async function puedeTocarRol(miRol, rolObjetivo) {
  const r = await pool.query(
    `SELECT (SELECT orden FROM ${SCHEMA}.rol_sistema WHERE clave=$2)
          < (SELECT orden FROM ${SCHEMA}.rol_sistema WHERE clave=$1) AS ok`,
    [miRol, rolObjetivo]
  );
  return r.rows[0]?.ok === true;
}

// — Tabla del directorio (todos los campos, filtrada por nivel) —
router.get("/directorio",
  requiereAuth, requierePermiso("dar_alta"),
  async (req, res) => {
    const cc = await resolverCampana(req.contexto);
    if (!cc) return res.status(400).json({ ok: false, error: "No hay campaña activa para tu ámbito" });
    const miRol = rolEfectivo(req.contexto);
    try {
      const r = await pool.query(
        `SELECT * FROM ${SCHEMA}.directorio($1, $2)`, [cc.campana_id, miRol]
      );
      // Resumen por rol para las tarjetas de arriba.
      const resumen = {};
      for (const row of r.rows) if (!row.eliminado) resumen[row.rol] = (resumen[row.rol] || 0) + 1;
      res.json({ ok: true, personas: r.rows, resumen });
    } catch (e) {
      console.error("✗ directorio:", e.message);
      res.status(500).json({ ok: false, error: "Error al cargar el directorio" });
    }
  }
);

// — Editar: nombre, rol, superior, secciones y casillas que representa —
router.post("/directorio/editar",
  requiereAuth, requierePermiso("dar_alta"),
  async (req, res) => {
    const cc = await resolverCampana(req.contexto);
    if (!cc) return res.status(400).json({ ok: false, error: "No hay campaña activa" });
    const miRol = rolEfectivo(req.contexto);
    const { membresia_id, nombre, rol_nuevo, superior_id, secciones, casillas } = req.body || {};
    if (!membresia_id) return res.status(400).json({ ok: false, error: "Falta la persona" });

    const cliente = await pool.connect();
    try {
      await cliente.query("BEGIN");
      const m = (await cliente.query(
        `SELECT m.*, u.id AS uid FROM ${SCHEMA}.membresia m JOIN ${SCHEMA}.usuarios u ON u.id=m.usuario_id
          WHERE m.id=$1 AND m.campana_id=$2`, [membresia_id, cc.campana_id])).rows[0];
      if (!m) { await cliente.query("ROLLBACK"); return res.status(404).json({ ok: false, error: "No encontrada" }); }

      // ¿Puedo tocar a esta persona? (su rol debe estar por debajo del mío)
      if (!(await puedeTocarRol(miRol, m.rol_sistema))) {
        await cliente.query("ROLLBACK"); return res.status(403).json({ ok: false, error: "No puedes editar a esta persona" });
      }

      // Nombre (normalizado por la base con normaliza_nombre al concatenar)
      if (nombre != null && nombre.trim()) {
        const nn = (await cliente.query(`SELECT ${SCHEMA}.normaliza_nombre($1) AS n`, [nombre])).rows[0].n;
        if (nn) await cliente.query(`UPDATE ${SCHEMA}.usuarios SET nombre=$1 WHERE id=$2`, [nn, m.uid]);
      }

      // Rol (validar que puedo asignarlo)
      if (rol_nuevo && rol_nuevo !== m.rol_sistema) {
        const asignable = (await cliente.query(
          `SELECT 1 FROM ${SCHEMA}.roles_que_puede_crear($1) WHERE rol_creable=$2`, [miRol, rol_nuevo])).rows.length;
        if (!asignable) { await cliente.query("ROLLBACK"); return res.status(403).json({ ok: false, error: `No puedes asignar el rol ${rol_nuevo}` }); }
        await cliente.query(`UPDATE ${SCHEMA}.membresia SET rol_sistema=$1 WHERE id=$2`, [rol_nuevo, membresia_id]);
      }

      // Superior
      if (superior_id !== undefined) {
        await cliente.query(`UPDATE ${SCHEMA}.membresia SET reporta_a=$1 WHERE id=$2`, [superior_id || null, membresia_id]);
      }

      // Secciones (reemplazo completo). Solo tiene sentido para capturista.
      if (secciones !== undefined) {
        await cliente.query(`DELETE FROM ${SCHEMA}.membresia_seccion WHERE membresia_id=$1`, [membresia_id]);
        if (Array.isArray(secciones) && secciones.length) {
          // Validar contra el ámbito
          const mapa = new Map((await cliente.query(
            `SELECT seccion, seccion_id FROM ${SCHEMA}.secciones_de_ambito($1)`, [cc.ambito_id]))
            .rows.map((x) => [Number(x.seccion), x.seccion_id]));
          for (const s of secciones) {
            if (mapa.has(Number(s)))
              await cliente.query(`INSERT INTO ${SCHEMA}.membresia_seccion (membresia_id, seccion_id, es_principal) VALUES ($1,$2,false) ON CONFLICT DO NOTHING`,
                [membresia_id, mapa.get(Number(s))]);
          }
        }
      }

      // Casillas que representa (reemplazo completo). Solo capturistas: una casilla =
      // representante de casilla, varias = general. Si deja de ser capturista, se le quitan.
      const rolFinal = rol_nuevo || m.rol_sistema;
      let representa = undefined;
      if (casillas !== undefined || (rolFinal !== "capturista" && m.rol_sistema === "capturista")) {
        let claves = [];
        if (rolFinal === "capturista" && casillas != null && String(casillas).trim()) {
          const rc = await resolverCasillas(cliente, cc.ambito_id, casillas);
          if (rc.errores.length) {
            await cliente.query("ROLLBACK");
            return res.status(422).json({ ok: false, error: `Casillas: ${rc.errores.join("; ")}` });
          }
          claves = rc.claves;
        }
        representa = (await cliente.query(`SELECT ${SCHEMA}.representante_asignar($1, $2::text[]) AS r`,
          [membresia_id, claves])).rows[0]?.r;
      }

      await cliente.query("COMMIT");
      res.json({ ok: true, ...(representa ? { representa } : {}) });
    } catch (e) {
      await cliente.query("ROLLBACK");
      console.error("✗ editar:", e.message);
      res.status(500).json({ ok: false, error: "No se pudo editar" });
    } finally {
      cliente.release();
    }
  }
);

// — Contraseña del tablero (fase 1): generar o restablecer —
// Solo para personas de ESTA campaña cuyo rol entra al tablero (coordinador, admin de
// cliente) y que estén por debajo del rol de quien la genera. La contraseña se devuelve
// una sola vez; la anterior deja de funcionar. Los capturistas siguen con su código.
router.post("/directorio/contrasena",
  requiereAuth, requierePermiso("dar_alta"),
  async (req, res) => {
    const cc = await resolverCampana(req.contexto);
    if (!cc) return res.status(400).json({ ok: false, error: "No hay campaña activa" });
    const membresiaId = parseInt(req.body?.membresia_id, 10);
    if (!Number.isInteger(membresiaId)) return res.status(400).json({ ok: false, error: "Falta la persona" });
    try {
      const m = (await pool.query(
        `SELECT m.usuario_id, m.rol_sistema, u.nombre
           FROM ${SCHEMA}.membresia m JOIN ${SCHEMA}.usuarios u ON u.id = m.usuario_id
          WHERE m.id = $1 AND m.campana_id = $2 AND m.eliminado IS NOT TRUE AND m.activo`,
        [membresiaId, cc.campana_id])).rows[0];
      if (!m) return res.status(404).json({ ok: false, error: "La persona no existe o está inactiva en esta campaña" });
      if (!(await rolUsaTablero(pool, m.rol_sistema))) {
        return res.status(422).json({ ok: false, error: "Este rol entra con código de acceso, no con contraseña" });
      }
      if (!(await puedeTocarRol(rolEfectivo(req.contexto), m.rol_sistema))) {
        return res.status(403).json({ ok: false, error: "No puedes cambiar la contraseña de alguien de tu mismo nivel o superior" });
      }
      const cred = await asignarContrasena(pool, m.usuario_id);
      res.json({ ok: true, nombre: m.nombre, ...cred });
    } catch (e) {
      console.error("✗ contrasena:", e.message);
      res.status(500).json({ ok: false, error: "No se pudo generar la contraseña" });
    }
  }
);

// Personas que el usuario en sesión puede tocar: de ESTA campaña y de un rol por debajo del
// suyo (el superusuario, a todos). Devuelve null si alguna no cumple.
async function idsTocables(campanaId, miRol, lista) {
  const ids = lista.map((x) => parseInt(x, 10)).filter(Number.isInteger);
  if (ids.length !== lista.length) return null;
  const r = await pool.query(
    `SELECT count(*)::int AS n FROM ${SCHEMA}.membresia m
       JOIN ${SCHEMA}.rol_sistema rs ON rs.clave = m.rol_sistema
      WHERE m.id = ANY($1::int[]) AND m.campana_id = $2
        AND rs.orden < (SELECT orden FROM ${SCHEMA}.rol_sistema WHERE clave = $3)`,
    [ids, campanaId, miRol]);
  return r.rows[0].n === new Set(ids).size ? ids : null;
}

// — Activar / inactivar (reversible, no borra) —
router.post("/directorio/estado",
  requiereAuth, requierePermiso("dar_alta"),
  async (req, res) => {
    const cc = await resolverCampana(req.contexto);
    if (!cc) return res.status(400).json({ ok: false, error: "No hay campaña activa" });
    const { ids, activo } = req.body || {};
    const lista = Array.isArray(ids) ? ids : [ids];
    if (!lista.length) return res.status(400).json({ ok: false, error: "Sin personas" });
    try {
      if (!(await idsTocables(cc.campana_id, rolEfectivo(req.contexto), lista))) {
        return res.status(403).json({ ok: false, error: "No puedes cambiar a alguien de tu mismo nivel o superior, ni de otra campaña" });
      }
      await pool.query(
        `UPDATE ${SCHEMA}.membresia SET activo=$1 WHERE id = ANY($2::int[]) AND campana_id=$3 AND eliminado IS NOT TRUE`,
        [activo === true, lista, cc.campana_id]);
      // Reflejar en usuarios también.
      await pool.query(
        `UPDATE ${SCHEMA}.usuarios SET activo=$1 WHERE id IN (
           SELECT usuario_id FROM ${SCHEMA}.membresia WHERE id = ANY($2::int[]))`,
        [activo === true, lista]);
      res.json({ ok: true, afectados: lista.length });
    } catch (e) {
      console.error("✗ estado:", e.message);
      res.status(500).json({ ok: false, error: "No se pudo cambiar el estado" });
    }
  }
);

// — Eliminar (baja lógica) con reasignación opcional de subordinados —
router.post("/directorio/eliminar",
  requiereAuth, requierePermiso("dar_alta"),
  async (req, res) => {
    const cc = await resolverCampana(req.contexto);
    if (!cc) return res.status(400).json({ ok: false, error: "No hay campaña activa" });
    const { ids, reasignar_a } = req.body || {};
    const lista = Array.isArray(ids) ? ids : [ids];
    if (!lista.length) return res.status(400).json({ ok: false, error: "Sin personas" });
    try {
      if (!(await idsTocables(cc.campana_id, rolEfectivo(req.contexto), lista))) {
        return res.status(403).json({ ok: false, error: "No puedes eliminar a alguien de tu mismo nivel o superior, ni de otra campaña" });
      }
      if (reasignar_a != null) {
        const destino = await pool.query(
          `SELECT 1 FROM ${SCHEMA}.membresia WHERE id = $1 AND campana_id = $2 AND activo AND eliminado IS NOT TRUE`,
          [reasignar_a, cc.campana_id]);
        if (!destino.rows.length) return res.status(422).json({ ok: false, error: "La persona a quien se reasigna no es de esta campaña" });
      }
      let reasignados = 0;
      for (const id of lista) {
        const r = await pool.query(`SELECT ${SCHEMA}.eliminar_membresia($1, $2) AS r`, [id, reasignar_a ?? null]);
        reasignados += r.rows[0].r?.reasignados || 0;
      }
      res.json({ ok: true, eliminados: lista.length, reasignados });
    } catch (e) {
      console.error("✗ eliminar:", e.message);
      res.status(500).json({ ok: false, error: "No se pudo eliminar" });
    }
  }
);

// — Cuántos subordinados tienen ciertas personas (para avisar al borrar) —
router.post("/directorio/subordinados",
  requiereAuth, requierePermiso("dar_alta"),
  async (req, res) => {
    const { ids } = req.body || {};
    const lista = Array.isArray(ids) ? ids : [ids];
    if (!lista.length) return res.json({ ok: true, total: 0 });
    try {
      const r = await pool.query(
        `SELECT count(*)::int AS n FROM ${SCHEMA}.membresia WHERE reporta_a = ANY($1::int[]) AND eliminado IS NOT TRUE`,
        [lista]);
      res.json({ ok: true, total: r.rows[0].n });
    } catch (e) {
      res.status(500).json({ ok: false, error: "Error" });
    }
  }
);

export default router;
