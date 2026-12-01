// ConfiguracionCampana.jsx — Configuración de la campaña (fase 5 · bloque 5b).
// Fase 5f: lo que usan varios módulos (candidatos y temas) se muestra en el módulo propio
// «Configuración de campaña» (PanelConfiguracion.jsx); la pestaña «Configuración» de Digital
// se queda con lo que solo usa Digital (eventos y panel). Se elige con la prop `secciones`.
// Las cuatro secciones:
//   · Candidatos (propio, rivales y opciones solo de encuesta)
//   · Temas de debate (nombre, color y términos)
//   · Eventos (marcas de fechas clave en las gráficas)
//   · Panel (periodos, plataformas visibles y umbrales)
// Lo edita el admin de la campaña y el superusuario (permiso 'configurar'); el resto la ve.
// Onclusive: la conexión (fuente de datos) va con lo de Digital y los criterios de búsqueda de cada
// candidato (con qué se le asignan las menciones) se editan desde su fila en Candidatos.
import { useEffect, useState } from "react";
import { opcionesCampana } from "./campanaActiva.js";
import FuenteOnclusive from "./FuenteOnclusive.jsx";
import CriteriosCandidato from "./CriteriosCandidato.jsx";
import Subcampanas from "./Subcampanas.jsx";
import InformePlantilla from "./InformePlantilla.jsx";
import "./ConfiguracionCampana.css";

const API = (import.meta.env.VITE_API_URL || "http://localhost:3001") + "/api/campana-config";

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

const TIPOS = [
  { v: "propio", et: "Candidato propio", ayuda: "El de esta campaña. Solo puede haber uno activo." },
  { v: "rival", et: "Rival", ayuda: "Candidato de oposición: aparece en Digital, Mediático y Encuestas." },
  { v: "encuesta", et: "Solo encuesta", ayuda: "Opciones como «Ninguno / NS-NC»; no se monitorean." },
];
const ET_TIPO = Object.fromEntries(TIPOS.map((t) => [t.v, t.et]));

export const SECCIONES_COMUNES = ["candidatos", "temas"];
export const SECCIONES_DIGITAL = ["fuente", "subcampanas", "informe", "eventos", "panel"];

export default function ConfiguracionCampana({ secciones = [...SECCIONES_COMUNES, ...SECCIONES_DIGITAL] }) {
  const [d, setD] = useState(null);
  const [error, setError] = useState(null);
  const [aviso, setAviso] = useState(null);

  async function cargar() {
    try { setD(await pedir("")); setError(null); }
    catch (e) { setError(e.message); }
  }
  useEffect(() => { cargar(); }, []);
  function avisar(t) { setAviso(t); setTimeout(() => setAviso(null), 3500); }

  if (error && !d) return <div className="cfc-error">{error}</div>;
  if (!d) return <div className="cfc-vacio">Cargando…</div>;
  const editable = d.puede_configurar;
  const hecho = async (t) => { await cargar(); avisar(t); };

  return (
    <div className="cfc">
      {aviso && <div className="cfc-toast">{aviso}</div>}
      <p className="cfc-intro">
        {secciones.includes("candidatos")
          ? "Los candidatos y los temas que se configuran aquí los usan todos los módulos de esta campaña: Diagnóstico, Encuestas, Digital y Mediático."
          : "Fuente de datos, subcampañas del Tracker, fechas clave y ajustes del panel de Digital. Los candidatos y los temas se configuran en el módulo Configuración de campaña."}
        {!editable && " Solo el administrador de la campaña puede cambiar esta configuración."}
      </p>
      {secciones.includes("candidatos") && <Candidatos lista={d.candidatos} editable={editable} onCambio={hecho} />}
      {secciones.includes("temas") && <Temas lista={d.temas} editable={editable} onCambio={hecho} />}
      {secciones.includes("fuente") && <FuenteOnclusive onAviso={avisar} />}
      {secciones.includes("subcampanas") && <Subcampanas />}
      {secciones.includes("informe") && <InformePlantilla />}
      {secciones.includes("eventos") && <Eventos lista={d.eventos} editable={editable} onCambio={hecho} />}
      {secciones.includes("panel") && <Panel panel={d.panel} porDefecto={d.panel_por_defecto} catalogos={d.catalogos} editable={editable} onCambio={hecho} />}
    </div>
  );
}

