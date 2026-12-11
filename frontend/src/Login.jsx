import { useState, useEffect } from "react";
import "./Login.css";
import { useIdentidad, esMarcaCliente } from "./useIdentidad.js";

/*
 * Login — layout del diseño de Figma (Tablero Electoral), responsivo y
 * DINÁMICO POR IDENTIDAD (colores/logo/textura del cliente vía useIdentidad).
 *
 * Estructura (fiel al Figma, adaptada a responsivo, no posiciones absolutas):
 *   [ franja lateral con patrón ] [ panel derecho: logo + form + botones ]
 *   En móvil, la franja se colapsa y el form ocupa el ancho.
 *
 * Lógica de auth intacta: POST /api/auth/login (cookie httpOnly) → onLogin(usuario, contexto).
 */

const API = import.meta.env.VITE_API_URL || "http://localhost:3001";

const IconOjo = ({ abierto }) => (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    {abierto ? (
      <><path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z" /><circle cx="12" cy="12" r="3" /></>
    ) : (
      <><path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 10 8 10 8a13.16 13.16 0 0 1-1.67 2.68" /><path d="M6.61 6.61A13.526 13.526 0 0 0 2 12s3 7 10 7a9.74 9.74 0 0 0 5.39-1.61" /><line x1="2" x2="22" y1="2" y2="22" /></>
    )}
  </svg>
);

// ¿El color de fondo del login es oscuro? (luminancia relativa, WCAG) → textos claros encima.
function esOscuro(hex) {
  const m = /^#([0-9a-f]{6})$/i.exec(hex || "");
  if (!m) return false;
  const [r, g, b] = [0, 2, 4].map((i) => {
    const c = parseInt(m[1].slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b < 0.25;
}

export default function Login({ onLogin }) {
  const [usuario, setUsuario] = useState("");
  const [password, setPassword] = useState("");
  const [verPass, setVerPass] = useState(false);
  const [error, setError] = useState(null);
  const [cargando, setCargando] = useState(false);

  // Identidad del cliente (de ?cliente=N / ?municipio=N en la URL, antes de autenticar).
  const { identidad, cargando: cargandoIdent } = useIdentidad();
  const BASE = import.meta.env.BASE_URL;
  // Con identidad (del cliente o de su ámbito) se usa SOLO lo que trae: si no tiene logo o textura,
  // el login queda neutro (nombre en texto y franja de color), sin heredar la marca de GAM.
  // La marca de GAM queda solo como respaldo si el servidor no contestó la identidad.
  const textura = identidad ? identidad.textura_url : `${BASE}marca/login-textura-guinda.png`;
  const logo = identidad ? (identidad.logo_login_url || identidad.logo_url) : `${BASE}marca/gam-marca-horizontal.png`;
  const nombreMarca = identidad?.nombre_display || (identidad ? "Tablero Electoral" : "Alcaldía Gustavo A. Madero");
  // Nombre visible del cliente (Administración → Identidad gráfica): se escribe bajo el logo
  // y va en la pestaña del navegador. Solo con la marca propia del cliente (?cliente=N).
  const nombreVisible = esMarcaCliente(identidad) ? identidad?.nombre_display : null;
  useEffect(() => {
    document.title = nombreVisible ? `${nombreVisible} · Tablero Electoral` : "Tablero Electoral";
  }, [nombreVisible]);

  async function ingresar() {
    setError(null);
    if (!usuario.trim() || !password) {
      setError("Escribe tu usuario y contraseña.");
      return;
    }
    setCargando(true);
    try {
      const r = await fetch(`${API}/api/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ usuario: usuario.trim(), password }),
      });
      const data = await r.json();
      if (!r.ok || !data.ok) {
        setError(data.error || "No se pudo iniciar sesión.");
        return;
      }
      onLogin?.(data.usuario, data.contexto ?? null);
    } catch {
      setError("No hay conexión con el servidor. Inténtalo de nuevo.");
    } finally {
      setCargando(false);
    }
  }

  const enEnter = (e) => { if (e.key === "Enter") ingresar(); };

  // Mientras la identidad carga, mostrar pantalla neutra (sin marca) — evita el flash.
  if (cargandoIdent) {
    return <div className="login-cargando" aria-busy="true" />;
  }

  return (
    <div className={"login-root" + (esOscuro(identidad?.color_login) ? " login-fondo-oscuro" : "")}>
      {/* Franja lateral con el patrón del cliente */}
      <aside
        className={"login-lateral" + (textura ? "" : " login-lateral-neutra")}
        aria-hidden="true"
        style={textura ? { backgroundImage: `url("${textura}")` } : undefined}
      />

      {/* Panel derecho: logo + formulario */}
      <main className="login-panel">
        <div className="login-contenido">
          <div className="login-marca">
            {logo ? (
              <>
                <img className="login-logo" src={logo} alt={nombreMarca} />
                {nombreVisible && <div className="login-marca-nombre">{nombreVisible}</div>}
              </>
            ) : (
              <div className="login-marca-texto">{nombreVisible || nombreMarca}</div>
            )}
          </div>

          <div className="login-form">
            <label className="login-label" htmlFor="usuario">Usuario</label>
            <div className="login-campo">
              <input
                id="usuario"
                type="text"
                value={usuario}
                onChange={(e) => setUsuario(e.target.value)}
                onKeyDown={enEnter}
                autoComplete="username"
                autoFocus
              />
            </div>

            <label className="login-label" htmlFor="password">Contraseña</label>
            <div className="login-campo">
              <input
                id="password"
                type={verPass ? "text" : "password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                onKeyDown={enEnter}
                autoComplete="current-password"
              />
              <button
                type="button"
                className="login-ojo"
                onClick={() => setVerPass((v) => !v)}
                title={verPass ? "Ocultar" : "Mostrar"}
                aria-label={verPass ? "Ocultar contraseña" : "Mostrar contraseña"}
              >
                <IconOjo abierto={verPass} />
              </button>
            </div>

            <button className="login-olvido" type="button" onClick={() => {}}>
              ¿Olvidaste la contraseña?
            </button>

            {error && <div className="login-error">{error}</div>}

            <div className="login-botones">
              <button className="login-btn login-btn-primario" onClick={ingresar} disabled={cargando}>
                {cargando ? "Entrando…" : "Iniciar sesión"}
              </button>
              {/* "Crear cuenta": visible pero sin conectar (altas las hace un admin) */}
              <button
                className="login-btn login-btn-secundario"
                type="button"
                onClick={() => {}}
                title="Las altas de usuario las realiza un administrador"
              >
                Crear cuenta
              </button>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
