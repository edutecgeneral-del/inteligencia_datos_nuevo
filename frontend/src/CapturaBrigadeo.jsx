// CapturaBrigadeo.jsx — captura mobile-first del módulo BRIGADEO (puerta a puerta).
// Hereda el contexto (campaña/ámbito/alcance) del backend; nada se teclea libre.
//
// CAPA 1 (esta): estructura y FLUJO CONDICIONAL de campos. El guardado real, la
// compresión y el modo sin señal se suman en capas siguientes.
//
// Flujo de una visita (cada punto = una vivienda tocada):
//   ubicación (GPS o mapa) → ¿abrió?
//     NO abrió  → motivo NA (y "otro" si aplica) → guardar
//     SÍ abrió  → resultado (rechazado / cancelado / efectivo)
//        rechazado → guardar
//        cancelado → tiempo de diálogo → guardar
//        efectivo  → tiempo + ¿duración ideal? → datos de la persona →
//                    preguntas del CUESTIONARIO publicado de la campaña → fotos → guardar
//   Fase 8 · 8d: las preguntas del diálogo efectivo salen del cuestionario de la campaña
//   (Territorio → Planeación → Inteligencia de campo), que la app descarga y guarda en el
//   teléfono. «Tus datos» (coordinador, líder de brigada, ¿eres vocero?) son de quien captura:
//   se contestan una vez y la app los recuerda.
import { useEffect, useRef, useState, useCallback } from "react";
import { useLeaflet } from "./useLeaflet.js";
import { encolar, suscribir } from "./colaOffline.js";
import { cargarCuestionario, FormularioCuestionario, primeraFaltante, respuestasVisibles, conCandidato } from "./cuestionarioCampo.jsx";
import "./CapturaBrigadeo.css";

const API = (import.meta.env.VITE_API_URL || "http://localhost:3001") + "/api";

