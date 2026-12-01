// SentimientoDoble.jsx — Los dos sentimientos de una mención (Onclusive · O2):
//   · «Recalculado»: el de nuestro clasificador (el mismo para todas las fuentes).
//   · «Onclusive»: el que asigna la fuente, solo si lo trae.
// modo "chip" (listas con etiqueta) o "punto" (listas compactas).
import "./SentimientoDoble.css";
const COLOR = { positivo: "#2e9e5b", negativo: "#d1434a", neutral: "#9aa0a6" };
const ETI = { positivo: "Positivo", negativo: "Negativo", neutral: "Neutral" };
const color = (s) => COLOR[s] || (s == null ? "#c4c0c2" : COLOR.neutral);
const eti = (s) => ETI[s] || (s == null ? "Sin texto" : "Neutral");   // X llega sin texto: no hay recalculado

export default function SentimientoDoble({ recalculado, fuente, modo = "chip" }) {
  if (modo === "punto") {
    return (
      <span className="sd-puntos" title={`Recalculado: ${eti(recalculado)}${fuente ? ` · Onclusive: ${eti(fuente)}` : ""}`}>
        <span style={{ color: color(recalculado) }}>●</span>
        {fuente && <span style={{ color: color(fuente), opacity: 0.75 }}>◆</span>}
      </span>
    );
  }
  return (
    <span className="sd-chips">
      {fuente && <span className="sd-chip" style={{ background: color(fuente) }}>Onclusive · {eti(fuente)}</span>}
      <span className="sd-chip" style={{ background: color(recalculado) }}>{fuente ? "Recalculado · " : ""}{eti(recalculado)}</span>
    </span>
  );
}
