// PlaneacionTerritorio.jsx — pestaña «Planeación» de Territorio (fase 5 · bloque 5d).
//
// Tres apartados:
//   · Promoción     metas por tipo de actividad; meta y prioridad por sección (una a una o en bloque)
//   · Movilización  modo «Meta global» (se reparte por lista nominal) o «Meta por sección»
//                   (el total es la suma); cada sección se baja a sus casillas
//   · Rutas         plan de recorridos de las brigadas, dibujado sobre el mapa
// Capturan el admin de la campaña y los coordinadores (permiso «editar»); el resto consulta.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import MapaCoropletico, { COLOR_VOTANTE, ETIQUETA_VOTANTE } from "./MapaCoropletico";
import { useLeaflet } from "./useLeaflet.js";
import { opcionesCampana } from "./campanaActiva.js";
import "./PlaneacionTerritorio.css";

const API = (import.meta.env.VITE_API_URL || "http://localhost:3001") + "/api/territorio/planeacion";
const TIPOS = ["duro", "blando", "oposicion"];
const fmt = (n) => (n == null ? "—" : Number(n).toLocaleString("es-MX"));

async function pedir(ruta = "", metodo = "GET", cuerpo) {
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

// Número editable que guarda al salir del campo o con Enter (vacío = sin meta).
function CeldaNumero({ valor, onGuardar, deshabilitado, ancho = 84, placeholder = "—", etiqueta }) {
  const [t, setT] = useState(valor == null ? "" : String(valor));
  const [estado, setEstado] = useState(null); // null | 'guardando' | 'error'
  useEffect(() => { setT(valor == null ? "" : String(valor)); }, [valor]);
  async function guardar() {
    const nuevo = t.trim() === "" ? null : Number(t);
    if (nuevo === (valor == null ? null : Number(valor))) return;
    setEstado("guardando");
    try { await onGuardar(nuevo); setEstado(null); }
    catch { setEstado("error"); setT(valor == null ? "" : String(valor)); }
  }
  if (deshabilitado) return <span className="pl-num">{fmt(valor)}</span>;
  return (
    <input className={"pl-celda" + (estado ? " " + estado : "")} style={{ width: ancho }} inputMode="numeric"
      aria-label={etiqueta} value={t} placeholder={placeholder}
      onChange={(e) => setT(e.target.value.replace(/\D/g, ""))}
      onBlur={guardar} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} />
  );
}

export default function PlaneacionTerritorio() {
  const [datos, setDatos] = useState(null);
  const [error, setError] = useState(null);
  const [apartado, setApartado] = useState("promocion");
  const [aviso, setAviso] = useState(null);

  const cargar = useCallback(async () => {
    try { setDatos(await pedir()); setError(null); }
    catch (e) { setError(e.message); }
  }, []);
  useEffect(() => { cargar(); }, [cargar]);
  const avisar = useCallback((t) => { setAviso(t); setTimeout(() => setAviso(null), 3500); }, []);

  if (error && !datos) return <div className="pl"><div className="pl-error">No se pudo cargar la planeación: {error}</div></div>;
  if (!datos) return <div className="pl"><div className="pl-cargando">Cargando planeación…</div></div>;

  const puede = datos.puede_editar;
  return (
    <div className="pl">
      {aviso && <div className="pl-toast">{aviso}</div>}
      <div className="pl-cab">
        <div>
          <h2>Planeación de la campaña</h2>
          <p>Metas de promoción y movilización y plan de rutas de las brigadas{!puede && " · Solo lectura"}</p>
        </div>
        <nav className="pl-tabs" role="tablist">
          {[["promocion", "Promoción"], ["movilizacion", "Movilización"], ["rutas", "Rutas"]].map(([id, t]) => (
            <button key={id} role="tab" aria-selected={apartado === id} className={"pl-tab" + (apartado === id ? " on" : "")}
              onClick={() => setApartado(id)}>{t}</button>
          ))}
        </nav>
      </div>
      {error && <div className="pl-error">{error}</div>}
      {apartado === "promocion" && <Promocion datos={datos} puede={puede} recargar={cargar} avisar={avisar} />}
      {apartado === "movilizacion" && <Movilizacion datos={datos} puede={puede} recargar={cargar} avisar={avisar} />}
      {apartado === "rutas" && <Rutas secciones={datos.secciones} puede={puede} avisar={avisar} />}
    </div>
  );
}

// ═══════════════════════════════════════════════════════════ Promoción
function colorAvance(p) {
  if (p.meta_actividades == null || p.meta_actividades === 0) return "#ece7e0";
  const r = p.total_act / p.meta_actividades;
  return r >= 1 ? "#2d7a3e" : r >= 0.5 ? "#c17817" : "#c8483d";
}

