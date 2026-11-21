import { useCallback, useEffect, useMemo, useState } from "react";
import "./PanelAgenda.css";
import { pedirApi } from "./apiCampana.js";
import { Modal, Campo, useCatalogos, CatalogosCampana, ArchivosRegistro, FormMovimiento } from "./CapturaComun.jsx";

/*
 * PanelAgenda — Módulo 7: Agenda del Candidato.
 * Centro de mando operativo. Estructura del documento:
 *  - Barra superior: vista semana/mes, navegación, contadores y alta de eventos
 *  - Área central: calendario con eventos por tipo (color del catálogo de la campaña)
 *  - Panel lateral derecho: ficha del evento seleccionado (se edita desde ahí)
 *  - Barra inferior: alertas de vencimiento de reportes
 * Clave legal: reporte al INE con 72h de anticipación (semáforo verde/amarillo/rojo).
 * Fase 5e-1: captura completa (admin de la campaña y coordinadores); los tipos de evento y las
 * áreas son listas editables de la campaña; el acuse del INE se sube como archivo privado.
 */

const DIAS = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];
const ESTATUS = { en_preparacion: "○ En preparación", listo: "● Listo para ejecutar", ejecutado: "✓ Ejecutado" };
const LISTAS = ["tipo_evento", "area_equipo", "rubro_gasto", "rubro_ingreso"];
const nf = (v) => (v == null ? 0 : Number(v).toLocaleString("es-MX"));
const money = (v) => "$" + Number(v || 0).toLocaleString("es-MX", { maximumFractionDigits: 2 });
const dos = (n) => String(n).padStart(2, "0");
const fechaLocal = (d) => `${d.getFullYear()}-${dos(d.getMonth() + 1)}-${dos(d.getDate())}`;
const horaLocal = (d) => `${dos(d.getHours())}:${dos(d.getMinutes())}`;
const mismoDia = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

const colorINE = (s) => s === "enviado" ? "#2e9e5b" : s === "vencido" ? "#d1434a" : s === "pendiente" ? "#e0a52e" : "#9aa0a6";
const etiINE = (s) => s === "enviado" ? "Reportado al INE" : s === "vencido" ? "Vencido — Riesgo de multa" : s === "pendiente" ? "Pendiente de reportar" : "No requiere reporte";

function rango(vista, ancla) {
  if (vista === "mes") {
    const primero = new Date(ancla.getFullYear(), ancla.getMonth(), 1);
    const desde = new Date(primero); desde.setDate(1 - ((primero.getDay() + 6) % 7));
    const hasta = new Date(desde); hasta.setDate(desde.getDate() + 42);
    return { desde, hasta };
  }
  const desde = new Date(ancla); desde.setHours(0, 0, 0, 0); desde.setDate(desde.getDate() - ((desde.getDay() + 6) % 7));
  const hasta = new Date(desde); hasta.setDate(desde.getDate() + 7);
  return { desde, hasta };
}