// ───────────────────────────────────────── Candidatos
function Candidatos({ lista, editable, onCambio }) {
  const [editando, setEditando] = useState(null); // id | "nuevo"
  const [criterios, setCriterios] = useState(null); // id del candidato con criterios abiertos
  const hayPropio = lista.some((c) => c.tipo === "propio" && c.activo);
  return (
    <section className="cfc-sec">
      <div className="cfc-sec-cab">
        <div>
          <h3>Candidatos</h3>
          <p>El propio, sus rivales y las opciones solo de encuesta. No se borran: si ya tienen menciones o respuestas, se desactivan.
            Sus <b>criterios</b> deciden qué menciones del monitoreo son de cada uno.</p>
        </div>
        {editable && editando !== "nuevo" && <button className="cfc-btn" onClick={() => setEditando("nuevo")}>+ Agregar</button>}
      </div>
      {!hayPropio && <div className="cfc-alerta">La campaña no tiene candidato propio activo.</div>}
      {editando === "nuevo" && (
        <FormCandidato inicial={{ tipo: hayPropio ? "rival" : "propio", activo: true, color: "#6b7280" }}
          onCancelar={() => setEditando(null)}
          onGuardar={async (f) => { await pedir("/candidatos", "POST", f); setEditando(null); await onCambio("Candidato agregado"); }} />
      )}
      <div className="cfc-lista">
        {lista.map((c) => editando === c.id ? (
          <FormCandidato key={c.id} inicial={c} onCancelar={() => setEditando(null)}
            onGuardar={async (f) => { await pedir(`/candidatos/${c.id}`, "PUT", f); setEditando(null); await onCambio("Candidato guardado"); }} />
        ) : (
          <div key={c.id} className={"cfc-fila" + (c.activo ? "" : " off")}>
            <span className="cfc-color" style={{ background: c.color || "#c9c6bd" }} />
            <span className="cfc-nombre">{c.nombre}</span>
            <span className="cfc-tenue">{c.partido || "—"}</span>
            <span className={"cfc-chip " + c.tipo}>{ET_TIPO[c.tipo]}</span>
            <span className="cfc-tenue cfc-num">{c.menciones.toLocaleString("es-MX")} menciones</span>
            {!c.activo && <span className="cfc-chip off">Inactivo</span>}
            {c.tipo !== "encuesta" && c.activo && !c.tiene_criterio && <span className="cfc-chip sin">Sin criterios</span>}
            {c.tipo !== "encuesta" && <button className="cfc-link" onClick={() => setCriterios(criterios === c.id ? null : c.id)}>Criterios</button>}
            {editable && <button className="cfc-link" onClick={() => setEditando(c.id)}>Editar</button>}
          </div>
        )).flatMap((fila, i) => (criterios && lista[i]?.id === criterios && editando !== criterios ? [fila,
          <CriteriosCandidato key={`crit-${criterios}`} candidato={lista[i]} editable={editable}
            onCerrar={() => setCriterios(null)}
            onGuardado={async (n) => { setCriterios(null); await onCambio(n ? `Criterios guardados · ${n.toLocaleString("es-MX")} menciones descartadas se vuelven a revisar` : "Criterios guardados"); }} />] : [fila]))}
        {!lista.length && <div className="cfc-vacio">Sin candidatos.</div>}
      </div>
    </section>
  );
}

