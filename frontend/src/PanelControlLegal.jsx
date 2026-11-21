import { useCallback, useEffect, useState } from "react";
import "./PanelControlLegal.css";
import { pedirApi } from "./apiCampana.js";
import { Modal, Campo, useCatalogos, CatalogosCampana, ArchivosRegistro, FormMovimiento } from "./CapturaComun.jsx";

/*
 * PanelControlLegal — Módulo 6: Control Legal, Fiscalización y Defensa.
 * Centro de control del blindaje jurídico. Barra superior con semáforo de riesgo
 * jurídico + denuncias activas, y 4 pestañas: Calendario, Batalla Legal,
 * Fiscalización, Presupuesto.
 * Fase 5e-2: captura completa (admin de la campaña y coordinadores): hitos, denuncias con sus
 * evidencias, movimientos con comprobantes y XML, tope y umbrales, y presupuesto por rubro.
 */

const nf = (v) => (v == null ? 0 : Number(v).toLocaleString("es-MX"));
const money = (v) => "$" + Number(v || 0).toLocaleString("es-MX", { maximumFractionDigits: 2 });
const colorAlerta = (a) => a === "rojo" || a === "vencido" ? "#d1434a" : a === "amarillo" ? "#e0a52e" : a === "cumplido" ? "#9aa0a6" : "#2e9e5b";
const etiAlerta = (a) => a === "vencido" ? "Vencido" : a === "rojo" ? "Urgente" : a === "amarillo" ? "Próximo" : "En tiempo";
const fechaCorta = (f) => (f ? new Date(`${String(f).slice(0, 10)}T12:00:00`).toLocaleDateString("es-MX", { day: "2-digit", month: "short", year: "numeric" }) : "—");

const TIPO_HITO = { oficial: "Oficial", fiscalizacion: "Fiscalización", interno: "Interno" };
const ESTATUS_HITO = { pendiente: "○ Pendiente", en_proceso: "⏳ En proceso", cumplido: "✓ Cumplido", vencido: "✗ Vencido" };
const ESTATUS_DEN = { en_tramite: "En trámite", resuelta_favorable: "Resuelta a favor", resuelta_desfavorable: "Resuelta en contra", desechada: "Desechada" };
const RIESGO = { verde: "Bajo", amarillo: "Medio", rojo: "Alto" };
const LISTAS = ["rubro_gasto", "rubro_ingreso"];

export default function PanelControlLegal() {
  const [data, setData] = useState(null);
  const [estado, setEstado] = useState("cargando");
  const [tab, setTab] = useState("calendario");
  const [errMsg, setErrMsg] = useState("");
  const [aviso, setAviso] = useState(null);
  const [verListas, setVerListas] = useState(false);
  const cat = useCatalogos(LISTAS);

  const cargar = useCallback(async () => {
    try { const d = await pedirApi("/legal/monitor"); setData(d); setEstado(d.estado === "ok" ? "listo" : "sin_datos"); }
    catch (e) { setErrMsg(e.message); setEstado("error"); }
  }, []);
  useEffect(() => { cargar(); }, [cargar]);
  const avisar = useCallback((t) => { setAviso(t); setTimeout(() => setAviso(null), 3200); }, []);

  if (estado === "cargando" && !data) return <div className="cl-loader">Cargando control legal…</div>;
  if (estado === "error" && !data) return <div className="cl-error">No se pudo cargar: {errMsg}</div>;
  if (estado === "sin_datos") return (
    <div className="cl-vacio"><div className="cl-vacio-t">Control legal sin configurar</div>
    <p className="cl-vacio-x">Se activa al cargar el calendario electoral y los parámetros de fiscalización.</p></div>
  );

  const puede = data.puede_editar === true;
  const sem = data.semaforo_general || "verde";
  const bat = data.batalla || {};
  const presupuestoActivo = data.presupuesto_activo;
  const rubros = { ...cat.mapa("rubro_gasto"), ...cat.mapa("rubro_ingreso") };
  const comun = { data, puede, recargar: cargar, avisar, rubros, catalogos: cat.catalogos };

  const TABS = [
    { k: "calendario", n: "Calendario" },
    { k: "batalla", n: "Batalla Legal" },
    { k: "fiscalizacion", n: "Fiscalización" },
    ...(presupuestoActivo || puede ? [{ k: "presupuesto", n: "Presupuesto" }] : []),
  ];

  return (
    <div className="cl">
      {aviso && <div className="cl-toast">{aviso}</div>}
      <div className="cl-encabezado">
        <div className="cl-titulo-zona">
          <h2 className="cl-titulo">Control legal, fiscalización y defensa</h2>
          <p className="cl-sub">Blindaje jurídico de la campaña{!puede && " · Solo lectura"}</p>
        </div>
        <div className="cl-semaforo-zona">
          <div className={"cl-semaforo " + sem}>
            <span className="cl-semaforo-luz" />
            <span className="cl-semaforo-txt">Riesgo jurídico: {sem === "rojo" ? "Alto" : sem === "amarillo" ? "Medio" : "Bajo"}</span>
          </div>
          <div className="cl-denuncias-activas">
            <b>{nf(bat.activas_total)}</b> denuncias activas
            <span className="cl-den-desglose">{nf(bat.presentadas)} presentadas · {nf(bat.recibidas)} recibidas</span>
          </div>
          {puede && <button className="cc-btn sec" onClick={() => setVerListas(true)}>Listas</button>}
        </div>
      </div>

      <div className="cl-tabs">
        {TABS.map((t) => (
          <button key={t.k} className={"cl-tab" + (tab === t.k ? " activo" : "")} onClick={() => setTab(t.k)}>{t.n}</button>
        ))}
      </div>

      <div className="cl-cuerpo">
        {tab === "calendario" && <Calendario {...comun} />}
        {tab === "batalla" && <Batalla {...comun} />}
        {tab === "fiscalizacion" && <Fiscalizacion {...comun} />}
        {tab === "presupuesto" && <Presupuesto {...comun} />}
      </div>

      {verListas && (
        <CatalogosCampana lista={LISTAS} catalogos={cat.catalogos} nombres={cat.nombres}
          onCambio={async () => { await cat.recargar(); await cargar(); }} onCerrar={() => setVerListas(false)} />
      )}
    </div>
  );
}

