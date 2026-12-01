import { useState, useEffect } from "react";
import SentimientoDoble from "./SentimientoDoble.jsx";
import GestionActores from "./GestionActores";
import "./GestionTemas.css";

import { opcionesCampana, esAdminCampana as puedeCurar } from "./campanaActiva.js";  // fase 5f: cura solo el admin
/*
 * GestionTemas — Fase B del topic modeling: curación de temas descubiertos.
 * El equipo revisa los temas que sugirió el modelo (BERTopic) y los:
 *   - Renombra (le pone un nombre claro)
 *   - Aprueba (lo acepta tal cual)
 *   - Descarta (ruido: risas, insultos, saludos)
 *   - Fusiona (une dos temas que son lo mismo)
 * Endpoint: GET/POST /api/digital/temas-curar
 */
const API = (import.meta.env.VITE_API_URL || "http://localhost:3001") + "/api/digital";

function PanelTemas({ ambito }) {
  const [data, setData] = useState(null);
  const [estado, setEstado] = useState("cargando");
  const [fusionando, setFusionando] = useState(null); // id del tema origen a fusionar
  const [verMenciones, setVerMenciones] = useState(null); // {id, nombre} del tema a inspeccionar
  const [editando, setEditando] = useState(null);      // id del tema en edición de nombre
  const [nombreEdit, setNombreEdit] = useState("");
  const [msg, setMsg] = useState("");

  function cargar() {
    setEstado("cargando");
    fetch(`${API}/temas-curar?ambito=${ambito}`, opcionesCampana())
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { setData(d); setEstado(d?.estado === "ok" ? "listo" : "sin_temas"); })
      .catch(() => setEstado("error"));
  }
  useEffect(cargar, [ambito]);

  async function accion(tema_id, acc, extra = {}) {
    const r = await fetch(`${API}/temas-curar`, opcionesCampana({
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tema_id, accion: acc, ambito, ...extra }),
    })).then((x) => x.json());
    if (r.ok) { setMsg(""); cargar(); }
    else setMsg(r.error || "Error en la acción");
  }

  if (estado === "cargando") return <div className="gt-loader">Cargando temas…</div>;
  if (estado === "error") return <div className="gt-error">No se pudieron cargar los temas.</div>;
  if (estado === "sin_temas") return (
    <div className="gt-vacio">
      <div className="gt-vacio-t">Sin temas para curar</div>
      <p className="gt-vacio-x">Corre el clasificador de temas (BERTopic) para descubrir los temas de la conversación.</p>
    </div>
  );

  const temas = data.temas || [];
  const debate = data.temas_debate || [];
  const aprobados = temas.filter((t) => t.estado === "aprobado").length;

  return (
    <div className="gt">
      <div className="gt-head">
        <div>
          <h3 className="gt-titulo">Gestión de temas</h3>
          <p className="gt-sub">{temas.length} temas descubiertos · {aprobados} aprobados · revisa, renombra, fusiona o descarta</p>
        </div>
        <button className="gt-recargar" onClick={cargar}>↻ Recargar</button>
      </div>

      {msg && <div className="gt-msg">{msg}</div>}
      {fusionando && (
        <div className="gt-fusion-aviso">
          Selecciona el tema destino para fusionar. <button onClick={() => setFusionando(null)}>Cancelar</button>
        </div>
      )}

      <div className="gt-lista">
        {temas.map((t) => (
          <div className={"gt-tema estado-" + t.estado} key={t.id}>
            <div className="gt-tema-cab">
              <div className="gt-tema-info">
                {editando === t.id ? (
                  <div className="gt-edit">
                    <input value={nombreEdit} onChange={(e) => setNombreEdit(e.target.value)}
                      placeholder="Nombre del tema" autoFocus />
                    <button onClick={() => { accion(t.id, "renombrar", { nombre: nombreEdit }); setEditando(null); }}>Guardar</button>
                    <button className="gt-b-sec" onClick={() => setEditando(null)}>Cancelar</button>
                  </div>
                ) : (
                  <>
                    <span className="gt-tema-nombre">{t.nombre_curado || t.nombre_auto}</span>
                    <button className="gt-tema-n gt-ver-menc" onClick={() => setVerMenciones({ id: t.id, nombre: t.nombre_curado || t.nombre_auto })}>{t.n_menciones} menciones →</button>
                    {t.estado === "aprobado" && <span className="gt-badge-ok">✓ aprobado</span>}
                  </>
                )}
                <div className="gt-terminos">{(t.terminos || []).slice(0, 8).join(" · ")}</div>
              </div>
            </div>

            {/* ejemplos de menciones */}
            {t.ejemplos && t.ejemplos.length > 0 && (
              <div className="gt-ejemplos">
                {t.ejemplos.map((e, i) => <div className="gt-ej" key={i}>"{e}"</div>)}
              </div>
            )}

            {/* acciones */}
            {puedeCurar() && editando !== t.id && (
              <div className="gt-acciones">
                {fusionando && fusionando !== t.id ? (
                  <button className="gt-b-fusion-dest" onClick={() => { accion(fusionando, "fusionar", { destino: t.id }); setFusionando(null); }}>
                    ← Fusionar aquí
                  </button>
                ) : (
                  <>
                    <button onClick={() => { setEditando(t.id); setNombreEdit(t.nombre_curado || ""); }}>✏ Renombrar</button>
                    <button onClick={() => accion(t.id, "aprobar")}>✓ Aprobar</button>
                    <button onClick={() => setFusionando(t.id)}>⇄ Fusionar</button>
                    <select className="gt-mapear" defaultValue="" onChange={(e) => { if (e.target.value) accion(t.id, "mapear_debate", { tema_debate_id: e.target.value }); }}>
                      <option value="">Mapear a tema…</option>
                      {debate.map((d) => <option key={d.id} value={d.id}>{d.nombre}</option>)}
                    </select>
                    <button className="gt-b-descartar" onClick={() => accion(t.id, "descartar")}>✕ Descartar</button>
                  </>
                )}
              </div>
            )}
          </div>
        ))}
      </div>

      {/* Modal: todas las menciones del tema (para leer la conversación y decidir el nombre) */}
      {verMenciones && (
        <ModalMenciones ambito={ambito} tema={verMenciones} onCerrar={() => setVerMenciones(null)} />
      )}
    </div>
  );
}