// Selector de coordinador filtrable (typeahead). Guarda el NOMBRE del coordinador.
function SelectorCoordinador({ coordinadores, valor, onCambiar }) {
  const [texto, setTexto] = useState(valor || "");
  const [abierto, setAbierto] = useState(false);
  // Si el valor llega después (p. ej. el superior asignado), se refleja en el campo.
  useEffect(() => { setTexto(valor || ""); }, [valor]);
  const filtrados = (() => {
    const q = texto.trim().toLowerCase();
    if (!q) return coordinadores;
    return coordinadores.filter((c) => c.nombre.toLowerCase().includes(q));
  })();
  return (
    <div className="cb-ta">
      <input className="cb-input" value={texto} placeholder="Escribe para buscar…"
        onChange={(e) => { setTexto(e.target.value); onCambiar(e.target.value); setAbierto(true); }}
        onFocus={() => setAbierto(true)}
        onBlur={() => setTimeout(() => setAbierto(false), 150)} />
      {abierto && filtrados.length > 0 && (
        <ul className="cb-ta-lista">
          {filtrados.map((c) => (
            <li key={c.membresia_id}
              onMouseDown={(e) => { e.preventDefault(); setTexto(c.nombre); onCambiar(c.nombre); setAbierto(false); }}>
              {c.nombre}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// Comprime una imagen de la cámara a JPEG (~1280px) para no subir 5 MB por foto.
// Mismo criterio que CapturaMovilizacion.
function comprimir(file, max = 1280, calidad = 0.72) {
  return new Promise((resolve) => {
    const img = new Image();
    const fr = new FileReader();
    fr.onload = () => { img.src = fr.result; };
    img.onload = () => {
      const esc = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement("canvas");
      c.width = Math.round(img.width * esc); c.height = Math.round(img.height * esc);
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      resolve(c.toDataURL("image/jpeg", calidad));
    };
    img.onerror = () => resolve(null);
    fr.onerror = () => resolve(null);
    fr.readAsDataURL(file);
  });
}

// Motivos de "no abrió" (coinciden con el CHECK de core.campana_visita.motivo_na).
const MOTIVOS_NA = [
  { clave: "domicilio_habitado_sin_respuesta", etiqueta: "Domicilio habitado, sin respuesta" },
  { clave: "bodega_o_comercio",                etiqueta: "Es bodega o comercio" },
  { clave: "acceso_restringido",               etiqueta: "Acceso restringido" },
  { clave: "abandonada_deshabitada",           etiqueta: "Casa abandonada / deshabitada" },
  { clave: "punto_rojo_inseguridad",           etiqueta: "Punto rojo / inseguridad" },
  { clave: "otro",                             etiqueta: "Otro" },
];

// Resultados cuando SÍ abrió (no_abrio se deriva de abrio=false).
const RESULTADOS = [
  { clave: "rechazado", etiqueta: "Rechazó",   color: "#d1434a" },
  { clave: "cancelado", etiqueta: "Cancelado", color: "#e0a52a" },
  { clave: "efectivo",  etiqueta: "Efectivo",  color: "#2e9e5b" },
];

export default function CapturaBrigadeo({ campanaId, candado }) {
  const L = useLeaflet();
  const [error, setError] = useState("");
  const cabecera = campanaId != null ? { "x-campana-id": String(campanaId) } : {};

  if (error) return <div className="cb-envo"><div className="cb-error">{error}</div></div>;
  if (!L) return <div className="cb-envo"><div className="cb-cargando">Cargando mapa…</div></div>;

  return <Capturador L={L} cabecera={cabecera} onError={setError} candado={candado} campanaId={campanaId} />;
}

function Capturador({ L, cabecera, onError, candado, campanaId }) {
  const mapRef = useRef(null);
  const mapaRef = useRef(null);
  const marcadorRef = useRef(null);

  // Ubicación y geografía derivada
  const [coord, setCoord] = useState(null);     // { lat, lon, modo, precision }
  const [geo, setGeo] = useState(null);         // { seccion, colonia, ... } del backend

  // Flujo condicional
  const [abrio, setAbrio] = useState(null);         // null | true | false
  const [motivoNa, setMotivoNa] = useState("");     // si no abrió
  const [motivoNaOtro, setMotivoNaOtro] = useState("");
  const [resultado, setResultado] = useState("");   // si abrió: rechazado|cancelado|efectivo
  const [tiempoDialogo, setTiempoDialogo] = useState(""); // cancelado|efectivo
  const [duracionIdeal, setDuracionIdeal] = useState(null); // solo efectivo
  const [persona, setPersona] = useState({ nombre: "", apellido_pat: "", apellido_mat: "", direccion: "", edad: "", telefono: "", correo: "" });
  const [fotos, setFotos] = useState([]);            // efectivo (máx 3)
  // Cuestionario publicado de la campaña (8d) y sus respuestas en esta visita.
  const [cq, setCq] = useState(null);
  const [resp, setResp] = useState({});
  const [avisoCq, setAvisoCq] = useState(null);
  // «Tus datos»: de quien captura; se recuerdan en el teléfono (el líder, solo el mismo día).
  const claveTus = `campo_tus_datos:${campanaId}`;
  const hoy = new Date().toLocaleDateString("en-CA");
  const tusIniciales = (() => { try { return JSON.parse(localStorage.getItem(claveTus) || "{}"); } catch { return {}; } })();
  const [vocero, setVocero] = useState(typeof tusIniciales.vocero === "boolean" ? tusIniciales.vocero : null);
  const [liderBrigada, setLiderBrigada] = useState(tusIniciales.fecha === hoy ? (tusIniciales.lider || "") : "");
  const [coordinador, setCoordinador] = useState(tusIniciales.coordinador || "");
  const [coordinadores, setCoordinadores] = useState([]);
  const [tusAbierto, setTusAbierto] = useState(vocero === null);
  useEffect(() => {
    try { localStorage.setItem(claveTus, JSON.stringify({ vocero, lider: liderBrigada, coordinador, fecha: hoy })); } catch { /* sin espacio */ }
  }, [claveTus, vocero, liderBrigada, coordinador, hoy]);
  useEffect(() => {
    let vivo = true;
    cargarCuestionario(campanaId).then(({ datos, actualizado }) => {
      if (!vivo) return;
      setCq(datos);
      if (actualizado) setAvisoCq(`Cuestionario actualizado (versión ${datos.version})`);
      // El coordinador se llena solo con el superior asignado en el alta (si no hay uno elegido).
      if (datos.tus_datos?.coordinador) setCoordinador((c) => c || datos.tus_datos.coordinador);
    });
    return () => { vivo = false; };
  }, [campanaId]);

  // Lista de coordinadores para el selector filtrable.
  useEffect(() => {
    fetch(`${API}/captura/coordinadores`, { credentials: "include", headers: cabecera })
      .then((r) => r.json()).then((d) => { if (d.ok) setCoordinadores(d.coordinadores || []); }).catch(() => {});
  }, []);

  const [nCapturados, setNCapturados] = useState(0);
  const [msg, setMsg] = useState(null);
  const [guardando, setGuardando] = useState(false);
  const [guardada, setGuardada] = useState(null); // { ok } tras guardar OK
  const [cola, setCola] = useState({ pendientes: 0, errores: 0 }); // estado de sincronización

  // Suscribirse a la cola para mostrar cuántas visitas faltan por subir.
  useEffect(() => suscribir(setCola), []);

  // Mini-mapa: clic para fijar coordenada manual.
  // Se recrea cada vez que el div del mapa se monta (incluye volver desde la
  // pantalla de éxito). Al desmontar, se destruye el mapa de Leaflet para no
  // dejar una instancia muerta apuntando a un DOM que ya no existe.
  useEffect(() => {
    if (!L || !mapRef.current || guardada) return; // no montar bajo la pantalla de éxito
    if (mapaRef.current) return;                    // ya hay uno vivo
    const m = L.map(mapRef.current, { zoomControl: true }).setView([19.335, -99.14], 15);
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19 }).addTo(m);
    m.on("click", (e) => fijarCoord(e.latlng.lat, e.latlng.lng, "manual", null));
    mapaRef.current = m;
    setTimeout(() => { try { m.invalidateSize(); } catch {} }, 150);
    return () => {
      // Al desmontar el div (pantalla de éxito o salir), destruir el mapa.
      try { m.remove(); } catch {}
      mapaRef.current = null;
      marcadorRef.current = null;
    };
  }, [L, guardada]);

  const fijarCoord = useCallback((lat, lon, modo, precision) => {
    setCoord({ lat, lon, modo, precision });
    const m = mapaRef.current;
    if (m && L) {
      if (marcadorRef.current) marcadorRef.current.setLatLng([lat, lon]);
      else marcadorRef.current = L.marker([lat, lon]).addTo(m);
      m.setView([lat, lon], 16);
    }
    // La geografía en pantalla es SOLO informativa. Si hay señal, la mostramos;
    // si no, no pasa nada: el backend la deriva desde lat/lon cuando la visita sube.
    // La captura NUNCA se bloquea por esto.
    setGeo(null);
    fetch(`${API}/captura/geo?lat=${lat}&lon=${lon}`, { credentials: "include", headers: cabecera })
      .then((r) => r.json()).then((d) => { if (d.ok) setGeo(d.geo); }).catch(() => {});
  }, [L]);

  const usarGPS = () => {
    if (!navigator.geolocation) { setMsg({ tipo: "err", texto: "GPS no disponible" }); return; }
    navigator.geolocation.getCurrentPosition(
      (p) => fijarCoord(p.coords.latitude, p.coords.longitude, "gps", Math.round(p.coords.accuracy)),
      () => setMsg({ tipo: "err", texto: "No se pudo obtener el GPS" }),
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const agregarFotos = async (e) => {
    const files = [...e.target.files].slice(0, 3 - fotos.length);
    const nuevas = [];
    for (const f of files) { const d = await comprimir(f); if (d) nuevas.push(d); }
    setFotos((prev) => [...prev, ...nuevas].slice(0, 3));
    e.target.value = "";
  };

  // ¿El formulario está listo para guardar, según el flujo?
  const listoParaGuardar = (() => {
    if (vocero === null) return false; // «¿Eres vocero?» se contesta una vez
    if (!coord) return false;
    if (abrio === null) return false;
    if (abrio === false) {
      if (!motivoNa) return false;
      if (motivoNa === "otro" && !motivoNaOtro.trim()) return false;
      return true;
    }
    // abrió
    if (!resultado) return false;
    if (resultado === "rechazado") return true;
    if (resultado === "cancelado") return tiempoDialogo !== "";
    if (resultado === "efectivo") {
      return tiempoDialogo !== "" && duracionIdeal !== null && !!cq && !primeraFaltante(cq.definicion, resp);
    }
    return false;
  })();

  // Qué falta para poder guardar (guía al capturista y sirve para diagnosticar).
  const queFalta = (() => {
    if (vocero === null) return "contestar en «Tus datos» si eres vocero";
    if (!coord) return "fijar la ubicación";
    if (abrio === null) return "indicar si abrieron la puerta";
    if (abrio === false) {
      if (!motivoNa) return "el motivo";
      if (motivoNa === "otro" && !motivoNaOtro.trim()) return "describir el motivo";
      return "";
    }
    if (!resultado) return "el resultado del diálogo";
    if (resultado === "cancelado" && tiempoDialogo === "") return "el tiempo de diálogo";
    if (resultado === "efectivo") {
      if (tiempoDialogo === "") return "el tiempo de diálogo";
      if (duracionIdeal === null) return "si la duración fue la ideal";
      if (!cq) return "esperar a que cargue el cuestionario";
      const f = primeraFaltante(cq.definicion, resp);
      if (f) return `responder «${conCandidato(f.texto, cq.candidato_propio)}»`;
    }
    return "";
  })();
  // al instante) y la cola la sube cuando hay señal. El brigadista nunca pierde datos.
  const guardar = async () => {
    if (!listoParaGuardar || guardando) return;
    setGuardando(true); setMsg(null);
    const cand = candado ? await candado.verificar() : { ok: true }; // candado de GPS (8b)
    if (!cand.ok) { setMsg({ tipo: "err", texto: cand.mensaje }); setGuardando(false); return; }
    try {
      await encolar({
        endpoint: `${API}/captura/brigadeo`,
        cabecera: cabecera,
        etiqueta: `Inteligencia de campo · ${coord.lat.toFixed(4)}, ${coord.lon.toFixed(4)}`,
        payload: {
          lat: coord.lat, lon: coord.lon, gps: cand.gps,
          abrio,
          resultado: abrio ? resultado : undefined,
          motivo_na: abrio === false ? motivoNa : undefined,
          motivo_na_otro: (abrio === false && motivoNa === "otro") ? motivoNaOtro : undefined,
          tiempo_dialogo: (resultado === "cancelado" || resultado === "efectivo") ? tiempoDialogo : undefined,
          duracion_ideal: resultado === "efectivo" ? duracionIdeal : undefined,
          nombre: persona.nombre, apellido_pat: persona.apellido_pat, apellido_mat: persona.apellido_mat,
          direccion: persona.direccion, edad: persona.edad, telefono: persona.telefono, correo: persona.correo,
          cuestionario: resultado === "efectivo" && cq
            ? { version: cq.version, respuestas: respuestasVisibles(cq.definicion, resp) } : undefined,
          fotos,
          vocero: vocero === true,
          lider_brigada: liderBrigada,
          coordinador,
        },
      });
      setNCapturados((n) => n + 1);
      // Siempre "guardada": quedó en el teléfono, suba ahora o luego.
      setGuardada({ ok: true });
    } catch (e) {
      setMsg({ tipo: "err", texto: "No se pudo guardar en el teléfono. Intenta de nuevo." });
    } finally {
      setGuardando(false);
    }
  };

  function reiniciar() {
    setCoord(null); setGeo(null); setAbrio(null);
    setMotivoNa(""); setMotivoNaOtro(""); setResultado("");
    setTiempoDialogo(""); setDuracionIdeal(null);
    setPersona({ nombre: "", apellido_pat: "", apellido_mat: "", direccion: "", edad: "", telefono: "", correo: "" });
    setResp({}); setFotos([]);
    // «Tus datos» (vocero, líder, coordinador) se conservan: son de quien captura.
    // El marcador y el mapa se limpian solos: al mostrar la pantalla de éxito el
    // div del mapa se desmonta (cleanup del efecto), y al volver se recrea limpio.
  }

  const setP = (campo, v) => setPersona((p) => ({ ...p, [campo]: v }));

  // Pantalla de confirmación tras guardar: da certeza al brigadista y el botón para seguir.
  if (guardada) {
    return (
      <div className="cb-envo">
        <div className="cb-exito">
          <div className="cb-exito-check">✓</div>
          <h2 className="cb-exito-titulo">Visita guardada</h2>
          <p className="cb-exito-sub">{nCapturados} visitas hoy · se sincroniza sola</p>
          <button className="cb-guardar" onClick={() => { setGuardada(null); reiniciar(); }}>
            Capturar otra visita
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="cb-envo">
      <div className="cb-barra">
        <div className="cb-titulo">Inteligencia de campo</div>
        <div className="cb-barra-der">
          {cola?.pendientes > 0 && (
            <span className="cb-sync" title="Visitas esperando señal">
              ↑ {cola.pendientes} por subir
            </span>
          )}
          {cola?.errores > 0 && (
            <span className="cb-sync err" title="Visitas que no se pudieron subir">
              ⚠ {cola.errores}
            </span>
          )}
          <span className="cb-contador">{nCapturados} hoy</span>
        </div>
      </div>

      {avisoCq && (
        <div className="cb-aviso-cq" role="status">
          <span>{avisoCq}</span><button onClick={() => setAvisoCq(null)} aria-label="Cerrar">×</button>
        </div>
      )}

      {/* Tus datos: de quien captura (no del ciudadano). Se contestan una vez. */}
      <div className={"cb-tus" + (tusAbierto ? " abierto" : "")}>
        <button className="cb-tus-h" onClick={() => setTusAbierto((v) => !v)} aria-expanded={tusAbierto}>
          <span className="cb-tus-t">Tus datos</span>
          {!tusAbierto && (
            <span className="cb-tus-res">
              {coordinador || "Sin coordinador"} · {liderBrigada ? `Líder: ${liderBrigada}` : "Sin líder"} · {vocero === null ? "¿Vocero?" : vocero ? "Vocero" : "No vocero"}
            </span>
          )}
          <span className="cb-tus-fl">{tusAbierto ? "▾" : "Cambiar ▸"}</span>
        </button>
        {tusAbierto && (
          <div className="cb-tus-cuerpo">
            <label className="cb-lbl">Coordinador</label>
            <SelectorCoordinador coordinadores={coordinadores} valor={coordinador} onCambiar={setCoordinador} />
            <label className="cb-lbl">Líder de brigada</label>
            <input className="cb-input" value={liderBrigada}
              onChange={(e) => setLiderBrigada(e.target.value)} placeholder="Nombre del líder de brigada" />
            <label className="cb-lbl">¿Eres vocero?</label>
            <div className="cb-toggle">
              <button className={"cb-tg" + (vocero === true ? " on-si" : "")} onClick={() => setVocero(true)}>Sí</button>
              <button className={"cb-tg" + (vocero === false ? " on-no" : "")} onClick={() => setVocero(false)}>No</button>
            </div>
            {vocero !== null && <button className="cb-tus-listo" onClick={() => setTusAbierto(false)}>Listo</button>}
          </div>
        )}
      </div>

      <div ref={mapRef} className="cb-mapa" />

      {!coord && (
        <div className="cb-hint">
          Toca el botón <b>“Usar mi ubicación”</b> para empezar la captura, o marca el punto tocando el mapa.
        </div>
      )}

      <div className="cb-acciones">
        <button className="cb-gps" onClick={usarGPS}>📍 Usar mi ubicación (GPS)</button>
        <span className="cb-o">o toca el mapa</span>
      </div>

      {coord && (
        <div className="cb-geo">
          <div className="cb-geo-fila"><span>Ubicación</span><b>{coord.lat.toFixed(5)}, {coord.lon.toFixed(5)}</b></div>
          {geo ? (
            <>
              <div className="cb-geo-fila"><span>Sección</span><b>{geo.seccion ?? "—"}</b></div>
              {geo.colonia && <div className="cb-geo-fila"><span>Colonia</span><b>{geo.colonia}</b></div>}
            </>
          ) : (
            <div className="cb-geo-fila"><span>Sección</span><b className="cb-geo-pend">se calcula al subir</b></div>
          )}
        </div>
      )}

      {/* ¿Abrió? — primer nodo del flujo, solo tras fijar ubicación */}
      {coord && (
        <>
          <label className="cb-lbl">¿Abrieron la puerta?</label>
          <div className="cb-toggle">
            <button className={"cb-tg" + (abrio === true ? " on-si" : "")} onClick={() => setAbrio(true)}>Sí abrió</button>
            <button className={"cb-tg" + (abrio === false ? " on-no" : "")} onClick={() => setAbrio(false)}>No abrió</button>
          </div>
        </>
      )}

      {/* NO abrió → motivo */}
      {abrio === false && (
        <>
          <label className="cb-lbl">Motivo</label>
          <div className="cb-motivos">
            {MOTIVOS_NA.map((m) => (
              <button key={m.clave} className={"cb-motivo" + (motivoNa === m.clave ? " on" : "")}
                onClick={() => setMotivoNa(m.clave)}>{m.etiqueta}</button>
            ))}
          </div>
          {motivoNa === "otro" && (
            <textarea className="cb-textarea" maxLength={500} placeholder="Describe el motivo…"
              value={motivoNaOtro} onChange={(e) => setMotivoNaOtro(e.target.value)} />
          )}
        </>
      )}

      {/* SÍ abrió → resultado */}
      {abrio === true && (
        <>
          <label className="cb-lbl">Resultado del diálogo</label>
          <div className="cb-resultados">
            {RESULTADOS.map((r) => (
              <button key={r.clave} className={"cb-res" + (resultado === r.clave ? " on" : "")}
                style={resultado === r.clave ? { background: r.color, borderColor: r.color, color: "#fff" } : {}}
                onClick={() => setResultado(r.clave)}>{r.etiqueta}</button>
            ))}
          </div>
        </>
      )}

      {/* cancelado o efectivo → tiempo de diálogo */}
      {abrio === true && (resultado === "cancelado" || resultado === "efectivo") && (
        <>
          <label className="cb-lbl">Tiempo de diálogo (minutos)</label>
          <input className="cb-input" type="number" min="0" inputMode="numeric"
            value={tiempoDialogo} onChange={(e) => setTiempoDialogo(e.target.value)} placeholder="Ej. 5" />
        </>
      )}

      {/* efectivo → duración ideal */}
      {abrio === true && resultado === "efectivo" && (
        <>
          <label className="cb-lbl">¿La duración fue la ideal?</label>
          <div className="cb-toggle">
            <button className={"cb-tg" + (duracionIdeal === true ? " on-si" : "")} onClick={() => setDuracionIdeal(true)}>Sí</button>
            <button className={"cb-tg" + (duracionIdeal === false ? " on-no" : "")} onClick={() => setDuracionIdeal(false)}>No</button>
          </div>

          {/* datos de la persona */}
          <label className="cb-lbl">Datos de la persona</label>
          <div className="cb-persona">
            <input className="cb-input" placeholder="Nombre" value={persona.nombre} onChange={(e) => setP("nombre", e.target.value)} />
            <input className="cb-input" placeholder="Apellido paterno" value={persona.apellido_pat} onChange={(e) => setP("apellido_pat", e.target.value)} />
            <input className="cb-input" placeholder="Apellido materno" value={persona.apellido_mat} onChange={(e) => setP("apellido_mat", e.target.value)} />
            <input className="cb-input" placeholder="Dirección" value={persona.direccion} onChange={(e) => setP("direccion", e.target.value)} />
            <input className="cb-input" type="number" inputMode="numeric" placeholder="Edad" value={persona.edad} onChange={(e) => setP("edad", e.target.value)} />
            <input className="cb-input" type="tel" inputMode="tel" placeholder="Teléfono" value={persona.telefono} onChange={(e) => setP("telefono", e.target.value)} />
            <input className="cb-input" type="email" placeholder="Correo" value={persona.correo} onChange={(e) => setP("correo", e.target.value)} />
          </div>

          {/* Preguntas del cuestionario publicado de la campaña (8d) */}
          {cq ? (
            <FormularioCuestionario def={cq.definicion} resp={resp} candidato={cq.candidato_propio} catalogos={cq.catalogos}
              onCambio={(k, v) => setResp((p) => ({ ...p, [k]: v }))} />
          ) : <div className="cb-hint">Cargando las preguntas…</div>}

          {/* fotos */}
          <label className="cb-lbl">Fotos ({fotos.length}/3)</label>
          <div className="cb-fotos">
            {fotos.map((f, i) => (
              <div className="cb-foto" key={i}>
                <img src={f} alt={`Foto ${i + 1}`} />
                <button onClick={() => setFotos((p) => p.filter((_, j) => j !== i))}>×</button>
              </div>
            ))}
            {fotos.length < 3 && (
              <label className="cb-foto-add">+
                <input type="file" accept="image/*" capture="environment" multiple onChange={agregarFotos} hidden />
              </label>
            )}
          </div>
        </>
      )}


      {msg && <div className={"cb-msg " + (msg.tipo === "ok" ? "ok" : "err")}>{msg.texto}</div>}

      {!listoParaGuardar && coord && (
        <div className="cb-falta">Falta: {queFalta}</div>
      )}

      <button className="cb-guardar" disabled={!listoParaGuardar || guardando || candado?.bloqueado} onClick={guardar}>
        {guardando ? "Guardando…" : "Guardar visita"}
      </button>
    </div>
  );
}
