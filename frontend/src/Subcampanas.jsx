// Subcampanas.jsx — Configuración de las subcampañas del Tracker (bloque S1).
// Una subcampaña es un tema que se sigue dentro de la campaña. Una mención de la conversación de
// Onclusive entra si trae alguna de sus ETIQUETAS de Onclusive o alguna de sus PALABRAS, y no tiene
// ninguna palabra EXCLUIDA. X llega sin texto: ahí las palabras las aplica Onclusive en su servidor
// (en la siguiente corrida). Se edita con el permiso 'configurar'; el resto la ve.
import { useEffect, useMemo, useState } from "react";
import { opcionesCampana } from "./campanaActiva.js";
import "./ConfiguracionCampana.css";

const API = (import.meta.env.VITE_API_URL || "http://localhost:3001") + "/api/campana-config/subcampanas";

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
const n = (v) => Number(v || 0).toLocaleString("es-MX");
const aTexto = (l) => (l || []).join("\n");
const aLista = (t) => String(t || "").split("\n").map((x) => x.trim()).filter(Boolean);

export default function Subcampanas({ onCambio }) {
  const [d, setD] = useState(null);
  const [error, setError] = useState(null);
  const [aviso, setAviso] = useState(null);
  const [editando, setEditando] = useState(null); // id | "nueva"

  async function cargar() {
    try { const r = await pedir(""); setD({ ...r, subcampanas: r.subcampanas || [], etiquetas: r.etiquetas || [] }); setError(null); }
    catch (e) { setError(e.message); }
  }
  useEffect(() => { cargar(); }, []);
  function avisar(t) { setAviso(t); setTimeout(() => setAviso(null), 4000); }
  async function hecho(t) { setEditando(null); await cargar(); avisar(t); onCambio?.(); }

  if (error && !d) return <div className="cfc-error">{error}</div>;
  if (!d) return <div className="cfc-vacio">Cargando subcampañas…</div>;
  const editable = d.puede_configurar;
  const conv = d.conversacion || {};

  return (
    <section className="cfc-sec">
      {aviso && <div className="cfc-toast">{aviso}</div>}
      <div className="cfc-sec-cab">
        <div>
          <h3>Subcampañas</h3>
          <p>Temas que se siguen dentro de la campaña sobre la conversación de Onclusive ({n(conv.total)} menciones
            {conv.x_sin_texto ? `, ${n(conv.x_sin_texto)} de X sin texto` : ""}). Una mención entra si trae alguna de sus
            <b> etiquetas de Onclusive</b> o alguna de sus <b>palabras</b>, y no tiene palabras excluidas. Una misma mención
            puede estar en varias subcampañas.</p>
        </div>
        {editable && editando !== "nueva" && <button className="cfc-btn" onClick={() => setEditando("nueva")}>+ Agregar</button>}
      </div>
      {editando === "nueva" && (
        <FormSub inicial={{ activo: true, color: "#6b7280" }} etiquetas={d.etiquetas} editable
          onCancelar={() => setEditando(null)}
          onGuardar={async (f) => { const r = await pedir("", "POST", f); await hecho(`Subcampaña agregada · ${n(r.asignadas)} menciones`); }} />
      )}
      <div className="cfc-lista">
        {d.subcampanas.map((s) => editando === s.id ? (
          <FormSub key={s.id} inicial={s} etiquetas={d.etiquetas} editable={editable}
            onCancelar={() => setEditando(null)}
            onBorrar={editable ? async () => {
              if (!confirm(`¿Borrar la subcampaña «${s.nombre}»? Se pierde su configuración.`)) return;
              await pedir(`/${s.id}`, "DELETE"); await hecho("Subcampaña borrada");
            } : null}
            onGuardar={async (f) => {
              const r = await pedir(`/${s.id}`, "PUT", f);
              await hecho(`Subcampaña guardada · ${n(r.asignadas)} menciones` + (r.x_pendiente ? " · X se revisa en la siguiente corrida de Onclusive" : ""));
            }} />
        ) : (
          <div key={s.id} className={"cfc-fila" + (s.activo ? "" : " off")} data-subcampana={s.nombre}>
            <span className="cfc-color" style={{ background: s.color || "#c9c6bd" }} />
            <span className="cfc-nombre">{s.nombre}</span>
            <span className="cfc-tenue cfc-terminos" title={s.descripcion || ""}>
              {s.etiquetas.length} etiquetas · {s.palabras.length} palabras{s.excluir.length ? ` · ${s.excluir.length} excluidas` : ""}
            </span>
            <span className="cfc-tenue cfc-num" title={`Por etiqueta ${n(s.por_etiqueta)} · por palabra ${n(s.por_palabra)} · X por palabra ${n(s.por_onclusive)}`}>
              {n(s.menciones)} menciones
            </span>
            {!s.activo && <span className="cfc-chip off">Inactiva</span>}
            {s.activo && !s.etiquetas.length && !s.palabras.length && <span className="cfc-chip sin">Sin criterios</span>}
            {s.x_revisar && s.palabras.length > 0 && <span className="cfc-chip" title="Onclusive revisa X con las palabras en su siguiente corrida">X pendiente</span>}
            <button className="cfc-link" onClick={() => setEditando(s.id)}>{editable ? "Editar" : "Ver"}</button>
          </div>
        ))}
        {!d.subcampanas.length && <div className="cfc-vacio">Sin subcampañas.</div>}
      </div>
    </section>
  );
}

