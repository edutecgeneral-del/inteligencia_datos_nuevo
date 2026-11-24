// PlaneacionTerritorio.jsx — pestaña «Planeación» de Territorio (fase 5 · bloque 5d).
//
// Tres apartados:
//   · Promoción     fase 6: metas por actividad en su unidad, meta propia por sección, prioridad,
//                   cobertura (actividades hechas) y avance (una a una o en bloque)
//   · Movilización  modo «Meta global» (se reparte por lista nominal) o «Meta por sección»
//                   (el total es la suma); cada sección se baja a sus casillas.
//                   Fase 6c: meta de votos (porcentaje o total, solo el admin), voto duro
//                   INDICATIVO y si la meta de movilización alcanza para lo que falta.
//   · Rutas         plan de recorridos de las brigadas, dibujado sobre el mapa
//   · Inteligencia de campo (fase 8 · 8c): cuestionario del diálogo (PlaneacionCampo)
// Capturan el admin de la campaña y los coordinadores (permiso «editar»); el resto consulta.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import MapaCoropletico, { COLOR_VOTANTE, ETIQUETA_VOTANTE } from "./MapaCoropletico";
import { useLeaflet } from "./useLeaflet.js";
import { opcionesCampana } from "./campanaActiva.js";
import "./PlaneacionTerritorio.css";
import PlaneacionDefensa from "./PlaneacionDefensa.jsx";
import PlaneacionCampo from "./PlaneacionCampo.jsx";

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
          {[["promocion", "Promoción"], ["campo", "Inteligencia de campo"], ["movilizacion", "Movilización"], ["rutas", "Rutas"], ["defensa", "Defensa del voto"]].map(([id, t]) => (
            <button key={id} role="tab" aria-selected={apartado === id} className={"pl-tab" + (apartado === id ? " on" : "")}
              onClick={() => setApartado(id)}>{t}</button>
          ))}
        </nav>
      </div>
      {error && <div className="pl-error">{error}</div>}
      {apartado === "promocion" && <Promocion datos={datos} puede={puede} recargar={cargar} avisar={avisar} />}
      {apartado === "movilizacion" && <Movilizacion datos={datos} puede={puede} recargar={cargar} avisar={avisar} />}
      {apartado === "rutas" && <Rutas secciones={datos.secciones} puede={puede} avisar={avisar} />}
      {apartado === "defensa" && <PlaneacionDefensa avisar={avisar} />}
      {apartado === "campo" && <PlaneacionCampo avisar={avisar} />}
    </div>
  );
}

// ═══════════════════════════════════════════════════════════ Promoción
// Fase 6: cada actividad tiene su unidad. Cada sección tiene una meta de cada actividad: la base
// de la campaña o la propia de la sección (0 = no aplica ahí). La meta total tiene dos modos por
// actividad: «por sección» (el total es la suma de secciones) o «total de campaña» (se captura el
// total y se reparte entre las secciones según su lista nominal; se puede ajustar sección por sección).
// Cobertura de una sección = actividades con meta que ya se hicieron (sin importar si se cumplió la
// meta). Avance general = promedio del avance de cada actividad con tope de 100%.
const pct = (v) => (v == null ? "—" : `${Number(v).toLocaleString("es-MX", { maximumFractionDigits: 1 })}%`);
function colorPct(v) {
  if (v == null) return "#ece7e0";
  return v >= 100 ? "#2d7a3e" : v >= 50 ? "#c17817" : "#c8483d";
}
const LEYENDA_PCT = (que) => [{ color: "#2d7a3e", etiqueta: `${que} completa` }, { color: "#c17817", etiqueta: "50% o más" },
  { color: "#c8483d", etiqueta: "Menos de 50%" }, { color: "#ece7e0", etiqueta: "Sin metas" }, { marca: true, etiqueta: "Prioritaria" }];

function Barra({ valor, color }) {
  if (valor == null) return <span className="pl-tn">Sin meta</span>;
  return <div className="pl-barra"><div style={{ width: `${Math.min(100, valor)}%`, background: color || "#534AB7" }} /><span>{pct(valor)}</span></div>;
}

