import "./MiniaturaModulo.css";

/*
 * MiniaturaModulo — la vista previa del panel dentro de cada tarjeta del home.
 *
 * Decide qué mostrar según preview_tipo (que viene de core.modulos_electorales):
 *   - 'captura'   → la imagen real del panel (preview_url), se desliza al hover.
 *   - 'ilustrada' → un esquema ligero que evoca el panel, por clave del módulo.
 *
 * Nada hardcodeado sobre el módulo: el color siempre sale de modulo.color, el
 * tipo y la url de la base. Migrar un módulo de ilustrada a captura (cuando su
 * panel exista y se capture) es cambiar su registro, sin tocar este código.
 * La ilustración por clave es solo presentación (no es dato), así que vive aquí.
 */

const BASE = import.meta.env.BASE_URL;

export default function MiniaturaModulo({ modulo }) {
  const color = modulo.color || "var(--gam-guinda, #9d1c2e)";

  // Captura real: imagen que se desliza al hacer hover (lo hace el CSS del wrapper).
  if (modulo.preview_tipo === "captura" && modulo.preview_url) {
    return (
      <div className="mm-scroll mm-captura">
        <img
          className="mm-img"
          src={modulo.preview_url.startsWith("http") ? modulo.preview_url : BASE + modulo.preview_url}
          alt={`Vista previa de ${modulo.nombre}`}
          loading="lazy"
        />
      </div>
    );
  }

  // Ilustrada: esquema por clave del módulo (presentación, no dato).
  return (
    <div className="mm-scroll">
      <Ilustracion clave={modulo.clave} color={color} nombre={modulo.nombre} />
    </div>
  );
}

function Ilustracion({ clave, color, nombre }) {
  const comun = { color };
  switch (clave) {
    case "diagnostico": return <IlDiagnostico {...comun} nombre={nombre} />;
    case "territorio":  return <IlTerritorio {...comun} nombre={nombre} />;
    case "digital":     return <IlDigital {...comun} nombre={nombre} />;
    case "estrategia":  return <IlEstrategia {...comun} nombre={nombre} />;
    case "mediatico":   return <IlMediatico {...comun} nombre={nombre} />;
    case "control_legal": return <IlControlLegal {...comun} nombre={nombre} />;
    case "agenda":      return <IlAgenda {...comun} nombre={nombre} />;
    default:            return <IlGenerica {...comun} nombre={nombre} />;
  }
}

/* Encabezado común de cada mini-panel */
function MiniHead({ color, nombre }) {
  return (
    <div className="mm-top">
      <span className="mm-logo" style={{ background: color }} />
      <span className="mm-ttl">{nombre}</span>
    </div>
  );
}
const tint = (c, a) => `color-mix(in srgb, ${c} ${a}%, transparent)`;

/* Diagnóstico: barras + rejilla (radiografía electoral) */
function IlDiagnostico({ color, nombre }) {
  return (
    <div className="mm-panel">
      <MiniHead color={color} nombre={nombre} />
      {[78, 64, 55].map((w, i) => (
        <div className="mm-row" key={i}>
          <span className="mm-bar" style={{ width: `${w}%`, background: `linear-gradient(90deg, ${color}, ${tint(color, 35)})` }} />
          <span className="mm-num">{(80 - i * 6).toFixed(1)}</span>
        </div>
      ))}
      <div className="mm-grid">{Array.from({ length: 6 }).map((_, i) => <div key={i} className="mm-cell" />)}</div>
      {[70, 48].map((w, i) => (
        <div className="mm-row" key={i}>
          <span className="mm-bar" style={{ width: `${w}%`, background: `linear-gradient(90deg, ${color}, ${tint(color, 35)})` }} />
        </div>
      ))}
    </div>
  );
}

