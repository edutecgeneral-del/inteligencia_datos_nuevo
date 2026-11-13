import { useState, useEffect } from "react";
import "./PanelRedes.css";
import { opcionesCampana } from "./campanaActiva.js";
import {
  SemaforoTono, BarrasDiariasTono, BarrasTemas, ListaCuentas,
} from "./graficosRedes";

/*
 * PanelRedes — componente 2.4 del Diagnóstico (sistema de campañas).
 * "Radiografía Digital". Consume /api/redes?ambito=N (core.redes_config).
 *
 * Lo PRINCIPAL son las menciones DEL CANDIDATO; aparte, el desglose por TEMA.
 * Jerarquía para tomador de decisiones:
 *   1. Pulso: volumen de menciones del candidato (+delta) y SEMÁFORO DE TONO.
 *   2. Volumen diario por tono (barras apiladas).
 *   3. Temas del debate por score mediático (engagement).
 *   4. Cuentas impulsoras.
 * Nada hardcodeado: candidato, temas, colores y series vienen del JSON.
 */

const API = (import.meta.env.VITE_API_URL || "http://localhost:3001") + "/api/redes";

const MESES = ["ene","feb","mar","abr","may","jun","jul","ago","sep","oct","nov","dic"];
function fechaLarga(iso) {
  if (!iso) return "";
  const [a, m, d] = iso.split("-").map(Number);
  return `${d} ${MESES[m - 1]} ${a}`;
}

export default function PanelRedes({ ambitoId = null }) {
  const [estado, setEstado] = useState("cargando"); // cargando | listo | error | sin_datos
  const [data, setData] = useState(null);
  const [errMsg, setErrMsg] = useState("");

  useEffect(() => {
    let vivo = true;
    setEstado("cargando");
    const q = ambitoId != null ? `?ambito=${encodeURIComponent(ambitoId)}` : "";
    fetch(`${API}${q}`, opcionesCampana())
      .then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); })
      .then((d) => {
        if (!vivo) return;
        if (d.estado === "sin_datos") { setData(d); setEstado("sin_datos"); }
        else { setData(d); setEstado("listo"); }
      })
      .catch((e) => { if (vivo) { setErrMsg(e.message); setEstado("error"); } });
    return () => { vivo = false; };
  }, [ambitoId]);

  if (estado === "cargando") return <div className="rd-loader">Cargando radiografía digital…</div>;
  if (estado === "error") return <div className="rd-error">No se pudo cargar el diagnóstico de redes: {errMsg}</div>;
  if (estado === "sin_datos") {
    return (
      <div className="rd-vacio">
        <div className="rd-vacio-icono" aria-hidden="true">◍</div>
        <div className="rd-vacio-titulo">Sin monitoreo de redes para este ámbito todavía</div>
        <p className="rd-vacio-texto">
          {data?.contrato || "Este componente está listo para recibir el social listening del candidato."}
        </p>
      </div>
    );
  }

  return <Contenido data={data} />;
}

function Contenido({ data }) {
  const cand = data.candidato || {};
  const res = data.resumen || {};
  const total = Number(res.total || 0);
  const pos = Number(res.positivas || 0);
  const neu = Number(res.neutrales || 0);
  const neg = Number(res.negativas || 0);
  const plataformas = res.plataformas || {};

  return (
    <div className="rd-panel">
      {/* Encabezado */}
      <div className="rd-header">
        <div>
          <h3 className="rd-titulo">Radiografía digital</h3>
          <p className="rd-sub">
            Conversación sobre <strong style={{ color: cand.color || "inherit" }}>{cand.nombre}</strong>
            {cand.partido ? ` · ${cand.partido}` : ""} · últimos {data.ventana?.dias ?? 14} días
          </p>
        </div>
        <div className="rd-plataformas">
          {Object.entries(plataformas).map(([p, n]) => (
            <span className="rd-plat-chip" key={p}>{p} <b>{n}</b></span>
          ))}
        </div>
      </div>

      {/* 1. PULSO: volumen del candidato + semáforo de tono */}
      <div className="rd-pulso">
        <div className="rd-card rd-card-vol">
          <div className="rd-card-lbl">Menciones del candidato</div>
          <div className="rd-vol-num">{total.toLocaleString("es-MX")}</div>
          <div className="rd-vol-meta">
            {Number(res.cuentas || 0).toLocaleString("es-MX")} cuentas activas
          </div>
        </div>
        <div className="rd-card rd-card-tono">
          <div className="rd-card-lbl">Semáforo de tono</div>
          <SemaforoTono pos={pos} neu={neu} neg={neg} />
        </div>
      </div>

      {/* 2. Volumen diario por tono */}
      <section className="rd-seccion">
        <div className="rd-seccion-head">
          <h4 className="rd-seccion-tit">Volumen diario por tono</h4>
          <Leyenda />
        </div>
        <BarrasDiariasTono serie={data.volumen_diario} />
      </section>

      {/* 3. Temas del debate por score mediático */}
      <section className="rd-seccion">
        <div className="rd-seccion-head">
          <h4 className="rd-seccion-tit">Temas del debate</h4>
          <span className="rd-seccion-nota">ordenados por engagement (score mediático)</span>
        </div>
        <BarrasTemas temas={data.temas || []} />
      </section>

      {/* 4. Cuentas impulsoras */}
      <section className="rd-seccion">
        <div className="rd-seccion-head">
          <h4 className="rd-seccion-tit">Cuentas impulsoras</h4>
          <span className="rd-seccion-nota">quién mueve la conversación</span>
        </div>
        <ListaCuentas cuentas={data.cuentas || []} />
      </section>

      <p className="rd-pie">Ventana al {fechaLarga(data.ventana?.hasta)}.</p>
    </div>
  );
}

function Leyenda() {
  const it = [
    { c: "#0ca30c", t: "Positivo" },
    { c: "#b4b2a9", t: "Neutral" },
    { c: "#d03b3b", t: "Negativo" },
  ];
  return (
    <div className="rd-leyenda">
      {it.map((x) => (
        <span className="rd-leyenda-it" key={x.t}>
          <span className="rd-leyenda-pt" style={{ background: x.c }} />{x.t}
        </span>
      ))}
    </div>
  );
}
