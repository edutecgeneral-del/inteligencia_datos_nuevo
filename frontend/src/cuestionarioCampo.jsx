// cuestionarioCampo.jsx — Cuestionario de Inteligencia de campo en la app (fase 8 · bloque 8d).
//
// Un solo lugar para (1) descargar y guardar en el teléfono el cuestionario PUBLICADO de la
// campaña, (2) decidir qué preguntas se ven (condiciones) y qué falta, y (3) dibujar el
// formulario. Lo usan la app de campo (CapturaBrigadeo) y la vista previa del configurador
// (PlaneacionCampo), para que lo que se ve al configurar sea exactamente lo que se captura.
// Las mismas reglas las aplica el servidor (backend/src/lib/cuestionario.js).
import "./cuestionarioCampo.css";

const API = (import.meta.env.VITE_API_URL || "http://localhost:3001") + "/api";
export const CON_OPCIONES = new Set(["si_no", "opcion_unica", "opcion_multiple"]);

// Plantilla base (versión 0): se usa si el teléfono nunca pudo descargar el cuestionario.
export const BASE_V0 = {
  version: 0, candidato_propio: null, catalogos: { candidatos: [], temas: [] }, tus_datos: {},
  definicion: { preguntas: [
    { clave: "conoce_candidato", base: "conoce_candidato", tipo: "si_no", texto: "¿Conoce a {candidato}?", obligatoria: true, activa: true,
      opciones: [{ clave: "si", etiqueta: "Sí", color: "#2e9e5b", base: "si" }, { clave: "no", etiqueta: "No", color: "#8a94a0", base: "no" }] },
    { clave: "opinion", base: "opinion", tipo: "opcion_unica", texto: "¿Qué opinión tiene de {candidato}?", obligatoria: true, activa: true,
      opciones: [["positiva", "Positiva", "#2e9e5b"], ["regular", "Regular", "#e0a52a"], ["negativa", "Negativa", "#d1434a"], ["no_sabe", "No sabe", "#8a94a0"]]
        .map(([clave, etiqueta, color]) => ({ clave, etiqueta, color, base: clave })) },
  ] },
};

const clave = (campanaId) => `campo_cuestionario:${campanaId}`;
export function cuestionarioGuardado(campanaId) {
  try { return JSON.parse(localStorage.getItem(clave(campanaId)) || "null"); } catch { return null; }
}
/** Descarga el publicado; si no hay señal usa el guardado (o la plantilla base). */
export async function cargarCuestionario(campanaId) {
  const previo = cuestionarioGuardado(campanaId);
  try {
    const r = await fetch(`${API}/captura/campo/cuestionario`, { credentials: "include", headers: { "x-campana-id": String(campanaId) } });
    const d = await r.json();
    if (d.ok && d.definicion) {
      try { localStorage.setItem(clave(campanaId), JSON.stringify(d)); } catch { /* sin espacio */ }
      return { datos: d, actualizado: !!previo && previo.version !== d.version };
    }
  } catch { /* sin señal */ }
  return { datos: previo || BASE_V0, actualizado: false };
}

export const conCandidato = (texto, nombre) => (texto || "").replaceAll("{candidato}", nombre || "el candidato");
const elegidas = (v) => (Array.isArray(v) ? v : v === undefined || v === null || v === "" ? [] : [v]).map(String);
export function preguntaVisible(q, resp) {
  if (q.archivada || q.activa === false) return false;
  if (!q.condicion) return true;
  return elegidas(resp[q.condicion.pregunta]).some((x) => q.condicion.opciones.includes(x));
}
const vacia = (v) => v === undefined || v === null || v === "" || (Array.isArray(v) && !v.length);
/** Primera pregunta obligatoria visible sin responder (o null). */
export function primeraFaltante(def, resp) {
  return (def?.preguntas || []).find((q) => preguntaVisible(q, resp) && q.obligatoria !== false && vacia(resp[q.clave])) || null;
}
/** Solo las respuestas de preguntas que se ven (lo que se manda al servidor). */
export function respuestasVisibles(def, resp) {
  const out = {};
  for (const q of def?.preguntas || []) if (preguntaVisible(q, out) && !vacia(resp[q.clave])) out[q.clave] = resp[q.clave];
  return out;
}

function opcionesDe(q, catalogos) {
  if (q.tipo === "candidato") return (catalogos?.candidatos || []).map((c) => ({ clave: String(c.id), etiqueta: c.nombre, color: c.color || "#5b6b7a" }));
  if (q.tipo === "tema") return (catalogos?.temas || []).map((t) => ({ clave: String(t.id), etiqueta: t.nombre, color: t.color || "#5b6b7a" }));
  return (q.opciones || []).filter((o) => !o.archivada);
}

/** Formulario: dibuja las preguntas visibles. `onCambio(clave, valor)`. */
export function FormularioCuestionario({ def, resp, onCambio, candidato, catalogos }) {
  return (
    <div className="cq">
      {(def?.preguntas || []).filter((q) => preguntaVisible(q, resp)).map((q) => {
        const r = resp[q.clave];
        const multi = q.tipo === "opcion_multiple";
        return (
          <div key={q.clave} className="cq-q">
            <label className="cq-l">{conCandidato(q.texto, candidato)}{q.obligatoria !== false ? "" : " (opcional)"}</label>
            {q.ayuda && <div className="cq-ayuda">{q.ayuda}</div>}
            {(CON_OPCIONES.has(q.tipo) || q.tipo === "candidato" || q.tipo === "tema") && (
              <div className={"cq-ops" + (q.tipo === "si_no" ? " dos" : "")}>
                {opcionesDe(q, catalogos).map((o) => {
                  const on = multi ? elegidas(r).includes(o.clave) : String(r) === o.clave;
                  return (
                    <button type="button" key={o.clave} className={"cq-op" + (on ? " on" : "")}
                      style={on ? { background: o.color, borderColor: o.color, color: "#fff" } : { borderColor: o.color }}
                      onClick={() => onCambio(q.clave, multi
                        ? (on ? elegidas(r).filter((x) => x !== o.clave) : [...elegidas(r), o.clave])
                        : (on && q.obligatoria === false ? null : o.clave))}>
                      {o.etiqueta}
                    </button>
                  );
                })}
              </div>
            )}
            {q.tipo === "escala" && q.escala && (
              <>
                <div className="cq-ops">
                  {Array.from({ length: Number(q.escala.max) - Number(q.escala.min) + 1 }, (_, k) => Number(q.escala.min) + k).map((v) => (
                    <button type="button" key={v} className={"cq-op num" + (r === v ? " on" : "")} onClick={() => onCambio(q.clave, v)}>{v}</button>
                  ))}
                </div>
                {(q.escala.etiqueta_min || q.escala.etiqueta_max) && (
                  <div className="cq-esc"><span>{q.escala.etiqueta_min}</span><span>{q.escala.etiqueta_max}</span></div>
                )}
              </>
            )}
            {q.tipo === "numero" && (
              <input className="cq-in" inputMode="decimal" value={r ?? ""} placeholder="0"
                onChange={(e) => onCambio(q.clave, e.target.value.replace(/[^\d.-]/g, ""))} />
            )}
            {q.tipo === "texto" && (
              <textarea className="cq-in" rows={2} maxLength={1000} value={r ?? ""} placeholder="Escribe la respuesta"
                onChange={(e) => onCambio(q.clave, e.target.value)} />
            )}
          </div>
        );
      })}
    </div>
  );
}
