import { useState, useEffect, useRef } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import "./PanelFocusGroups.css";

import { opcionesCampana } from "./campanaActiva.js";
/*
 * PanelFocusGroups — Componente 1.3 del Diagnóstico: Inteligencia Cualitativa.
 * Muestra los hallazgos de grupos focales (subidos por el equipo de investigación):
 *  - Frases textuales por sentimiento y tema
 *  - Percepción de colonias (segura/insegura/mixta)
 *  - Percepción del postulante (mensajes, eslóganes, agenda)
 * Incluye formulario de carga de informes (grupo + frases + colonias + postulante).
 */

const API = (import.meta.env.VITE_API_URL || "http://localhost:3001") + "/api/diagnostico/focus";
const nf = (v) => (v == null ? 0 : Number(v).toLocaleString("es-MX"));
const colorSent = (s) => s === "positivo" ? "#2d7a3e" : s === "negativo" ? "#b1252b" : "#8a7f76";
const colorPercep = (p) => p === "segura" ? "#2d7a3e" : p === "insegura" ? "#b1252b" : "#c9922e";
const colorRecep = (r) => r === "positiva" ? "#2d7a3e" : r === "negativa" ? "#b1252b" : "#8a7f76";

export default function PanelFocusGroups({ ambitoId }) {
  const [data, setData] = useState(null);
  const [estado, setEstado] = useState("cargando");
  const [grupo, setGrupo] = useState(""); // filtro por grupo (o todos)
  const [modoCarga, setModoCarga] = useState(false);
  const [err, setErr] = useState("");

  function cargar() {
    setEstado("cargando");
    const p = new URLSearchParams({ ambito: ambitoId });
    if (grupo) p.set("grupo", grupo);
    fetch(`${API}?${p}`, opcionesCampana())
      .then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); })
      .then((d) => { setData(d); setEstado(d.estado === "con_datos" ? "listo" : "sin_datos"); })
      .catch((e) => { setErr(e.message); setEstado("error"); });
  }
  useEffect(cargar, [ambitoId, grupo]);

  if (estado === "cargando") return <div className="fg-loader">Cargando inteligencia cualitativa…</div>;
  if (estado === "error") return <div className="fg-error">No se pudo cargar: {err}</div>;

  const grupos = data?.grupos || [];
  const frases = data?.frases || [];
  const resumen = data?.frases_resumen || {};
  const colonias = data?.percepcion_colonias || [];
  const postulante = data?.postulante || [];
  const porTema = resumen.por_tema || {};

  // agrupar colonias por percepción
  const coloniasPor = { segura: [], insegura: [], mixta: [] };
  colonias.forEach((c) => (coloniasPor[c.percepcion] || coloniasPor.mixta).push(c));

  return (
    <div className="fg">
      <div className="fg-head">
        <div>
          <h3 className="fg-titulo">Inteligencia cualitativa</h3>
          <p className="fg-sub">Hallazgos de grupos focales · actualización por sesión</p>
        </div>
        <div className="fg-acciones">
          <select value={grupo} onChange={(e) => setGrupo(e.target.value)} className="fg-select">
            <option value="">Todos los grupos ({grupos.length})</option>
            {grupos.map((g) => <option key={g.id} value={g.id}>{g.titulo} — {g.fecha}</option>)}
          </select>
          <button className="fg-btn-carga" onClick={() => setModoCarga((v) => !v)}>
            {modoCarga ? "← Ver hallazgos" : "+ Cargar informe"}
          </button>
        </div>
      </div>

      {modoCarga ? (
        <FormularioCarga ambitoId={ambitoId} grupos={grupos} onGuardado={() => { setModoCarga(false); cargar(); }} />
      ) : estado === "sin_datos" ? (
        <div className="fg-vacio">
          <div className="fg-vacio-t">Sin grupos focales cargados</div>
          <p className="fg-vacio-x">El equipo de investigación sube los informes de cada grupo focal. Usa "Cargar informe" para empezar.</p>
        </div>
      ) : (
        <>
          {/* Resumen de frases por sentimiento */}
          <div className="fg-resumen">
            <div className="fg-res-total"><b>{nf(resumen.total)}</b> frases registradas</div>
            <div className="fg-res-sent">
              <span className="pos"><b>{nf(resumen.positivo)}</b> positivas</span>
              <span className="neu"><b>{nf(resumen.neutro)}</b> neutras</span>
              <span className="neg"><b>{nf(resumen.negativo)}</b> negativas</span>
            </div>
            <div className="fg-res-temas">
              {Object.entries(porTema).map(([t, n]) => (
                <span className="fg-tema-chip" key={t}>{t}: <b>{n}</b></span>
              ))}
            </div>
          </div>

          <div className="fg-cols">
            {/* Frases textuales */}
            <section className="fg-seccion fg-col-ancha">
              <h4 className="fg-h4">Frases textuales de participantes</h4>
              <div className="fg-frases">
                {frases.length === 0 && <div className="fg-vacio-x">Sin frases.</div>}
                {frases.map((f) => (
                  <div className="fg-frase" key={f.id} style={{ borderLeftColor: colorSent(f.sentimiento) }}>
                    <div className="fg-frase-txt">"{f.frase}"</div>
                    <div className="fg-frase-meta">
                      {f.tema && <span className="fg-frase-tema">{f.tema}</span>}
                      <span className="fg-frase-sent" style={{ color: colorSent(f.sentimiento) }}>{f.sentimiento}</span>
                      {f.participante && <span className="fg-frase-part">{f.participante}</span>}
                    </div>
                  </div>
                ))}
              </div>
            </section>

            <div className="fg-col-lateral">
              {/* Percepción de colonias — mapa Leaflet */}
              <section className="fg-seccion">
                <h4 className="fg-h4">Percepción de colonias</h4>
                <MapaColonias ambitoId={ambitoId} grupo={grupo} />
                <div className="fg-mapa-leyenda">
                  <span><i style={{ background: colorPercep("segura") }} /> Segura</span>
                  <span><i style={{ background: colorPercep("mixta") }} /> Mixta</span>
                  <span><i style={{ background: colorPercep("insegura") }} /> Insegura</span>
                  <span><i style={{ background: "#d9d3ca" }} /> Sin dato</span>
                </div>
              </section>

              {/* Percepción del postulante */}
              <section className="fg-seccion">
                <h4 className="fg-h4">Percepción del postulante</h4>
                <div className="fg-postulante">
                  {postulante.length === 0 && <div className="fg-vacio-x">Sin datos.</div>}
                  {postulante.map((p, i) => (
                    <div className="fg-post" key={i}>
                      <div className="fg-post-top">
                        <span className="fg-post-aspecto">{p.aspecto}</span>
                        <span className="fg-post-recep" style={{ color: colorRecep(p.recepcion) }}>{p.recepcion}</span>
                      </div>
                      <div className="fg-post-hallazgo">{p.hallazgo}</div>
                    </div>
                  ))}
                </div>
              </section>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

// ===== FORMULARIO DE CARGA =====
function FormularioCarga({ ambitoId, grupos, onGuardado }) {
  const [paso, setPaso] = useState("grupo"); // grupo → contenido
  const [grupoId, setGrupoId] = useState("");
  const [g, setG] = useState({ titulo: "", fecha: "", sede: "", moderador: "", n_participantes: "", perfil_participantes: "", casa_encuestadora: "" });
  const [msg, setMsg] = useState("");
  const post = (url, body) => fetch(`${API}/${url}`, opcionesCampana({
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  })).then((r) => r.json());

  async function crearGrupo() {
    if (!g.titulo || !g.fecha) { setMsg("Título y fecha son obligatorios"); return; }
    const r = await post("grupo", { ...g, ambito: ambitoId });
    if (r.ok) { setGrupoId(r.id); setPaso("contenido"); setMsg(""); }
    else setMsg(r.error || "Error al crear grupo");
  }

  return (
    <div className="fg-form">
      {paso === "grupo" ? (
        <>
          <h4 className="fg-h4">1. Datos del grupo focal</h4>
          <div className="fg-form-grid">
            <input placeholder="Título *" value={g.titulo} onChange={(e) => setG({ ...g, titulo: e.target.value })} />
            <input type="date" value={g.fecha} onChange={(e) => setG({ ...g, fecha: e.target.value })} />
            <input placeholder="Sede" value={g.sede} onChange={(e) => setG({ ...g, sede: e.target.value })} />
            <input placeholder="Moderador" value={g.moderador} onChange={(e) => setG({ ...g, moderador: e.target.value })} />
            <input type="number" placeholder="N° participantes" value={g.n_participantes} onChange={(e) => setG({ ...g, n_participantes: e.target.value })} />
            <input placeholder="Casa encuestadora" value={g.casa_encuestadora} onChange={(e) => setG({ ...g, casa_encuestadora: e.target.value })} />
            <input className="fg-form-ancho" placeholder="Perfil de participantes" value={g.perfil_participantes} onChange={(e) => setG({ ...g, perfil_participantes: e.target.value })} />
          </div>
          {msg && <div className="fg-form-msg">{msg}</div>}
          <button className="fg-form-btn" onClick={crearGrupo}>Crear grupo y continuar →</button>
          {grupos.length > 0 && (
            <div className="fg-form-existente">
              <span>o agregar a un grupo existente:</span>
              <select onChange={(e) => { if (e.target.value) { setGrupoId(e.target.value); setPaso("contenido"); } }}>
                <option value="">Selecciona…</option>
                {grupos.map((gr) => <option key={gr.id} value={gr.id}>{gr.titulo}</option>)}
              </select>
            </div>
          )}
        </>
      ) : (
        <CargaContenido grupoId={grupoId} post={post} onListo={onGuardado} />
      )}
    </div>
  );
}

function CargaContenido({ grupoId, post, onListo }) {
  const [frase, setFrase] = useState({ frase: "", tema: "agua", sentimiento: "neutro", participante: "" });
  const [colonia, setColonia] = useState({ colonia: "", percepcion: "mixta", nota: "" });
  const [postu, setPostu] = useState({ aspecto: "mensaje", hallazgo: "", recepcion: "neutra" });
  const [contador, setContador] = useState({ frases: 0, colonias: 0, postulante: 0 });
  const [msg, setMsg] = useState("");

  async function addFrase() {
    if (!frase.frase) return;
    const r = await post("frase", { ...frase, grupo_id: grupoId });
    if (r.ok) { setContador((c) => ({ ...c, frases: c.frases + 1 })); setFrase({ ...frase, frase: "", participante: "" }); }
  }
  async function addColonia() {
    if (!colonia.colonia) return;
    const r = await post("colonia", { ...colonia, grupo_id: grupoId });
    if (r.ok) { setContador((c) => ({ ...c, colonias: c.colonias + 1 })); setColonia({ ...colonia, colonia: "", nota: "" }); }
  }
  async function addPostu() {
    if (!postu.hallazgo) return;
    const r = await post("postulante", { ...postu, grupo_id: grupoId });
    if (r.ok) { setContador((c) => ({ ...c, postulante: c.postulante + 1 })); setPostu({ ...postu, hallazgo: "" }); }
  }

  return (
    <div className="fg-carga">
      <div className="fg-carga-cabecera">
        <h4 className="fg-h4">2. Cargar hallazgos</h4>
        <span className="fg-carga-cont">{contador.frases} frases · {contador.colonias} colonias · {contador.postulante} hallazgos</span>
      </div>

      {/* Frases */}
      <div className="fg-carga-bloque">
        <div className="fg-carga-lbl">Frase textual</div>
        <div className="fg-carga-fila">
          <input className="fg-carga-ancho" placeholder="Frase del participante" value={frase.frase} onChange={(e) => setFrase({ ...frase, frase: e.target.value })} />
          <select value={frase.tema} onChange={(e) => setFrase({ ...frase, tema: e.target.value })}>
            <option value="agua">Agua</option><option value="seguridad">Seguridad</option>
            <option value="postulante">Postulante</option><option value="corrupcion">Corrupción</option>
            <option value="obra_publica">Obra pública</option><option value="otro">Otro</option>
          </select>
          <select value={frase.sentimiento} onChange={(e) => setFrase({ ...frase, sentimiento: e.target.value })}>
            <option value="positivo">Positivo</option><option value="neutro">Neutro</option><option value="negativo">Negativo</option>
          </select>
          <input placeholder="Participante" value={frase.participante} onChange={(e) => setFrase({ ...frase, participante: e.target.value })} />
          <button onClick={addFrase}>+</button>
        </div>
      </div>

      {/* Colonias */}
      <div className="fg-carga-bloque">
        <div className="fg-carga-lbl">Percepción de colonia</div>
        <div className="fg-carga-fila">
          <input placeholder="Colonia" value={colonia.colonia} onChange={(e) => setColonia({ ...colonia, colonia: e.target.value })} />
          <select value={colonia.percepcion} onChange={(e) => setColonia({ ...colonia, percepcion: e.target.value })}>
            <option value="segura">Segura</option><option value="mixta">Mixta</option><option value="insegura">Insegura</option>
          </select>
          <input className="fg-carga-ancho" placeholder="Nota" value={colonia.nota} onChange={(e) => setColonia({ ...colonia, nota: e.target.value })} />
          <button onClick={addColonia}>+</button>
        </div>
      </div>

      {/* Postulante */}
      <div className="fg-carga-bloque">
        <div className="fg-carga-lbl">Percepción del postulante</div>
        <div className="fg-carga-fila">
          <select value={postu.aspecto} onChange={(e) => setPostu({ ...postu, aspecto: e.target.value })}>
            <option value="mensaje">Mensaje</option><option value="eslogan">Eslogan</option>
            <option value="agenda">Agenda</option><option value="imagen">Imagen</option>
          </select>
          <input className="fg-carga-ancho" placeholder="Hallazgo" value={postu.hallazgo} onChange={(e) => setPostu({ ...postu, hallazgo: e.target.value })} />
          <select value={postu.recepcion} onChange={(e) => setPostu({ ...postu, recepcion: e.target.value })}>
            <option value="positiva">Positiva</option><option value="neutra">Neutra</option><option value="negativa">Negativa</option>
          </select>
          <button onClick={addPostu}>+</button>
        </div>
      </div>

      {msg && <div className="fg-form-msg">{msg}</div>}
      <button className="fg-form-btn" onClick={onListo}>✓ Terminar y ver hallazgos</button>
    </div>
  );
}

// ===== MAPA DE COLONIAS (Leaflet, OSM sin API key) =====
function MapaColonias({ ambitoId, grupo }) {
  const elRef = useRef(null);
  const mapRef = useRef(null);
  const [estado, setEstado] = useState("cargando");

  useEffect(() => {
    let vivo = true;
    const p = new URLSearchParams({ ambito: ambitoId });
    if (grupo) p.set("grupo", grupo);
    fetch(`${API}/colonias-geo?${p}`, opcionesCampana())
      .then((r) => r.json())
      .then((geo) => {
        if (!vivo || !elRef.current) return;
        // montar el mapa una vez
        if (!mapRef.current) {
          mapRef.current = L.map(elRef.current, { zoomControl: true, attributionControl: false })
            .setView([19.53, -99.10], 11.5);
          L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19 })
            .addTo(mapRef.current);
        }
        // limpiar capa previa
        if (mapRef.current._capaColonias) mapRef.current.removeLayer(mapRef.current._capaColonias);
        const capa = L.geoJSON(geo, {
          style: (f) => {
            const pc = f.properties.percepcion;
            const color = pc === "segura" ? "#2d7a3e" : pc === "insegura" ? "#b1252b" : pc === "mixta" ? "#c9922e" : "#d9d3ca";
            return { fillColor: color, fillOpacity: pc === "sin_dato" ? 0.15 : 0.55, color: "#fff", weight: 1 };
          },
          onEachFeature: (f, lyr) => {
            const pc = f.properties.percepcion;
            const eti = pc === "sin_dato" ? "Sin dato" : pc.charAt(0).toUpperCase() + pc.slice(1);
            lyr.bindTooltip(`<b>${f.properties.colonia}</b><br>${eti}${f.properties.nota ? "<br>" + f.properties.nota : ""}`,
              { className: "fg-tt", sticky: true });
          },
        }).addTo(mapRef.current);
        mapRef.current._capaColonias = capa;
        try { mapRef.current.fitBounds(capa.getBounds(), { padding: [10, 10] }); } catch (e) { /* vacío */ }
        setTimeout(() => mapRef.current.invalidateSize(), 60);
        setEstado("listo");
      })
      .catch(() => vivo && setEstado("error"));
    return () => { vivo = false; };
  }, [ambitoId, grupo]);

  return (
    <div className="fg-mapa-cont">
      <div ref={elRef} className="fg-mapa" />
      {estado === "error" && <div className="fg-vacio-x">No se pudo cargar el mapa.</div>}
    </div>
  );
}