function Promocion({ datos, puede, recargar, avisar }) {
  const secciones = useMemo(() => datos.secciones.features.map((f) => f.properties), [datos]);
  const tipos = datos.tipos;
  const [sel, setSel] = useState(null);
  const [colorPor, setColorPor] = useState("tipo"); // tipo | cobertura | avance
  const [filtroTipo, setFiltroTipo] = useState("todos");
  const [soloPrior, setSoloPrior] = useState(false);
  const [buscar, setBuscar] = useState("");
  const r = datos.resumen;
  const g = r.promocion || {};

  const visibles = useMemo(() => secciones.filter((s) =>
    (filtroTipo === "todos" || s.tipo_votante === filtroTipo) && (!soloPrior || s.prioritaria)
    && (!buscar.trim() || String(s.seccion).includes(buscar.trim()))), [secciones, filtroTipo, soloPrior, buscar]);
  const atenuar = useMemo(() => {
    if (visibles.length === secciones.length) return null;
    const ok = new Set(visibles.map((s) => s.seccion_id));
    return new Set(secciones.filter((s) => !ok.has(s.seccion_id)).map((s) => s.seccion_id));
  }, [visibles, secciones]);
  const elegida = secciones.find((s) => s.seccion_id === sel) || null;
  const ejemplo = tipos.some((t) => t.es_semilla);
  const categorias = [...new Set(tipos.map((t) => t.categoria_nombre || "Actividades"))];

  return (
    <div className="pl-bloque">
      <section className="pl-card">
        <div className="pl-card-cab">
          <h3>Metas por actividad</h3>
          {ejemplo && <span className="pl-ej">Hay metas de ejemplo; al guardarlas dejan de serlo</span>}
        </div>
        <div className="pl-indicadores">
          <div><b>{pct(g.avance)}</b><span>Avance general</span></div>
          <div><b>{pct(g.cobertura)}</b><span>Cobertura</span></div>
          <div><b>{fmt(g.secciones_completas)}</b><span>Secciones con todas sus actividades</span></div>
          <div><b>{fmt(g.secciones_sin_actividad)}</b><span>Secciones sin ninguna actividad</span></div>
        </div>
        <p className="pl-tn pl-nota">
          Cada actividad tiene dos formas de fijar su meta. <b>Por sección</b>: pones la meta de cada sección (la base vale para todas
          y puedes cambiarla en una sección) y la meta total es la suma. <b>Total de campaña</b>: pones el total y lo repartes entre las
          secciones según su lista nominal; después puedes ajustar sección por sección. La <b>cobertura</b> cuenta qué actividades ya se
          hicieron en cada sección, aunque no se haya cumplido su meta.
        </p>
        <table className="pl-tabla">
          <thead><tr><th>Actividad</th><th>Se mide en</th><th>Meta</th><th className="n">Meta por sección</th><th className="n">Meta total</th>
            <th className="n">Realizado</th><th>Avance</th><th className="n">Secciones con actividad</th></tr></thead>
          {categorias.map((cat) => (
            <tbody key={cat}>
              <tr className="pl-cat"><td colSpan={8}>{cat}</td></tr>
              {tipos.filter((t) => (t.categoria_nombre || "Actividades") === cat).map((t) => (
                <FilaMetaActividad key={t.actividad_id} t={t} puede={puede} recargar={recargar} avisar={avisar} />
              ))}
            </tbody>
          ))}
        </table>
      </section>

      <section className="pl-card">
        <div className="pl-card-cab">
          <h3>Secciones</h3>
          <span className="pl-tn">{r.prioritarias} prioritarias · {fmt(g.secciones_con_meta)} de {r.secciones} con metas</span>
        </div>
        <div className="pl-dos">
          <div>
            <div className="pl-chips" style={{ marginBottom: 8 }}>
              <span className="pl-tn">Colorear por</span>
              {[["tipo", "Tipo de votante"], ["cobertura", "Cobertura"], ["avance", "Avance"]].map(([k, t]) => (
                <button key={k} className={"pl-chip" + (colorPor === k ? " on" : "")} onClick={() => setColorPor(k)}>{t}</button>
              ))}
            </div>
            <MapaCoropletico datos={datos.secciones} alto={480} ancho={540} seleccion={sel} atenuar={atenuar}
              colorDe={colorPor === "tipo" ? undefined : (p) => colorPct(p[colorPor])}
              marcaDe={(p) => p.prioritaria}
              tipDe={(p) => `${p.hechas} de ${p.con_meta} actividades hechas · avance ${pct(p.avance)}${p.prioritaria ? " · prioritaria" : ""}`}
              leyenda={colorPor === "cobertura" ? LEYENDA_PCT("Cobertura") : colorPor === "avance" ? LEYENDA_PCT("Meta")
                : [...TIPOS.map((t) => ({ color: COLOR_VOTANTE[t], etiqueta: ETIQUETA_VOTANTE[t] })), { marca: true, etiqueta: "Prioritaria" }]}
              onSeccion={(p) => setSel(p.seccion_id)} />
          </div>
          <aside className="pl-lado">
            {elegida
              ? <EditorSeccionPromo key={elegida.seccion_id + ":" + JSON.stringify(elegida.act) + ":" + elegida.prioritaria}
                  s={elegida} tipos={tipos} puede={puede}
                  onCerrar={() => setSel(null)} onGuardado={async (t) => { await recargar(); avisar(t); }} />
              : <div className="pl-pista">Elige una sección en el mapa o en la lista para {puede ? "ver y ajustar sus metas" : "ver sus metas"}.</div>}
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
                  <span className="pl-item-txt">Cobertura {pct(s.cobertura)} · avance {pct(s.avance)}</span>
                  {s.prioritaria && <span className="pl-prior">Prioritaria</span>}
                </button>
              ))}
            </div>
            {puede && <BloquePromo tipos={tipos} filtroTipo={filtroTipo} soloPrior={soloPrior} n={secciones.filter((s) =>
              (filtroTipo === "todos" || s.tipo_votante === filtroTipo) && (!soloPrior || s.prioritaria)).length}
              onAplicado={async (t) => { await recargar(); avisar(t); }} />}
          </aside>
        </div>
      </section>
    </div>
  );
}

