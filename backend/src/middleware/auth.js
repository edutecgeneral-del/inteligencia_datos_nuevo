// middleware/auth.js
// Protege los routers. Lee la cookie de sesión, verifica la firma y deja
// los datos del usuario en req.usuario para el resto de la cadena.
import { verificarToken, COOKIE_NOMBRE } from "../auth/token.js";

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
  };
  next();
}

/**
 * Exige uno de los roles indicados. Se usa después de requiereAuth:
 *   router.get("/ruta", requiereAuth, requiereRol("admin"), handler)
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
    };
  }
  next();
}