export default function PanelAgenda() {
  const [vista, setVista] = useState("semana");
  const [ancla, setAncla] = useState(() => new Date());
  const [data, setData] = useState(null);
  const [estado, setEstado] = useState("cargando");
  const [errMsg, setErrMsg] = useState("");
  const [selId, setSelId] = useState(null);
  const [form, setForm] = useState(null);          // evento a editar o { nuevo: fecha }
  const [verListas, setVerListas] = useState(false);
  const [gastoDe, setGastoDe] = useState(null);    // evento cuyo gasto se registra
  const [aviso, setAviso] = useState(null);
  const cat = useCatalogos(LISTAS);
  const tipos = cat.mapa("tipo_evento");
  const areas = cat.mapa("area_equipo");

  const { desde, hasta } = useMemo(() => rango(vista, ancla), [vista, ancla]);
  const cargar = useCallback(async () => {
    try {
      const p = new URLSearchParams({ desde: desde.toISOString(), hasta: hasta.toISOString() });
      const d = await pedirApi(`/agenda/monitor?${p}`);
      setData(d); setEstado(d.estado === "ok" ? "listo" : "sin_datos");
    } catch (e) { setErrMsg(e.message); setEstado("error"); }
  }, [desde, hasta]);
  useEffect(() => { cargar(); }, [cargar]);
  const avisar = (t) => { setAviso(t); setTimeout(() => setAviso(null), 3200); };

  function mover(d) {
    const n = new Date(ancla);
    if (vista === "mes") n.setMonth(n.getMonth() + d, 1); else n.setDate(n.getDate() + 7 * d);
    setAncla(n);
  }

  if (estado === "cargando" && !data) return <div className="ag-loader">Cargando agenda…</div>;
  if (estado === "error" && !data) return <div className="ag-error">No se pudo cargar: {errMsg}</div>;

  const puede = data?.puede_editar === true;
  const eventos = data?.eventos || [];
  const conteos = data?.conteos || {};
  const alertas = data?.alertas || [];
  const sel = eventos.find((e) => e.id === selId) || null;
  const hoy = new Date();
  const dias = Array.from({ length: vista === "mes" ? 42 : 7 }, (_, i) => { const d = new Date(desde); d.setDate(desde.getDate() + i); return d; });
  const delDia = (d) => eventos.filter((e) => mismoDia(new Date(e.inicio), d));
  const etiquetaRango = vista === "mes"
    ? ancla.toLocaleDateString("es-MX", { month: "long", year: "numeric" })
    : `${dias[0].toLocaleDateString("es-MX", { day: "2-digit", month: "short" })} – ${dias[6].toLocaleDateString("es-MX", { day: "2-digit", month: "short" })}`;

  const chip = (e) => (
    <button key={e.id} className={"ag-evento" + (selId === e.id ? " sel" : "")}
      style={{ borderLeftColor: tipos[e.tipo]?.color || "#888" }} onClick={() => setSelId(e.id)}>
      <span className="ag-evento-hora">{new Date(e.inicio).toLocaleTimeString("es-MX", { hour: "2-digit", minute: "2-digit" })}</span>
      <span className="ag-evento-titulo">{e.titulo}</span>
      {e.requiere_reporte_ine && <span className="ag-evento-ine" style={{ background: colorINE(e.estatus_ine) }} />}
    </button>
  );

  return (
    <div className="ag">
      {aviso && <div className="ag-toast">{aviso}</div>}
      <div className="ag-barra">
        <div>
          <h2 className="ag-titulo">Agenda del candidato</h2>
          <p className="ag-sub">Centro de mando operativo · reportes INE 72h{!puede && " · Solo lectura"}</p>
        </div>
        <div className="ag-nav">
          <div className="ag-vistas" role="tablist">
            {[["semana", "Semana"], ["mes", "Mes"]].map(([k, n]) => (
              <button key={k} role="tab" aria-selected={vista === k} className={vista === k ? "on" : ""} onClick={() => setVista(k)}>{n}</button>
            ))}
          </div>
          <button onClick={() => mover(-1)} aria-label="Anterior">←</button>
          <span className="ag-nav-rango">{etiquetaRango}</span>
          <button onClick={() => mover(1)} aria-label="Siguiente">→</button>
          <button className="ag-hoy" onClick={() => setAncla(new Date())}>Hoy</button>
        </div>
        <div className="ag-contadores">
          <span className="ag-cont"><b>{nf(conteos.total)}</b> eventos</span>
          <span className="ag-cont verde"><b>{nf(conteos.ine_enviado)}</b> reportados</span>
          <span className="ag-cont amarillo"><b>{nf(conteos.ine_pendiente)}</b> pendientes</span>
          <span className="ag-cont rojo"><b>{nf(conteos.ine_vencido)}</b> vencidos INE</span>
        </div>
        {puede && (
          <div className="ag-acciones">
            <button className="ag-btn sec" onClick={() => setVerListas(true)}>Listas</button>
            <button className="ag-btn" onClick={() => setForm({ nuevo: fechaLocal(new Date()) })}>+ Evento</button>
          </div>
        )}
      </div>

      <div className="ag-cuerpo">
        {vista === "semana" ? (
          <div className="ag-calendario">
            {dias.map((d, i) => (
              <div className={"ag-col" + (mismoDia(d, hoy) ? " hoy" : "")} key={i}>
                <div className="ag-col-head">
                  <span className="ag-col-dia">{DIAS[i]}</span>
                  <span className="ag-col-fecha">{d.getDate()}</span>
                  {puede && <button className="ag-col-mas" onClick={() => setForm({ nuevo: fechaLocal(d) })} aria-label={`Nuevo evento el ${d.getDate()}`}>+</button>}
                </div>
                <div className="ag-col-eventos">
                  {delDia(d).length === 0 && <div className="ag-sin-eventos">—</div>}
                  {delDia(d).map(chip)}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="ag-mes">
            {DIAS.map((n) => <div key={n} className="ag-mes-dia">{n}</div>)}
            {dias.map((d, i) => {
              const evs = delDia(d);
              return (
                <div key={i} className={"ag-mes-celda" + (d.getMonth() !== ancla.getMonth() ? " fuera" : "") + (mismoDia(d, hoy) ? " hoy" : "")}>
                  <div className="ag-mes-num">
                    <button className="ag-mes-ir" onClick={() => { setAncla(d); setVista("semana"); }} title="Ver la semana">{d.getDate()}</button>
                    {puede && <button className="ag-col-mas" onClick={() => setForm({ nuevo: fechaLocal(d) })} aria-label={`Nuevo evento el ${d.getDate()}`}>+</button>}
                  </div>
                  {evs.slice(0, 3).map(chip)}
                  {evs.length > 3 && <button className="ag-mes-mas" onClick={() => { setAncla(d); setVista("semana"); }}>+{evs.length - 3} más</button>}
                </div>
              );
            })}
          </div>
        )}

        <div className="ag-ficha">
          {!sel ? (
            <div className="ag-ficha-vacia">Selecciona un evento para ver su ficha{puede && " o crea uno con «+ Evento»"}</div>
          ) : (
            <FichaEvento e={sel} puede={puede} tipos={tipos} areas={areas} listaAreas={cat.catalogos.area_equipo || []}
              recargar={cargar} avisar={avisar} onEditar={() => setForm(sel)} onGasto={() => setGastoDe(sel)}
              onBorrado={() => { setSelId(null); cargar(); avisar("Evento borrado"); }} />
          )}
        </div>
      </div>

      <div className="ag-alertas">
        <div className="ag-alertas-titulo">⚠ Alertas y vencimientos</div>
        {alertas.length === 0 ? (
          <div className="ag-alertas-ok">Sin alertas — todos los reportes al día ✓</div>
        ) : (
          <div className="ag-alertas-lista">
            {alertas.map((a, i) => (
              <button className={"ag-alerta " + a.nivel} key={i} onClick={() => setSelId(a.id)}>
                <span className="ag-alerta-punto" />
                <span className="ag-alerta-evento">{a.titulo}</span>
                <span className="ag-alerta-motivo">{a.motivo}</span>
                <span className="ag-alerta-fecha">{new Date(a.inicio).toLocaleDateString("es-MX", { weekday: "short", day: "2-digit", month: "short" })}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {form && (
        <FormEvento evento={form.nuevo ? null : form} fechaNueva={form.nuevo} tipos={cat.catalogos.tipo_evento || []}
          onCerrar={() => setForm(null)}
          onGuardado={async (id, nuevo) => { setForm(null); setSelId(id); await cargar(); avisar(nuevo ? "Evento creado" : "Evento actualizado"); }} />
      )}
      {verListas && (
        <CatalogosCampana lista={["tipo_evento", "area_equipo"]} catalogos={cat.catalogos} nombres={cat.nombres}
          onCambio={cat.recargar} onCerrar={() => setVerListas(false)} />
      )}
      {gastoDe && (
        <FormMovimiento titulo="Registrar gasto en Fiscalización" rubrosGasto={cat.catalogos.rubro_gasto || []} rubrosIngreso={cat.catalogos.rubro_ingreso || []}
          inicial={{ tipo: "gasto", evento_id: gastoDe.id, concepto: gastoDe.titulo, monto: gastoDe.gasto_estimado ?? "",
                     rubro: (cat.catalogos.rubro_gasto || []).some((r) => r.clave === "eventos" && r.activo) ? "eventos" : "",
                     fecha_mov: fechaLocal(new Date(gastoDe.inicio)) }}
          onCerrar={() => setGastoDe(null)}
          onGuardado={async () => { setGastoDe(null); await cargar(); avisar("Gasto registrado en Fiscalización"); }} />
      )}
    </div>
  );
}

function FichaEvento({ e, puede, tipos, areas, listaAreas, recargar, avisar, onEditar, onGasto, onBorrado }) {
  const [error, setError] = useState(null);
  const [nuevaArea, setNuevaArea] = useState("");
  const [nuevoResp, setNuevoResp] = useState("");
  const [nuevaTarea, setNuevaTarea] = useState("");
  const [ocupado, setOcupado] = useState(false);
  useEffect(() => { setError(null); setNuevaArea(""); setNuevoResp(""); setNuevaTarea(""); }, [e.id]);

  async function hacer(fn, texto) {
    setOcupado(true); setError(null);
    try { await fn(); await recargar(); if (texto) avisar(texto); } catch (err) { setError(err.message); } finally { setOcupado(false); }
  }
  const horas = e.horas_para_deadline_ine;
  const cuenta = e.estatus_ine === "enviado" || horas == null ? null
    : horas < 0 ? "Plazo vencido"
    : (Math.floor(horas / 24) > 0 ? `${Math.floor(horas / 24)}d ${Math.round(horas % 24)}h` : `${Math.round(horas)}h`) + " para el plazo INE";
  const tipo = tipos[e.tipo];
  const areasLibres = listaAreas.filter((a) => a.activo && !e.equipos.some((q) => q.area === a.clave));

  return (
    <div className="ag-ficha-cont">
      <div className="ag-ficha-cab">
        <div className="ag-ficha-tipo" style={{ background: tipo?.color || "#888" }}>{tipo?.nombre || e.tipo}</div>
        {e.es_prueba && <span className="ag-prueba">Prueba</span>}
        {puede && <button className="cc-link" onClick={onEditar}>Editar</button>}
      </div>
      <h3 className="ag-ficha-titulo">{e.titulo}</h3>
      <div className="ag-ficha-cuando">
        {new Date(e.inicio).toLocaleDateString("es-MX", { weekday: "long", day: "2-digit", month: "long" })}
        {" · "}{new Date(e.inicio).toLocaleTimeString("es-MX", { hour: "2-digit", minute: "2-digit" })}
        {e.fin && ` – ${new Date(e.fin).toLocaleTimeString("es-MX", { hour: "2-digit", minute: "2-digit" })}`}
      </div>
      {(e.lugar || e.seccion) && <div className="ag-ficha-lugar">📍 {e.lugar}{e.lugar && e.seccion && " · "}{e.seccion && `Sección ${e.seccion}`}</div>}
      {e.descripcion && <p className="ag-ficha-desc">{e.descripcion}</p>}

      <div className="ag-ficha-prep">
        {puede ? (
          <select className={"ag-prep-sel " + e.estatus_prep} value={e.estatus_prep} disabled={ocupado} aria-label="Estatus de preparación"
            onChange={(ev) => hacer(() => pedirApi("/agenda/evento/estatus", "POST", { id: e.id, estatus_prep: ev.target.value }), "Estatus actualizado")}>
            {Object.entries(ESTATUS).map(([k, n]) => <option key={k} value={k}>{n}</option>)}
          </select>
        ) : <span className={"ag-prep " + e.estatus_prep}>{ESTATUS[e.estatus_prep]}</span>}
      </div>

      <div className="ag-ficha-ine" style={{ borderColor: colorINE(e.estatus_ine) }}>
        <div className="ag-ine-head">
          <span className="ag-ine-luz" style={{ background: colorINE(e.estatus_ine) }} />
          <span className="ag-ine-txt">{etiINE(e.estatus_ine)}</span>
        </div>
        {cuenta && <div className="ag-ine-reloj" style={{ color: colorINE(e.estatus_ine) }}>⏱ {cuenta}</div>}
        {e.fecha_reporte_ine && e.estatus_ine === "enviado" && (
          <div className="cc-tenue">Reportado el {new Date(e.fecha_reporte_ine).toLocaleString("es-MX", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })}</div>
        )}
        {e.evidencia_ine && <a href={e.evidencia_ine} target="_blank" rel="noopener noreferrer" className="ag-ine-ev">Evidencia anterior ↗</a>}
        {e.requiere_reporte_ine && (
          <>
            <ArchivosRegistro entidad="agenda_evento" entidadId={e.id} archivos={e.archivos} puedeEditar={puede}
              roles={[{ rol: "acuse_ine", etiqueta: "Acuse" }]} vacio="Sin acuse del INE." onCambio={recargar} />
            {puede && (e.estatus_ine === "enviado"
              ? <button className="cc-link rojo" disabled={ocupado} onClick={() => hacer(() => pedirApi("/agenda/evento/reporte-ine", "POST", { id: e.id, enviado: false }), "Reporte desmarcado")}>Deshacer el reporte</button>
              : <button className="cc-btn" disabled={ocupado} onClick={() => hacer(() => pedirApi("/agenda/evento/reporte-ine", "POST", { id: e.id, enviado: true }), "Marcado como reportado al INE")}>Marcar como reportado al INE</button>)}
          </>
        )}
      </div>

      <div className="ag-ficha-sub">Equipos requeridos</div>
      {e.equipos.length === 0 && <div className="cc-tenue">Sin equipos asignados.</div>}
      {e.equipos.map((q) => (
        <div className="ag-equipo" key={q.id}>
          {puede
            ? <input type="checkbox" checked={q.confirmado} disabled={ocupado} aria-label={`Confirmar ${areas[q.area]?.nombre || q.area}`}
                onChange={() => hacer(() => pedirApi("/agenda/evento/equipo", "POST", { id: q.id, confirmado: !q.confirmado, responsable: q.responsable, nota: q.nota }))} />
            : <span className={"ag-equipo-check " + (q.confirmado ? "si" : "no")}>{q.confirmado ? "✓" : "○"}</span>}
          <span className="ag-equipo-area">{areas[q.area]?.nombre || q.area}</span>
          {q.responsable && <span className="ag-equipo-resp">{q.responsable}</span>}
          {puede && <button className="cc-x chico" disabled={ocupado} aria-label={`Quitar ${areas[q.area]?.nombre || q.area}`}
            onClick={() => hacer(() => pedirApi(`/agenda/evento/equipo/${q.id}`, "DELETE"))}>×</button>}
        </div>
      ))}
      {puede && areasLibres.length > 0 && (
        <form className="ag-agregar" onSubmit={(ev) => { ev.preventDefault(); if (nuevaArea) hacer(async () => { await pedirApi("/agenda/evento/equipo", "POST", { evento_id: e.id, area: nuevaArea, responsable: nuevoResp }); setNuevaArea(""); setNuevoResp(""); }); }}>
          <select className="cc-input" value={nuevaArea} onChange={(ev) => setNuevaArea(ev.target.value)} aria-label="Área">
            <option value="">Área…</option>
            {areasLibres.map((a) => <option key={a.clave} value={a.clave}>{a.nombre}</option>)}
          </select>
          <input className="cc-input" value={nuevoResp} maxLength={120} onChange={(ev) => setNuevoResp(ev.target.value)} placeholder="Responsable" />
          <button className="cc-btn sec" disabled={ocupado || !nuevaArea}>Agregar</button>
        </form>
      )}

      <div className="ag-ficha-sub">Checklist{e.tareas_total > 0 && `: ${e.tareas_hechas}/${e.tareas_total} tareas`}</div>
      {e.tareas_total > 0 && <div className="ag-tareas-barra"><div style={{ width: (100 * e.tareas_hechas / e.tareas_total) + "%" }} /></div>}
      <div className="ag-tareas">
        {e.tareas.map((t) => (
          <div className={"ag-tarea" + (t.hecha ? " hecha" : "")} key={t.id}>
            <input type="checkbox" checked={t.hecha} disabled={!puede || ocupado} aria-label={t.tarea}
              onChange={() => hacer(() => pedirApi("/agenda/evento/tarea", "POST", { id: t.id, hecha: !t.hecha }))} />
            <span>{t.tarea}</span>
            {puede && <button className="cc-x chico" disabled={ocupado} aria-label={`Quitar ${t.tarea}`}
              onClick={() => hacer(() => pedirApi(`/agenda/evento/tarea/${t.id}`, "DELETE"))}>×</button>}
          </div>
        ))}
      </div>
      {puede && (
        <form className="ag-agregar" onSubmit={(ev) => { ev.preventDefault(); if (nuevaTarea.trim()) hacer(async () => { await pedirApi("/agenda/evento/tarea", "POST", { evento_id: e.id, tarea: nuevaTarea }); setNuevaTarea(""); }); }}>
          <input className="cc-input" value={nuevaTarea} maxLength={200} onChange={(ev) => setNuevaTarea(ev.target.value)} placeholder="Nueva tarea" />
          <button className="cc-btn sec" disabled={ocupado || !nuevaTarea.trim()}>Agregar</button>
        </form>
      )}

      <div className="ag-ficha-sub">Documentos</div>
      <ArchivosRegistro entidad="agenda_evento" entidadId={e.id} archivos={e.archivos} puedeEditar={puede}
        roles={[{ rol: "documento", etiqueta: "Documento" }]} vacio="Sin documentos." onCambio={recargar} />

      {e.gasto_estimado != null && (
        <div className="ag-ficha-gasto">
          💰 Gasto estimado: {money(e.gasto_estimado)}
          {e.gasto_registrado
            ? <div className="ag-gasto-ok">✓ Registrado en Fiscalización</div>
            : puede && <div><button className="cc-btn sec" onClick={onGasto}>Registrar gasto en Fiscalización</button></div>}
        </div>
      )}

      {puede && (
        <div className="ag-ficha-borrar">
          <button className="cc-link rojo" disabled={ocupado} onClick={() => {
            if (!window.confirm(`¿Borrar el evento «${e.titulo}»? Se borran también sus equipos, tareas y archivos.`)) return;
            hacer(async () => { await pedirApi(`/agenda/evento/${e.id}`, "DELETE"); onBorrado(); });
          }}>Borrar evento</button>
        </div>
      )}
      {error && <div className="cc-error">{error}</div>}
    </div>
  );
}

function FormEvento({ evento, fechaNueva, tipos, onCerrar, onGuardado }) {
  const ini = evento ? new Date(evento.inicio) : null;
  const fin = evento?.fin ? new Date(evento.fin) : null;
  const [f, setF] = useState(() => ({
    titulo: evento?.titulo || "",
    tipo: evento?.tipo || tipos.find((t) => t.activo)?.clave || "",
    fecha: ini ? fechaLocal(ini) : fechaNueva,
    hora: ini ? horaLocal(ini) : "10:00",
    hora_fin: fin ? horaLocal(fin) : "",
    lugar: evento?.lugar || "",
    seccion: evento?.seccion || "",
    descripcion: evento?.descripcion || "",
    requiere_reporte_ine: evento ? evento.requiere_reporte_ine : true,
    gasto_estimado: evento?.gasto_estimado ?? "",
    estatus_prep: evento?.estatus_prep || "en_preparacion",
  }));
  const [error, setError] = useState(null);
  const [guardando, setGuardando] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value });
  const opciones = tipos.filter((t) => t.activo || t.clave === evento?.tipo);
  const inicio = f.fecha && f.hora ? new Date(`${f.fecha}T${f.hora}`) : null;
  const aviso72 = f.requiere_reporte_ine && inicio && inicio - new Date() < 72 * 3600000 && inicio > new Date();

  async function guardar(e) {
    e.preventDefault();
    setGuardando(true); setError(null);
    try {
      if (!inicio || Number.isNaN(inicio.getTime())) throw new Error("Indica la fecha y la hora");
      const finD = f.hora_fin ? new Date(`${f.fecha}T${f.hora_fin}`) : null;
      if (finD && finD < inicio) throw new Error("La hora de término no puede ser antes del inicio");
      const d = await pedirApi("/agenda/evento", "POST", {
        id: evento?.id, titulo: f.titulo, tipo: f.tipo, inicio: inicio.toISOString(), fin: finD ? finD.toISOString() : null,
        lugar: f.lugar, seccion: f.seccion, descripcion: f.descripcion, requiere_reporte_ine: f.requiere_reporte_ine,
        gasto_estimado: f.gasto_estimado === "" ? null : f.gasto_estimado, estatus_prep: f.estatus_prep,
      });
      await onGuardado(d.id, !evento);
    } catch (err) { setError(err.message); } finally { setGuardando(false); }
  }

  return (
    <Modal titulo={evento ? "Editar evento" : "Nuevo evento"} onCerrar={onCerrar} ancho={560}>
      <form className="cc-form" onSubmit={guardar}>
        <Campo etiqueta="Título"><input className="cc-input" value={f.titulo} maxLength={200} onChange={set("titulo")} required autoFocus /></Campo>
        <div className="cc-fila">
          <Campo etiqueta="Tipo" ancho={2}>
            <select className="cc-input" value={f.tipo} onChange={set("tipo")} required>
              {opciones.map((t) => <option key={t.clave} value={t.clave}>{t.nombre}</option>)}
            </select>
          </Campo>
          <Campo etiqueta="Fecha" ancho={2}><input className="cc-input" type="date" value={f.fecha} onChange={set("fecha")} required /></Campo>
          <Campo etiqueta="Inicio" ancho={1}><input className="cc-input" type="time" value={f.hora} onChange={set("hora")} required /></Campo>
          <Campo etiqueta="Término" ancho={1}><input className="cc-input" type="time" value={f.hora_fin} onChange={set("hora_fin")} /></Campo>
        </div>
        <div className="cc-fila">
          <Campo etiqueta="Lugar" ancho={3}><input className="cc-input" value={f.lugar} maxLength={200} onChange={set("lugar")} /></Campo>
          <Campo etiqueta="Sección" ancho={1}><input className="cc-input" inputMode="numeric" value={f.seccion} onChange={(e) => setF({ ...f, seccion: e.target.value.replace(/\D/g, "") })} /></Campo>
        </div>
        <Campo etiqueta="Descripción"><textarea className="cc-input" rows={3} value={f.descripcion} maxLength={2000} onChange={set("descripcion")} /></Campo>
        <div className="cc-fila">
          <Campo etiqueta="Gasto estimado (MXN)" ancho={1}><input className="cc-input" type="number" min="0" step="0.01" value={f.gasto_estimado} onChange={set("gasto_estimado")} /></Campo>
          {evento && (
            <Campo etiqueta="Preparación" ancho={1}>
              <select className="cc-input" value={f.estatus_prep} onChange={set("estatus_prep")}>
                {Object.entries(ESTATUS).map(([k, n]) => <option key={k} value={k}>{n}</option>)}
              </select>
            </Campo>
          )}
        </div>
        <label className="cc-check"><input type="checkbox" checked={f.requiere_reporte_ine} onChange={set("requiere_reporte_ine")} /> Requiere reporte al INE (72 horas antes)</label>
        {aviso72 && <div className="ag-aviso">Faltan menos de 72 horas: el reporte al INE ya estaría fuera de plazo.</div>}
        {error && <div className="cc-error">{error}</div>}
        <div className="cc-pie">
          <button type="button" className="cc-btn sec" onClick={onCerrar}>Cancelar</button>
          <button className="cc-btn" disabled={guardando}>{guardando ? "Guardando…" : evento ? "Guardar cambios" : "Crear evento"}</button>
        </div>
      </form>
    </Modal>
  );
}