function Promocion({ datos, puede, recargar, avisar }) {
  const secciones = useMemo(() => datos.secciones.features.map((f) => f.properties), [datos]);
  const [sel, setSel] = useState(null);
  const [colorPor, setColorPor] = useState("tipo"); // tipo | avance
  const [filtroTipo, setFiltroTipo] = useState("todos");
  const [soloPrior, setSoloPrior] = useState(false);
  const [buscar, setBuscar] = useState("");
  const r = datos.resumen;

  const visibles = useMemo(() => secciones.filter((s) =>
    (filtroTipo === "todos" || s.tipo_votante === filtroTipo) && (!soloPrior || s.prioritaria)
    && (!buscar.trim() || String(s.seccion).includes(buscar.trim()))), [secciones, filtroTipo, soloPrior, buscar]);
  const atenuar = useMemo(() => {
    if (visibles.length === secciones.length) return null;
    const ok = new Set(visibles.map((s) => s.seccion_id));
    return new Set(secciones.filter((s) => !ok.has(s.seccion_id)).map((s) => s.seccion_id));
  }, [visibles, secciones]);
  const elegida = secciones.find((s) => s.seccion_id === sel) || null;
  const ejemplo = datos.tipos.some((t) => t.es_semilla);

  return (
    <div className="pl-bloque">
      <section className="pl-card">
        <div className="pl-card-cab">
          <h3>Metas por tipo de actividad</h3>
          {ejemplo && <span className="pl-ej">Hay metas de ejemplo; al guardarlas dejan de serlo</span>}
        </div>
        <table className="pl-tabla">
          <thead><tr><th>Actividad</th><th className="n">Meta total</th><th className="n">Meta por sección</th><th className="n">Realizado</th><th>Avance</th></tr></thead>
          <tbody>
            {datos.tipos.map((t) => {
              const pct = t.meta ? Math.min(100, Math.round((t.realizado / t.meta) * 100)) : null;
              const guardar = (campo) => async (v) => {
                await pedir(`/tipos/${t.actividad_id}`, "PUT", { meta: t.meta, meta_seccion: t.meta_seccion, [campo]: v });
                await recargar(); avisar(`Meta de «${t.nombre}» guardada`);
              };
              return (
                <tr key={t.actividad_id}>
                  <td><i className="pl-dot" style={{ background: t.color || "#9a948c" }} />{t.nombre}{t.es_semilla && <span className="pl-ej mini">Ej.</span>}</td>
                  <td className="n"><CeldaNumero valor={t.meta} deshabilitado={!puede} onGuardar={guardar("meta")} etiqueta={`Meta total de ${t.nombre}`} /></td>
                  <td className="n"><CeldaNumero valor={t.meta_seccion} deshabilitado={!puede} onGuardar={guardar("meta_seccion")} etiqueta={`Meta por sección de ${t.nombre}`} /></td>
                  <td className="n">{fmt(t.realizado)}</td>
                  <td>{pct == null ? <span className="pl-tn">Sin meta</span>
                    : <div className="pl-barra"><div style={{ width: `${pct}%`, background: t.color || "#534AB7" }} /><span>{pct}%</span></div>}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>

      <section className="pl-card">
        <div className="pl-card-cab">
          <h3>Secciones</h3>
          <span className="pl-tn">{r.prioritarias} prioritarias · {r.con_meta} de {r.secciones} con meta · {fmt(r.actividades)} de {fmt(r.suma_meta_actividades)} actividades</span>
        </div>
        <div className="pl-dos">
          <div>
            <div className="pl-chips" style={{ marginBottom: 8 }}>
              <span className="pl-tn">Colorear por</span>
              <button className={"pl-chip" + (colorPor === "tipo" ? " on" : "")} onClick={() => setColorPor("tipo")}>Tipo de votante</button>
              <button className={"pl-chip" + (colorPor === "avance" ? " on" : "")} onClick={() => setColorPor("avance")}>Avance de la meta</button>
            </div>
            <MapaCoropletico datos={datos.secciones} alto={480} ancho={540} seleccion={sel} atenuar={atenuar}
              colorDe={colorPor === "avance" ? colorAvance : undefined}
              marcaDe={(p) => p.prioritaria}
              tipDe={(p) => `${p.total_act}${p.meta_actividades != null ? ` de ${p.meta_actividades}` : ""} actividades${p.prioritaria ? " · prioritaria" : ""}`}
              leyenda={colorPor === "avance"
                ? [{ color: "#2d7a3e", etiqueta: "Meta cumplida" }, { color: "#c17817", etiqueta: "50% o más" },
                   { color: "#c8483d", etiqueta: "Menos de 50%" }, { color: "#ece7e0", etiqueta: "Sin meta" }, { marca: true, etiqueta: "Prioritaria" }]
                : [...TIPOS.map((t) => ({ color: COLOR_VOTANTE[t], etiqueta: ETIQUETA_VOTANTE[t] })), { marca: true, etiqueta: "Prioritaria" }]}
              onSeccion={(p) => setSel(p.seccion_id)} />
          </div>
          <aside className="pl-lado">
            {elegida
              ? <EditorSeccionPromo key={elegida.seccion_id + ":" + elegida.meta_actividades + ":" + elegida.prioritaria} s={elegida} puede={puede}
                  onCerrar={() => setSel(null)} onGuardado={async (t) => { await recargar(); avisar(t); }} />
              : <div className="pl-pista">Elige una sección en el mapa o en la lista para {puede ? "fijar su meta y prioridad" : "ver su meta"}.</div>}
            <div className="pl-chips">
              {["todos", ...TIPOS].map((t) => (
                <button key={t} className={"pl-chip" + (filtroTipo === t ? " on" : "")} onClick={() => setFiltroTipo(t)}>
                  {t !== "todos" && <i style={{ background: COLOR_VOTANTE[t] }} />}{t === "todos" ? "Todos" : ETIQUETA_VOTANTE[t]}
                </button>
              ))}
              <label className="pl-check"><input type="checkbox" checked={soloPrior} onChange={(e) => setSoloPrior(e.target.checked)} /> Solo prioritarias</label>
            </div>
            <input className="pl-buscar" value={buscar} onChange={(e) => setBuscar(e.target.value.replace(/\D/g, ""))} placeholder="Buscar sección" inputMode="numeric" />
            <div className="pl-lista">
              <div className="pl-lista-n">{visibles.length} sección(es)</div>
              {visibles.map((s) => (
                <button key={s.seccion_id} className={"pl-item" + (s.seccion_id === sel ? " on" : "")} onClick={() => setSel(s.seccion_id)}>
                  <i style={{ background: COLOR_VOTANTE[s.tipo_votante] || COLOR_VOTANTE._sin }} />
                  <span className="pl-item-num">{s.seccion}</span>
                  <span className="pl-item-txt">{s.total_act} de {s.meta_actividades ?? "—"} actividades</span>
                  {s.prioritaria && <span className="pl-prior">Prioritaria</span>}
                </button>
              ))}
            </div>
            {puede && <BloquePromo filtroTipo={filtroTipo} soloPrior={soloPrior} n={secciones.filter((s) =>
              (filtroTipo === "todos" || s.tipo_votante === filtroTipo) && (!soloPrior || s.prioritaria)).length}
              onAplicado={async (t) => { await recargar(); avisar(t); }} />}
          </aside>
        </div>
      </section>
    </div>
  );
}

function EditorSeccionPromo({ s, puede, onCerrar, onGuardado }) {
  const [meta, setMeta] = useState(s.meta_actividades == null ? "" : String(s.meta_actividades));
  const [prior, setPrior] = useState(!!s.prioritaria);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState(null);
  const cambio = meta !== (s.meta_actividades == null ? "" : String(s.meta_actividades)) || prior !== !!s.prioritaria;
  async function guardar() {
    setGuardando(true); setError(null);
    try {
      await pedir(`/secciones/${s.seccion_id}`, "PUT", { meta_actividades: meta === "" ? null : Number(meta), prioritaria: prior });
      await onGuardado(`Sección ${s.seccion} guardada`);
    } catch (e) { setError(e.message); } finally { setGuardando(false); }
  }
  return (
    <div className="pl-editor">
      <div className="pl-editor-cab">
        <b>Sección {s.seccion}</b>
        <span className={"pl-tipo " + (s.tipo_votante || "sin")}>{ETIQUETA_VOTANTE[s.tipo_votante] || "Sin datos"}</span>
        <button className="pl-x" onClick={onCerrar} aria-label="Cerrar">×</button>
      </div>
      <div className="pl-tn">{s.total_act} actividades a la fecha · lista nominal {fmt(s.lista_nominal)}</div>
      {puede ? (
        <>
          <div className="pl-fila">
            <label>Meta de actividades
              <input inputMode="numeric" value={meta} onChange={(e) => setMeta(e.target.value.replace(/\D/g, ""))} placeholder="Sin meta" />
            </label>
            <label className="pl-check"><input type="checkbox" checked={prior} onChange={(e) => setPrior(e.target.checked)} /> Prioritaria</label>
          </div>
          <div className="pl-pie"><button className="pl-btn" disabled={!cambio || guardando} onClick={guardar}>{guardando ? "Guardando…" : "Guardar"}</button></div>
        </>
      ) : (
        <div>Meta: <b>{s.meta_actividades ?? "sin meta"}</b>{s.prioritaria && " · Prioritaria"}</div>
      )}
      {error && <div className="pl-error">{error}</div>}
    </div>
  );
}

function BloquePromo({ filtroTipo, soloPrior, n, onAplicado }) {
  const [abierto, setAbierto] = useState(false);
  const [prior, setPrior] = useState("igual");   // igual | si | no
  const [cambiaMeta, setCambiaMeta] = useState(false);
  const [meta, setMeta] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState(null);
  const grupo = `${filtroTipo === "todos" ? "todas las secciones" : `las secciones ${ETIQUETA_VOTANTE[filtroTipo].toLowerCase()}s`}${soloPrior ? " prioritarias" : ""}`;
  async function aplicar() {
    const cambios = {};
    if (prior !== "igual") cambios.prioritaria = prior === "si";
    if (cambiaMeta) cambios.meta_actividades = meta === "" ? null : Number(meta);
    if (!window.confirm(`Se cambiarán ${n} sección(es): ${grupo}. ¿Continuar?`)) return;
    setEnviando(true); setError(null);
    try {
      const d = await pedir("/secciones/bloque", "POST", {
        filtro: { tipo_votante: filtroTipo === "todos" ? null : filtroTipo, solo_prioritarias: soloPrior }, cambios });
      setAbierto(false);
      await onAplicado(`${d.secciones} sección(es) actualizadas`);
    } catch (e) { setError(e.message); } finally { setEnviando(false); }
  }
  if (!abierto) return <button className="pl-btn sec" onClick={() => setAbierto(true)}>Cambiar varias secciones a la vez…</button>;
  return (
    <div className="pl-editor">
      <div className="pl-editor-cab"><b>En bloque</b><button className="pl-x" onClick={() => setAbierto(false)} aria-label="Cerrar">×</button></div>
      <p className="pl-tn">Se aplica a {grupo} ({n}). Usa los filtros de arriba para elegir el grupo.</p>
      <label>Prioridad
        <select value={prior} onChange={(e) => setPrior(e.target.value)}>
          <option value="igual">No cambiar</option><option value="si">Marcar como prioritarias</option><option value="no">Quitar prioridad</option>
        </select>
      </label>
      <label className="pl-check"><input type="checkbox" checked={cambiaMeta} onChange={(e) => setCambiaMeta(e.target.checked)} /> Fijar la meta de actividades</label>
      {cambiaMeta && <input inputMode="numeric" value={meta} onChange={(e) => setMeta(e.target.value.replace(/\D/g, ""))} placeholder="Vacío = sin meta" />}
      <div className="pl-pie"><button className="pl-btn" disabled={enviando || (prior === "igual" && !cambiaMeta) || n === 0} onClick={aplicar}>{enviando ? "Aplicando…" : "Aplicar"}</button></div>
      {error && <div className="pl-error">{error}</div>}
    </div>
  );
}

// ═══════════════════════════════════════════════════════════ Movilización
function Movilizacion({ datos, puede, recargar, avisar }) {
  const m = datos.movilizacion;
  const secciones = useMemo(() => datos.secciones.features.map((f) => f.properties), [datos]);
  const [global, setGlobal] = useState(m.meta_global == null ? "" : String(m.meta_global));
  const [abierta, setAbierta] = useState(null);   // seccion_id con casillas desplegadas
  const [buscar, setBuscar] = useState("");
  const [soloDescuadre, setSoloDescuadre] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState(null);
  useEffect(() => { setGlobal(m.meta_global == null ? "" : String(m.meta_global)); }, [m.meta_global]);

  const esGlobal = m.modo === "global";
  const descuadreTotal = esGlobal && m.meta_global != null && m.secciones_con_meta > 0 && Number(m.suma_secciones) !== Number(m.meta_global);
  const descuadra = (s) => s.mov_meta != null && s.casillas_con_meta > 0 && Number(s.suma_casillas) !== Number(s.mov_meta);
  const nDescuadre = secciones.filter(descuadra).length;
  const visibles = secciones.filter((s) => (!buscar.trim() || String(s.seccion).includes(buscar.trim())) && (!soloDescuadre || descuadra(s)));

  async function accion(fn, texto) {
    setOcupado(true); setError(null);
    try { await fn(); await recargar(); avisar(texto); }
    catch (e) { setError(e.message); }
    finally { setOcupado(false); }
  }
  function cambiarModo(modo) {
    if (modo === m.modo) return;
    const msg = modo === "global"
      ? `La meta global quedará en ${fmt(m.suma_secciones)} (la suma actual de las secciones). Después puedes cambiarla y repartirla. ¿Continuar?`
      : `La meta total pasará a ser la suma de las secciones: ${fmt(m.suma_secciones)}${m.meta_global != null ? ` (hoy es ${fmt(m.meta_global)})` : ""}. ¿Continuar?`;
    if (!window.confirm(msg)) return;
    accion(() => pedir("/movilizacion", "PUT", { modo, meta_global: null }),
      modo === "global" ? "Modo «Meta global» activo" : "Modo «Meta por sección» activo");
  }
  function repartir() {
    if (!window.confirm(`Se reemplazarán las metas de las ${m.secciones_con_meta || secciones.length} secciones con el reparto de ${fmt(m.meta_global)} según la lista nominal. Las metas por casilla no cambian hasta que las repartas. ¿Continuar?`)) return;
    accion(() => pedir("/movilizacion/repartir-secciones", "POST", {}), "Meta repartida entre las secciones");
  }
  function repartirCasillas(seccion) {
    const msg = seccion ? `Se reemplazarán las metas de las casillas de la sección ${seccion.seccion}. ¿Continuar?`
      : "Se reemplazarán las metas de todas las casillas con el reparto de cada sección según la lista nominal. ¿Continuar?";
    if (!window.confirm(msg)) return;
    accion(() => pedir("/movilizacion/repartir-casillas", "POST", { seccion_id: seccion?.seccion_id ?? null }),
      seccion ? `Casillas de la sección ${seccion.seccion} repartidas` : "Metas repartidas a las casillas");
  }

  return (
    <div className="pl-bloque">
      <section className="pl-card">
        <div className="pl-card-cab"><h3>Meta de movilización</h3></div>
        <div className="pl-modos" role="radiogroup" aria-label="Modo de la meta">
          {[["global", "Meta global", "Capturas el total y se reparte entre las secciones según su lista nominal."],
            ["por_seccion", "Meta por sección", "Capturas cada sección y el total es la suma."]].map(([id, t, d]) => (
            <label key={id} className={"pl-modo" + (m.modo === id ? " on" : "")}>
              <input type="radio" name="modo" checked={m.modo === id} disabled={!puede || ocupado} onChange={() => cambiarModo(id)} />
              <span><b>{t}</b><small>{d}</small></span>
            </label>
          ))}
        </div>
        <div className="pl-kpis">
          <div className="pl-kpi"><span>Meta total</span>
            {esGlobal && puede
              ? <div className="pl-global">
                  <input inputMode="numeric" value={global} onChange={(e) => setGlobal(e.target.value.replace(/\D/g, ""))} aria-label="Meta global" />
                  <button className="pl-btn" disabled={ocupado || global === "" || Number(global) === Number(m.meta_global)}
                    onClick={() => accion(() => pedir("/movilizacion", "PUT", { modo: "global", meta_global: Number(global) }), "Meta global guardada")}>Guardar</button>
                </div>
              : <b>{fmt(m.meta_global)}</b>}
          </div>
          <div className="pl-kpi"><span>Suma de secciones</span><b>{fmt(m.suma_secciones)}</b><small>{m.secciones_con_meta} de {secciones.length} con meta</small></div>
          <div className="pl-kpi"><span>Suma de casillas</span><b>{fmt(m.suma_casillas)}</b></div>
          <div className="pl-kpi"><span>Lista nominal</span><b>{fmt(m.lista_nominal)}</b>
            <small>{m.meta_global && m.lista_nominal ? `meta = ${(m.meta_global / m.lista_nominal * 100).toFixed(1)}% de la lista` : ""}</small></div>
          <div className="pl-kpi"><span>Confirmados</span><b>{fmt(m.confirmados)}</b>
            <small>{m.meta_global ? `${(m.confirmados / m.meta_global * 100).toFixed(1)}% de la meta` : ""}</small></div>
        </div>
        {descuadreTotal && (
          <div className="pl-alerta">
            La suma de las secciones ({fmt(m.suma_secciones)}) no cuadra con la meta global ({fmt(m.meta_global)}):
            {Number(m.suma_secciones) > Number(m.meta_global) ? " sobran " : " faltan "}{fmt(Math.abs(m.suma_secciones - m.meta_global))}.
            {puede && " Puedes ajustar secciones a mano o volver a repartir."}
          </div>
        )}
        {puede && (
          <div className="pl-acciones">
            {esGlobal && <button className="pl-btn" disabled={ocupado || m.meta_global == null} onClick={repartir}>Repartir según lista nominal</button>}
            <button className="pl-btn sec" disabled={ocupado || m.secciones_con_meta === 0} onClick={() => repartirCasillas(null)}>Repartir todas las secciones a sus casillas</button>
          </div>
        )}
        {error && <div className="pl-error">{error}</div>}
      </section>

      <section className="pl-card">
        <div className="pl-card-cab">
          <h3>Metas por sección y casilla</h3>
          <div className="pl-chips">
            <input className="pl-buscar" style={{ width: 150 }} value={buscar} onChange={(e) => setBuscar(e.target.value.replace(/\D/g, ""))} placeholder="Buscar sección" inputMode="numeric" />
            <label className="pl-check"><input type="checkbox" checked={soloDescuadre} onChange={(e) => setSoloDescuadre(e.target.checked)} /> Casillas que no cuadran ({nDescuadre})</label>
          </div>
        </div>
        <div className="pl-tabla-scroll">
          <table className="pl-tabla">
            <thead><tr><th>Sección</th><th>Tipo</th><th className="n">Lista nominal</th><th className="n">Casillas</th><th className="n">Meta</th><th className="n">% de la lista</th><th className="n">Suma casillas</th><th /></tr></thead>
            <tbody>
              {visibles.map((s) => (
                <FilaSeccionMov key={s.seccion_id} s={s} puede={puede} abierta={abierta === s.seccion_id} descuadra={descuadra(s)}
                  onAbrir={() => setAbierta(abierta === s.seccion_id ? null : s.seccion_id)}
                  onMeta={async (v) => { await pedir(`/movilizacion/secciones/${s.seccion_id}`, "PUT", { meta: v }); await recargar(); avisar(`Meta de la sección ${s.seccion} guardada`); }}
                  onRepartir={() => repartirCasillas(s)} recargar={recargar} ocupado={ocupado} />
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

function FilaSeccionMov({ s, puede, abierta, descuadra, onAbrir, onMeta, onRepartir, recargar, ocupado }) {
  const pct = s.mov_meta != null && s.lista_nominal ? (s.mov_meta / s.lista_nominal * 100).toFixed(1) + "%" : "—";
  return (
    <>
      <tr className={abierta ? "on" : undefined}>
        <td><b>{s.seccion}</b></td>
        <td><span className={"pl-tipo " + (s.tipo_votante || "sin")}>{ETIQUETA_VOTANTE[s.tipo_votante] || "Sin datos"}</span></td>
        <td className="n">{fmt(s.lista_nominal)}</td>
        <td className="n">{s.n_casillas}</td>
        <td className="n"><CeldaNumero valor={s.mov_meta} deshabilitado={!puede} onGuardar={onMeta} etiqueta={`Meta de la sección ${s.seccion}`} /></td>
        <td className="n">{pct}</td>
        <td className={"n" + (descuadra ? " pl-mal" : "")}>{s.casillas_con_meta ? fmt(s.suma_casillas) : "—"}{descuadra && " ⚠"}</td>
        <td><button className="pl-link" onClick={onAbrir}>{abierta ? "Ocultar" : "Casillas"}</button></td>
      </tr>
      {abierta && (
        <tr className="pl-sub"><td colSpan={8}>
          <Casillas s={s} puede={puede} onRepartir={onRepartir} recargar={recargar} ocupado={ocupado} descuadra={descuadra} />
        </td></tr>
      )}
    </>
  );
}

function Casillas({ s, puede, onRepartir, recargar, ocupado, descuadra }) {
  const [filas, setFilas] = useState(null);
  const [error, setError] = useState(null);
  const cargar = useCallback(async () => {
    try { setFilas((await pedir(`/movilizacion/casillas/${s.seccion_id}`)).casillas); }
    catch (e) { setError(e.message); }
  }, [s.seccion_id]);
  // se vuelve a pedir cuando cambia el total de la sección o de sus casillas (p. ej., tras repartir)
  useEffect(() => { cargar(); }, [cargar, s.suma_casillas, s.casillas_con_meta, s.mov_meta]);
  if (error) return <div className="pl-error">{error}</div>;
  if (!filas) return <div className="pl-tn">Cargando casillas…</div>;
  return (
    <div className="pl-casillas">
      {descuadra && <div className="pl-alerta">Las casillas suman {fmt(s.suma_casillas)} y la sección tiene meta de {fmt(s.mov_meta)}.</div>}
      <table className="pl-tabla mini">
        <thead><tr><th>Casilla</th><th>Domicilio</th><th className="n">Lista nominal</th><th className="n">Meta</th></tr></thead>
        <tbody>
          {filas.map((c) => (
            <tr key={c.casilla_clave}>
              <td><b>{c.casilla_clave}</b> <span className="pl-tn">{c.casilla_tipo}</span></td>
              <td className="pl-tn">{c.domicilio || "—"}</td>
              <td className="n">{fmt(c.lista_nominal)}</td>
              <td className="n"><CeldaNumero valor={c.meta} deshabilitado={!puede} ancho={70} etiqueta={`Meta de la casilla ${c.casilla_clave}`}
                onGuardar={async (v) => { await pedir("/movilizacion/casillas", "PUT", { seccion_id: s.seccion_id, casilla_clave: c.casilla_clave, meta: v }); await recargar(); }} /></td>
            </tr>
          ))}
        </tbody>
      </table>
      {puede && <button className="pl-btn sec" disabled={ocupado || s.mov_meta == null} onClick={onRepartir}>Repartir la meta de la sección según lista nominal</button>}
    </div>
  );
}

// ═══════════════════════════════════════════════════════════ Rutas
const PALETA = ["#534AB7", "#c17817", "#2d7a3e", "#b1252b", "#1f6f99", "#8a4fa3", "#6b7a1f", "#c04f86"];
const colorBrigada = (b) => {
  let h = 0; for (const ch of String(b || "")) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return PALETA[h % PALETA.length];
};
const hoy = () => {   // fecha local (no UTC: de noche en México, UTC ya es el día siguiente)
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

function Rutas({ secciones, puede, avisar }) {
  const L = useLeaflet();
  const contRef = useRef(null);
  const mapaRef = useRef(null);
  const capaRutas = useRef(null);
  const capaBorrador = useRef(null);
  const dibujandoRef = useRef(false);
  const [rutas, setRutas] = useState(null);
  const [brigadas, setBrigadas] = useState([]);
  const [error, setError] = useState(null);
  const [sel, setSel] = useState(null);               // id de la ruta elegida
  const [form, setForm] = useState(null);             // { id?, fecha_ruta, brigada, responsable }
  const [puntos, setPuntos] = useState([]);           // borrador [[lng,lat],…]
  const [dibujando, setDibujando] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [filtroFecha, setFiltroFecha] = useState("");

  const cargar = useCallback(async () => {
    try { const d = await pedir("/rutas"); setRutas(d.rutas); setBrigadas(d.brigadas || []); setError(null); }
    catch (e) { setError(e.message); }
  }, []);
  useEffect(() => { cargar(); }, [cargar]);
  useEffect(() => { dibujandoRef.current = dibujando; }, [dibujando]);

  // Mapa: base OSM + contorno de las secciones del ámbito.
  useEffect(() => {
    if (!L || !contRef.current || mapaRef.current) return undefined;
    const mapa = L.map(contRef.current, { zoomControl: true });
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19, attribution: "© OpenStreetMap",
    }).addTo(mapa);
    const secc = L.geoJSON(secciones, {
      style: { color: "#8a7f76", weight: 0.8, fillColor: "#534AB7", fillOpacity: 0.03 },
      onEachFeature: (f, capa) => capa.bindTooltip(`Sección ${f.properties.seccion}`, { sticky: true, opacity: 0.85 }),
    }).addTo(mapa);
    if (secc.getBounds().isValid()) mapa.fitBounds(secc.getBounds(), { padding: [12, 12] });
    capaRutas.current = L.layerGroup().addTo(mapa);
    capaBorrador.current = L.layerGroup().addTo(mapa);
    mapa.on("click", (e) => {
      if (!dibujandoRef.current) return;
      setPuntos((p) => [...p, [Number(e.latlng.lng.toFixed(6)), Number(e.latlng.lat.toFixed(6))]]);
    });
    mapaRef.current = mapa;
    return () => { mapa.remove(); mapaRef.current = null; };
  }, [L, secciones]);

  const visibles = useMemo(() => (rutas?.features || []).filter((f) => !filtroFecha || f.properties.fecha_ruta === filtroFecha), [rutas, filtroFecha]);

  // Rutas guardadas.
  useEffect(() => {
    if (!L || !capaRutas.current) return;
    capaRutas.current.clearLayers();
    visibles.forEach((f) => {
      const p = f.properties;
      if (form?.id === p.id && dibujando) return; // la que se redibuja se ve como borrador
      const linea = L.geoJSON(f, { style: { color: colorBrigada(p.brigada), weight: p.id === sel ? 6 : 4, opacity: p.id === sel ? 1 : 0.8 } });
      linea.bindTooltip(`${p.brigada || "Sin brigada"} · ${p.fecha_ruta || "sin fecha"}`, { sticky: true });
      linea.on("click", () => { if (!dibujandoRef.current) setSel(p.id); });
      linea.addTo(capaRutas.current);
    });
  }, [L, visibles, sel, form, dibujando]);

  // Borrador que se dibuja.
  useEffect(() => {
    if (!L || !capaBorrador.current) return;
    capaBorrador.current.clearLayers();
    if (!puntos.length) return;
    const ll = puntos.map(([x, y]) => [y, x]);
    if (ll.length > 1) L.polyline(ll, { color: "#1a1614", weight: 4, dashArray: "6 6" }).addTo(capaBorrador.current);
    ll.forEach((p, i) => L.circleMarker(p, { radius: i === ll.length - 1 ? 6 : 4, color: "#1a1614", weight: 2, fillColor: "#fff", fillOpacity: 1 }).addTo(capaBorrador.current));
  }, [L, puntos]);

  useEffect(() => {
    if (contRef.current) contRef.current.classList.toggle("pl-dibujando", dibujando);
  }, [dibujando]);

  const elegida = (rutas?.features || []).find((f) => f.properties.id === sel) || null;

  function nueva() {
    setSel(null);
    setForm({ fecha_ruta: filtroFecha || hoy(), brigada: "", responsable: "" });
    setPuntos([]); setDibujando(true);
  }
  function editar(f) {
    setForm({ id: f.properties.id, fecha_ruta: f.properties.fecha_ruta || "", brigada: f.properties.brigada || "", responsable: f.properties.responsable || "" });
    setPuntos(f.geometry.coordinates.map(([x, y]) => [x, y]));
  }
  function cancelar() { setForm(null); setPuntos([]); setDibujando(false); }
  async function guardar() {
    setGuardando(true); setError(null);
    try {
      const cuerpo = { coords: puntos, fecha_ruta: form.fecha_ruta || null, brigada: form.brigada, responsable: form.responsable };
      if (form.id) await pedir(`/rutas/${form.id}`, "PUT", cuerpo);
      else { const d = await pedir("/rutas", "POST", cuerpo); setSel(d.id); }
      avisar(form.id ? "Ruta actualizada" : "Ruta guardada");
      cancelar(); await cargar();
    } catch (e) { setError(e.message); } finally { setGuardando(false); }
  }
  async function borrar(f) {
    if (!window.confirm(`¿Borrar la ruta de ${f.properties.brigada || "la brigada"} del ${f.properties.fecha_ruta || "día sin fecha"}?`)) return;
    try { await pedir(`/rutas/${f.properties.id}`, "DELETE"); setSel(null); avisar("Ruta borrada"); await cargar(); }
    catch (e) { setError(e.message); }
  }
  function enfocar(f) {
    setSel(f.properties.id);
    if (L && mapaRef.current) mapaRef.current.fitBounds(L.geoJSON(f).getBounds(), { padding: [40, 40], maxZoom: 17 });
  }

  const fechas = [...new Set((rutas?.features || []).map((f) => f.properties.fecha_ruta).filter(Boolean))].sort().reverse();

  return (
    <div className="pl-bloque">
      <section className="pl-card">
        <div className="pl-card-cab">
          <h3>Plan de rutas de las brigadas</h3>
          <span className="pl-tn">{rutas ? `${rutas.features.length} ruta(s)` : ""}</span>
        </div>
        <div className="pl-dos rutas">
          <div className="pl-mapa-wrap">
            <div ref={contRef} className="pl-mapa" />
            {!L && <div className="pl-cargando pl-sobre">Cargando mapa…</div>}
            {dibujando && (
              <div className="pl-dibujo">
                <span>Haz clic en el mapa para marcar el recorrido · {puntos.length} punto(s)</span>
                <button className="pl-btn sec" disabled={!puntos.length} onClick={() => setPuntos((p) => p.slice(0, -1))}>Deshacer</button>
                <button className="pl-btn" disabled={puntos.length < 2} onClick={() => setDibujando(false)}>Terminar</button>
              </div>
            )}
          </div>
          <aside className="pl-lado">
            {form ? (
              <div className="pl-editor">
                <div className="pl-editor-cab"><b>{form.id ? "Editar ruta" : "Nueva ruta"}</b><button className="pl-x" onClick={cancelar} aria-label="Cerrar">×</button></div>
                <label>Fecha<input type="date" value={form.fecha_ruta} onChange={(e) => setForm({ ...form, fecha_ruta: e.target.value })} /></label>
                <label>Brigada<input list="pl-brigadas" value={form.brigada} maxLength={120} onChange={(e) => setForm({ ...form, brigada: e.target.value })} placeholder="Nombre de la brigada o su líder" /></label>
                <datalist id="pl-brigadas">{brigadas.map((b) => <option key={b} value={b} />)}</datalist>
                <label>Responsable<input value={form.responsable} maxLength={120} onChange={(e) => setForm({ ...form, responsable: e.target.value })} placeholder="Quién coordina el recorrido" /></label>
                <div className="pl-tn">{puntos.length} punto(s) en el recorrido</div>
                <div className="pl-pie">
                  {!dibujando && <button className="pl-btn sec" onClick={() => setDibujando(true)}>{form.id ? "Modificar el trazo" : "Seguir dibujando"}</button>}
                  {form.id && !dibujando && <button className="pl-btn sec" onClick={() => { setPuntos([]); setDibujando(true); }}>Trazar de nuevo</button>}
                  <button className="pl-btn" disabled={guardando || dibujando || puntos.length < 2 || !form.brigada.trim()} onClick={guardar}>{guardando ? "Guardando…" : "Guardar"}</button>
                </div>
                {dibujando && <p className="pl-tn">Termina el trazo para poder guardar.</p>}
              </div>
            ) : elegida ? (
              <div className="pl-editor">
                <div className="pl-editor-cab">
                  <i className="pl-dot" style={{ background: colorBrigada(elegida.properties.brigada) }} />
                  <b>{elegida.properties.brigada || "Sin brigada"}</b>
                  {elegida.properties.es_semilla && <span className="pl-ej mini">Ejemplo</span>}
                  <button className="pl-x" onClick={() => setSel(null)} aria-label="Cerrar">×</button>
                </div>
                <div>{elegida.properties.fecha_ruta || "Sin fecha"} · {elegida.properties.responsable || "sin responsable"}</div>
                <div className="pl-tn">Sección {elegida.properties.seccion ?? "—"} · {elegida.properties.colonia || "sin colonia"} · {fmt(elegida.properties.longitud_m)} m</div>
                {puede && (
                  <div className="pl-pie">
                    <button className="pl-link rojo" onClick={() => borrar(elegida)}>Borrar</button>
                    <button className="pl-btn" onClick={() => editar(elegida)}>Editar</button>
                  </div>
                )}
              </div>
            ) : (
              puede ? <button className="pl-btn" onClick={nueva} disabled={!L}>+ Nueva ruta</button>
                : <div className="pl-pista">Elige una ruta en el mapa o en la lista.</div>
            )}
            <label className="pl-fila-fecha">Día
              <select value={filtroFecha} onChange={(e) => setFiltroFecha(e.target.value)}>
                <option value="">Todos</option>
                {fechas.map((f) => <option key={f} value={f}>{f}</option>)}
              </select>
            </label>
            <div className="pl-lista">
              <div className="pl-lista-n">{visibles.length} ruta(s)</div>
              {visibles.map((f) => (
                <button key={f.properties.id} className={"pl-item" + (f.properties.id === sel ? " on" : "")} onClick={() => !form && enfocar(f)}>
                  <i style={{ background: colorBrigada(f.properties.brigada) }} />
                  <span className="pl-item-num" style={{ width: 82 }}>{f.properties.fecha_ruta || "—"}</span>
                  <span className="pl-item-txt">{f.properties.brigada || "Sin brigada"} · secc. {f.properties.seccion ?? "—"}</span>
                  {f.properties.es_semilla && <span className="pl-ej mini">Ej.</span>}
                </button>
              ))}
            </div>
            {error && <div className="pl-error">{error}</div>}
          </aside>
        </div>
      </section>
    </div>
  );
}
