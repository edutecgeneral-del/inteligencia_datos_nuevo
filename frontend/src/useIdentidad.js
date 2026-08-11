import { useState, useEffect } from "react";

/*
 * useIdentidad — carga la identidad gráfica del municipio y la aplica como
 * variables CSS, para que login, home de gestión y home de campañas se pinten
 * con el logo/colores/textura del municipio correcto. Nada hardcodeado.
 *
 * ¿Qué municipio?  (en este orden de prioridad)
 *   1. municipioId explícito (p. ej. el del usuario ya logueado)
 *   2. ?municipio=N en la URL  (así el LOGIN sabe qué identidad mostrar antes de autenticar)
 *   3. 1 (GAM) como valor por defecto de la plataforma
 *
 * Devuelve { identidad, cargando, error }. Además fija en :root las variables:
 *   --ident-primario, --ident-login, --ident-acento
 * que el CSS puede consumir (con fallback a los tokens guinda actuales).
 *
 * Los assets (logo, textura) se sirven bajo la base de Vite, así que se
 * anteponen con import.meta.env.BASE_URL igual que el resto de la marca.
 */

const API = import.meta.env.VITE_API_URL || "http://localhost:3001";
const BASE = import.meta.env.BASE_URL;

export function municipioDesdeURL() {
  const p = new URLSearchParams(window.location.search).get("municipio");
  const n = parseInt(p, 10);
  return Number.isFinite(n) && n > 0 ? n : null;
}

export function useIdentidad(municipioId) {
  const [identidad, setIdentidad] = useState(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState(null);

  // Prioridad: prop explícito → URL → 1 (default)
  const objetivo = municipioId ?? municipioDesdeURL() ?? 1;

  useEffect(() => {
    let vivo = true;
    setCargando(true);
    setError(null);

    fetch(`${API}/api/identidad?municipio=${objetivo}`, { credentials: "include" })
      .then((r) => r.json())
      .then((d) => {
        if (!vivo) return;
        if (!d.ok) { setError(d.error || "sin identidad"); setCargando(false); return; }

        const ide = d.identidad;
        // Resolver rutas de assets a la base de Vite
        const resuelto = {
          ...ide,
          logo_url: ide.logo_url ? BASE + ide.logo_url : null,
          logo_login_url: ide.logo_login_url ? BASE + ide.logo_login_url : null,
          textura_url: ide.textura_url ? BASE + ide.textura_url : null,
        };

        // Aplicar colores como variables CSS globales
        const root = document.documentElement;
        if (ide.color_primario) root.style.setProperty("--ident-primario", ide.color_primario);
        if (ide.color_login) root.style.setProperty("--ident-login", ide.color_login);
        if (ide.color_acento) root.style.setProperty("--ident-acento", ide.color_acento);

        setIdentidad(resuelto);
        setCargando(false);
      })
      .catch(() => { if (vivo) { setError("red"); setCargando(false); } });

    return () => { vivo = false; };
  }, [objetivo]);

  return { identidad, cargando, error };
}