function FormCandidato({ inicial, onGuardar, onCancelar }) {
  const [f, setF] = useState({ nombre: "", partido: "", color: "#6b7280", orden: "", tipo: "rival", activo: true, ...inicial });
  const [error, setError] = useState(null);
  const [guardando, setGuardando] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value });
  async function guardar(e) {
    e.preventDefault(); setGuardando(true); setError(null);
    try { await onGuardar({ nombre: f.nombre, partido: f.partido, color: f.color, orden: f.orden ?? "", tipo: f.tipo, activo: f.activo }); }
    catch (e2) { setError(e2.message); setGuardando(false); }
  }
  return (
    <form className="cfc-form" onSubmit={guardar}>
      <div className="cfc-grid">
        <label className="cfc-campo cfc-ancho"><span>Nombre</span><input value={f.nombre} onChange={set("nombre")} required maxLength={120} /></label>
        <label className="cfc-campo"><span>Partido</span><input value={f.partido ?? ""} onChange={set("partido")} maxLength={60} placeholder="p. ej. MORENA" /></label>
        <label className="cfc-campo"><span>Color</span>
          <span className="cfc-colorin"><input type="color" value={f.color || "#6b7280"} onChange={set("color")} /><input value={f.color ?? ""} onChange={set("color")} maxLength={7} /></span>
        </label>
        <label className="cfc-campo"><span>Orden</span><input type="number" value={f.orden ?? ""} onChange={set("orden")} /></label>
      </div>
      <div className="cfc-radios">
        {TIPOS.map((t) => (
          <label key={t.v} title={t.ayuda}><input type="radio" checked={f.tipo === t.v} onChange={() => setF({ ...f, tipo: t.v })} /> {t.et}</label>
        ))}
        <label className="cfc-check"><input type="checkbox" checked={f.activo} onChange={set("activo")} /> Activo</label>
      </div>
      <p className="cfc-ayuda">{TIPOS.find((t) => t.v === f.tipo)?.ayuda}</p>
      {error && <div className="cfc-error">{error}</div>}
      <div className="cfc-acc">
        <button type="button" className="cfc-btn sec" onClick={onCancelar}>Cancelar</button>
        <button className="cfc-btn" disabled={guardando}>{guardando ? "Guardando…" : "Guardar"}</button>
      </div>
    </form>
  );
}

// ───────────────────────────────────────── Temas
function Temas({ lista, editable, onCambio }) {
  const [editando, setEditando] = useState(null);
  return (
    <section className="cfc-sec">
      <div className="cfc-sec-cab">
        <div>
          <h3>Temas de debate</h3>
          <p>La taxonomía con la que se clasifican las menciones. Los términos son las palabras que delatan cada tema.</p>
        </div>
        {editable && editando !== "nuevo" && <button className="cfc-btn" onClick={() => setEditando("nuevo")}>+ Agregar</button>}
      </div>
      {editando === "nuevo" && (
        <FormTema inicial={{ activo: true, color: "#6b7280", terminos: [] }} onCancelar={() => setEditando(null)}
          onGuardar={async (f) => { await pedir("/temas", "POST", f); setEditando(null); await onCambio("Tema agregado"); }} />
      )}
      <div className="cfc-lista">
        {lista.map((t) => editando === t.id ? (
          <FormTema key={t.id} inicial={t} onCancelar={() => setEditando(null)}
            onGuardar={async (f) => { await pedir(`/temas/${t.id}`, "PUT", f); setEditando(null); await onCambio("Tema guardado"); }} />
        ) : (
          <div key={t.id} className={"cfc-fila cfc-fila-tema" + (t.activo ? "" : " off")}>
            <span className="cfc-color" style={{ background: t.color || "#c9c6bd" }} />
            <span className="cfc-nombre">{t.nombre}</span>
            <span className="cfc-terminos">
              {t.terminos.length ? t.terminos.slice(0, 8).join(" · ") + (t.terminos.length > 8 ? ` · +${t.terminos.length - 8}` : "")
                : <span className="cfc-alerta-txt">Sin términos</span>}
            </span>
            {!t.activo && <span className="cfc-chip off">Inactivo</span>}
            {editable && <button className="cfc-link" onClick={() => setEditando(t.id)}>Editar</button>}
          </div>
        ))}
        {!lista.length && <div className="cfc-vacio">Sin temas.</div>}
      </div>
    </section>
  );
}