// Una actividad en la tabla de metas: su modo, la meta base por sección o el total (con reparto)
// y el aviso cuando la suma de las secciones ya no cuadra con el total capturado.
function FilaMetaActividad({ t, puede, recargar, avisar }) {
  const total = (t.modo || "por_seccion") === "total";
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState(null);
  async function enviar(ruta, metodo, cuerpo, aviso) {
    setOcupado(true); setError(null);
    try { const d = await pedir(ruta, metodo, cuerpo); await recargar(); avisar(aviso(d)); }
    catch (e) { setError(e.message); } finally { setOcupado(false); }
  }
  const cambiarModo = (modo) => enviar(`/tipos/${t.actividad_id}`, "PUT", { modo },
    () => (modo === "total" ? `«${t.nombre}»: meta total de campaña (arranca con la suma actual)` : `«${t.nombre}»: meta por sección`));
  const repartir = () => {
    if (!window.confirm(`Se repartirán ${fmt(t.meta_total)} ${t.unidad} de «${t.nombre}» entre las secciones según su lista nominal. `
      + "Se reemplazan las metas que esta actividad tenga en cada sección. ¿Continuar?")) return;
    enviar(`/tipos/${t.actividad_id}/repartir`, "POST", {}, (d) => `«${t.nombre}»: total repartido en ${d.secciones} secciones`);
  };
  const descuadre = total && t.meta_total != null && t.suma_secciones != null && t.suma_secciones !== t.meta_total
    ? t.suma_secciones - t.meta_total : 0;
  return (
    <>
      <tr>
        <td><i className="pl-dot" style={{ background: t.color || "#9a948c" }} />{t.nombre}{t.es_semilla && <span className="pl-ej mini">Ej.</span>}</td>
        <td className="pl-unidad">{t.unidad || "registros"}</td>
        <td>
          {puede
            ? <select className="pl-modo-sel" value={total ? "total" : "por_seccion"} disabled={ocupado} aria-label={`Cómo se fija la meta de ${t.nombre}`}
                onChange={(e) => cambiarModo(e.target.value)}>
                <option value="por_seccion">Por sección</option><option value="total">Total de campaña</option>
              </select>
            : <span className="pl-tn">{total ? "Total de campaña" : "Por sección"}</span>}
        </td>
        <td className="n">
          {total ? <span className="pl-tn">Repartida</span>
            : <CeldaNumero valor={t.meta_seccion} deshabilitado={!puede} etiqueta={`Meta por sección de ${t.nombre} (${t.unidad})`}
                onGuardar={(v) => enviar(`/tipos/${t.actividad_id}`, "PUT", { meta_seccion: v }, () => `Meta por sección de «${t.nombre}» guardada`)} />}
        </td>
        <td className="n">
          {total
            ? <div className="pl-total">
                <CeldaNumero valor={t.meta_total} deshabilitado={!puede} etiqueta={`Meta total de ${t.nombre} (${t.unidad})`}
                  onGuardar={(v) => enviar(`/tipos/${t.actividad_id}`, "PUT", { meta: v }, () => `Meta total de «${t.nombre}» guardada`)} />
                {puede && <button className="pl-link" disabled={ocupado || !t.meta_total} onClick={repartir}>Repartir</button>}
              </div>
            : fmt(t.meta_total)}
        </td>
        <td className="n">{fmt(t.realizado)}</td>
        <td><Barra valor={t.avance} color={t.color} /></td>
        <td className="n">{t.secciones_con_meta ? `${fmt(t.secciones_hechas)} de ${fmt(t.secciones_con_meta)}` : fmt(t.secciones_hechas)}</td>
      </tr>
      {(descuadre !== 0 || error) && (
        <tr className="pl-aviso-fila"><td colSpan={8}>
          {error ? <span className="pl-error">{error}</span>
            : <span className="pl-alerta-txt">Las secciones suman {fmt(t.suma_secciones)} {t.unidad}: {descuadre > 0 ? `sobran ${fmt(descuadre)}` : `faltan ${fmt(-descuadre)}`} respecto
                al total. {puede && "Reparte de nuevo o ajusta las secciones."}</span>}
        </td></tr>
      )}
    </>
  );
}

