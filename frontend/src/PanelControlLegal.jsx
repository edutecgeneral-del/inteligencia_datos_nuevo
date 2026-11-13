import { useState, useEffect } from "react";
import "./PanelControlLegal.css";

import { opcionesCampana } from "./campanaActiva.js";
/*
 * PanelControlLegal — Módulo 6: Control Legal, Fiscalización y Defensa.
 * Centro de control del blindaje jurídico. Barra superior con semáforo de riesgo
 * jurídico + denuncias activas, y 4 pestañas: Calendario, Batalla Legal,
 * Fiscalización, Presupuesto (este último solo si está activo).
 */

const API = (import.meta.env.VITE_API_URL || "http://localhost:3001") + "/api/legal";
const nf = (v) => (v == null ? 0 : Number(v).toLocaleString("es-MX"));
const money = (v) => "$" + Number(v || 0).toLocaleString("es-MX", { maximumFractionDigits: 0 });
const colorAlerta = (a) => a === "rojo" || a === "vencido" ? "#d1434a" : a === "amarillo" ? "#e0a52e" : "#2e9e5b";
const etiAlerta = (a) => a === "vencido" ? "Vencido" : a === "rojo" ? "Urgente" : a === "amarillo" ? "Próximo" : "En tiempo";

export default function PanelControlLegal({ municipioId = 1, ambitoId, usuario }) {
  const ambito = ambitoId ?? municipioId;
  const [data, setData] = useState(null);
  const [estado, setEstado] = useState("cargando");
  const [tab, setTab] = useState("calendario");
  const [errMsg, setErrMsg] = useState("");

  useEffect(() => {
    let vivo = true;
    setEstado("cargando");
    fetch(`${API}/monitor?ambito=${ambito}`, opcionesCampana())
      .then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); })
      .then((d) => { if (!vivo) return; setData(d); setEstado(d.estado === "ok" ? "listo" : "sin_datos"); })
      .catch((e) => { if (vivo) { setErrMsg(e.message); setEstado("error"); } });
    return () => { vivo = false; };
  }, [ambito]);

  if (estado === "cargando") return <div className="cl-loader">Cargando control legal…</div>;
  if (estado === "error") return <div className="cl-error">No se pudo cargar: {errMsg}</div>;
  if (estado === "sin_datos") return (
    <div className="cl-vacio"><div className="cl-vacio-t">Control legal sin configurar</div>
    <p className="cl-vacio-x">Se activa al cargar el calendario electoral y los parámetros de fiscalización.</p></div>
  );

  const sem = data.semaforo_general || "verde";
  const bat = data.batalla || {};
  const presupuestoActivo = data.presupuesto_activo;

  const TABS = [
    { k: "calendario", n: "Calendario" },
    { k: "batalla", n: "Batalla Legal" },
    { k: "fiscalizacion", n: "Fiscalización" },
    ...(presupuestoActivo ? [{ k: "presupuesto", n: "Presupuesto" }] : []),
  ];

  return (
    <div className="cl">
      {/* Barra superior: semáforo de riesgo + denuncias activas */}
      <div className="cl-barra">
        <div className="cl-titulo-zona">
          <h2 className="cl-titulo">Control legal, fiscalización y defensa</h2>
          <p className="cl-sub">Blindaje jurídico de la campaña</p>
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
        </div>
      </div>

      {/* Pestañas */}
      <div className="cl-tabs">
        {TABS.map((t) => (
          <button key={t.k} className={"cl-tab" + (tab === t.k ? " activo" : "")} onClick={() => setTab(t.k)}>{t.n}</button>
        ))}
      </div>

      <div className="cl-cuerpo">
        {tab === "calendario" && <Calendario cal={data.calendario} />}
        {tab === "batalla" && <Batalla bat={bat} />}
        {tab === "fiscalizacion" && <Fiscalizacion fis={data.fiscalizacion} />}
        {tab === "presupuesto" && presupuestoActivo && <Presupuesto rubros={data.presupuesto} />}
      </div>
    </div>
  );
}

