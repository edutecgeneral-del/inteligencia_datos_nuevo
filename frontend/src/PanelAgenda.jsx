import { useState, useEffect } from "react";
import "./PanelAgenda.css";

import { opcionesCampana } from "./campanaActiva.js";
/*
 * PanelAgenda — Módulo 7: Agenda del Candidato.
 * Centro de mando operativo. Estructura del documento:
 *  - Barra superior: navegación de semana + contador de eventos
 *  - Área central: calendario de la semana con eventos por tipo (color)
 *  - Panel lateral derecho: ficha del evento seleccionado + estatus INE
 *  - Barra inferior: alertas de vencimiento de reportes
 * Clave legal: reporte al INE con 72h de anticipación (semáforo verde/amarillo/rojo).
 */

const API = (import.meta.env.VITE_API_URL || "http://localhost:3001") + "/api/agenda";

const TIPO_COLOR = { mitin: "#d1434a", entrevista: "#2f6fb0", recorrido: "#2e9e5b", privado: "#8a8a8a", reunion_interna: "#e0872e" };
const TIPO_NOMBRE = { mitin: "Mitin", entrevista: "Entrevista", recorrido: "Recorrido", privado: "Privado", reunion_interna: "Reunión interna" };
const DIAS = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];
const nf = (v) => (v == null ? 0 : Number(v).toLocaleString("es-MX"));
const money = (v) => "$" + Number(v || 0).toLocaleString("es-MX", { maximumFractionDigits: 0 });

const colorINE = (s) => s === "enviado" ? "#2e9e5b" : s === "vencido" ? "#d1434a" : s === "pendiente" ? "#e0a52e" : "#9aa0a6";
const etiINE = (s) => s === "enviado" ? "Reportado al INE" : s === "vencido" ? "Vencido — Riesgo de multa" : s === "pendiente" ? "Pendiente de reportar" : "No requiere reporte";

