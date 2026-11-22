// CapturaDefensa.jsx — app de campo, módulo DEFENSA DEL VOTO (fase 6, bloque 7a).
// El representante ve sus casillas: dónde están, cómo llegar y su lista nominal.
// Representante de casilla = una casilla; representante general = varias.
// Coordinadores y administradores pueden buscar cualquier casilla del ámbito por sección.
// (En los bloques siguientes aquí se reportan incidencias y se captura el acta.)
import { useEffect, useState } from "react";
import "./CapturaMovilizacion.css";
import "./CapturaDefensa.css";

const API = (import.meta.env.VITE_API_URL || "http://localhost:3001") + "/api";

const comoLlegar = (c) => c.latitud != null && c.longitud != null
  ? `https://www.google.com/maps/search/?api=1&query=${c.latitud},${c.longitud}`
  : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([c.ubicacion, c.domicilio].filter(Boolean).join(", "))}`;

function TarjetaCasilla({ c }) {
  return (
    <div className="def-casilla">
      <div className="def-casilla-tit">
        <span className="def-sec">Sección {c.seccion}</span>
        <span className="def-tipo">{c.tipo}</span>
      </div>
      {c.ubicacion && <div className="def-ubic">{c.ubicacion}</div>}
      {c.domicilio && <div className="def-dom">{c.domicilio}</div>}
      {c.referencia && <div className="def-ref">{c.referencia}</div>}
      <div className="def-pie">
        <span>Lista nominal: <b>{c.lista_nominal ?? "—"}</b></span>
        <a className="def-llegar" href={comoLlegar(c)} target="_blank" rel="noopener noreferrer">Cómo llegar ↗</a>
      </div>
    </div>
  );
}

export default function CapturaDefensa({ campanaId }) {
  const [ctx, setCtx] = useState(null);
  const [error, setError] = useState("");
  const [seccion, setSeccion] = useState("");
  const [otras, setOtras] = useState(null);
  const [buscando, setBuscando] = useState(false);
  const [errorBusca, setErrorBusca] = useState("");
  const cabecera = campanaId != null ? { "x-campana-id": String(campanaId) } : {};

  useEffect(() => {
    fetch(`${API}/captura/defensa/contexto`, { credentials: "include", headers: cabecera })
      .then((r) => r.json())
      .then((d) => { if (d.ok) setCtx(d); else setError(d.error || "No se pudo cargar"); })
      .catch(() => setError("Sin conexión. Intenta de nuevo cuando tengas señal."));
  }, [campanaId]);

  const buscar = async (e) => {
    e.preventDefault();
    if (!seccion) return;
    setBuscando(true); setErrorBusca(""); setOtras(null);
    try {
      const r = await fetch(`${API}/captura/defensa/casillas?seccion=${encodeURIComponent(seccion)}`,
        { credentials: "include", headers: cabecera });
      const d = await r.json();
      if (d.ok) setOtras(d.casillas); else setErrorBusca(d.error || "No se encontró la sección");
    } catch { setErrorBusca("Sin conexión"); } finally { setBuscando(false); }
  };

  if (error) return <div className="cap-envo"><div className="cap-error">{error}</div></div>;
  if (!ctx) return <div className="cap-envo"><div className="cap-cargando">Cargando tus casillas…</div></div>;

  const n = ctx.casillas.length;
  return (
    <div className="cap-envo">
      <h2 className="cap-h">
        {ctx.tipo === "casilla" ? "Representante de casilla" : ctx.tipo === "general" ? "Representante general" : "Defensa del voto"}
      </h2>
      <p className="cap-sub">
        {n === 0 ? "No tienes casillas asignadas." : n === 1 ? "Esta es tu casilla el día de la jornada." : `Cubres ${n} casillas el día de la jornada.`}
      </p>

      {n === 0 && !ctx.puede_elegir && (
        <div className="cap-aviso">Pide a tu coordinador que te asigne tu casilla desde el panel de Altas.</div>
      )}

      <div className="def-lista">
        {ctx.casillas.map((c) => <TarjetaCasilla key={c.casilla} c={c} />)}
      </div>

      {ctx.puede_elegir && (
        <div className="def-buscar">
          <p className="cap-lbl">Apoyar en otra casilla</p>
          <form onSubmit={buscar} className="def-buscar-form">
            <input className="cap-select" inputMode="numeric" placeholder="Número de sección" aria-label="Número de sección"
              value={seccion} onChange={(e) => setSeccion(e.target.value.replace(/\D/g, ""))} />
            <button className="def-buscar-btn" disabled={!seccion || buscando}>{buscando ? "Buscando…" : "Buscar"}</button>
          </form>
          {errorBusca && <div className="cap-aviso">{errorBusca}</div>}
          {otras && <div className="def-lista">{otras.map((c) => <TarjetaCasilla key={c.casilla} c={c} />)}</div>}
        </div>
      )}

      <p className="def-nota">Aquí también vas a reportar incidencias y capturar el acta de tu casilla.</p>
    </div>
  );
}
