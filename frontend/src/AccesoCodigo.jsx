// AccesoCodigo.jsx — pantalla de acceso de capturistas en campo.
// Mobile-first. El brigadista teclea su código (8 caracteres), y al validarlo
// entra a la app de captura. Sigue el patrón del Login normal (fetch + cookie).
// Al entrar, llama onAcceso(capturista) para que el contenedor decida a dónde ir
// (un módulo → directo a capturar; varios → selección).
import { useState } from "react";
import "./AccesoCodigo.css";

const API = import.meta.env.VITE_API_URL || "http://localhost:3001";

// ¿El dispositivo es iPhone/iPad? Para mostrar la instrucción de instalación de iOS.
const esIOS = /iP(hone|ad|od)/.test(navigator.userAgent) && !window.MSStream;
// ¿Ya está corriendo como app instalada (standalone)? Entonces no mostramos la instrucción.
const yaInstalada = window.matchMedia("(display-mode: standalone)").matches
  || window.navigator.standalone === true;

// Da formato al código mientras se teclea: mayúsculas, sin ambiguos, agrupado 4-4.
function formatea(raw) {
  const limpio = raw.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8);
  return limpio.length > 4 ? `${limpio.slice(0, 4)}-${limpio.slice(4)}` : limpio;
}

export default function AccesoCodigo({ onAcceso, aviso = null }) {
  const [codigo, setCodigo] = useState("");
  const [error, setError] = useState(aviso);
  const [cargando, setCargando] = useState(false);

  const codigoLimpio = codigo.replace(/[^A-Za-z0-9]/g, "");
  const completo = codigoLimpio.length === 8;

  async function entrar(e) {
    e?.preventDefault();
    if (!completo || cargando) return;
    setCargando(true);
    setError(null);
    try {
      const r = await fetch(`${API}/api/acceso/codigo`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ codigo: codigoLimpio }),
      });
      const data = await r.json();
      if (!r.ok || !data.ok) {
        setError(data.error || "Código no válido");
        setCargando(false);
        return;
      }
      onAcceso?.(data.capturista);
    } catch {
      setError("No se pudo conectar. Revisa tu señal e intenta de nuevo.");
      setCargando(false);
    }
  }

  return (
    <div className="ac">
      <div className="ac-card">
        <h1 className="ac-titulo">Captura en campo</h1>
        <p className="ac-sub">Ingresa el código que te dio tu coordinador</p>

        <form onSubmit={entrar}>
          <input
            className="ac-input"
            value={codigo}
            onChange={(e) => setCodigo(formatea(e.target.value))}
            placeholder="XXXX-XXXX"
            inputMode="text"
            autoCapitalize="characters"
            autoCorrect="off"
            spellCheck="false"
            autoComplete="off"
            aria-label="Código de acceso"
          />
          {error && <div className="ac-error">{error}</div>}
          <button className="ac-btn" type="submit" disabled={!completo || cargando}>
            {cargando ? "Entrando…" : "Entrar"}
          </button>
        </form>

        {esIOS && !yaInstalada && (
          <div className="ac-instala">
            <b>Instálala en tu teléfono:</b> toca el botón Compartir
            <span className="ac-share">⎋</span> y elige “Agregar a inicio”.
          </div>
        )}
      </div>
    </div>
  );
}