export default function PanelAgenda({ municipioId = 1, ambitoId, usuario }) {
  const ambito = ambitoId ?? municipioId;
  const [semanaOffset, setSemanaOffset] = useState(0);
  const [data, setData] = useState(null);
  const [estado, setEstado] = useState("cargando");
  const [sel, setSel] = useState(null); // evento seleccionado
  const [errMsg, setErrMsg] = useState("");

  function rangoSemana(offset) {
    const hoy = new Date();
    const dia = (hoy.getDay() + 6) % 7; // lunes=0
    const lunes = new Date(hoy); lunes.setDate(hoy.getDate() - dia + offset * 7); lunes.setHours(0, 0, 0, 0);
    const domingo = new Date(lunes); domingo.setDate(lunes.getDate() + 7);
    return { desde: lunes, hasta: domingo };
  }

  useEffect(() => {
    let vivo = true;
    setEstado("cargando");
    const { desde, hasta } = rangoSemana(semanaOffset);
    const p = new URLSearchParams({ ambito, desde: desde.toISOString(), hasta: hasta.toISOString() });
    fetch(`${API}/monitor?${p}`, opcionesCampana())
      .then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); })
      .then((d) => { if (!vivo) return; setData(d); setEstado(d.estado === "ok" ? "listo" : "sin_datos"); })
      .catch((e) => { if (vivo) { setErrMsg(e.message); setEstado("error"); } });
    return () => { vivo = false; };
  }, [ambito, semanaOffset]);

  if (estado === "cargando") return <div className="ag-loader">Cargando agenda…</div>;
  if (estado === "error") return <div className="ag-error">No se pudo cargar: {errMsg}</div>;

  const eventos = data?.eventos || [];
  const conteos = data?.conteos || {};
  const alertas = data?.alertas || [];
  const { desde } = rangoSemana(semanaOffset);

  // agrupar eventos por día de la semana
  const porDia = Array.from({ length: 7 }, () => []);
  eventos.forEach((e) => {
    const d = new Date(e.inicio);
    const idx = (d.getDay() + 6) % 7;
    porDia[idx].push(e);
  });

  const fechaDia = (i) => { const d = new Date(desde); d.setDate(desde.getDate() + i); return d; };
  const hoyIdx = (() => { const h = new Date(); const l = new Date(desde); return Math.floor((h - l) / 86400000); })();

  return (
    <div className="ag">
      {/* Barra superior */}
      <div className="ag-barra">
        <div>
          <h2 className="ag-titulo">Agenda del candidato</h2>
          <p className="ag-sub">Centro de mando operativo · reportes INE 72h</p>
        </div>
        <div className="ag-nav">
          <button onClick={() => setSemanaOffset((s) => s - 1)}>← Semana anterior</button>
          <span className="ag-nav-rango">{desde.toLocaleDateString("es-MX", { day: "2-digit", month: "short" })} – {fechaDia(6).toLocaleDateString("es-MX", { day: "2-digit", month: "short" })}</span>
          <button onClick={() => setSemanaOffset((s) => s + 1)}>Semana siguiente →</button>
          {semanaOffset !== 0 && <button className="ag-hoy" onClick={() => setSemanaOffset(0)}>Hoy</button>}
        </div>
        <div className="ag-contadores">
          <span className="ag-cont"><b>{nf(conteos.total)}</b> eventos</span>
          <span className="ag-cont verde"><b>{nf(conteos.ine_enviado)}</b> reportados</span>
          <span className="ag-cont amarillo"><b>{nf(conteos.ine_pendiente)}</b> pendientes</span>
          <span className="ag-cont rojo"><b>{nf(conteos.ine_vencido)}</b> vencidos INE</span>
        </div>
      </div>

      <div className="ag-cuerpo">
        {/* Calendario semanal */}
        <div className="ag-calendario">
          {DIAS.map((dia, i) => (
            <div className={"ag-col" + (i === hoyIdx ? " hoy" : "")} key={i}>
              <div className="ag-col-head">
                <span className="ag-col-dia">{dia}</span>
                <span className="ag-col-fecha">{fechaDia(i).getDate()}</span>
              </div>
              <div className="ag-col-eventos">
                {porDia[i].length === 0 && <div className="ag-sin-eventos">—</div>}
                {porDia[i].map((e) => (
                  <button key={e.id} className={"ag-evento" + (sel?.id === e.id ? " sel" : "")}
                    style={{ borderLeftColor: TIPO_COLOR[e.tipo] || "#888" }}
                    onClick={() => setSel(e)}>
                    <span className="ag-evento-hora">{new Date(e.inicio).toLocaleTimeString("es-MX", { hour: "2-digit", minute: "2-digit" })}</span>
                    <span className="ag-evento-titulo">{e.titulo}</span>
                    {e.requiere_reporte_ine && <span className="ag-evento-ine" style={{ background: colorINE(e.estatus_ine) }} />}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>

        {/* Panel lateral: ficha del evento */}
        <div className="ag-ficha">
          {!sel ? (
            <div className="ag-ficha-vacia">Selecciona un evento para ver su ficha</div>
          ) : (
            <FichaEvento e={sel} />
          )}
        </div>
      </div>

      {/* Barra inferior: alertas */}
      <div className="ag-alertas">
        <div className="ag-alertas-titulo">⚠ Alertas y vencimientos</div>
        {alertas.length === 0 ? (
          <div className="ag-alertas-ok">Sin alertas — todos los reportes al día ✓</div>
        ) : (
          <div className="ag-alertas-lista">
            {alertas.map((a, i) => (
              <div className={"ag-alerta " + a.nivel} key={i}>
                <span className="ag-alerta-punto" />
                <span className="ag-alerta-evento">{a.titulo}</span>
                <span className="ag-alerta-motivo">{a.motivo}</span>
                <span className="ag-alerta-fecha">{new Date(a.inicio).toLocaleDateString("es-MX", { weekday: "short", day: "2-digit", month: "short" })}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function FichaEvento({ e }) {
  const equipos = e.equipos || [];
  const horasDeadline = e.horas_para_deadline_ine;
  const cuentaRegresiva = () => {
    if (e.estatus_ine === "enviado") return null;
    if (horasDeadline == null) return null;
    if (horasDeadline < 0) return "Plazo vencido";
    const d = Math.floor(horasDeadline / 24), h = Math.round(horasDeadline % 24);
    return d > 0 ? `${d}d ${h}h para el plazo INE` : `${h}h para el plazo INE`;
  };
  const cr = cuentaRegresiva();

  return (
    <div className="ag-ficha-cont">
      <div className="ag-ficha-tipo" style={{ background: TIPO_COLOR[e.tipo] || "#888" }}>{TIPO_NOMBRE[e.tipo] || e.tipo}</div>
      <h3 className="ag-ficha-titulo">{e.titulo}</h3>
      <div className="ag-ficha-cuando">
        {new Date(e.inicio).toLocaleDateString("es-MX", { weekday: "long", day: "2-digit", month: "long" })}
        {" · "}{new Date(e.inicio).toLocaleTimeString("es-MX", { hour: "2-digit", minute: "2-digit" })}
        {e.fin && ` – ${new Date(e.fin).toLocaleTimeString("es-MX", { hour: "2-digit", minute: "2-digit" })}`}
      </div>
      {e.lugar && <div className="ag-ficha-lugar">📍 {e.lugar}{e.seccion && ` · Sección ${e.seccion}`}</div>}

      {/* Estatus preparación */}
      <div className="ag-ficha-prep">
        <span className={"ag-prep " + e.estatus_prep}>
          {e.estatus_prep === "ejecutado" ? "✓ Ejecutado" : e.estatus_prep === "listo" ? "● Listo para ejecutar" : "○ En preparación"}
        </span>
      </div>

      {/* Estatus INE con cuenta regresiva */}
      <div className="ag-ficha-ine" style={{ borderColor: colorINE(e.estatus_ine) }}>
        <div className="ag-ine-head">
          <span className="ag-ine-luz" style={{ background: colorINE(e.estatus_ine) }} />
          <span className="ag-ine-txt">{etiINE(e.estatus_ine)}</span>
        </div>
        {cr && <div className="ag-ine-reloj" style={{ color: colorINE(e.estatus_ine) }}>⏱ {cr}</div>}
        {e.evidencia_ine && <a href={e.evidencia_ine} target="_blank" rel="noopener noreferrer" className="ag-ine-ev">Ver evidencia ↗</a>}
      </div>

      {/* Equipos requeridos */}
      {equipos.length > 0 && (
        <div className="ag-ficha-equipos">
          <div className="ag-ficha-sub">Equipos requeridos</div>
          {equipos.map((eq, i) => (
            <div className="ag-equipo" key={i}>
              <span className={"ag-equipo-check " + (eq.confirmado ? "si" : "no")}>{eq.confirmado ? "✓" : "○"}</span>
              <span className="ag-equipo-area">{eq.area}</span>
              {eq.responsable && <span className="ag-equipo-resp">{eq.responsable}</span>}
            </div>
          ))}
        </div>
      )}

      {/* Checklist resumen */}
      {e.tareas_total > 0 && (
        <div className="ag-ficha-tareas">
          <div className="ag-ficha-sub">Checklist: {e.tareas_hechas}/{e.tareas_total} tareas</div>
          <div className="ag-tareas-barra"><div style={{ width: (100 * e.tareas_hechas / e.tareas_total) + "%" }} /></div>
        </div>
      )}

      {/* Gasto sugerido (integración Fiscalización) */}
      {e.gasto_estimado && (
        <div className="ag-ficha-gasto">💰 Gasto estimado: {money(e.gasto_estimado)} <span className="ag-gasto-nota">(sugerir a Fiscalización)</span></div>
      )}
    </div>
  );
}
