import { useState, useEffect } from "react";

/*
 * useIdentidad — carga la identidad gráfica y la aplica como variables CSS,
 * para login, home de gestión, campañas, monitoreo y captura. Dinámico por cliente.
 *
 * SIN PARPADEO (Opción B): la app NO renderiza contenido con marca hasta que
 * `cargando` sea false. Así nunca se ve el fallback GAM antes de la identidad real.
 * Devuelve { identidad, cargando, error }; el consumidor espera a !cargando.
 *
 * Orden de resolución de la clave:
 *   0) campanaId (campaña elegida en el tablero, con sesión): la marca del cliente de ESA
 *      campaña; así el superusuario ve la del cliente que abre.
 *   1) sesion:true (usuario logueado)  2) ?cliente=N / clienteId
 *   2b) enlace de entrada del cliente en la ruta: /inteli_datos/<ámbito>-<id cliente> (p. ej. dl30-8)
 *   3) ?municipio=N / municipioId      4) sesión por defecto
 *
 * La identidad trae 'origen': 'cliente' (Administración → Identidad gráfica) o 'ambito'
 * (respaldo). esMarcaCliente() dice si se muestran el logo y el nombre visible.
 *
 * Fija en :root: --ident-primario, --ident-secundario, --ident-login,
 * --ident-acento, --ident-fuente. El CSS las consume con fallback.
 */

const API = import.meta.env.VITE_API_URL || "http://localhost:3001";
const BASE = import.meta.env.BASE_URL;

/**
 * Resuelve la ruta de una imagen de identidad. Las de la marca original son relativas
 * al frontend ("marca/…") y se les antepone BASE_URL; las subidas desde Administración
 * (fase 5) llegan absolutas ("/uploads/…" o "https://…") y se usan tal cual.
 */
export function rutaAsset(u) {
  if (!u) return null;
  return /^(https?:)?\/\//i.test(u) || u.startsWith("/") || u.startsWith("data:") ? u : BASE + u;
}

export function municipioDesdeURL() {
  const p = new URLSearchParams(window.location.search).get("municipio");
  const n = parseInt(p, 10);
  return Number.isFinite(n) && n > 0 ? n : null;
}
export function clienteDesdeURL() {
  const p = new URLSearchParams(window.location.search).get("cliente");
  const n = parseInt(p, 10);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/**
 * Enlace de entrada del cliente: primer tramo de la ruta tras la base, con forma <ámbito>-<id cliente>
 * (p. ej. /inteli_datos/dl30-8 o /inteli_datos/dl30-8/campo). null si la URL no trae enlace.
 */
export function enlaceDesdeURL() {
  if (typeof window === "undefined") return null;
  let ruta = window.location.pathname;
  if (ruta.startsWith(BASE)) ruta = ruta.slice(BASE.length);
  const tramo = decodeURIComponent(ruta.split("/").filter(Boolean)[0] || "").toLowerCase();
  return /^[a-z0-9]{1,30}-[0-9]{1,9}$/.test(tramo) ? tramo : null;
}

function cargarFuente(url, familia) {
  if (familia) {
    document.documentElement.style.setProperty(
      "--ident-fuente", `'${familia}', system-ui, sans-serif`);
  }
  if (!url) return;
  const id = "ident-fuente-link";
  let link = document.getElementById(id);
  if (!link) {
    link = document.createElement("link");
    link.id = id; link.rel = "stylesheet";
    document.head.appendChild(link);
  }
  if (link.href !== url) link.href = url;
}

/** ¿La identidad es la marca propia del cliente (y no el respaldo por ámbito)? */
export function esMarcaCliente(ide) {
  return ide?.origen === "cliente";
}

function aplicarIdentidad(ide) {
  if (!ide) return;
  const root = document.documentElement;
  // Al cambiar de campaña (y de cliente) se quita lo que la identidad nueva no trae,
  // para que no se quede el color del cliente anterior.
  const fijar = (variable, valor) => valor ? root.style.setProperty(variable, valor) : root.style.removeProperty(variable);
  fijar("--ident-primario", ide.color_primario);
  fijar("--ident-secundario", ide.color_secundario);
  fijar("--ident-login", ide.color_login);
  fijar("--ident-acento", ide.color_acento);
  if (ide.tipografia) cargarFuente(ide.tipografia_url, ide.tipografia);
  else root.style.removeProperty("--ident-fuente");
}

export function useIdentidad(opts) {
  const clienteId = typeof opts === "object" ? opts?.clienteId : null;
  const campanaId = typeof opts === "object" ? opts?.campanaId : null;
  const municipioId = typeof opts === "number" ? opts : opts?.municipioId;
  const forzarSesion = typeof opts === "object" ? opts?.sesion === true : false;

  const [identidad, setIdentidad] = useState(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState(null);

  const cli = clienteId ?? clienteDesdeURL();
  const enl = enlaceDesdeURL();
  const mun = municipioId ?? municipioDesdeURL();
  let query;
  if (campanaId) query = `campana=${campanaId}`;
  else if (forzarSesion) query = "sesion=1";
  else if (cli) query = `cliente=${cli}`;
  else if (enl) query = `enlace=${encodeURIComponent(enl)}`;
  else if (mun) query = `municipio=${mun}`;
  else query = "sesion=1";

  useEffect(() => {
    let vivo = true;
    setCargando(true);
    setError(null);

    fetch(`${API}/api/identidad?${query}`, { credentials: "include" })
      .then((r) => r.json())
      .then((d) => {
        if (!vivo) return;
        if (!d.ok) { setError(d.error || "sin identidad"); setCargando(false); return; }
        const ide = d.identidad;
        aplicarIdentidad(ide);
        setIdentidad({
          ...ide,
          logo_url: rutaAsset(ide.logo_url),
          logo_login_url: rutaAsset(ide.logo_login_url),
          textura_url: rutaAsset(ide.textura_url),
        });
        setCargando(false);
      })
      .catch(() => { if (vivo) { setError("red"); setCargando(false); } });

    return () => { vivo = false; };
  }, [query]);

  return { identidad, cargando, error };
}