function FormSub({ inicial, etiquetas, editable, onGuardar, onCancelar, onBorrar }) {
  const [f, setF] = useState({
    nombre: "", descripcion: "", color: "#6b7280", orden: "", activo: true, ...inicial,
    palabras: aTexto(inicial.palabras), excluir: aTexto(inicial.excluir),
    etiquetas: new Set(inicial.etiquetas || []),
  });
  const [buscar, setBuscar] = useState("");
  const [error, setError] = useState(null);
  const [guardando, setGuardando] = useState(false);
  const [prueba, setPrueba] = useState({ texto: "", r: null, probando: false });
  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value });

  // Las etiquetas elegidas que ya no aparecen en la conversación también se muestran (con 0)
  const lista = useMemo(() => {
    const conocidas = new Map(etiquetas.map((e) => [e.etiqueta, e.menciones]));
    for (const e of f.etiquetas) if (!conocidas.has(e)) conocidas.set(e, 0);
    const q = buscar.trim().toLowerCase();
    return [...conocidas.entries()]
      .filter(([e]) => !q || e.toLowerCase().includes(q) || f.etiquetas.has(e))
      .sort((a, b) => (f.etiquetas.has(b[0]) - f.etiquetas.has(a[0])) || b[1] - a[1]);
  }, [etiquetas, f.etiquetas, buscar]);

  function alternar(e) {
    const s = new Set(f.etiquetas);
    s.has(e) ? s.delete(e) : s.add(e);
    setF({ ...f, etiquetas: s });
  }
  const cuerpo = () => ({
    nombre: f.nombre, descripcion: f.descripcion, color: f.color, orden: f.orden === "" ? "" : Number(f.orden), activo: f.activo,
    palabras: aLista(f.palabras), excluir: aLista(f.excluir), etiquetas: [...f.etiquetas],
  });
  async function guardar(e) {
    e.preventDefault(); setGuardando(true); setError(null);
    try { await onGuardar(cuerpo()); }
    catch (e2) { setError(e2.message); setGuardando(false); }
  }
  async function probar() {
    setPrueba((p) => ({ ...p, probando: true, r: null })); setError(null);
    try {
      const r = await pedir("/probar", "POST", { texto: prueba.texto, palabras: aLista(f.palabras), excluir: aLista(f.excluir) });
      setPrueba((p) => ({ ...p, r, probando: false }));
    } catch (e2) { setError(e2.message); setPrueba((p) => ({ ...p, probando: false })); }
  }

  return (
    <form className="cfc-form cfc-criterios" onSubmit={guardar} aria-label={`Subcampaña ${f.nombre || "nueva"}`}>
      <div className="cfc-grid">
        <label className="cfc-campo"><span>Nombre</span><input value={f.nombre} onChange={set("nombre")} required maxLength={60} disabled={!editable} /></label>
        <label className="cfc-campo"><span>Color</span>
          <span className="cfc-colorin"><input type="color" value={f.color || "#6b7280"} onChange={set("color")} disabled={!editable} />
            <input value={f.color ?? ""} onChange={set("color")} maxLength={7} disabled={!editable} /></span>
        </label>
        <label className="cfc-campo"><span>Orden</span><input type="number" value={f.orden ?? ""} onChange={set("orden")} disabled={!editable} /></label>
        <label className="cfc-campo cfc-ancho"><span>Qué analizar</span>
          <input value={f.descripcion ?? ""} onChange={set("descripcion")} maxLength={400} disabled={!editable}
            placeholder="Por ejemplo: incidentes, prevención y operativos; fecha, ubicación y actuación de la autoridad" /></label>
      </div>

      <div className="cfc-campo">
        <span>Etiquetas de Onclusive · {f.etiquetas.size} elegidas</span>
        <input value={buscar} onChange={(e) => setBuscar(e.target.value)} placeholder="Buscar etiqueta…" aria-label="Buscar etiqueta" />
        <div className="cfc-chips sc-etiquetas">
          {lista.map(([e, m]) => (
            <label key={e} className={"cfc-chipsel" + (f.etiquetas.has(e) ? " on" : "")}>
              <input type="checkbox" checked={f.etiquetas.has(e)} onChange={() => alternar(e)} disabled={!editable} />
              {e} <small className="cfc-tenue">{n(m)}</small>
            </label>
          ))}
          {!lista.length && <span className="cfc-tenue">Sin etiquetas con ese texto.</span>}
        </div>
        <small className="cfc-tenue">Las pone Onclusive con las reglas de tu espacio de trabajo. Valen para todas las redes, X incluida.</small>
      </div>

      <div className="cfc-crit-grid">
        <label className="cfc-campo"><span>Palabras</span>
          <textarea rows={5} value={f.palabras} onChange={set("palabras")} disabled={!editable} placeholder={"bache\nfuga de agua\nrobo*"} aria-label="Palabras" />
          <small className="cfc-tenue">Una por renglón; frase completa; «robo*» = que empiece con «robo». En X las busca Onclusive.</small>
        </label>
        <label className="cfc-campo"><span>Excluir</span>
          <textarea rows={5} value={f.excluir} onChange={set("excluir")} disabled={!editable} placeholder={"Ciudad Madero"} aria-label="Excluir" />
          <small className="cfc-tenue">Si aparece alguna, la mención no entra a esta subcampaña.</small>
        </label>
      </div>

      <div className="cfc-crit-prueba">
        <label className="cfc-campo"><span>Probar las palabras con un texto</span>
          <textarea rows={2} value={prueba.texto} onChange={(e) => setPrueba({ texto: e.target.value, r: null })}
            placeholder="Pega una publicación para ver si entraría por palabra" aria-label="Texto de prueba" />
        </label>
        <button type="button" className="cfc-btn sec" disabled={prueba.probando || !prueba.texto.trim()} onClick={probar}>Probar</button>
        {prueba.r && (
          <div className={"cfc-crit-res " + (prueba.r.entra ? "si" : "no")}>
            {prueba.r.entra ? "Sí: entraría por palabra" : `No: ${prueba.r.motivo}`}
          </div>
        )}
      </div>

      <div className="cfc-radios">
        <label className="cfc-check"><input type="checkbox" checked={f.activo} onChange={set("activo")} disabled={!editable} /> Activa</label>
        {inicial.x_mensaje && <span className="cfc-tenue">X: {inicial.x_mensaje}</span>}
      </div>
      {error && <div className="cfc-error">{error}</div>}
      <div className="cfc-acc">
        {onBorrar && <button type="button" className="cfc-link rojo" onClick={onBorrar}>Borrar</button>}
        <button type="button" className="cfc-btn sec" onClick={onCancelar}>{editable ? "Cancelar" : "Cerrar"}</button>
        {editable && <button className="cfc-btn" disabled={guardando}>{guardando ? "Guardando…" : "Guardar"}</button>}
      </div>
    </form>
  );
}
