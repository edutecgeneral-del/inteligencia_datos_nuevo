import { useState, useEffect } from "react";
import "./PanelSeguridad.css";

/*
 * PanelSeguridad — Seguridad ciudadana, variante 9c (en tarjetas).
 *
 * Consume /api/seguridad?municipio=N (core.seguridad_config). Todo viene de la base:
 *  - Percepción REAL por subcategoría (core.eventos): menciones, nivel semáforo, 24h.
 *  - Incidencia oficial (SESNSP): marcada "pendiente" mientras la tabla esté vacía;
 *    NO se inventan casos — se muestra "—" con la nota de pendiente.
 *
 * Estética editorial del rediseño: Fraunces en títulos/tarjetas, guinda como acento,
 * KPIs con borde de semáforo, chip IA, capa Metodología plegable.
 */

const API = import.meta.env.VITE_API_URL || "http://localhost:3001";

const NIVEL = {
  rojo:     { fg: "var(--sem-critico, #b1252b)", txt: "Crítico" },
  amarillo: { fg: "var(--sem-riesgo, #c17817)",  txt: "En riesgo" },
  verde:    { fg: "var(--sem-estable, #2d7a3e)", txt: "Estable" },
  neutral:  { fg: "var(--gam-border-strong, #c8bfb4)", txt: "Sin dato" },
};

const TABS = ["Resumen", "Desglose", "Comparativo", "Histórico"];

export default function PanelSeguridad({ municipioId = 1 }) {
  const [config, setConfig] = useState(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState(null);
  const [tab, setTab] = useState("Resumen");
  const [metodologia, setMetodologia] = useState(false);

  useEffect(() => {
    let vivo = true;
    setCargando(true);
    setError(null);
    fetch(`${API}/api/seguridad?municipio=${municipioId}`, { credentials: "include" })
      .then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); })
      .then((d) => { if (vivo) { setConfig(d); setCargando(false); } })
      .catch((e) => { if (vivo) { setError(e.message); setCargando(false); } });
    return () => { vivo = false; };
  }, [municipioId]);

  if (cargando) return <div className="sg-loader">Cargando seguridad…</div>;
  if (error) return <div className="sg-error">No se pudieron cargar los datos: {error}</div>;
  if (!config) return null;

  const { municipio, percepcion = [], resumen_percepcion = {}, incidencia = {} } = config;
  const incidenciaPendiente = !incidencia.disponible;

  // KPIs: derivados de la percepción real. Incidencia aparece como pendiente.
  const kpis = [
    { v: resumen_percepcion.total_eventos ?? 0, lbl: "Menciones (30d)", sub: "medios + redes", ia: true, accent: "var(--gam-guinda, #9d1c2e)", subFg: "var(--gam-ink-3, #8a7f76)" },
    { v: resumen_percepcion.con_actividad ?? 0, lbl: "Subcat. con actividad", sub: `de ${percepcion.length}`, accent: "var(--sem-estable, #2d7a3e)", subFg: "var(--gam-ink-3, #8a7f76)" },
    { v: resumen_percepcion.total_en_alerta ?? 0, lbl: "En alerta", sub: "rojo o naranja", accent: "var(--sem-critico, #b1252b)", subFg: "var(--gam-ink-3, #8a7f76)" },
    { v: resumen_percepcion.criticos ?? 0, lbl: "Críticos", sub: "nivel rojo", accent: "var(--sem-critico, #b1252b)", subFg: "var(--gam-ink-3, #8a7f76)" },
    { v: "—", lbl: "Incidencia oficial", sub: "pendiente SESNSP", accent: "var(--gam-border-strong, #c8bfb4)", subFg: "var(--sem-riesgo, #c17817)" },
  ];

  const conActividad = percepcion.filter((p) => p.eventos > 0);
  const alertas = percepcion.filter((p) => p.en_alerta > 0);

  return (
    <div className="sg-panel">
      {/* ===== Encabezado ===== */}
      <div className="sg-head">
        <div className="sg-head-info">
          <div className="sg-eyebrow">
            MONITOREO ESTRATÉGICO<span className="sg-eyebrow-sep"> / </span><span className="sg-eyebrow-2">SEGURIDAD</span>
          </div>
          <h1 className="sg-titulo">Seguridad ciudadana</h1>
          <p className="sg-sub">Reportes ciudadanos y percepción por subcategoría. {municipio?.nombre}.</p>
        </div>
        <div className="sg-head-acciones">
          <button className="sg-accion" onClick={() => setMetodologia((v) => !v)}>Metodología</button>
          <button className="sg-accion">Exportar datos</button>
          <button className="sg-accion sg-accion-primaria">Generar informe</button>
        </div>
      </div>

      {metodologia && (
        <div className="sg-metodologia">
          <b>Metodología ·</b> cada variable se clasifica en rojo, ámbar o verde según su nivel de atención;
          el panel presenta información, no sugiere decisiones. La incidencia oficial (SESNSP) se integrará
          cuando se carguen los datos; hoy se muestra la percepción ciudadana real.
        </div>
      )}

      {/* ===== KPIs ===== */}
      <div className="sg-kpis">
        {kpis.map((k, i) => (
          <div key={i} className="sg-kpi" style={{ borderLeftColor: k.accent }}>
            <span className="sg-kpi-v">{k.v}</span>
            <div className="sg-kpi-lbl">
              {k.lbl}
              {k.ia && <span className="sg-ia">IA</span>}
            </div>
            <div className="sg-kpi-sub" style={{ color: k.subFg }}>{k.sub}</div>
          </div>
        ))}
      </div>

      {/* ===== Pestañas ===== */}
      <div className="sg-tabs">
        {TABS.map((t) => (
          <button
            key={t}
            className={"sg-tab" + (tab === t ? " activo" : "")}
            onClick={() => setTab(t)}
          >
            {t}
          </button>
        ))}
        <span className="sg-envivo"><span className="sg-envivo-dot" />EN VIVO</span>
      </div>

      {/* ===== Contenido según pestaña ===== */}
      {tab === "Resumen" && (
        <>
          <SeccionSubcategorias titulo="Desglose por subcategoría" filas={conActividad.length ? conActividad : percepcion.slice(0, 6)} incidenciaPendiente={incidenciaPendiente} />
          <SeccionAlertas alertas={alertas} />
        </>
      )}

      {tab === "Desglose" && (
        <SeccionSubcategorias titulo="Todas las subcategorías" filas={percepcion} incidenciaPendiente={incidenciaPendiente} />
      )}

      {(tab === "Comparativo" || tab === "Histórico") && (
        <div className="sg-pendiente">
          <div className="sg-pendiente-titulo">{tab} · pendiente de datos</div>
          <p>
            Esta vista requiere la serie de incidencia oficial (SESNSP), que aún no se ha cargado
            en <code>core.incidencia_oficial</code>. La estructura ya está lista; en cuanto haya
            datos, {tab.toLowerCase()} se activa automáticamente.
          </p>
        </div>
      )}
    </div>
  );
}