function FormTema({ inicial, onGuardar, onCancelar }) {
  const [f, setF] = useState({ nombre: "", color: "#6b7280", orden: "", activo: true, ...inicial, terminos: (inicial.terminos || []).join("\n") });
  const [error, setError] = useState(null);
  const [guardando, setGuardando] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value });
  const n = f.terminos.split(/[\n,]/).map((x) => x.trim()).filter(Boolean).length;
  async function guardar(e) {
    e.preventDefault(); setGuardando(true); setError(null);
    try { await onGuardar({ nombre: f.nombre, color: f.color, orden: f.orden ?? "", activo: f.activo, terminos: f.terminos.split(/[\n,]/) }); }
    catch (e2) { setError(e2.message); setGuardando(false); }
  }
  return (
    <form className="cfc-form" onSubmit={guardar}>
      <div className="cfc-grid">
        <label className="cfc-campo cfc-ancho"><span>Nombre</span><input value={f.nombre} onChange={set("nombre")} required maxLength={80} /></label>
        <label className="cfc-campo"><span>Color</span>
          <span className="cfc-colorin"><input type="color" value={f.color || "#6b7280"} onChange={set("color")} /><input value={f.color ?? ""} onChange={set("color")} maxLength={7} /></span>
        </label>
        <label className="cfc-campo"><span>Orden</span><input type="number" value={f.orden ?? ""} onChange={set("orden")} /></label>
      </div>
      <label className="cfc-campo"><span>Términos ({n})</span>
        <textarea rows={5} value={f.terminos} onChange={set("terminos")} placeholder={"Uno por línea o separados por comas\nagua\nfalta de agua\npipas"} />
      </label>
      <label className="cfc-check"><input type="checkbox" checked={f.activo} onChange={set("activo")} /> Activo</label>
      {error && <div className="cfc-error">{error}</div>}
      <div className="cfc-acc">
        <button type="button" className="cfc-btn sec" onClick={onCancelar}>Cancelar</button>
        <button className="cfc-btn" disabled={guardando}>{guardando ? "Guardando…" : "Guardar"}</button>
      </div>
    </form>
  );
}

// ───────────────────────────────────────── Eventos
function Eventos({ lista, editable, onCambio }) {
  const [f, setF] = useState({ fecha: "", etiqueta: "" });
  const [error, setError] = useState(null);
  async function agregar(e) {
    e.preventDefault(); setError(null);
    try { await pedir("/eventos", "POST", f); setF({ fecha: "", etiqueta: "" }); await onCambio("Evento agregado"); }
    catch (e2) { setError(e2.message); }
  }
  async function borrar(ev) {
    if (!window.confirm(`¿Quitar el evento «${ev.etiqueta}»?`)) return;
    try { await pedir(`/eventos/${ev.id}`, "DELETE"); await onCambio("Evento quitado"); }
    catch (e2) { setError(e2.message); }
  }
  return (
    <section className="cfc-sec">
      <div className="cfc-sec-cab">
        <div>
          <h3>Eventos</h3>
          <p>Fechas clave (debates, arranque de campaña, crisis) que se marcan en las gráficas de Digital.</p>
        </div>
      </div>
      {editable && (
        <form className="cfc-evento-form" onSubmit={agregar}>
          <input type="date" value={f.fecha} onChange={(e) => setF({ ...f, fecha: e.target.value })} required />
          <input value={f.etiqueta} onChange={(e) => setF({ ...f, etiqueta: e.target.value })} placeholder="Etiqueta, p. ej. Primer debate" required maxLength={80} />
          <button className="cfc-btn">Agregar</button>
        </form>
      )}
      {error && <div className="cfc-error">{error}</div>}
      <div className="cfc-lista">
        {lista.map((ev) => (
          <div key={ev.id} className="cfc-fila">
            <span className="cfc-fecha">{String(ev.fecha).slice(0, 10)}</span>
            <span className="cfc-nombre">{ev.etiqueta}</span>
            {ev.es_semilla && <span className="cfc-chip off">Ejemplo</span>}
            {editable && <button className="cfc-link rojo" onClick={() => borrar(ev)}>Quitar</button>}
          </div>
        ))}
        {!lista.length && <div className="cfc-vacio">Sin eventos.</div>}
      </div>
    </section>
  );
}

