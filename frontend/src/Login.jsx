import { useState } from "react";
import "./Login.css";

/*
 * Login — pantalla de acceso del rediseño GAM.
 *
 * Reconstruye la maqueta (textura guinda + marca + campos píldora con botón
 * circular, tipografía Poppins) como layout responsivo, no con las posiciones
 * absolutas del prototipo.
 *
 * - "ingresar" autentica contra POST /api/auth/login (cookie httpOnly de sesión).
 *   Al tener éxito llama onLogin(usuario, contexto) para que App conmute a la vista home.
 *   El 'contexto' trae las membresías/roles del usuario (o null si aún no tiene).
 * - "registrarme" queda visible pero SIN conectar (decisión de producto: las altas
 *   las hace un admin). Para activarlo, cablear onRegistrar; para quitarlo, borrar
 *   el bloque marcado más abajo.
 */

const API = import.meta.env.VITE_API_URL || "http://localhost:3001";

const IconUsuario = () => (
  <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2" /><circle cx="12" cy="7" r="4" />
  </svg>
);
const IconLlave = () => (
  <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <circle cx="7.5" cy="15.5" r="5.5" /><path d="m21 2-9.6 9.6" /><path d="m15.5 7.5 3 3L22 7l-3-3" />
  </svg>
);
const IconFlecha = () => (
  <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M5 12h14" /><path d="m12 5 7 7-7 7" />
  </svg>
);
const IconRegistro = () => (
  <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" />
    <line x1="19" x2="19" y1="8" y2="14" /><line x1="22" x2="16" y1="11" y2="11" />
  </svg>
);

export default function Login({ onLogin }) {
  const [usuario, setUsuario] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState(null);
  const [cargando, setCargando] = useState(false);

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
        credentials: "include", // imprescindible para que el navegador guarde la cookie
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

  return (
    <div className="login-root">
      <div
        className="login-textura"
        aria-hidden="true"
        style={{ backgroundImage: `url("${import.meta.env.BASE_URL}marca/login-textura-guinda.png")` }}
      />

      <div className="login-panel">
        <img
          className="login-marca"
          src={`${import.meta.env.BASE_URL}marca/gam-marca-horizontal.png`}
          alt="Alcaldía Gustavo A. Madero"
        />

        <div className="login-form">
          <div className="login-campo">
            <input
              type="text"
              placeholder="usuario"
              value={usuario}
              onChange={(e) => setUsuario(e.target.value)}
              onKeyDown={enEnter}
              autoComplete="username"
              autoFocus
            />
            <span className="login-campo-icono"><IconUsuario /></span>
          </div>

          <div className="login-campo">
            <input
              type="password"
              placeholder="contraseña"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              onKeyDown={enEnter}
              autoComplete="current-password"
            />
            <span className="login-campo-icono"><IconLlave /></span>
          </div>

          {error && <div className="login-error">{error}</div>}

          <div className="login-botones">
            <button
              className="login-btn"
              onClick={ingresar}
              disabled={cargando}
            >
              <span>{cargando ? "entrando…" : "ingresar"}</span>
              <span className="login-btn-icono"><IconFlecha /></span>
            </button>

            {/* ── botón "registrarme": visible pero SIN conectar ──
                Para activarlo: reemplaza el onClick por tu handler de registro.
                Para quitarlo: borra este <button> completo. */}
            <button
              className="login-btn login-btn-registro"
              onClick={() => {}}
              type="button"
              title="Las altas de usuario las realiza un administrador"
            >
              <span>registrarme</span>
              <span className="login-btn-icono"><IconRegistro /></span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