// Modal que lista TODAS las menciones de un tema, paginadas, con texto completo.
function ModalMenciones({ ambito, tema, onCerrar }) {
  const [data, setData] = useState(null);
  const [offset, setOffset] = useState(0);
  const LIMITE = 30;
  useEffect(() => {
    const p = new URLSearchParams({ ambito, tema_id: tema.id, limite: LIMITE, offset });
    fetch(`${API}/tema-menciones?${p}`, opcionesCampana())
      .then((r) => (r.ok ? r.json() : null)).then(setData).catch(() => setData(null));
  }, [ambito, tema.id, offset]);
  const menciones = data?.menciones || [];
  const total = data?.total || 0;
  const colorSent = (s) => s === "positivo" ? "#2d7a3e" : s === "negativo" ? "#b1252b" : "#7a7a7a";
  return (
    <div className="gt-modal-fondo" onClick={onCerrar}>
      <div className="gt-modal" onClick={(e) => e.stopPropagation()}>
        <div className="gt-modal-head">
          <div>
            <div className="gt-modal-titulo">{tema.nombre}</div>
            <div className="gt-modal-sub">{total} menciones · lee la conversación para decidir el nombre</div>
          </div>
          <button className="gt-modal-x" onClick={onCerrar}>✕</button>
        </div>
        <div className="gt-modal-lista">
          {!data && <div className="gt-loader">Cargando menciones…</div>}
          {menciones.map((m, i) => (
            <div className="gt-menc" key={i}>
              <div className="gt-menc-cab">
                <span className="gt-menc-autor">{m.autor || "—"}</span>
                <span className="gt-menc-plat">{m.plataforma}</span>
                {m.tipo === "comentario" && <span className="gt-menc-tipo">comentario</span>}
                <SentimientoDoble modo="punto" recalculado={m.sentimiento} fuente={m.sentimiento_fuente} />
                {m.url && <a href={m.url} target="_blank" rel="noopener noreferrer" className="gt-menc-link">ver ↗</a>}
              </div>
              <div className="gt-menc-texto">{m.texto}</div>
            </div>
          ))}
        </div>
        {total > LIMITE && (
          <div className="gt-modal-pag">
            <button disabled={offset === 0} onClick={() => setOffset((o) => Math.max(0, o - LIMITE))}>← Anterior</button>
            <span>{offset + 1}–{Math.min(offset + LIMITE, total)} de {total}</span>
            <button disabled={offset + LIMITE >= total} onClick={() => setOffset((o) => o + LIMITE)}>Siguiente →</button>
          </div>
        )}
      </div>
    </div>
  );
}

// Contenedor con pestañas: Temas / Actores
export default function GestionTemas({ ambito, candidato }) {
  const [pestana, setPestana] = useState("temas");
  return (
    <div>
      <div className="gt-pestanas">
        <button className={"gt-pest" + (pestana === "temas" ? " on" : "")} onClick={() => setPestana("temas")}>Temas</button>
        <button className={"gt-pest" + (pestana === "actores" ? " on" : "")} onClick={() => setPestana("actores")}>Actores asociados</button>
      </div>
      {pestana === "temas" ? <PanelTemas ambito={ambito} /> : <GestionActores ambito={ambito} candidato={candidato} />}
    </div>
  );
}