// Envoltorio común de las acciones: ocupado + error + recarga + aviso.
function useAccion(recargar, avisar) {
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState(null);
  const hacer = useCallback(async (fn, texto) => {
    setOcupado(true); setError(null);
    try { await fn(); await recargar(); if (texto) avisar(texto); return true; }
    catch (e) { setError(e.message); return false; } finally { setOcupado(false); }
  }, [recargar, avisar]);
  return { ocupado, error, setError, hacer };
}

// ===== CALENDARIO =====
function Calendario({ data, puede, recargar, avisar }) {
  const [todos, setTodos] = useState(false);
  const [form, setForm] = useState(null);       // hito (editar) o {} (nuevo)
  const { ocupado, error, hacer } = useAccion(recargar, avisar);
  const est = data.calendario?.por_estatus || {};
  const hitos = data.hitos || [];
  const lista = todos ? hitos : hitos.filter((h) => h.dias_faltantes >= -7 || (h.alerta === "vencido"));
  const enForm = form?.id ? hitos.find((h) => h.id === form.id) || form : form;

  return (
    <div className="cl-cal">
      <div className="cl-cal-resumen">
        <div className="cl-chip cumplido"><b>{nf(est.cumplido)}</b> cumplidos</div>
        <div className="cl-chip proceso"><b>{nf(est.en_proceso)}</b> en proceso</div>
        <div className="cl-chip pendiente"><b>{nf(est.pendiente)}</b> pendientes</div>
        <div className="cl-chip vencido"><b>{nf(est.vencido)}</b> vencidos</div>
        <div className="cl-acciones">
          <label className="cc-check"><input type="checkbox" checked={todos} onChange={(e) => setTodos(e.target.checked)} /> Ver todos ({hitos.length})</label>
          {puede && <button className="cc-btn" onClick={() => setForm({})}>+ Hito</button>}
        </div>
      </div>
      <h4 className="cl-h4">Línea de tiempo de hitos</h4>
      {error && <div className="cc-error">{error}</div>}
      <div className="cl-timeline">
        {lista.length === 0 && <div className="cl-vacio-x">Sin hitos en el calendario.</div>}
        {lista.map((h) => (
          <div className={"cl-hito" + (puede ? " editable" : "")} key={h.id}>
            <div className="cl-hito-marca" style={{ background: colorAlerta(h.alerta) }} />
            <div className="cl-hito-cuerpo">
              <div className="cl-hito-top">
                <button className="cl-hito-titulo cl-boton-texto" onClick={() => setForm(h)}>{h.titulo}</button>
                {h.es_prueba && <span className="cl-prueba">Prueba</span>}
                <span className="cl-hito-badge" style={{ background: colorAlerta(h.alerta) }}>
                  {h.estatus === "cumplido" ? "Cumplido" : h.dias_faltantes < 0 ? `Vencido hace ${Math.abs(h.dias_faltantes)}d` : h.dias_faltantes === 0 ? "Hoy" : `En ${h.dias_faltantes}d`}
                </span>
              </div>
              <div className="cl-hito-meta">
                <span className="cl-hito-fecha">{fechaCorta(h.fecha)}</span>
                <span className="cl-hito-aut">{TIPO_HITO[h.tipo] || h.tipo}{h.categoria && ` · ${h.categoria}`}</span>
                {h.autoridad && <span className="cl-hito-aut">{h.autoridad}</span>}
                {h.responsable && <span className="cl-hito-resp">👤 {h.responsable}</span>}
                {h.archivos?.length > 0 && <span className="cl-hito-resp">📎 {h.archivos.length}</span>}
                {puede ? (
                  <select className={"cl-estatus-sel " + h.estatus} value={h.estatus} disabled={ocupado} aria-label={`Estatus de ${h.titulo}`}
                    onChange={(e) => hacer(() => pedirApi("/legal/hito/estatus", "POST", { id: h.id, estatus: e.target.value }), "Estatus actualizado")}>
                    {Object.entries(ESTATUS_HITO).map(([k, n]) => <option key={k} value={k}>{n}</option>)}
                  </select>
                ) : <span className={"cl-hito-estatus " + h.estatus}>{ESTATUS_HITO[h.estatus] || h.estatus}</span>}
              </div>
            </div>
          </div>
        ))}
      </div>
      {form && <FormHito hito={enForm?.id ? enForm : null} puede={puede} recargar={recargar}
        onCerrar={() => setForm(null)} onGuardado={async (t) => { setForm(null); await recargar(); avisar(t); }} />}
    </div>
  );
}

