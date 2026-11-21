import { useState, useEffect, useCallback } from "react";
import EditorTarjeta from "./EditorTarjeta";
import MapaConceptual from "./MapaConceptual";
import MapaCoropletico, { COLOR_VOTANTE } from "./MapaCoropletico";
import RelatoPorSeccion from "./RelatoPorSeccion.jsx";
import "./PanelEstrategia.css";
import "./ResumenTarjeta.css";

import { opcionesCampana } from "./campanaActiva.js";
/*
 * PanelEstrategia — módulo 2 del Tablero Electoral.
 * CAPA 1: lienzo de 3 columnas con las 10 tarjetas colapsables.
 * CAPA 2: panel de detalle editable (formulario genérico desde los campos de la
 *         tarjeta) + guardar con versionado. Edición para admin.
 *
 * Todo desde la base (core.estrategia_config): columnas, tarjetas, contenido,
 * estado y el ESQUEMA DE CAMPOS que arma cada formulario. Nada hardcodeado.
 */

const API = import.meta.env.VITE_API_URL || "http://localhost:3001";

const ESTADO_INFO = {
  definido: { txt: "Definido", clase: "es-definido" },
  borrador: { txt: "Borrador", clase: "es-borrador" },
  vacio:    { txt: "Sin definir", clase: "es-vacio" },
};
const ORDEN_COLUMNAS = ["identidad", "posicionamiento", "despliegue"];

export default function PanelEstrategia({ municipioId = 1, usuario, campana }) {
  const [config, setConfig] = useState(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState(null);
  const [expandida, setExpandida] = useState(null);  // clave expandida (resumen)
  const [editando, setEditando] = useState(null);    // tarjeta en edición (panel detalle)
  const [verMapa, setVerMapa] = useState(false);     // vista de mapa conceptual (Estrategia General)
  const [verRelato, setVerRelato] = useState(false); // vista de redacción del relato por sección (fase 5c)

  // Fase 1: edita quien tenga permiso de configurar en la campaña elegida (admin de
  // cliente o admin global); el backend exige lo mismo (requierePermiso("configurar")).
  const puedeEditar = campana ? campana.permisos?.configurar === true : usuario?.rol === "admin";
  // Fase 5c: el relato por sección lo redactan el admin de la campaña y los coordinadores
  // (permiso 'editar'); el backend exige lo mismo.
  const puedeRedactar = campana ? campana.permisos?.editar === true : usuario?.rol === "admin";

  const cargar = useCallback(() => {
    let vivo = true;
    setCargando(true); setError(null);
    fetch(`${API}/api/estrategia?municipio=${municipioId}`, opcionesCampana())
      .then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); })
      .then((d) => { if (vivo) { setConfig(d); setCargando(false); } })
      .catch((e) => { if (vivo) { setError(e.message); setCargando(false); } });
    return () => { vivo = false; };
  }, [municipioId]);

  useEffect(() => cargar(), [cargar]);

  // Tras guardar: recargar el lienzo y cerrar el editor.
  function alGuardar() { setEditando(null); cargar(); }

  // Abre el editor de una tarjeta por su clave (lo usa el mapa al clicar un nodo).
  function editarPorClave(clave) {
    let encontrada = null;
    for (const col of Object.values(config?.columnas || {})) {
      const t = (col.tarjetas || []).find((x) => x.clave === clave);
      if (t) { encontrada = t; break; }
    }
    if (encontrada) setEditando(encontrada);
  }

  if (cargando) return <div className="et-loader">Cargando estrategia…</div>;
  if (error) return <div className="et-error">No se pudo cargar: {error}</div>;
  if (!config) return null;

  const { columnas = {}, resumen = {} } = config;

  return (
    <div className="et-panel">
      <div className="et-head">
        <div>
          <div className="et-eyebrow">
            TABLERO ELECTORAL<span className="et-sep"> / </span><span className="et-eyebrow-2">ESTRATEGIA</span>
          </div>
          <h1 className="et-titulo">Estrategia</h1>
          <p className="et-sub">
            El lienzo estratégico de {config.municipio?.nombre}. {resumen.definidas || 0} de {resumen.total || 10} tarjetas definidas.
          </p>
        </div>
      </div>

      {verRelato ? (
        <RelatoPorSeccion puedeEditar={puedeRedactar} onCerrar={() => { setVerRelato(false); cargar(); }} />
      ) : verMapa ? (
        <MapaConceptual
          municipioId={municipioId}
          puedeEditar={puedeEditar}
          onEditarNodo={editarPorClave}
          onCerrar={() => setVerMapa(false)}
        />
      ) : (
        <>
          <div className="et-lienzo">
            {ORDEN_COLUMNAS.map((clave) => {
              const col = columnas[clave];
              if (!col) return null;
              return (
                <section className="et-columna" key={clave}>
                  <div className="et-col-titulo">{col.titulo}</div>
                  <div className="et-col-tarjetas">
                    {(col.tarjetas || []).map((t) => (
                      <TarjetaEstrategia
                        key={t.clave}
                        tarjeta={t}
                        expandida={expandida === t.clave}
                        puedeEditar={puedeEditar}
                        onToggle={() => setExpandida(expandida === t.clave ? null : t.clave)}
                        onEditar={() => setEditando(t)}
                        onVerMapa={() => setVerMapa(true)}
                        puedeRedactar={puedeRedactar}
                        onRedactar={() => setVerRelato(true)}
                      />
                    ))}
                  </div>
                </section>
              );
            })}
          </div>

          <ScoreAlineacion mensaje={buscarTarjeta(columnas, "mensaje")} />
        </>
      )}

      {/* Panel de detalle editable (Capa 2) */}
      {editando && (
        <EditorTarjeta
          tarjeta={editando}
          municipioId={municipioId}
          onCerrar={() => setEditando(null)}
          onGuardado={alGuardar}
        />
      )}
    </div>
  );
}