/* Territorio: mapa con puntos + leyenda semáforo */
function IlTerritorio({ color, nombre }) {
  const dots = [[20,30],[44,22],[60,45],[35,58],[72,64],[52,75],[28,80]];
  return (
    <div className="mm-panel">
      <MiniHead color={color} nombre={nombre} />
      <div className="mm-mapzone">
        {dots.map(([l, t], i) => (
          <span key={i} className={"mm-dot" + (i % 3 === 0 ? " big" : "")}
            style={{ left: `${l}%`, top: `${t}%`, background: color, boxShadow: `0 0 0 3px ${tint(color, 22)}` }} />
        ))}
      </div>
      <div className="mm-legend"><span style={{ background: "#2d7a3e" }} /><span style={{ background: "#c17817" }} /><span style={{ background: "#b1252b" }} /></div>
    </div>
  );
}

/* Digital: KPIs + mini gráfica de barras */
function IlDigital({ color, nombre }) {
  const chart = [40, 65, 50, 80, 60, 90, 72, 55];
  return (
    <div className="mm-panel">
      <MiniHead color={color} nombre={nombre} />
      <div className="mm-kpis">
        {["12.4k", "+8%", "3.1k"].map((v, i) => (
          <div className="mm-kpi" key={i}><b>{v}</b><i style={{ background: color }} /></div>
        ))}
      </div>
      <div className="mm-chart">{chart.map((h, i) => <span key={i} style={{ height: `${h}%`, background: color }} />)}</div>
    </div>
  );
}

/* Estrategia: bloques de texto/tarjetas (lienzo de mensaje) */
function IlEstrategia({ color, nombre }) {
  return (
    <div className="mm-panel">
      <MiniHead color={color} nombre={nombre} />
      <div className="mm-quote" style={{ borderColor: color }}>
        <span className="mm-line" style={{ width: "90%", background: tint(color, 55) }} />
        <span className="mm-line" style={{ width: "70%", background: tint(color, 35) }} />
      </div>
      <div className="mm-grid2">
        {Array.from({ length: 4 }).map((_, i) => <div key={i} className="mm-cell" />)}
      </div>
    </div>
  );
}

/* Mediático: titulares (líneas de texto con miniatura) */
function IlMediatico({ color, nombre }) {
  return (
    <div className="mm-panel">
      <MiniHead color={color} nombre={nombre} />
      {Array.from({ length: 4 }).map((_, i) => (
        <div className="mm-headline" key={i}>
          <span className="mm-thumb" style={{ background: tint(color, 20) }} />
          <span className="mm-hl-lines">
            <span className="mm-line" style={{ width: "80%", background: tint(color, 45) }} />
            <span className="mm-line" style={{ width: "55%", background: tint(color, 25) }} />
          </span>
        </div>
      ))}
    </div>
  );
}

/* Control legal: filas de estatus con semáforo */
function IlControlLegal({ color, nombre }) {
  const estados = ["#2d7a3e", "#c17817", "#2d7a3e", "#b1252b", "#c17817"];
  return (
    <div className="mm-panel">
      <MiniHead color={color} nombre={nombre} />
      {estados.map((c, i) => (
        <div className="mm-status" key={i}>
          <span className="mm-status-dot" style={{ background: c }} />
          <span className="mm-line" style={{ width: `${70 - i * 6}%`, background: tint(color, 30) }} />
        </div>
      ))}
    </div>
  );
}

/* Agenda: mini calendario con días marcados */
function IlAgenda({ color, nombre }) {
  const marcados = [2, 5, 6, 9, 13, 16, 20];
  return (
    <div className="mm-panel">
      <MiniHead color={color} nombre={nombre} />
      <div className="mm-cal">
        {Array.from({ length: 21 }).map((_, i) => (
          <span key={i} className="mm-day"
            style={marcados.includes(i) ? { background: color, color: "#fff" } : {}} />
        ))}
      </div>
    </div>
  );
}

function IlGenerica({ color, nombre }) {
  return (
    <div className="mm-panel">
      <MiniHead color={color} nombre={nombre} />
      {[80, 60, 70, 50].map((w, i) => (
        <div className="mm-row" key={i}><span className="mm-bar" style={{ width: `${w}%`, background: tint(color, 40) }} /></div>
      ))}
    </div>
  );
}