function FormHito({ hito, puede, recargar, onCerrar, onGuardado }) {
  const [f, setF] = useState(() => ({
    titulo: hito?.titulo || "", fecha_hito: hito?.fecha ? String(hito.fecha).slice(0, 10) : "", tipo: hito?.tipo || "oficial",
    categoria: hito?.categoria || "", autoridad: hito?.autoridad || "", responsable: hito?.responsable || "",
    estatus: hito?.estatus || "pendiente", descripcion: hito?.descripcion || "", documentacion_requerida: hito?.documentacion_requerida || "",
  }));
  const [error, setError] = useState(null);
  const [guardando, setGuardando] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  async function guardar(e) {
    e.preventDefault(); setGuardando(true); setError(null);
    try { await pedirApi("/legal/hito", "POST", { ...f, id: hito?.id }); await onGuardado(hito ? "Hito actualizado" : "Hito agregado"); }
    catch (err) { setError(err.message); } finally { setGuardando(false); }
  }
  async function borrar() {
    if (!window.confirm(`¿Borrar el hito «${hito.titulo}» y sus documentos?`)) return;
    try { await pedirApi(`/legal/hito/${hito.id}`, "DELETE"); await onGuardado("Hito borrado"); } catch (err) { setError(err.message); }
  }
  return (
    <Modal titulo={hito ? (puede ? "Editar hito" : "Hito") : "Nuevo hito"} onCerrar={onCerrar} ancho={580}>
      <form className="cc-form" onSubmit={guardar}>
        <fieldset disabled={!puede} className="cc-fieldset">
          <Campo etiqueta="Título"><input className="cc-input" value={f.titulo} maxLength={200} onChange={set("titulo")} required /></Campo>
          <div className="cc-fila">
            <Campo etiqueta="Fecha" ancho={1}><input className="cc-input" type="date" value={f.fecha_hito} onChange={set("fecha_hito")} required /></Campo>
            <Campo etiqueta="Tipo" ancho={1}>
              <select className="cc-input" value={f.tipo} onChange={set("tipo")}>{Object.entries(TIPO_HITO).map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select>
            </Campo>
            <Campo etiqueta="Estatus" ancho={1}>
              <select className="cc-input" value={f.estatus} onChange={set("estatus")}>{Object.entries(ESTATUS_HITO).map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select>
            </Campo>
          </div>
          <div className="cc-fila">
            <Campo etiqueta="Categoría" ancho={1} ayuda="Ej. registro, informe, veda, jornada"><input className="cc-input" value={f.categoria} maxLength={60} onChange={set("categoria")} /></Campo>
            <Campo etiqueta="Autoridad" ancho={1}><input className="cc-input" value={f.autoridad} maxLength={120} onChange={set("autoridad")} placeholder="INE, IECM…" /></Campo>
            <Campo etiqueta="Responsable" ancho={1}><input className="cc-input" value={f.responsable} maxLength={120} onChange={set("responsable")} /></Campo>
          </div>
          <Campo etiqueta="Documentación requerida"><textarea className="cc-input" rows={2} value={f.documentacion_requerida} maxLength={1000} onChange={set("documentacion_requerida")} /></Campo>
          <Campo etiqueta="Descripción"><textarea className="cc-input" rows={2} value={f.descripcion} maxLength={2000} onChange={set("descripcion")} /></Campo>
        </fieldset>
        {hito && (
          <div className="cc-campo"><span>Documentos</span>
            <ArchivosRegistro entidad="legal_hito" entidadId={hito.id} archivos={hito.archivos || []} puedeEditar={puede}
              roles={[{ rol: "documento", etiqueta: "Documento" }]} vacio="Sin documentos." onCambio={recargar} />
          </div>
        )}
        {error && <div className="cc-error">{error}</div>}
        {puede && (
          <div className="cc-pie">
            {hito && <button type="button" className="cc-link rojo cl-izq" onClick={borrar}>Borrar hito</button>}
            <button type="button" className="cc-btn sec" onClick={onCerrar}>Cancelar</button>
            <button className="cc-btn" disabled={guardando}>{guardando ? "Guardando…" : hito ? "Guardar cambios" : "Agregar hito"}</button>
          </div>
        )}
      </form>
    </Modal>
  );
}

// ===== BATALLA LEGAL =====
function Batalla({ data, puede, recargar, avisar }) {
  const [verResueltas, setVerResueltas] = useState(false);
  const [form, setForm] = useState(null);       // denuncia o { direccion } para nueva
  const bat = data.batalla || {};
  const todas = data.denuncias || [];
  const lista = verResueltas ? todas : todas.filter((d) => d.estatus === "en_tramite");
  const presentadas = lista.filter((d) => d.direccion === "presentada");
  const recibidas = lista.filter((d) => d.direccion === "recibida");
  const enForm = form?.id ? todas.find((d) => d.id === form.id) || form : form;
  const resueltas = todas.length - todas.filter((d) => d.estatus === "en_tramite").length;

  return (
    <div className="cl-bat">
      <div className="cl-bat-metricas">
        <div className="cl-metric"><div className="cl-metric-num">{nf(bat.activas_total)}</div><div className="cl-metric-lbl">Denuncias activas</div></div>
        <div className="cl-metric rojo"><div className="cl-metric-num">{nf(bat.plazo_vencido)}</div><div className="cl-metric-lbl">Con plazo vencido</div></div>
        <div className="cl-metric"><div className="cl-metric-num">{nf(bat.tasa_resolucion)}%</div><div className="cl-metric-lbl">Tasa de resolución</div></div>
        <div className="cl-acciones">
          <label className="cc-check"><input type="checkbox" checked={verResueltas} onChange={(e) => setVerResueltas(e.target.checked)} /> Ver también las cerradas ({resueltas})</label>
        </div>
      </div>

      <div className="cl-bat-cols">
        {[["presentada", "⚔ Ofensiva — Denuncias presentadas", presentadas], ["recibida", "🛡 Defensiva — Denuncias recibidas", recibidas]].map(([dir, tit, l]) => (
          <div className="cl-bat-col" key={dir}>
            <div className="cl-col-cab">
              <h4 className="cl-h4">{tit} ({l.length})</h4>
              {puede && <button className="cc-btn sec" onClick={() => setForm({ direccion: dir })}>+ {dir === "presentada" ? "Presentada" : "Recibida"}</button>}
            </div>
            {l.length === 0 && <div className="cl-vacio-x">Sin denuncias {dir === "presentada" ? "presentadas" : "recibidas"}.</div>}
            {l.map((d) => <TarjetaDenuncia d={d} key={d.id} onAbrir={() => setForm(d)} />)}
          </div>
        ))}
      </div>
      {form && <FormDenuncia denuncia={enForm?.id ? enForm : null} direccion={form.direccion} puede={puede} recargar={recargar}
        onCerrar={() => setForm(null)} onGuardado={async (t) => { setForm(null); await recargar(); avisar(t); }} />}
    </div>
  );
}

function TarjetaDenuncia({ d, onAbrir }) {
  return (
    <button className={"cl-denuncia" + (d.direccion === "recibida" ? " recibida" : "") + (d.estatus !== "en_tramite" ? " cerrada" : "")} onClick={onAbrir}>
      <div className="cl-den-top">
        {d.riesgo && <span className="cl-den-riesgo" style={{ background: colorAlerta(d.riesgo) }} />}
        <span className="cl-den-motivo">{d.motivo}</span>
        {d.es_prueba && <span className="cl-prueba">Prueba</span>}
        {d.estatus !== "en_tramite"
          ? <span className="cl-den-cerrada">{ESTATUS_DEN[d.estatus] || d.estatus}</span>
          : d.plazo_alerta && <span className="cl-den-plazo" style={{ color: colorAlerta(d.plazo_alerta) }}>{etiAlerta(d.plazo_alerta)}</span>}
      </div>
      <div className="cl-den-meta">
        {d.contraparte && <span>{d.contraparte}</span>}
        {d.autoridad && <span className="cl-den-aut">{d.autoridad}</span>}
        {d.folio && <span className="cl-den-folio">{d.folio}</span>}
      </div>
      <div className="cl-den-pie">
        {d.plazo && <span className="cl-den-fecha">Plazo: {fechaCorta(d.plazo)}</span>}
        {d.responsable && <span className="cl-den-resp">👤 {d.responsable}</span>}
        {d.archivos?.length > 0 && <span className="cl-den-resp">📎 {d.archivos.length}</span>}
      </div>
    </button>
  );
}

function FormDenuncia({ denuncia, direccion, puede, recargar, onCerrar, onGuardado }) {
  const [f, setF] = useState(() => ({
    direccion: denuncia?.direccion || direccion || "presentada", motivo: denuncia?.motivo || "", folio: denuncia?.folio || "",
    fecha_presentacion: denuncia?.fecha_presentacion ? String(denuncia.fecha_presentacion).slice(0, 10) : "",
    autoridad: denuncia?.autoridad || "", contraparte: denuncia?.contraparte || "", descripcion: denuncia?.descripcion || "",
    estatus_procesal: denuncia?.estatus || "en_tramite", plazo_respuesta: denuncia?.plazo ? String(denuncia.plazo).slice(0, 10) : "",
    riesgo: denuncia?.riesgo || "", responsable: denuncia?.responsable || "",
  }));
  const [error, setError] = useState(null);
  const [guardando, setGuardando] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  async function guardar(e) {
    e.preventDefault(); setGuardando(true); setError(null);
    try { await pedirApi("/legal/denuncia", "POST", { ...f, id: denuncia?.id }); await onGuardado(denuncia ? "Denuncia actualizada" : "Denuncia registrada"); }
    catch (err) { setError(err.message); } finally { setGuardando(false); }
  }
  async function borrar() {
    if (!window.confirm(`¿Borrar la denuncia «${denuncia.motivo}» con su expediente y evidencias?`)) return;
    try { await pedirApi(`/legal/denuncia/${denuncia.id}`, "DELETE"); await onGuardado("Denuncia borrada"); } catch (err) { setError(err.message); }
  }
  const recibida = f.direccion === "recibida";
  return (
    <Modal titulo={denuncia ? (puede ? "Editar denuncia" : "Denuncia") : `Nueva denuncia ${recibida ? "recibida" : "presentada"}`} onCerrar={onCerrar} ancho={620}>
      <form className="cc-form" onSubmit={guardar}>
        <fieldset disabled={!puede} className="cc-fieldset">
          <div className="cc-fila">
            {["presentada", "recibida"].map((d) => (
              <label key={d} className="cc-check"><input type="radio" checked={f.direccion === d} onChange={() => setF({ ...f, direccion: d })} /> {d === "presentada" ? "Presentada por la campaña" : "Recibida (contra la campaña)"}</label>
            ))}
          </div>
          <Campo etiqueta="Motivo"><input className="cc-input" value={f.motivo} maxLength={200} onChange={set("motivo")} required placeholder="Ej. Actos anticipados de campaña" /></Campo>
          <div className="cc-fila">
            <Campo etiqueta={recibida ? "Quién denuncia" : "Contra quién"} ancho={2}><input className="cc-input" value={f.contraparte} maxLength={200} onChange={set("contraparte")} /></Campo>
            <Campo etiqueta="Autoridad" ancho={1}><input className="cc-input" value={f.autoridad} maxLength={120} onChange={set("autoridad")} placeholder="INE, IECM, TEPJF…" /></Campo>
          </div>
          <div className="cc-fila">
            <Campo etiqueta="Folio o expediente" ancho={1}><input className="cc-input" value={f.folio} maxLength={80} onChange={set("folio")} /></Campo>
            <Campo etiqueta="Fecha de presentación" ancho={1}><input className="cc-input" type="date" value={f.fecha_presentacion} onChange={set("fecha_presentacion")} /></Campo>
            <Campo etiqueta="Plazo de respuesta" ancho={1}><input className="cc-input" type="date" value={f.plazo_respuesta} onChange={set("plazo_respuesta")} /></Campo>
          </div>
          <div className="cc-fila">
            <Campo etiqueta="Estatus procesal" ancho={1}>
              <select className="cc-input" value={f.estatus_procesal} onChange={set("estatus_procesal")}>{Object.entries(ESTATUS_DEN).map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select>
            </Campo>
            <Campo etiqueta="Riesgo" ancho={1}>
              <select className="cc-input" value={f.riesgo} onChange={set("riesgo")}>
                <option value="">Sin evaluar</option>{Object.entries(RIESGO).map(([k, n]) => <option key={k} value={k}>{n}</option>)}
              </select>
            </Campo>
            <Campo etiqueta="Responsable" ancho={1}><input className="cc-input" value={f.responsable} maxLength={120} onChange={set("responsable")} /></Campo>
          </div>
          <Campo etiqueta="Descripción"><textarea className="cc-input" rows={3} value={f.descripcion} maxLength={3000} onChange={set("descripcion")} /></Campo>
        </fieldset>
        {denuncia?.expediente && <a className="cc-link" href={denuncia.expediente} target="_blank" rel="noopener noreferrer">Expediente (liga anterior) ↗</a>}
        {denuncia && (
          <div className="cc-campo"><span>Expediente y evidencias</span>
            <ArchivosRegistro entidad="legal_denuncia" entidadId={denuncia.id} archivos={denuncia.archivos || []} puedeEditar={puede}
              roles={[{ rol: "expediente", etiqueta: "Expediente" }, { rol: "evidencia", etiqueta: "Evidencia" }]} vacio="Sin archivos." onCambio={recargar} />
          </div>
        )}
        {!denuncia && puede && <p className="cc-ayuda">El expediente y las evidencias se suben después de registrarla.</p>}
        {error && <div className="cc-error">{error}</div>}
        {puede && (
          <div className="cc-pie">
            {denuncia && <button type="button" className="cc-link rojo cl-izq" onClick={borrar}>Borrar denuncia</button>}
            <button type="button" className="cc-btn sec" onClick={onCerrar}>Cancelar</button>
            <button className="cc-btn" disabled={guardando}>{guardando ? "Guardando…" : denuncia ? "Guardar cambios" : "Registrar denuncia"}</button>
          </div>
        )}
      </form>
    </Modal>
  );
}

// ===== FISCALIZACIÓN =====
function Fiscalizacion({ data, puede, recargar, avisar, rubros, catalogos }) {
  const f = data.fiscalizacion || {};
  const cfg = data.config || {};
  const [filtroTipo, setFiltroTipo] = useState("todos");
  const [soloPendientes, setSoloPendientes] = useState(false);
  const [mov, setMov] = useState(null);         // movimiento (editar) o {} (nuevo)
  const [editaTope, setEditaTope] = useState(false);
  const { ocupado, error, hacer } = useAccion(recargar, avisar);
  const ama = Number(cfg.umbral_amarillo ?? 80), rojo = Number(cfg.umbral_rojo ?? 95);
  const pctTope = f.pct_tope_reportado || 0;
  const pctMargen = f.pct_margen_real;
  const ingProg = f.ingresos_totales > 0 ? Math.round(100 * f.ingresos_reportados / f.ingresos_totales) : 0;
  const gastProg = f.gastos_totales > 0 ? Math.round(100 * f.gastos_reportados / f.gastos_totales) : 0;
  const colorTope = pctTope >= rojo ? "#d1434a" : pctTope >= ama ? "#e0a52e" : "#2e9e5b";
  const colorMargen = pctMargen == null ? "#9aa0a6" : pctMargen < 100 - rojo ? "#d1434a" : pctMargen < 100 - ama ? "#e0a52e" : "#2e9e5b";
  const movs = (data.movimientos || []).filter((m) => (filtroTipo === "todos" || m.tipo === filtroTipo)
    && (!soloPendientes || !m.comprobado || !m.reportado_sif));
  const enForm = mov?.id ? (data.movimientos || []).find((m) => m.id === mov.id) || mov : mov;

  return (
    <div className="cl-fis">
      <div className="cl-fis-tope">
        <div className="cl-fis-tope-head">
          <h4 className="cl-h4">Estado del tope de gastos</h4>
          <span className="cl-fis-tope-pct" style={{ color: colorTope }}>{f.tope_gastos ? `${pctTope}% consumido` : "Sin tope capturado"}</span>
        </div>
        <div className="cl-termometro">
          <div className="cl-termometro-fill" style={{ width: Math.min(100, pctTope) + "%", background: colorTope }} />
          <div className="cl-termometro-marca" style={{ left: ama + "%" }} title={`${ama}%`} />
          <div className="cl-termometro-marca roja" style={{ left: rojo + "%" }} title={`${rojo}%`} />
        </div>
        <div className="cl-fis-tope-datos">
          <span>Tope legal: <b>{f.tope_gastos ? money(f.tope_gastos) : "—"}</b></span>
          <span>Gasto comprobado: <b>{money(f.gastos_reportados)}</b></span>
          <span>Reportado al SIF: <b>{money(f.gastos_sif)}</b></span>
          {puede && !editaTope && <button className="cc-link" onClick={() => setEditaTope(true)}>Editar tope y umbrales</button>}
        </div>
        {editaTope && <FormTope cfg={cfg} onCerrar={() => setEditaTope(false)}
          onGuardar={async (v) => { if (await hacer(() => pedirApi("/legal/config", "POST", { ...v, presupuesto_activo: cfg.presupuesto_activo }), "Tope y umbrales guardados")) setEditaTope(false); }} />}
      </div>

      <div className="cl-fis-margen" style={{ borderColor: colorMargen }}>
        <div className="cl-fis-margen-num" style={{ color: colorMargen }}>{f.margen_real == null ? "—" : money(f.margen_real)}</div>
        <div className="cl-fis-margen-lbl">Margen real estimado {pctMargen != null && `(${pctMargen}%)`}</div>
      </div>

      <div className="cl-fis-barras">
        <div className="cl-barra-item">
          <div className="cl-barra-head"><span>Ingresos comprobados</span><b>{ingProg}%</b></div>
          <div className="cl-barra"><div style={{ width: ingProg + "%" }} /></div>
          <div className="cl-barra-datos">{money(f.ingresos_reportados)} de {money(f.ingresos_totales)}</div>
        </div>
        <div className="cl-barra-item">
          <div className="cl-barra-head"><span>Gastos comprobados</span><b>{gastProg}%</b></div>
          <div className="cl-barra"><div style={{ width: gastProg + "%" }} /></div>
          <div className="cl-barra-datos">{money(f.gastos_reportados)} de {money(f.gastos_totales)}</div>
        </div>
      </div>

      <div className="cl-movs">
        <div className="cl-col-cab">
          <h4 className="cl-h4">Movimientos</h4>
          <div className="cl-acciones">
            <select className="cc-input" value={filtroTipo} onChange={(e) => setFiltroTipo(e.target.value)} aria-label="Tipo de movimiento">
              <option value="todos">Ingresos y gastos</option><option value="gasto">Solo gastos</option><option value="ingreso">Solo ingresos</option>
            </select>
            <label className="cc-check"><input type="checkbox" checked={soloPendientes} onChange={(e) => setSoloPendientes(e.target.checked)} /> Sin comprobar o sin reportar</label>
            {puede && <button className="cc-btn" onClick={() => setMov({})}>+ Movimiento</button>}
          </div>
        </div>
        {error && <div className="cc-error">{error}</div>}
        <div className="cl-tabla-scroll">
          <table className="cl-mov-tabla">
            <thead><tr><th>Fecha</th><th>Tipo</th><th>Rubro</th><th>Concepto</th><th className="num">Monto</th><th>Comprobado</th><th>SIF</th><th>Archivos</th><th /></tr></thead>
            <tbody>
              {movs.length === 0 && <tr><td colSpan={9} className="cl-vacio-x">Sin movimientos.</td></tr>}
              {movs.map((m) => (
                <tr key={m.id}>
                  <td>{fechaCorta(m.fecha_mov)}</td>
                  <td><span className={"cl-mov-tipo " + m.tipo}>{m.tipo === "gasto" ? "Gasto" : "Ingreso"}</span></td>
                  <td>{rubros[m.rubro]?.nombre || m.rubro || "—"}</td>
                  <td>{m.concepto || "—"}{m.evento && <span className="cl-mov-evento" title="Registrado desde la Agenda"> · 📅 {m.evento.titulo}</span>}{m.es_prueba && <span className="cl-prueba">Prueba</span>}</td>
                  <td className="num">{money(m.monto)}</td>
                  <td className="cen"><input type="checkbox" checked={m.comprobado} disabled={!puede || ocupado} aria-label={`Comprobado ${m.concepto || m.id}`}
                    onChange={() => hacer(() => pedirApi("/legal/movimiento/marcas", "POST", { id: m.id, comprobado: !m.comprobado }))} /></td>
                  <td className="cen"><input type="checkbox" checked={m.reportado_sif} disabled={!puede || ocupado} aria-label={`Reportado al SIF ${m.concepto || m.id}`}
                    onChange={() => hacer(() => pedirApi("/legal/movimiento/marcas", "POST", { id: m.id, reportado_sif: !m.reportado_sif }))} /></td>
                  <td>{m.archivos?.length ? `📎 ${m.archivos.length}` : <span className="cl-tenue">—</span>}</td>
                  <td className="der">
                    <button className="cc-link" onClick={() => setMov(m)}>{puede ? "Editar" : "Ver"}</button>
                    {puede && <button className="cc-link rojo" disabled={ocupado} onClick={() => {
                      if (window.confirm(`¿Borrar el ${m.tipo} de ${money(m.monto)}${m.concepto ? ` (${m.concepto})` : ""} y sus comprobantes?`)) {
                        hacer(() => pedirApi(`/legal/movimiento/${m.id}`, "DELETE"), "Movimiento borrado");
                      }
                    }}>Borrar</button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      {mov && (
        <FormMovimiento titulo={mov.id ? (puede ? "Editar movimiento" : "Movimiento") : "Nuevo movimiento"} puedeEditar={puede}
          inicial={enForm?.id ? enForm : {}} rubrosGasto={catalogos.rubro_gasto || []} rubrosIngreso={catalogos.rubro_ingreso || []}
          onArchivos={recargar} onCerrar={() => setMov(null)}
          onGuardado={async () => { const nuevo = !mov.id; setMov(null); await recargar(); avisar(nuevo ? "Movimiento registrado" : "Movimiento actualizado"); }} />
      )}
    </div>
  );
}

function FormTope({ cfg, onGuardar, onCerrar }) {
  const [v, setV] = useState({ tope_gastos: cfg.tope_gastos ?? "", umbral_amarillo: cfg.umbral_amarillo ?? 80, umbral_rojo: cfg.umbral_rojo ?? 95 });
  const set = (k) => (e) => setV({ ...v, [k]: e.target.value });
  return (
    <form className="cl-tope-form" onSubmit={(e) => { e.preventDefault(); onGuardar({ ...v, tope_gastos: v.tope_gastos === "" ? null : v.tope_gastos }); }}>
      <Campo etiqueta="Tope legal de gastos (MXN)" ancho={2}><input className="cc-input" type="number" min="0" step="0.01" value={v.tope_gastos} onChange={set("tope_gastos")} /></Campo>
      <Campo etiqueta="Alerta amarilla (%)" ancho={1}><input className="cc-input" type="number" min="1" max="99" value={v.umbral_amarillo} onChange={set("umbral_amarillo")} /></Campo>
      <Campo etiqueta="Alerta roja (%)" ancho={1}><input className="cc-input" type="number" min="2" max="100" value={v.umbral_rojo} onChange={set("umbral_rojo")} /></Campo>
      <button type="button" className="cc-btn sec" onClick={onCerrar}>Cancelar</button>
      <button className="cc-btn">Guardar</button>
    </form>
  );
}

// ===== PRESUPUESTO =====
function Presupuesto({ data, puede, recargar, avisar, rubros, catalogos }) {
  const cfg = data.config || {};
  const activo = data.presupuesto_activo;
  const filas = data.presupuesto_rubros || [];
  const [nuevo, setNuevo] = useState({ rubro: "", planeado: "" });
  const { ocupado, error, hacer } = useAccion(recargar, avisar);
  const semRubro = (pct) => pct > 100 ? "#d1434a" : pct >= 90 ? "#e0a52e" : "#2e9e5b";
  const libres = (catalogos.rubro_gasto || []).filter((r) => r.activo && !filas.some((x) => x.rubro === r.clave));
  const totPlan = filas.reduce((s, r) => s + Number(r.planeado || 0), 0);
  const totEj = filas.reduce((s, r) => s + Number(r.ejercido || 0), 0);

  return (
    <div className="cl-presu">
      <div className="cl-col-cab">
        <div className="cl-presu-nota">Comparativo entre lo planeado y lo ejercido (gastos registrados en Fiscalización), por rubro.</div>
        {puede && (
          <label className="cc-check"><input type="checkbox" checked={!!activo} disabled={ocupado}
            onChange={() => hacer(() => pedirApi("/legal/config", "POST", { tope_gastos: cfg.tope_gastos, umbral_amarillo: cfg.umbral_amarillo, umbral_rojo: cfg.umbral_rojo, presupuesto_activo: !activo }),
              activo ? "Presupuesto oculto para quien solo consulta" : "Presupuesto activado")} /> Mostrar el presupuesto a quien solo consulta</label>
        )}
      </div>
      {error && <div className="cc-error">{error}</div>}
      <table className="cl-presu-tabla">
        <thead><tr><th>Rubro</th><th>Planeado</th><th>Ejercido</th><th>Ejecución</th>{puede && <th />}</tr></thead>
        <tbody>
          {filas.length === 0 && <tr><td colSpan={puede ? 5 : 4} className="cl-vacio-x">Sin presupuesto definido.</td></tr>}
          {filas.map((r) => {
            const pct = r.planeado > 0 ? Math.round(1000 * r.ejercido / r.planeado) / 10 : 0;
            return (
              <tr key={r.id}>
                <td className="cl-presu-rubro">{rubros[r.rubro]?.nombre || r.rubro}</td>
                <td className="num">{puede
                  ? <MontoEditable valor={r.planeado} etiqueta={`Planeado de ${rubros[r.rubro]?.nombre || r.rubro}`}
                      onGuardar={(v) => hacer(() => pedirApi("/legal/presupuesto", "POST", { rubro: r.rubro, planeado: v, nota: r.nota }), "Presupuesto actualizado")} />
                  : money(r.planeado)}</td>
                <td className="num">{money(r.ejercido)}</td>
                <td className="cl-presu-exec">
                  <div className="cl-presu-barra"><div style={{ width: Math.min(100, pct) + "%", background: semRubro(pct) }} /></div>
                  <span style={{ color: semRubro(pct) }}>{pct}%</span>
                </td>
                {puede && <td className="der"><button className="cc-link rojo" disabled={ocupado}
                  onClick={() => window.confirm(`¿Quitar «${rubros[r.rubro]?.nombre || r.rubro}» del presupuesto?`) && hacer(() => pedirApi(`/legal/presupuesto/${r.id}`, "DELETE"), "Rubro quitado")}>Quitar</button></td>}
              </tr>
            );
          })}
          {filas.length > 0 && <tr className="cl-presu-total"><td>Total</td><td className="num">{money(totPlan)}</td><td className="num">{money(totEj)}</td><td colSpan={puede ? 2 : 1} /></tr>}
        </tbody>
      </table>
      {puede && libres.length > 0 && (
        <form className="cc-fila cl-presu-alta" onSubmit={(e) => { e.preventDefault(); hacer(async () => { await pedirApi("/legal/presupuesto", "POST", { rubro: nuevo.rubro, planeado: nuevo.planeado }); setNuevo({ rubro: "", planeado: "" }); }, "Rubro agregado al presupuesto"); }}>
          <select className="cc-input" value={nuevo.rubro} onChange={(e) => setNuevo({ ...nuevo, rubro: e.target.value })} aria-label="Rubro" required>
            <option value="">Rubro…</option>{libres.map((r) => <option key={r.clave} value={r.clave}>{r.nombre}</option>)}
          </select>
          <input className="cc-input" type="number" min="0" step="0.01" value={nuevo.planeado} onChange={(e) => setNuevo({ ...nuevo, planeado: e.target.value })} placeholder="Monto planeado" aria-label="Monto planeado" required />
          <button className="cc-btn sec" disabled={ocupado}>Agregar rubro</button>
        </form>
      )}
    </div>
  );
}

function MontoEditable({ valor, onGuardar, etiqueta }) {
  const [t, setT] = useState(String(valor ?? ""));
  useEffect(() => setT(String(valor ?? "")), [valor]);
  return (
    <input className="cc-input cl-monto" type="number" min="0" step="0.01" value={t} aria-label={etiqueta}
      onChange={(e) => setT(e.target.value)}
      onBlur={() => { if (t !== "" && Number(t) !== Number(valor)) onGuardar(Number(t)); else setT(String(valor ?? "")); }}
      onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} />
  );
}
