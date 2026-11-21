import { useState, useEffect } from "react";
import "./PanelDiagnostico.css";
import PanelAnalisisElectoral from "./PanelAnalisisElectoral";
import PanelEncuestas from "./PanelEncuestas";
import PanelRedes from "./PanelRedes";
import PanelFocusGroups from "./PanelFocusGroups";

import { opcionesCampana } from "./campanaActiva.js";
/*
 * PanelDiagnostico — primer módulo del Tablero Electoral (sistema de campañas).
 * Consume /api/diagnostico?municipio=N (core.diagnostico_config).
 *
 * Los 5 componentes vienen de la base con su estado real:
 *  - analisis_electoral con_datos → incrusta el PanelAnalisisElectoral completo
 *    (el mockup con sus 5 sub-tabs: lealtad, volatilidad, voto duro, participación, brecha).
 *  - redes/medios con_datos      → métricas de percepción desde core.menciones.
 *  - pendiente_datos             → "contrato": qué dato falta para activarlo.
 *  - sin_datos_ambito            → el componente no tiene datos para este ámbito todavía.
 * Nada hardcodeado: la lista de componentes, sus métricas y su estado salen del JSON.
 */

const API = import.meta.env.VITE_API_URL || "http://localhost:3001";

export default function PanelDiagnostico({ municipioId = 1, ambitoId }) {
  // App.jsx pasa `municipioId` (usuario.municipio_id → core.ambito). Se acepta
  // también `ambitoId` por si se monta directo; gana el que venga.
  const ambito = ambitoId ?? municipioId;
  const [config, setConfig] = useState(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState(null);
  const [activo, setActivo] = useState(null); // clave del componente seleccionado

  useEffect(() => {
    let vivo = true;
    setCargando(true); setError(null);
    fetch(`${API}/api/diagnostico?municipio=${ambito}`, opcionesCampana())
      .then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); })
      .then((d) => { if (vivo) { setConfig(d); setActivo(d.componentes?.[0]?.clave || null); setCargando(false); } })
      .catch((e) => { if (vivo) { setError(e.message); setCargando(false); } });
    return () => { vivo = false; };
  }, [ambito]);

  if (cargando) return <div className="dg-loader">Cargando diagnóstico…</div>;
  if (error) return <div className="dg-error">No se pudo cargar: {error}</div>;
  if (!config) return null;

  const componentes = config.componentes || [];
  const disponibles = componentes.filter((c) => c.disponible).length;
  const compActivo = componentes.find((c) => c.clave === activo) || componentes[0];
  const ambitoNombre = config.ambito?.nombre || config.municipio?.nombre || "";

  return (
    <div className="dg-panel">
      {/* Encabezado */}
      <div className="dg-head">
        <div>
          <div className="dg-eyebrow">
            TABLERO ELECTORAL<span className="dg-sep"> / </span><span className="dg-eyebrow-2">DIAGNÓSTICO</span>
          </div>
          <h1 className="dg-titulo">Diagnóstico</h1>
          <p className="dg-sub">Radiografía electoral de {ambitoNombre}. {disponibles} de {componentes.length} componentes con datos.</p>
        </div>
      </div>

      {/* Sub-navegación de componentes */}
      <div className="dg-tabs">
        {componentes.map((c) => (
          <button
            key={c.clave}
            className={"dg-tab" + (c.clave === activo ? " activo" : "") + (c.disponible ? "" : " pendiente")}
            onClick={() => setActivo(c.clave)}
          >
            {c.nombre}
            {c.disponible
              ? <span className="dg-tab-dot" />
              : <span className="dg-tab-lock">·</span>}
          </button>
        ))}
      </div>

      {/* Contenido del componente activo */}
      {compActivo && <Componente comp={compActivo} ambitoId={ambito} />}
    </div>
  );
}

function Componente({ comp, ambitoId }) {
  if (comp.clave === "analisis_electoral" && comp.disponible) {
    return <div className="dg-comp dg-comp-electoral"><PanelAnalisisElectoral ambitoId={ambitoId} /></div>;
  }
  // Fase 5f: Encuestas se muestra aunque la campaña aún no tenga encuestas, para poder capturarlas.
  if (comp.clave === "encuestas") {
    return <div className="dg-comp dg-comp-encuestas"><PanelEncuestas ambitoId={ambitoId} /></div>;
  }
  if (comp.clave === "redes" && comp.disponible) {
    return <div className="dg-comp dg-comp-redes"><PanelRedes ambitoId={ambitoId} /></div>;
  }
  if (comp.clave === "focus_groups" && comp.disponible) {
    return <div className="dg-comp dg-comp-focus"><PanelFocusGroups ambitoId={ambitoId} /></div>;
  }

  return (
    <div className="dg-comp">
      <div className="dg-comp-head">
        <div>
          <h2 className="dg-comp-nombre">{comp.nombre}</h2>
          <p className="dg-comp-desc">{comp.descripcion}</p>
        </div>
        <span className={"dg-estado " + estadoClase(comp)}>{estadoTexto(comp)}</span>
      </div>

      {comp.disponible
        ? <ComponenteConDatos comp={comp} />
        : comp.estado === "sin_datos_ambito"
          ? <ComponenteSinDatosAmbito comp={comp} />
          : <ComponentePendiente comp={comp} />}
    </div>
  );
}