function TarjetaEstrategia({ tarjeta, expandida, puedeEditar, onToggle, onEditar, onVerMapa, puedeRedactar, onRedactar }) {
  const info = ESTADO_INFO[tarjeta.estado] || ESTADO_INFO.vacio;
  return (
    <div className={"et-card " + (expandida ? "et-card-abierta" : "")}>
      <button className="et-card-head" onClick={onToggle} aria-expanded={expandida}>
        <span className="et-card-nombre">{tarjeta.nombre}</span>
        <span className={"et-card-estado " + info.clase}>{info.txt}</span>
        <span className="et-card-chevron" aria-hidden="true">{expandida ? "▾" : "▸"}</span>
      </button>

      {expandida && (
        <div className="et-card-cuerpo">
          <p className="et-card-desc">{tarjeta.descripcion}</p>
          <ResumenTarjeta tarjeta={tarjeta} />
          <div className="et-card-pie">
            {puedeEditar ? (
              <button className="et-card-editar" onClick={onEditar}>
                {tarjeta.estado === "vacio" ? "Definir" : "Editar"}
              </button>
            ) : (
              <span className="et-card-editar-off" title="Solo administradores">Edición restringida</span>
            )}
            {tarjeta.clave === "estrategia_general" && (
              <button className="et-card-mapa" onClick={onVerMapa}>
                Ver mapa conceptual
              </button>
            )}
            {tarjeta.clave === "relato_territorial" && (
              <button className="et-card-mapa" onClick={onRedactar}>
                {puedeRedactar ? "Redactar por sección" : "Ver relato por sección"}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/*
 * ResumenTarjeta — resumen visual de cada tarjeta en estado expandido, según la
 * tabla del documento §1.1. Cada tipo tiene su visual propio, leyendo el contenido
 * REAL de la tarjeta. Si está vacío, muestra "sin definir". Si es semilla (_semilla),
 * lo marca como "Ejemplo" para poder distinguirlo y borrarlo después.
 */
function ResumenTarjeta({ tarjeta }) {
  const c = tarjeta.contenido || {};
  // _semilla no cuenta como contenido para decidir si está vacío
  const vacio = !c || Object.keys(c).filter((k) => k !== "_semilla").length === 0;
  const esSemilla = c._semilla === true;

  // El relato territorial siempre muestra lo calculado (cobertura, tipos y mapa), aunque no tenga notas.
  if (vacio && tarjeta.clave !== "relato_territorial") return <div className="et-resumen-vacio">Aún sin contenido. Se define al editar esta tarjeta.</div>;

  return (
    <div className="rt-wrap">
      {esSemilla && <span className="rt-semilla">Ejemplo</span>}
      <ResumenVisual tarjeta={tarjeta} c={c} />
    </div>
  );
}

function ResumenVisual({ tarjeta, c }) {
  switch (tarjeta.clave) {
    case "mensaje":           return <RMensaje c={c} />;
    case "problema":          return <RProblema c={c} />;
    case "personaje":         return <RPersonaje c={c} />;
    case "narrativa_visual":  return <RNarrativaVisual c={c} />;
    case "posicionamiento":   return <RPosicionamiento c={c} />;
    case "propuestas":        return <RPropuestas c={c} />;
    case "audiencias":        return <RAudiencias c={c} />;
    case "canales":           return <RCanales c={c} />;
    case "relato_territorial":return <RRelatoTerritorial c={c} />;
    case "estrategia_general":return <REstrategiaGeneral c={c} />;
    default:                  return <RGenerico c={c} tarjeta={tarjeta} />;
  }
}

/* Mensaje: lema grande + frase del problema que atiende */
function RMensaje({ c }) {
  return (
    <div>
      {c.lema && <div className="et-lema">“{c.lema}”</div>}
      {c.problema_atendido && <div className="et-lema-sub">{c.problema_atendido}</div>}
    </div>
  );
}

/* Problema: tipo destacado (conocimiento/posicionamiento/opinión) + descripción */
function RProblema({ c }) {
  return (
    <div>
      {c.tipo && <span className="rt-chip">Problema de {c.tipo}</span>}
      {c.descripcion && <p className="rt-texto">{c.descripcion}</p>}
    </div>
  );
}

/* Personaje: atributos como chips + biografía breve */
function RPersonaje({ c }) {
  const attrs = Array.isArray(c.atributos) ? c.atributos : [];
  return (
    <div>
      {attrs.length > 0 && (
        <div className="rt-chips">{attrs.map((a, i) => <span key={i} className="rt-chip-suave">{a}</span>)}</div>
      )}
      {c.biografia && <p className="rt-texto">{c.biografia}</p>}
    </div>
  );
}

/* Narrativa Visual: muestra de paleta (swatches) + notas */
function RNarrativaVisual({ c }) {
  const colores = [c.color_primario, c.color_secundario].filter(Boolean);
  return (
    <div>
      {colores.length > 0 && (
        <div className="rt-paleta">
          {colores.map((col, i) => (
            <div key={i} className="rt-swatch" style={{ background: col }}>
              <span className="rt-swatch-hex">{col}</span>
            </div>
          ))}
        </div>
      )}
      {c.notas && <p className="rt-texto">{c.notas}</p>}
    </div>
  );
}

/* Posicionamiento: miniatura del diagrama de ejes con los candidatos */
function RPosicionamiento({ c }) {
  const cands = Array.isArray(c.candidatos) ? c.candidatos : [];
  return (
    <div>
      <div className="rt-ejes">
        <svg viewBox="-1.15 -1.15 2.3 2.3" className="rt-ejes-svg">
          <line x1="-1" y1="0" x2="1" y2="0" className="rt-eje" />
          <line x1="0" y1="-1" x2="0" y2="1" className="rt-eje" />
          {cands.map((k, i) => (
            <circle key={i} cx={k.x} cy={-k.y} r="0.1" className={i === 0 ? "rt-cand-yo" : "rt-cand"}>
              <title>{k.nombre}</title>
            </circle>
          ))}
        </svg>
      </div>
      {(c.eje_x || c.eje_y) && (
        <div className="rt-ejes-lbl">{c.eje_x && <span>{c.eje_x}</span>}{c.eje_y && <span>{c.eje_y}</span>}</div>
      )}
    </div>
  );
}

/* Propuestas: número de propuestas activas */
function RPropuestas({ c }) {
  const n = Array.isArray(c.propuestas) ? c.propuestas.length : 0;
  return (
    <div className="rt-propuestas">
      <span className="rt-prop-num">{n}</span>
      <span className="rt-prop-lbl">propuesta{n !== 1 ? "s" : ""} activa{n !== 1 ? "s" : ""}</span>
    </div>
  );
}

/* Audiencias: barras horizontales con el peso de cada segmento */
function RAudiencias({ c }) {
  const pesos = Array.isArray(c.pesos) ? c.pesos : [];
  if (pesos.length === 0) {
    const segs = Array.isArray(c.segmentos) ? c.segmentos : [];
    return segs.length
      ? <div className="rt-chips">{segs.map((s, i) => <span key={i} className="rt-chip-suave">{s}</span>)}</div>
      : null;
  }
  const max = Math.max(...pesos.map((p) => p.peso), 1);
  return (
    <div className="rt-barras">
      {pesos.map((p, i) => (
        <div key={i} className="rt-barra-fila">
          <span className="rt-barra-lbl">{p.segmento}</span>
          <span className="rt-barra-track"><span className="rt-barra-fill" style={{ width: `${(p.peso / max) * 100}%` }} /></span>
          <span className="rt-barra-val">{p.peso}%</span>
        </div>
      ))}
    </div>
  );
}

/* Canales: cada plataforma con círculo verde (definido) / amarillo (pendiente) */
function RCanales({ c }) {
  const plats = Array.isArray(c.plataformas) ? c.plataformas : [];
  return (
    <div className="rt-canales">
      {plats.map((p, i) => (
        <div key={i} className="rt-canal">
          <span className={"rt-canal-dot " + (p.definido ? "rt-dot-verde" : "rt-dot-amarillo")} />
          <span className="rt-canal-nombre">{p.nombre}</span>
        </div>
      ))}
    </div>
  );
}

/* Relato Territorial (fase 5c): todo calculado — cobertura real, secciones por tipo de
   votante con cuántas ya tienen relato, y el mapa. Las notas son los lineamientos generales. */
function RRelatoTerritorial({ c }) {
  const [geo, setGeo] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => {
    let vivo = true;
    fetch(`${API}/api/estrategia/relato-mapa`, opcionesCampana())
      .then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); })
      .then((d) => { if (vivo) setGeo(d); })
      .catch((e) => { if (vivo) setError(e.message); });
    return () => { vivo = false; };
  }, []);
  const r = geo?.resumen || null;
  const tipos = [["duro", "Duro"], ["blando", "Blando"], ["oposicion", "Oposición"]];
  return (
    <div>
      {error && <div className="et-resumen-vacio">No se pudo calcular el relato: {error}</div>}
      {r && (
        <>
          <div className="rt-cobertura">
            <div className="rt-cob-num">{Math.round(Number(r.cobertura_pct) || 0)}%</div>
            <div className="rt-cob-lbl">
              secciones con relato
              <span className="rt-cob-detalle"> · {r.con_relato} de {r.total}</span>
              {r.semilla > 0 && <span className="rt-cob-detalle"> · {r.semilla} de ejemplo</span>}
            </div>
          </div>
          <div className="rt-tipos">
            {tipos.map(([k, et]) => {
              const t = r.por_tipo?.[k] || { total: 0, con_relato: 0 };
              const pct = t.total ? (100 * t.con_relato) / t.total : 0;
              return (
                <div key={k} className="rt-tipo">
                  <span className="rt-tipo-et"><i style={{ background: COLOR_VOTANTE[k] }} />{et}</span>
                  <span className="rt-tipo-barra"><span style={{ width: `${pct}%`, background: COLOR_VOTANTE[k] }} /></span>
                  <span className="rt-tipo-num">{t.con_relato} / {t.total}</span>
                </div>
              );
            })}
          </div>
        </>
      )}
      <div className="rt-mapa">
        <div className="rt-voto-titulo">Mapa de calor por sección</div>
        {geo ? <MapaCoropletico alto={200} datos={geo} marcarRelato /> : !error && <div className="et-resumen-vacio">Calculando…</div>}
      </div>
      {c.notas && <p className="rt-texto">{c.notas}</p>}
    </div>
  );
}

/* Estrategia General: invita al mapa conceptual */
function REstrategiaGeneral({ c }) {
  return (
    <div>
      {c.sintesis && <p className="rt-texto">{c.sintesis}</p>}
      <div className="rt-eg-nota">Abre el mapa conceptual para ver las conexiones entre Problema, Mensaje, Personaje y Audiencias.</div>
    </div>
  );
}

/* Genérico: para cualquier tarjeta sin visual propio */
function RGenerico({ c, tarjeta }) {
  // Formatea un valor legible: textos tal cual, listas de texto con comas,
  // listas de objetos o objetos → se resumen sin producir "[object Object]".
  const fmt = (v) => {
    if (v == null) return "";
    if (Array.isArray(v)) {
      return v.map((item) =>
        (item && typeof item === "object")
          ? (item.segmento || item.nombre || item.etiqueta || Object.values(item).filter((x) => typeof x !== "object").join(" · "))
          : String(item)
      ).filter(Boolean).join(", ");
    }
    if (typeof v === "object") {
      return Object.values(v).filter((x) => typeof x !== "object").join(" · ");
    }
    return String(v);
  };
  return (
    <div className="et-resumen-generico">
      {Object.entries(c)
        .filter(([k]) => !k.startsWith("_"))   // oculta campos técnicos como _semilla
        .map(([k, v]) => (
          <div key={k} className="et-rg-fila">
            <b>{etiquetaCampo(tarjeta, k)}:</b>{" "}
            <span>{fmt(v)}</span>
          </div>
        ))}
    </div>
  );
}

// Traduce clave de campo a su etiqueta legible usando el esquema de la tarjeta.
function etiquetaCampo(tarjeta, clave) {
  const campo = (tarjeta.campos || []).find((x) => x.clave === clave);
  return campo?.etiqueta || clave;
}

function buscarTarjeta(columnas, clave) {
  for (const col of Object.values(columnas || {})) {
    const t = (col.tarjetas || []).find((x) => x.clave === clave);
    if (t) return t;
  }
  return null;
}

function ScoreAlineacion({ mensaje }) {
  const [abierto, setAbierto] = useState(true);
  const mensajeDefinido = mensaje && mensaje.estado === "definido";
  const score = null; // el cálculo real llega en la Capa 3

  const nivel =
    score == null ? { clase: "sc-pend", txt: "—" }
    : score >= 80 ? { clase: "sc-verde", txt: `${score}%` }
    : score >= 60 ? { clase: "sc-amarillo", txt: `${score}%` }
    : { clase: "sc-rojo", txt: `${score}%` };

  return (
    <div className={"et-score " + (abierto ? "" : "et-score-cerrado")}>
      <button className="et-score-toggle" onClick={() => setAbierto((v) => !v)} aria-expanded={abierto}>
        <span className="et-score-titulo">Score de alineación</span>
        <span className="et-score-chevron" aria-hidden="true">{abierto ? "▾" : "▸"}</span>
      </button>
      {abierto && (
        <div className="et-score-cuerpo">
          <div className={"et-score-circulo " + nivel.clase}>{nivel.txt}</div>
          <div className="et-score-info">
            {mensajeDefinido ? (
              <>
                <div className="et-score-label">Publicaciones alineadas con el Mensaje Central</div>
                <div className="et-score-sub">Cálculo disponible en la siguiente fase (últimos 7 días).</div>
              </>
            ) : (
              <>
                <div className="et-score-label">Aún no se puede calcular</div>
                <div className="et-score-sub">Define el <b>Mensaje Central</b> para activar el score: compara sus palabras clave con las publicaciones del candidato.</div>
              </>
            )}
            <div className="et-score-leyenda">
              <span><i className="sc-verde" /> ≥80%</span>
              <span><i className="sc-amarillo" /> 60–79%</span>
              <span><i className="sc-rojo" /> &lt;60%</span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