// ───────────────────────────────────────── Panel
function Panel({ panel, porDefecto, catalogos, editable, onCambio }) {
  const base = panel || porDefecto;
  const [f, setF] = useState({
    periodos: (base.periodos || []).join(", "), periodo_default: base.periodo_default,
    plataformas: base.plataformas || [], actualizacion: base.actualizacion || "diaria",
    umbrales: { ...porDefecto.umbrales, ...(base.umbrales || {}) },
  });
  const [error, setError] = useState(null);
  const [guardando, setGuardando] = useState(false);
  const periodos = [...new Set(f.periodos.split(/[\s,]+/).map(Number).filter((n) => Number.isInteger(n) && n > 0))].sort((a, b) => a - b);
  const setU = (k) => (e) => setF({ ...f, umbrales: { ...f.umbrales, [k]: e.target.value } });
  function alternar(p) {
    setF({ ...f, plataformas: f.plataformas.includes(p) ? f.plataformas.filter((x) => x !== p) : [...f.plataformas, p] });
  }
  async function guardar(e) {
    e.preventDefault(); setGuardando(true); setError(null);
    try {
      await pedir("/panel", "PUT", { ...f, periodos, periodo_default: Number(f.periodo_default) });
      await onCambio("Panel guardado");
    } catch (e2) { setError(e2.message); } finally { setGuardando(false); }
  }
  return (
    <section className="cfc-sec">
      <div className="cfc-sec-cab">
        <div>
          <h3>Panel de Digital</h3>
          <p>Cómo se ven los datos: periodos para comparar, plataformas visibles y cuándo marcar alertas.</p>
        </div>
      </div>
      {!panel && <div className="cfc-alerta">Esta campaña aún no tiene panel configurado; se muestran los valores sugeridos.</div>}
      <form className="cfc-form" onSubmit={guardar}>
        <fieldset disabled={!editable} className="cfc-fs">
          <div className="cfc-grid">
            <label className="cfc-campo"><span>Periodos (días)</span>
              <input value={f.periodos} onChange={(e) => setF({ ...f, periodos: e.target.value })} placeholder="1, 7, 15, 30" />
            </label>
            <label className="cfc-campo"><span>Periodo por defecto</span>
              <select value={f.periodo_default} onChange={(e) => setF({ ...f, periodo_default: e.target.value })}>
                {periodos.map((p) => <option key={p} value={p}>{p} día{p === 1 ? "" : "s"}</option>)}
              </select>
            </label>
            <label className="cfc-campo"><span>Actualización</span>
              <select value={f.actualizacion} onChange={(e) => setF({ ...f, actualizacion: e.target.value })}>
                {catalogos.actualizacion.map((a) => <option key={a} value={a}>{a}</option>)}
              </select>
            </label>
          </div>
          <div className="cfc-campo"><span>Plataformas visibles</span>
            <div className="cfc-chips">
              {catalogos.plataformas.map((p) => (
                <label key={p} className={"cfc-chipsel" + (f.plataformas.includes(p) ? " on" : "")}>
                  <input type="checkbox" checked={f.plataformas.includes(p)} onChange={() => alternar(p)} /> {p}
                </label>
              ))}
            </div>
          </div>
          <div className="cfc-grid">
            <label className="cfc-campo"><span>Sensibilidad de picos</span>
              <input type="number" step="0.5" min="0.5" max="10" value={f.umbrales.pico_sigmas} onChange={setU("pico_sigmas")} />
              <small>Desviaciones sobre el promedio para marcar un día como pico.</small>
            </label>
            <label className="cfc-campo"><span>Ratio verde (mín.)</span>
              <input type="number" step="0.1" min="0.1" value={f.umbrales.ratio_verde_min} onChange={setU("ratio_verde_min")} />
              <small>Menciones por usuario único para semáforo verde.</small>
            </label>
            <label className="cfc-campo"><span>Ratio amarillo (mín.)</span>
              <input type="number" step="0.1" min="0.1" value={f.umbrales.ratio_amarillo_min} onChange={setU("ratio_amarillo_min")} />
              <small>Debajo de este valor, semáforo rojo.</small>
            </label>
            <label className="cfc-campo"><span>Retención positiva (%)</span>
              <input type="number" step="1" min="0" max="100" value={f.umbrales.retencion_positiva_pct} onChange={setU("retencion_positiva_pct")} />
              <small>Usuarios que regresan, para considerarla sana.</small>
            </label>
          </div>
        </fieldset>
        {error && <div className="cfc-error">{error}</div>}
        {editable && <div className="cfc-acc"><button className="cfc-btn" disabled={guardando}>{guardando ? "Guardando…" : "Guardar panel"}</button></div>}
      </form>
    </section>
  );
}