function estadoClase(comp) {
  if (comp.disponible) return "dg-estado-ok";
  if (comp.estado === "sin_datos_ambito") return "dg-estado-vacio";
  return "dg-estado-pend";
}
function estadoTexto(comp) {
  if (comp.disponible) return "Con datos";
  if (comp.estado === "sin_datos_ambito") return "Sin datos para este ámbito";
  if (comp.estado === "sin_actividad") return "Sin actividad reciente";
  return "Pendiente de datos";
}

/* Componente con datos reales (redes / medios): métricas de percepción + temas */
function ComponenteConDatos({ comp }) {
  const m = comp.metricas || {};
  const total = (m.positivas || 0) + (m.negativas || 0) + (m.neutrales || 0);
  const pct = (n) => (total ? Math.round((n / total) * 100) : 0);

  return (
    <div className="dg-datos">
      <div className="dg-kpis">
        <Kpi valor={m.menciones ?? 0} label="Menciones" sub="últimos 30 días" />
        <Kpi valor={m.fuentes ?? 0} label="Fuentes" sub="activas" />
        <Kpi valor={m.negativas ?? 0} label="Negativas" sub={`${pct(m.negativas)}% del total`} acento="var(--sem-critico, #b1252b)" />
        <Kpi valor={m.positivas ?? 0} label="Positivas" sub={`${pct(m.positivas)}% del total`} acento="var(--sem-estable, #2d7a3e)" />
      </div>

      {total > 0 && (
        <div className="dg-sentimiento">
          <div className="dg-sent-label">Distribución de sentimiento</div>
          <div className="dg-sent-bar">
            {m.negativas > 0 && <span style={{ width: `${pct(m.negativas)}%`, background: "var(--sem-critico, #b1252b)" }} title={`Negativas: ${m.negativas}`} />}
            {m.neutrales > 0 && <span style={{ width: `${pct(m.neutrales)}%`, background: "var(--gam-border-strong, #c8bfb4)" }} title={`Neutrales: ${m.neutrales}`} />}
            {m.positivas > 0 && <span style={{ width: `${pct(m.positivas)}%`, background: "var(--sem-estable, #2d7a3e)" }} title={`Positivas: ${m.positivas}`} />}
          </div>
          <div className="dg-sent-leyenda">
            <span><i style={{ background: "var(--sem-critico, #b1252b)" }} /> Negativas {m.negativas}</span>
            <span><i style={{ background: "var(--gam-border-strong, #c8bfb4)" }} /> Neutrales {m.neutrales}</span>
            <span><i style={{ background: "var(--sem-estable, #2d7a3e)" }} /> Positivas {m.positivas}</span>
          </div>
        </div>
      )}

      {Array.isArray(m.temas) && m.temas.length > 0 && (
        <div className="dg-temas">
          <div className="dg-sent-label">Temas más cubiertos</div>
          <div className="dg-temas-lista">
            {m.temas.map((t, i) => {
              const max = Math.max(...m.temas.map((x) => x.total), 1);
              return (
                <div className="dg-tema-fila" key={i}>
                  <span className="dg-tema-nom">{t.tema}</span>
                  <div className="dg-tema-barra"><div style={{ width: (100 * t.total / max) + "%" }} /></div>
                  <span className="dg-tema-n">{t.total}</span>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

function ComponenteSinDatosAmbito({ comp }) {
  return (
    <div className="dg-vacio">
      <div className="dg-vacio-icono" aria-hidden="true">○</div>
      <div className="dg-vacio-titulo">Sin datos para este ámbito</div>
      <p className="dg-vacio-texto">
        {comp.nombre} todavía no tiene monitoreo propio para este territorio.
        El monitoreo de percepción se está trabajando por ámbito.
      </p>
    </div>
  );
}

/* Componente pendiente: muestra el contrato de qué falta, sin inventar números */
function ComponentePendiente({ comp }) {
  const m = comp.metricas || {};
  return (
    <div className="dg-pendiente">
      <div className="dg-pend-icono" aria-hidden="true">◔</div>
      <div className="dg-pend-titulo">Este componente está listo para recibir datos</div>
      <p className="dg-pend-contrato">{comp.contrato}</p>

      {Object.keys(m).length > 0 && (
        <div className="dg-pend-metricas">
          {"secciones_disponibles" in m && (
            <div className="dg-pend-metrica">
              <b>{m.secciones_disponibles?.toLocaleString?.() ?? m.secciones_disponibles}</b>
              <span>secciones en la base geográfica</span>
            </div>
          )}
          {"secciones_gam" in m && (
            <div className="dg-pend-metrica">
              <b>{m.secciones_gam?.toLocaleString?.() ?? m.secciones_gam}</b>
              <span>secciones del municipio</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function Kpi({ valor, label, sub, acento }) {
  return (
    <div className="dg-kpi" style={acento ? { borderLeftColor: acento } : undefined}>
      <span className="dg-kpi-v">{typeof valor === "number" ? valor.toLocaleString() : valor}</span>
      <div className="dg-kpi-lbl">{label}</div>
      {sub && <div className="dg-kpi-sub">{sub}</div>}
    </div>
  );
}
