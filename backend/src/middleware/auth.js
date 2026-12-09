// middleware/auth.js
// Protege los routers. Lee la cookie de sesión, verifica la firma y deja
// los datos del usuario en req.usuario para el resto de la cadena.
import { verificarToken, COOKIE_NOMBRE } from "../auth/token.js";
import { pool, SCHEMA } from "../db.js";

/** Extrae la cookie sin depender de cookie-parser. */
function leerCookie(req, nombre) {
  const crudo = req.headers.cookie;
  if (!crudo) return null;
  for (const parte of crudo.split(";")) {
    const i = parte.indexOf("=");
    if (i === -1) continue;
    if (parte.slice(0, i).trim() === nombre) {
      return decodeURIComponent(parte.slice(i + 1).trim());
    }
  }
  return null;
}

/** Exige sesión válida. Responde 401 si no la hay. */
export function requiereAuth(req, res, next) {
  const payload = verificarToken(leerCookie(req, COOKIE_NOMBRE));
  if (!payload) {
    return res.status(401).json({ ok: false, error: "No autenticado" });
  }
  req.usuario = {
    id: payload.sub,
    usuario: payload.usuario,
    rol: payload.rol,
    municipio_id: payload.municipio_id,
    via: payload.via, // 'campo' = sesión abierta con código en la app de campo (bloque 8b)
  };
  next();
}

/**
 * Exige uno de los roles indicados. Se usa después de requiereAuth:
 *   router.get("/ruta", requiereAuth, requiereRol("admin"), handler)
 * (Rol GLOBAL del usuario — se conserva para Gestión y la administración de usuarios.)
 */
export function requiereRol(...roles) {
  return (req, res, next) => {
    if (!req.usuario) {
      return res.status(401).json({ ok: false, error: "No autenticado" });
    }
    if (!roles.includes(req.usuario.rol)) {
      return res.status(403).json({ ok: false, error: "Sin permisos para esta acción" });
    }
    next();
  };
}

/**
 * Quién edita qué (fase 5f, decisión de José): los coordinadores editan solo el módulo
 * de Territorio (planeación, metas, movilización y rutas); todo lo demás —Agenda,
 * Control Legal, Encuestas, Focus groups, Digital, Estrategia y la configuración de la
 * campaña— lo edita el admin de la campaña (permiso 'configurar') o el superusuario.
 * Capturar en campo sigue con su propio permiso ('capturar').
 */
export const PERMISO_TERRITORIO = "editar";
export const PERMISO_MODULOS = "configurar";

/**
 * Por qué no hay acceso (motivo de core.usuario_permisos). En Administración, el
 * superusuario puede desactivar un cliente o archivar una campaña:
 *   · cliente inactivo  → su equipo no entra a ninguna de sus campañas;
 *   · campaña «oculta»  → su equipo no la ve ni entra;
 *   · campaña archivada → nadie captura ni edita (solo se consulta), ni el superusuario.
 */
export const MENSAJE_SIN_ACCESO = {
  cliente_inactivo: "El acceso de este cliente está suspendido. Habla con el administrador del sistema.",
  campana_oculta: "Esta campaña está archivada y ya no está disponible.",
  campana_archivada: "La campaña está archivada: solo se puede consultar. Para volver a capturar o editar hay que reactivarla en Administración.",
};

/**
 * Autorización por CAMPAÑA para el panel de Campañas (modelo de roles nuevo).
 * Se usa después de requiereAuth:
 *   router.post("/ruta", requiereAuth, requierePermiso("editar"), handler)
 *
 * Resuelve el permiso EFECTIVO del usuario sobre la campaña ACTIVA (considera
 * membresía directa, alcance de cliente y superusuario) vía core.usuario_permisos.
 * La campaña activa se toma, en orden, de: header 'x-campana-id', query o body.
 *
 * Deja el contexto resuelto en req.contexto = { campana_id, rol_sistema, permisos, ambito_id, ... }.
 *
 * @param {string|null} permiso  clave requerida: 'capturar'|'consultar'|'editar'|'configurar'|'administrar'.
 *                               Si es null, solo exige que el usuario tenga acceso a la campaña.
 */
export function requierePermiso(permiso = null) {
  return async (req, res, next) => {
    if (!req.usuario) {
      return res.status(401).json({ ok: false, error: "No autenticado" });
    }
    const campanaId = parseInt(
      req.headers["x-campana-id"] || req.query?.campana_id || req.body?.campana_id,
      10
    );
    if (!campanaId) {
      return res.status(400).json({ ok: false, error: "Falta la campaña activa" });
    }
    try {
      const r = await pool.query(
        `SELECT ${SCHEMA}.usuario_permisos($1, $2) AS ctx`,
        [req.usuario.id, campanaId]
      );
      const ctx = r.rows[0]?.ctx;
      if (!ctx?.tiene_acceso) {
        return res.status(403).json({ ok: false, error: MENSAJE_SIN_ACCESO[ctx?.motivo] || "Sin acceso a esta campaña", motivo: ctx?.motivo });
      }
      if (permiso && !ctx.permisos?.[permiso]) {
        // Campaña archivada: solo se consulta (core.usuario_permisos quita las escrituras).
        if (ctx.solo_lectura) {
          return res.status(403).json({ ok: false, error: MENSAJE_SIN_ACCESO.campana_archivada, motivo: "campana_archivada" });
        }
        return res.status(403).json({ ok: false, error: "Sin permiso para esta acción" });
      }
      req.contexto = { campana_id: campanaId, ...ctx };
      next();
    } catch (err) {
      console.error("✗ requierePermiso:", err.message);
      res.status(500).json({ ok: false, error: "Error de autorización" });
    }
  };
}

/**
 * Adjunta el usuario si hay sesión, pero NO bloquea si no la hay.
 * Útil para rutas que cambian de comportamiento según haya o no sesión.
 */
export function sesionOpcional(req, _res, next) {
  const payload = verificarToken(leerCookie(req, COOKIE_NOMBRE));
  if (payload) {
    req.usuario = {
      id: payload.sub,
      usuario: payload.usuario,
      rol: payload.rol,
      municipio_id: payload.municipio_id,
      via: payload.via, // 'campo' = sesión abierta con código en la app de campo (bloque 8b)
    };
  }
  next();
}

/**
 * ¿El usuario es superusuario (o admin global, por compatibilidad)? Se lee de la base,
 * no del token, para que quitar el permiso surta efecto de inmediato.
 * Mismo criterio que core.usuario_permisos: es_superusuario OR rol = 'admin', y activo.
 */
export async function esSuperusuarioBD(usuarioId) {
  if (!usuarioId) return false;
  const r = await pool.query(
    `SELECT (es_superusuario OR rol = 'admin') AS ok FROM ${SCHEMA}.usuarios WHERE id = $1 AND activo`,
    [usuarioId]
  );
  return r.rows[0]?.ok === true;
}

/**
 * Exige superusuario (fase 5: alta de clientes y campañas). Se usa después de requiereAuth.
 *   router.post("/admin/...", requiereAuth, requiereSuperusuario, handler)
 */
export async function requiereSuperusuario(req, res, next) {
  if (!req.usuario) return res.status(401).json({ ok: false, error: "No autenticado" });
  try {
    if (!(await esSuperusuarioBD(req.usuario.id))) {
      return res.status(403).json({ ok: false, error: "Solo el superusuario puede hacer esto" });
    }
    next();
  } catch (err) {
    console.error("✗ requiereSuperusuario:", err.message);
    res.status(500).json({ ok: false, error: "Error de autorización" });
  }
}
