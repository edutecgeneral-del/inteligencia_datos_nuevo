// CriteriosCandidato.jsx — Criterios de búsqueda de un candidato (Onclusive · O1).
// Con ellos el clasificador decide si una mención (de Onclusive o de cualquier fuente) es de este
// candidato: aparece algún nombre, no aparece ninguna exclusión y, si se pide, aparece algún lugar o
// alguna palabra de contexto cerca del nombre. Se puede probar con un texto antes de guardar.
import { useEffect, useState } from "react";
import { opcionesCampana } from "./campanaActiva.js";

const API = (import.meta.env.VITE_API_URL || "http://localhost:3001") + "/api/campana-config/candidatos";

async function pedir(ruta, metodo = "GET", cuerpo) {
  const r = await fetch(API + ruta, opcionesCampana({
    method: metodo,
    headers: cuerpo ? { "Content-Type": "application/json" } : undefined,
    body: cuerpo ? JSON.stringify(cuerpo) : undefined,
  }));
  let d = {};
  try { d = await r.json(); } catch { /* sin cuerpo */ }
  if (!r.ok || d.ok === false) throw new Error(d.error || `Error ${r.status}`);
  return d;
}
const LISTAS = [
  ["nombres", "Nombres y usuarios", "Cómo lo mencionan: nombre completo, variantes, apodos y su @ de redes. Basta con que aparezca uno.", "Janecarlo Lozano\nJanecarlo\n@JanecarloLozano"],
  ["lugar", "Lugares", "Para no confundirlo con alguien del mismo nombre en otro lado.", "Gustavo A. Madero\nGAM\nCDMX"],
  ["contexto", "Contexto", "Palabras que suelen ir junto al nombre (cargo, partido…).", "alcalde\nalcaldía\nMorena"],
  ["exclusiones", "Exclusiones", "Si aparece alguna, la mención se descarta.", "cumpleaños\nfeliz cumple"],
];
const aTexto = (l) => (l || []).join("\n");

export default function CriteriosCandidato({ candidato, editable, onCerrar, onGuardado }) {
  const [f, setF] = useState(null);
  const [error, setError] = useState(null);
  const [guardando, setGuardando] = useState(false);
  const [prueba, setPrueba] = useState({ texto: "", r: null, probando: false });

  useEffect(() => {
    pedir(`/${candidato.id}/criterio`).then((d) => {
      const k = d.criterio;
      setF({
        nombres: k ? aTexto(k.nombres) : candidato.nombre, contexto: aTexto(k?.contexto), lugar: aTexto(k?.lugar),
        exclusiones: aTexto(k?.exclusiones), proximidad: k?.proximidad ?? 5,
        requiere_lugar: k ? k.requiere_lugar : true, requiere_contexto: k ? k.requiere_contexto : false, activo: k ? k.activo : true,
      });
    }).catch((e) => setError(e.message));
  }, [candidato.id, candidato.nombre]);

  if (!f) return <div className="cfc-form">{error ? <div className="cfc-error">{error}</div> : "Cargando criterios…"}</div>;
  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value });
  const cuerpo = () => ({ ...f, proximidad: Number(f.proximidad) });

  async function guardar(e) {
    e.preventDefault(); setGuardando(true); setError(null);
    try { const r = await pedir(`/${candidato.id}/criterio`, "PUT", cuerpo()); await onGuardado(r.a_revisar || 0); }
    catch (e2) { setError(e2.message); setGuardando(false); }
  }
  async function probar() {
    setPrueba((p) => ({ ...p, probando: true, r: null })); setError(null);
    try { const r = await pedir(`/${candidato.id}/criterio/probar`, "POST", { ...cuerpo(), texto: prueba.texto }); setPrueba((p) => ({ ...p, r, probando: false })); }
    catch (e) { setError(e.message); setPrueba((p) => ({ ...p, probando: false })); }
  }

  return (
    <form className="cfc-form cfc-criterios" onSubmit={guardar} aria-label={`Criterios de ${candidato.nombre}`}>
      <div className="cfc-crit-cab"><b>Criterios de búsqueda · {candidato.nombre}</b>
        <span className="cfc-tenue">Una palabra o frase por renglón. No importan mayúsculas ni acentos.</span></div>
      <div className="cfc-crit-grid">
        {LISTAS.map(([k, et, ayuda, ej]) => (
          <label key={k} className="cfc-campo"><span>{et}</span>
            <textarea rows={5} value={f[k]} onChange={set(k)} disabled={!editable} placeholder={ej} aria-label={et} />
            <small className="cfc-tenue">{ayuda}</small>
          </label>
        ))}
      </div>
      <div className="cfc-radios">
        <label className="cfc-check"><input type="checkbox" checked={f.requiere_lugar} onChange={set("requiere_lugar")} disabled={!editable} /> Exigir que aparezca un lugar</label>
        <label className="cfc-check"><input type="checkbox" checked={f.requiere_contexto} onChange={set("requiere_contexto")} disabled={!editable} /> Exigir contexto a no más de</label>
        <input className="cfc-num-in" type="number" min="1" max="30" value={f.proximidad} onChange={set("proximidad")} disabled={!editable || !f.requiere_contexto} aria-label="Palabras de distancia" />
        <span className="cfc-tenue">palabras del nombre</span>
        <label className="cfc-check"><input type="checkbox" checked={f.activo} onChange={set("activo")} disabled={!editable} /> Activos</label>
      </div>

      <div className="cfc-crit-prueba">
        <label className="cfc-campo"><span>Probar con un texto</span>
          <textarea rows={2} value={prueba.texto} onChange={(e) => setPrueba({ texto: e.target.value, r: null })}
            placeholder="Pega una nota o publicación para ver si se asignaría a este candidato" aria-label="Texto de prueba" />
        </label>
        <button type="button" className="cfc-btn sec" disabled={prueba.probando || !prueba.texto.trim()} onClick={probar}>Probar</button>
        {prueba.r && (
          <div className={"cfc-crit-res " + (prueba.r.cumple ? "si" : "no")}>
            {prueba.r.cumple ? `Sí: se asignaría a ${candidato.nombre}` : `No: ${prueba.r.motivo}${prueba.r.termino ? ` («${prueba.r.termino}»)` : ""}`}
          </div>
        )}
      </div>

      {error && <div className="cfc-error">{error}</div>}
      <div className="cfc-acc">
        <button type="button" className="cfc-btn sec" onClick={onCerrar}>{editable ? "Cancelar" : "Cerrar"}</button>
        {editable && <button className="cfc-btn" disabled={guardando}>{guardando ? "Guardando…" : "Guardar criterios"}</button>}
      </div>
    </form>
  );
}
