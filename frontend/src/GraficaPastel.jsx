// GraficaPastel.jsx — dona de conoce / no conoce para las capas de conocimiento.
// Muestra el total del ámbito, o el de una unidad (sección/colonia) cuando hay una seleccionada.
const COLORES = { conoce: "#2e9e5b", no_conoce: "#d1434a" };

function Dona({ conoce, total }) {
  const r = 52, c = 2 * Math.PI * r;
  const frac = total > 0 ? conoce / total : 0;
  return (
    <svg viewBox="0 0 140 140" className="gp-dona">
      <circle cx="70" cy="70" r={r} fill="none" stroke={COLORES.no_conoce} strokeWidth="20" />
      <circle cx="70" cy="70" r={r} fill="none" stroke={COLORES.conoce} strokeWidth="20"
        strokeDasharray={`${c * frac} ${c}`} strokeDashoffset={c * 0.25} transform="rotate(-90 70 70)"
        strokeLinecap="butt" />
      <text x="70" y="66" textAnchor="middle" className="gp-dona-pct">
        {total > 0 ? `${Math.round(100 * frac)}%` : "—"}</text>
      <text x="70" y="84" textAnchor="middle" className="gp-dona-sub">conoce</text>
    </svg>
  );
}

export default function GraficaPastel({ titulo, alcance, conoce = 0, efectivos = 0 }) {
  const noConoce = Math.max(0, efectivos - conoce);
  return (
    <div className="gp-pastel">
      <div className="gp-pastel-h">{titulo}</div>
      <div className="gp-pastel-alcance">{alcance}</div>
      {efectivos === 0 ? (
        <div className="gp-pastel-vacio">Sin diálogos efectivos en esta selección.</div>
      ) : (
        <>
          <Dona conoce={conoce} total={efectivos} />
          <div className="gp-pastel-leyenda">
            <div><span className="gp-chip" style={{ background: COLORES.conoce }} />
              Conoce <b>{conoce}</b></div>
            <div><span className="gp-chip" style={{ background: COLORES.no_conoce }} />
              No conoce <b>{noConoce}</b></div>
          </div>
          <div className="gp-pastel-base">Sobre {efectivos} diálogos efectivos</div>
        </>
      )}
    </div>
  );
}
