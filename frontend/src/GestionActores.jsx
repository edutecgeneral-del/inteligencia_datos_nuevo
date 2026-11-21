import { useState, useEffect } from "react";
import { opcionesCampana, esAdminCampana as puedeCurar } from "./campanaActiva.js";  // fase 5f: cura solo el admin

/*
 * GestionActores — Fase C: curación de actores asociados (co-menciones).
 * Muestra las @cuentas más asociadas a la conversación del candidato,
 * con su clasificación (aliado/adversario/medio/influencer/ciudadano).
 * El equipo etiqueta cada una; queda guardada para siempre.
 * Endpoints: GET /api/digital/actores · POST /api/digital/actores/curar
 */
const API = (import.meta.env.VITE_API_URL || "http://localhost:3001") + "/api/digital";

const TIPOS = [
  { v: "aliado", t: "Aliado", color: "#2d7a3e" },
  { v: "adversario", t: "Adversario", color: "#b1252b" },
  { v: "medio", t: "Medio", color: "#2f6fb0" },
  { v: "influencer", t: "Influencer", color: "#c9922e" },
  { v: "ciudadano", t: "Ciudadano", color: "#7a7a7a" },
  { v: "sin_clasificar", t: "Sin clasificar", color: "#c8bfb4" },
];
const colorTipo = (t) => (TIPOS.find((x) => x.v === t) || TIPOS[5]).color;
const etiTipo = (t) => (TIPOS.find((x) => x.v === t) || TIPOS[5]).t;

export default function GestionActores({ ambito, candidato }) {
  const [data, setData] = useState(null);
  const [estado, setEstado] = useState("cargando");

  function cargar() {
    setEstado("cargando");
    const p = new URLSearchParams({ ambito, limite: 30 });
    if (candidato) p.set("candidato_id", candidato);
    fetch(`${API}/actores?${p}`, opcionesCampana())
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { setData(d); setEstado("listo"); })
      .catch(() => setEstado("error"));
  }
  useEffect(cargar, [ambito, candidato]);

  async function curar(handle, tipo) {
    await fetch(`${API}/actores/curar`, opcionesCampana({
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ handle, tipo, ambito }),
    }));
    cargar();
  }

  if (estado === "cargando") return <div className="gt-loader">Cargando actores…</div>;
  if (estado === "error") return <div className="gt-error">No se pudieron cargar los actores.</div>;

  const actores = data?.actores || [];

  return (
    <div className="gt">
      <div className="gt-head">
        <div>
          <h3 className="gt-titulo">Actores asociados</h3>
          <p className="gt-sub">Cuentas más mencionadas junto al candidato · etiqueta cada una</p>
        </div>
        <button className="gt-recargar" onClick={cargar}>↻ Recargar</button>
      </div>

      <div className="ga-lista">
        {actores.length === 0 && <div className="gt-vacio-x">Sin actores asociados en el periodo.</div>}
        {actores.map((a) => (
          <div className="ga-actor" key={a.handle}>
            <div className="ga-actor-info">
              <span className="ga-handle">@{a.handle}</span>
              {a.nombre && <span className="ga-nombre">{a.nombre}</span>}
              <span className="ga-veces">{a.veces} co-menciones</span>
              <span className="ga-tipo-badge" style={{ background: colorTipo(a.tipo) }}>
                {etiTipo(a.tipo)}{a.curado ? " ✓" : ""}
              </span>
            </div>
            {puedeCurar() && <div className="ga-tipos">
              {TIPOS.filter((x) => x.v !== "sin_clasificar").map((x) => (
                <button key={x.v}
                  className={"ga-tipo-b" + (a.tipo === x.v ? " on" : "")}
                  style={a.tipo === x.v ? { background: x.color, color: "#fff", borderColor: x.color } : {}}
                  onClick={() => curar(a.handle, x.v)}>{x.t}</button>
              ))}
            </div>}
          </div>
        ))}
      </div>
    </div>
  );
}