// ===== CALENDARIO =====
function Calendario({ cal }) {
  const proximos = cal?.proximos || [];
  const est = cal?.por_estatus || {};
  return (
    <div className="cl-cal">
      <div className="cl-cal-resumen">
        <div className="cl-chip cumplido"><b>{nf(est.cumplido)}</b> cumplidos</div>
        <div className="cl-chip proceso"><b>{nf(est.en_proceso)}</b> en proceso</div>
        <div className="cl-chip pendiente"><b>{nf(est.pendiente)}</b> pendientes</div>
        <div className="cl-chip vencido"><b>{nf(est.vencido)}</b> vencidos</div>
      </div>
      <h4 className="cl-h4">Línea de tiempo de hitos</h4>
      <div className="cl-timeline">
        {proximos.length === 0 && <div className="cl-vacio-x">Sin hitos en el calendario.</div>}
        {proximos.map((h) => (
          <div className="cl-hito" key={h.id}>
            <div className="cl-hito-marca" style={{ background: colorAlerta(h.alerta) }} />
            <div className="cl-hito-cuerpo">
              <div className="cl-hito-top">
                <span className="cl-hito-titulo">{h.titulo}</span>
                <span className="cl-hito-badge" style={{ background: colorAlerta(h.alerta) }}>
                  {h.dias_faltantes < 0 ? `Vencido hace ${Math.abs(h.dias_faltantes)}d` : h.dias_faltantes === 0 ? "Hoy" : `En ${h.dias_faltantes}d`}
                </span>
              </div>
              <div className="cl-hito-meta">
                <span className="cl-hito-fecha">{h.fecha}</span>
                {h.autoridad && <span className="cl-hito-aut">{h.autoridad}</span>}
                {h.responsable && <span className="cl-hito-resp">👤 {h.responsable}</span>}
                <span className={"cl-hito-estatus " + h.estatus}>{
                  h.estatus === "cumplido" ? "✓ Cumplido" : h.estatus === "en_proceso" ? "⏳ En proceso" : h.estatus === "vencido" ? "✗ Vencido" : "○ Pendiente"
                }</span>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

// ===== BATALLA LEGAL =====
function Batalla({ bat }) {
  const lista = bat?.lista || [];
  const presentadas = lista.filter((d) => d.direccion === "presentada");
  const recibidas = lista.filter((d) => d.direccion === "recibida");
  return (
    <div className="cl-bat">
      <div className="cl-bat-metricas">
        <div className="cl-metric"><div className="cl-metric-num">{nf(bat.activas_total)}</div><div className="cl-metric-lbl">Denuncias activas</div></div>
        <div className="cl-metric rojo"><div className="cl-metric-num">{nf(bat.plazo_vencido)}</div><div className="cl-metric-lbl">Con plazo vencido</div></div>
        <div className="cl-metric"><div className="cl-metric-num">{nf(bat.tasa_resolucion)}%</div><div className="cl-metric-lbl">Tasa de resolución</div></div>
      </div>

      <div className="cl-bat-cols">
        <div className="cl-bat-col">
          <h4 className="cl-h4">⚔ Ofensiva — Denuncias presentadas ({presentadas.length})</h4>
          {presentadas.length === 0 && <div className="cl-vacio-x">Sin denuncias presentadas.</div>}
          {presentadas.map((d) => <TarjetaDenuncia d={d} key={d.id} />)}
        </div>
        <div className="cl-bat-col">
          <h4 className="cl-h4">🛡 Defensiva — Denuncias recibidas ({recibidas.length})</h4>
          {recibidas.length === 0 && <div className="cl-vacio-x">Sin denuncias recibidas.</div>}
          {recibidas.map((d) => <TarjetaDenuncia d={d} key={d.id} />)}
        </div>
      </div>
    </div>
  );
}

function TarjetaDenuncia({ d }) {
  return (
    <div className={"cl-denuncia" + (d.direccion === "recibida" ? " recibida" : "")}>
      <div className="cl-den-top">
        {d.riesgo && <span className="cl-den-riesgo" style={{ background: colorAlerta(d.riesgo) }} />}
        <span className="cl-den-motivo">{d.motivo}</span>
        {d.plazo_alerta && <span className="cl-den-plazo" style={{ color: colorAlerta(d.plazo_alerta) }}>{etiAlerta(d.plazo_alerta)}</span>}
      </div>
      <div className="cl-den-meta">
        <span>{d.contraparte}</span>
        {d.autoridad && <span className="cl-den-aut">{d.autoridad}</span>}
        {d.folio && <span className="cl-den-folio">{d.folio}</span>}
      </div>
      <div className="cl-den-pie">
        {d.plazo && <span className="cl-den-fecha">Plazo: {d.plazo}</span>}
        {d.responsable && <span className="cl-den-resp">👤 {d.responsable}</span>}
        {d.expediente && <a href={d.expediente} target="_blank" rel="noopener noreferrer" className="cl-den-exp">Expediente ↗</a>}
      </div>
    </div>
  );
}

// ===== FISCALIZACIÓN =====
function Fiscalizacion({ fis }) {
  const f = fis || {};
  const pctTope = f.pct_tope_reportado || 0;
  const pctMargen = f.pct_margen_real;
  const ingProg = f.ingresos_totales > 0 ? Math.round(100 * f.ingresos_reportados / f.ingresos_totales) : 0;
  const gastProg = f.gastos_totales > 0 ? Math.round(100 * f.gastos_reportados / f.gastos_totales) : 0;
  const colorTope = pctTope >= 95 ? "#d1434a" : pctTope >= 80 ? "#e0a52e" : "#2e9e5b";
  const colorMargen = pctMargen == null ? "#9aa0a6" : pctMargen < 10 ? "#d1434a" : pctMargen < 20 ? "#e0a52e" : "#2e9e5b";

  return (
    <div className="cl-fis">
      {/* Termómetro del tope */}
      <div className="cl-fis-tope">
        <div className="cl-fis-tope-head">
          <h4 className="cl-h4">Estado del tope de gastos</h4>
          <span className="cl-fis-tope-pct" style={{ color: colorTope }}>{pctTope}% consumido</span>
        </div>
        <div className="cl-termometro">
          <div className="cl-termometro-fill" style={{ width: Math.min(100, pctTope) + "%", background: colorTope }} />
          <div className="cl-termometro-marca" style={{ left: "80%" }} title="80%" />
          <div className="cl-termometro-marca roja" style={{ left: "95%" }} title="95%" />
        </div>
        <div className="cl-fis-tope-datos">
          <span>Tope legal: <b>{money(f.tope_gastos)}</b></span>
          <span>Gasto reportado: <b>{money(f.gastos_reportados)}</b></span>
        </div>
      </div>

      {/* Margen real */}
      <div className="cl-fis-margen" style={{ borderColor: colorMargen }}>
        <div className="cl-fis-margen-num" style={{ color: colorMargen }}>{money(f.margen_real)}</div>
        <div className="cl-fis-margen-lbl">Margen real estimado {pctMargen != null && `(${pctMargen}%)`}</div>
      </div>

      {/* Comprobación de ingresos y gastos */}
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
    </div>
  );
}

// ===== PRESUPUESTO =====
function Presupuesto({ rubros }) {
  const lista = rubros || [];
  const semRubro = (pct) => pct > 100 ? "#d1434a" : pct >= 90 ? "#e0a52e" : "#2e9e5b";
  return (
    <div className="cl-presu">
      <div className="cl-presu-nota">Comparativo entre lo planeado y lo ejercido, por rubro.</div>
      <table className="cl-presu-tabla">
        <thead><tr><th>Rubro</th><th>Planeado</th><th>Ejercido</th><th>Ejecución</th></tr></thead>
        <tbody>
          {lista.length === 0 && <tr><td colSpan={4} className="cl-vacio-x">Sin presupuesto definido.</td></tr>}
          {lista.map((r, i) => (
            <tr key={i}>
              <td className="cl-presu-rubro">{r.rubro}</td>
              <td className="num">{money(r.planeado)}</td>
              <td className="num">{money(r.ejercido)}</td>
              <td className="cl-presu-exec">
                <div className="cl-presu-barra"><div style={{ width: Math.min(100, r.pct) + "%", background: semRubro(r.pct) }} /></div>
                <span style={{ color: semRubro(r.pct) }}>{r.pct}%</span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