function SeccionSubcategorias({ titulo, filas, incidenciaPendiente }) {
  return (
    <div className="sg-seccion">
      <div className="sg-seccion-label">{titulo.toUpperCase()}</div>
      <div className="sg-grid">
        {filas.map((f) => {
          const niv = NIVEL[f.nivel] || NIVEL.neutral;
          return (
            <div key={f.subcategoria_id} className="sg-card">
              <div className="sg-card-top">
                <span className="sg-card-nombre">{f.nombre}</span>
                <span className="sg-card-nivel" style={{ color: niv.fg }}>
                  <span className="sg-card-dot" style={{ background: niv.fg }} />{niv.txt}
                </span>
              </div>
              <div className="sg-card-cifra">
                {/* Casos = incidencia oficial: pendiente. Se muestra menciones como cifra real. */}
                <span className="sg-card-num">{f.menciones}</span>
                <span className="sg-card-unidad">menciones</span>
                {f.h24 > 0 && <span className="sg-card-h24">+{f.h24} · 24h</span>}
              </div>
              <div className="sg-card-pie">
                <span className="sg-card-incidencia">
                  {incidenciaPendiente ? "incidencia: — pendiente SESNSP" : `incidencia: ${f.incidencia ?? "—"}`}
                </span>
                {f.en_alerta > 0 && <span className="sg-card-alerta">{f.en_alerta} en alerta</span>}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function SeccionAlertas({ alertas }) {
  return (
    <div className="sg-seccion">
      <div className="sg-seccion-head">
        <div className="sg-seccion-label">ALERTAS PRIORITARIAS</div>
      </div>
      {alertas.length === 0 ? (
        <div className="sg-sin-alertas">Sin subcategorías en alerta (rojo o naranja) en los últimos 30 días.</div>
      ) : (
        <div className="sg-grid">
          {alertas.map((a) => (
            <div key={a.subcategoria_id} className="sg-alerta-card">
              <div className="sg-alerta-nombre">{a.nombre}</div>
              <div className="sg-alerta-meta">{a.en_alerta} evento(s) en alerta · {a.menciones} menciones</div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