// Detalle y metas de una sección: qué actividades ya se hicieron, su avance y su meta
// (vacío = la meta base de la campaña; 0 = la actividad no aplica en esta sección).
function EditorSeccionPromo({ s, tipos, puede, onCerrar, onGuardado }) {
  const porAct = useMemo(() => new Map((s.act || []).map((x) => [x.a, x])), [s]);
  const inicial = useMemo(() => Object.fromEntries(tipos.map((t) => {
    const x = porAct.get(t.actividad_id);
    return [t.actividad_id, x?.p ? String(x.m ?? "") : ""];
  })), [tipos, porAct]);
  const [metas, setMetas] = useState(inicial);
  const [prior, setPrior] = useState(!!s.prioritaria);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState(null);
  const cambios = Object.entries(metas).filter(([k, v]) => v !== inicial[k]);
  const cambio = cambios.length > 0 || prior !== !!s.prioritaria;
  async function guardar() {
    setGuardando(true); setError(null);
    try {
      await pedir(`/secciones/${s.seccion_id}`, "PUT", {
        prioritaria: prior,
        metas: Object.fromEntries(cambios.map(([k, v]) => [k, v === "" ? null : Number(v)])),
      });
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
      <div className="pl-indicadores mini">
        <div><b>{pct(s.cobertura)}</b><span>Cobertura · {s.hechas} de {s.con_meta}</span></div>
        <div><b>{pct(s.avance)}</b><span>Avance</span></div>
      </div>
      <table className="pl-tabla pl-sec-act">
        <thead><tr><th /><th>Actividad</th><th className="n">Meta</th><th className="n">Hecho</th></tr></thead>
        <tbody>
          {tipos.map((t) => {
            const x = porAct.get(t.actividad_id) || { m: t.meta_seccion, r: 0, n: 0, p: false };
            const meta = metas[t.actividad_id] !== "" ? Number(metas[t.actividad_id]) : t.meta_seccion;
            const hecha = x.n > 0;
            return (
              <tr key={t.actividad_id} className={meta === 0 ? "off" : ""}>
                <td><span className={"pl-hecha" + (hecha ? " si" : "")} title={hecha ? "Ya se hizo en esta sección" : "Aún no se hace en esta sección"}>{hecha ? "✓" : "·"}</span></td>
                <td>{t.nombre}<div className="pl-tn">{t.unidad}</div></td>
                <td className="n">
                  {puede
                    ? <input className="pl-celda" style={{ width: 76 }} inputMode="numeric" aria-label={`Meta de ${t.nombre} en la sección (${t.unidad})`}
                        value={metas[t.actividad_id]} placeholder={t.meta_seccion == null ? "Sin meta" : String(t.meta_seccion)}
                        onChange={(e) => setMetas((m) => ({ ...m, [t.actividad_id]: e.target.value.replace(/\D/g, "") }))} />
                    : <span>{meta == null ? "—" : fmt(meta)}</span>}
                </td>
                <td className="n">{fmt(x.r)}{meta > 0 && <div className="pl-tn">{pct(Math.round((1000 * x.r) / meta) / 10)}</div>}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {puede ? (
        <>
          <p className="pl-tn">Vacío = la meta base de la campaña (en gris). 0 = la actividad no aplica en esta sección.</p>
          <label className="pl-check"><input type="checkbox" checked={prior} onChange={(e) => setPrior(e.target.checked)} /> Sección prioritaria</label>
          <div className="pl-pie"><button className="pl-btn" disabled={!cambio || guardando} onClick={guardar}>{guardando ? "Guardando…" : "Guardar"}</button></div>
        </>
      ) : s.prioritaria && <div className="pl-tn">Sección prioritaria</div>}
      {error && <div className="pl-error">{error}</div>}
    </div>
  );
}

function BloquePromo({ tipos, filtroTipo, soloPrior, n, onAplicado }) {
  const [abierto, setAbierto] = useState(false);
  const [prior, setPrior] = useState("igual");   // igual | si | no
  const [act, setAct] = useState("");            // actividad a la que se le fija la meta
  const [meta, setMeta] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState(null);
  const grupo = `${filtroTipo === "todos" ? "todas las secciones" : `las secciones ${ETIQUETA_VOTANTE[filtroTipo].toLowerCase()}s`}${soloPrior ? " prioritarias" : ""}`;
  const elegida = tipos.find((t) => String(t.actividad_id) === act);
  async function aplicar() {
    const cambios = {};
    if (prior !== "igual") cambios.prioritaria = prior === "si";
    if (act) { cambios.actividad_id = Number(act); cambios.meta = meta === "" ? null : Number(meta); }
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
      <label>Meta de una actividad
        <select value={act} onChange={(e) => setAct(e.target.value)}>
          <option value="">No cambiar</option>
          {tipos.map((t) => <option key={t.actividad_id} value={t.actividad_id}>{t.nombre} ({t.unidad})</option>)}
        </select>
      </label>
      {act && <input inputMode="numeric" aria-label="Meta en bloque" value={meta} onChange={(e) => setMeta(e.target.value.replace(/\D/g, ""))}
        placeholder={`Vacío = volver a la meta base${elegida?.meta_seccion != null ? ` (${elegida.meta_seccion})` : ""}`} />}
      <div className="pl-pie"><button className="pl-btn" disabled={enviando || (prior === "igual" && !act) || n === 0} onClick={aplicar}>{enviando ? "Aplicando…" : "Aplicar"}</button></div>
      {error && <div className="pl-error">{error}</div>}
    </div>
  );
}

// ═══════════════════════════════════════════════════════════ Movilización
function Movilizacion({ datos, puede, recargar: recargarPlan, avisar }) {
  const m = datos.movilizacion;
  const [mv, setMv] = useState(null);           // meta de votos (fase 6c)
  const [mvError, setMvError] = useState(null);
  const [soloNoAlcanza, setSoloNoAlcanza] = useState(false);
  const cargarMv = useCallback(async () => {
    try { setMv(await pedir("/meta-votos")); setMvError(null); }
    catch (e) { setMvError(e.message); }
  }, []);
  useEffect(() => { cargarMv(); }, [cargarMv]);
  // Lo que cambia la meta de movilización también cambia la brecha de la meta de votos.
  const recargar = useCallback(async () => { await recargarPlan(); await cargarMv(); }, [recargarPlan, cargarMv]);
  const mvSec = useMemo(() => Object.fromEntries((mv?.secciones || []).map((x) => [x.seccion_id, x])), [mv]);
  const noAlcanza = (s) => (mvSec[s.seccion_id]?.brecha ?? 0) < 0;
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
  const visibles = secciones.filter((s) => (!buscar.trim() || String(s.seccion).includes(buscar.trim()))
    && (!soloDescuadre || descuadra(s)) && (!soloNoAlcanza || noAlcanza(s)));
  const nNoAlcanza = secciones.filter(noAlcanza).length;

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
      <MetaVotos mv={mv} error={mvError} recargar={cargarMv} avisar={avisar} />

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
          <div className="pl-kpi"><span>Votaron</span><b>{fmt(m.confirmados)}</b>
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
            <label className="pl-check"><input type="checkbox" checked={soloNoAlcanza} onChange={(e) => setSoloNoAlcanza(e.target.checked)} /> La movilización no alcanza ({nNoAlcanza})</label>
          </div>
        </div>
        <div className="pl-tabla-scroll">
          <table className="pl-tabla">
            <thead><tr><th>Sección</th><th>Tipo</th><th className="n">Lista nominal</th>
              <th className="n" title="Lista nominal × participación de la última elección">Votantes esperados</th>
              <th className="n">Meta de votos</th>
              <th className="n" title="Indicativo: no es voto asegurado">Voto duro*</th>
              <th className="n">Debe aportar la movilización</th>
              <th className="n">Meta movilización</th><th className="n">¿Alcanza?</th>
              <th className="n">Suma casillas</th><th /></tr></thead>
            <tbody>
              {visibles.map((s) => (
                <FilaSeccionMov key={s.seccion_id} s={s} v={mvSec[s.seccion_id]} puedeVotos={mv?.puede_editar === true}
                  onMetaVotos={async (val) => { await pedir(`/meta-votos/secciones/${s.seccion_id}`, "PUT", { meta: val }); await cargarMv(); avisar(`Meta de votos de la sección ${s.seccion} guardada`); }}
                  puede={puede} abierta={abierta === s.seccion_id} descuadra={descuadra(s)}
                  onAbrir={() => setAbierta(abierta === s.seccion_id ? null : s.seccion_id)}
                  onMeta={async (v) => { await pedir(`/movilizacion/secciones/${s.seccion_id}`, "PUT", { meta: v }); await recargar(); avisar(`Meta de la sección ${s.seccion} guardada`); }}
                  onRepartir={() => repartirCasillas(s)} recargar={recargar} ocupado={ocupado} />
              ))}
            </tbody>
          </table>
        </div>
        <div className="pl-nota-ind">* Voto duro: indicativo, no es voto asegurado.</div>
      </section>
    </div>
  );
}

// ═══════════════════════════════ Meta de votos (fase 6c)
// La edita solo el admin de la campaña; los coordinadores la consultan. Todo sale de la campaña:
// su tipo de elección, su partido y los años que haya en la base (nada fijo).
function MetaVotos({ mv, error, recargar, avisar }) {
  const cfg = mv?.config;
  const ref = mv?.referencia || {};
  const r = mv?.resumen || {};
  const puede = mv?.puede_editar === true;
  const [modo, setModo] = useState("porcentaje");
  const [pct, setPct] = useState("");
  const [total, setTotal] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [err, setErr] = useState(null);
  useEffect(() => {
    if (!mv) return;
    setModo(cfg?.modo || "porcentaje");
    setPct(cfg?.porcentaje != null ? String(Number(cfg.porcentaje)) : "");
    setTotal(cfg?.total != null ? String(cfg.total) : "");
  }, [mv, cfg?.modo, cfg?.porcentaje, cfg?.total]);
  if (error) return <section className="pl-card"><div className="pl-error">No se pudo cargar la meta de votos: {error}</div></section>;
  if (!mv) return <section className="pl-card"><div className="pl-tn">Calculando votantes esperados y voto duro…</div></section>;

  const sugerido = ref.primer_lugar?.pct;
  async function accion(fn, texto) {
    setOcupado(true); setErr(null);
    try { await fn(); await recargar(); avisar(texto); }
    catch (e) { setErr(e.message); }
    finally { setOcupado(false); }
  }
  const guardar = () => accion(() => pedir("/meta-votos", "PUT", modo === "porcentaje"
    ? { modo, porcentaje: Number(pct) } : { modo, total: Number(total) }), "Meta de votos guardada");
  const valido = modo === "porcentaje" ? Number(pct) > 0 && Number(pct) <= 100 : Number(total) > 0;
  const descuadre = r.meta_total != null && r.suma_secciones != null && Number(r.suma_secciones) !== Number(r.meta_total);

  return (
    <section className="pl-card">
      <div className="pl-card-cab">
        <h3>Meta de votos</h3>
        {!puede && <span className="pl-tn">La define el administrador de la campaña</span>}
      </div>
      <p className="pl-tn pl-explica">
        Votantes esperados por sección = lista nominal × participación de la última elección
        ({ref.anio ?? "—"}{ref.participacion != null ? `: ${ref.participacion}% en el ámbito` : ""}).
        {ref.primer_lugar && <> En {ref.anio}, el primer lugar fue <b>{ref.primer_lugar.nombre}</b> con {ref.primer_lugar.pct}%; tu bloque sacó {ref.propio?.pct ?? "—"}%.</>}
      </p>
      {puede && (
        <div className="pl-mv-form">
          <div className="pl-modos" role="radiogroup" aria-label="Cómo se fija la meta de votos">
            {[["porcentaje", "Porcentaje de los votantes esperados"], ["total", "Número de votos"]].map(([id, t]) => (
              <label key={id} className={"pl-modo" + (modo === id ? " on" : "")}>
                <input type="radio" name="modo-votos" checked={modo === id} disabled={ocupado} onChange={() => setModo(id)} />
                <span><b>{t}</b></span>
              </label>
            ))}
          </div>
          <div className="pl-global">
            {modo === "porcentaje"
              ? <><input inputMode="decimal" value={pct} aria-label="Meta en porcentaje de los votantes esperados" placeholder={sugerido != null ? String(sugerido) : "%"}
                    onChange={(e) => setPct(e.target.value.replace(/[^\d.]/g, ""))} /><span>%</span>
                  {sugerido != null && <button className="pl-btn sec" disabled={ocupado} onClick={() => setPct(String(sugerido))}>Usar sugerido ({sugerido}%)</button>}</>
              : <input inputMode="numeric" value={total} aria-label="Meta en número de votos" placeholder="votos"
                  onChange={(e) => setTotal(e.target.value.replace(/\D/g, ""))} />}
            <button className="pl-btn" disabled={ocupado || !valido} onClick={guardar}>Guardar</button>
            {cfg && <button className="pl-btn sec" disabled={ocupado}
              onClick={() => { if (window.confirm("¿Quitar la meta de votos de la campaña?")) accion(() => pedir("/meta-votos", "PUT", { modo: null }), "Meta de votos quitada"); }}>Quitar meta</button>}
          </div>
        </div>
      )}
      <div className="pl-kpis">
        <div className="pl-kpi"><span>Votantes esperados</span><b>{fmt(r.votantes_esperados)}</b></div>
        <div className="pl-kpi"><span>Meta de votos</span><b>{fmt(r.meta_total)}</b>
          <small>{r.pct_de_esperados != null ? `${r.pct_de_esperados}% de los esperados` : "sin meta"}</small></div>
        <div className="pl-kpi"><span>Voto duro <em className="pl-ind">indicativo</em></span><b>{fmt(r.voto_duro)}</b>
          <small>no es voto asegurado</small></div>
        <div className="pl-kpi"><span>Debe aportar la movilización</span><b>{fmt(r.por_movilizar)}</b></div>
        <div className="pl-kpi"><span>Meta de movilización</span><b>{fmt(r.meta_movilizacion)}</b>
          <small>{r.secciones_no_alcanza ? `no alcanza en ${r.secciones_no_alcanza} secciones` : (r.meta_total != null ? "alcanza en todas" : "")}</small></div>
      </div>
      {r.secciones_no_alcanza > 0 && (
        <div className="pl-alerta">
          En {fmt(r.secciones_no_alcanza)} secciones la meta de movilización es menor que lo que debe aportar: faltan {fmt(r.faltante_movilizacion)} personas.
          Ajusta la meta de movilización de esas secciones (filtro «La movilización no alcanza»).
        </div>
      )}
      {descuadre && (
        <div className="pl-alerta">
          Con los ajustes por sección ({r.secciones_ajustadas}), las secciones suman {fmt(r.suma_secciones)} y la meta es {fmt(r.meta_total)}.
          {puede && <> <button className="pl-link" disabled={ocupado}
            onClick={() => { if (window.confirm("¿Quitar los ajustes y volver al reparto por votantes esperados?")) accion(() => pedir("/meta-votos/ajustes", "DELETE"), "Ajustes quitados"); }}>Quitar ajustes</button></>}
        </div>
      )}
      <div className="pl-nota-ind">
        El voto duro es una referencia: votantes esperados × el porcentaje más bajo de tu bloque en las elecciones disponibles. No es voto asegurado.
      </div>
      {err && <div className="pl-error">{err}</div>}
    </section>
  );
}

function FilaSeccionMov({ s, v, puedeVotos, onMetaVotos, puede, abierta, descuadra, onAbrir, onMeta, onRepartir, recargar, ocupado }) {
  const brecha = v?.brecha;
  return (
    <>
      <tr className={abierta ? "on" : undefined}>
        <td><b>{s.seccion}</b></td>
        <td><span className={"pl-tipo " + (s.tipo_votante || "sin")}>{ETIQUETA_VOTANTE[s.tipo_votante] || "Sin datos"}</span></td>
        <td className="n">{fmt(s.lista_nominal)}</td>
        <td className="n" title={v?.participacion != null ? `Participación ${v.participacion}%` : undefined}>{fmt(v?.votantes_esperados)}</td>
        <td className="n">{puedeVotos && v?.meta_reparto != null
          ? <CeldaNumero valor={v.meta_ajuste ?? null} placeholder={fmt(v.meta_reparto)}
              onGuardar={onMetaVotos} etiqueta={`Meta de votos de la sección ${s.seccion} (vacío = reparto)`} ancho={76} />
          : <span className="pl-num">{fmt(v?.meta_votos)}</span>}
          {v?.meta_ajuste != null && <span className="pl-tn" title={`Ajustada a mano · reparto: ${fmt(v.meta_reparto)}`}> ✎</span>}</td>
        <td className="n pl-ind-cel" title={v?.pct_piso != null ? `${v.pct_piso}% (${v.anio_piso}) · indicativo` : undefined}>{fmt(v?.voto_duro)}</td>
        <td className="n">{fmt(v?.por_movilizar)}</td>
        <td className="n"><CeldaNumero valor={s.mov_meta} deshabilitado={!puede} onGuardar={onMeta} etiqueta={`Meta de movilización de la sección ${s.seccion}`} /></td>
        <td className="n">{brecha == null ? "—" : brecha < 0 ? <span className="pl-mal">faltan {fmt(-brecha)}</span> : <span className="pl-bien">sí</span>}</td>
        <td className={"n" + (descuadra ? " pl-mal" : "")}>{s.casillas_con_meta ? fmt(s.suma_casillas) : "—"}{descuadra && " ⚠"}</td>
        <td><button className="pl-link" onClick={onAbrir}>{abierta ? "Ocultar" : "Casillas"}</button></td>
      </tr>
      {abierta && (
        <tr className="pl-sub"><td colSpan={11}>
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
