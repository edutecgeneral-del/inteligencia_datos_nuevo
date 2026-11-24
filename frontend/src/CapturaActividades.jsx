// CapturaActividades.jsx — captura del módulo ACTIVIDADES (promoción del voto).
// Mobile-first. Hereda contexto (campaña/ámbito) de la sesión; geografía del GPS.
// Fecha y hora automáticas al guardar. Resistente a mala señal (cola offline).
// Fase 6: el catálogo dice la unidad de cada actividad, si pide cantidad (volantes, lonas, apoyos)
// y su dato opcional (duración del perifoneo, asistentes de la asamblea).
import { useEffect, useRef, useState, useCallback } from "react";
import { useLeaflet } from "./useLeaflet.js";
import { encolar, suscribir } from "./colaOffline.js";
import "./CapturaActividades.css";

const API = (import.meta.env.VITE_API_URL || "http://localhost:3001") + "/api";

// Selector de coordinador con filtrado conforme se escribe (typeahead).
// Reutilizable en cualquier panel de captura. Guarda el NOMBRE del coordinador elegido.
function SelectorCoordinador({ coordinadores, valor, onCambiar }) {
  const [texto, setTexto] = useState(valor || "");
  const [abierto, setAbierto] = useState(false);
  const filtrados = (() => {
    const q = texto.trim().toLowerCase();
    if (!q) return coordinadores;
    return coordinadores.filter((c) => c.nombre.toLowerCase().includes(q));
  })();
  return (
    <div className="ca-ta">
      <input className="ca-input" value={texto}
        placeholder="Escribe para buscar…"
        onChange={(e) => { setTexto(e.target.value); onCambiar(e.target.value); setAbierto(true); }}
        onFocus={() => setAbierto(true)}
        onBlur={() => setTimeout(() => setAbierto(false), 150)} />
      {abierto && filtrados.length > 0 && (
        <ul className="ca-ta-lista">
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

// Comprime una imagen a JPEG (~1280px), igual que brigadeo/movilización.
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

export default function CapturaActividades({ campanaId, candado }) {
  const L = useLeaflet();
  const [error, setError] = useState("");
  const cabecera = campanaId != null ? { "x-campana-id": String(campanaId) } : {};

  if (error) return <div className="ca-envo"><div className="ca-error">{error}</div></div>;
  if (!L) return <div className="ca-envo"><div className="ca-cargando">Cargando mapa…</div></div>;
  return <Capturador L={L} cabecera={cabecera} candado={candado} />;
}

function Capturador({ L, cabecera, candado }) {
  const mapRef = useRef(null);
  const mapaRef = useRef(null);
  const marcadorRef = useRef(null);

  const [coord, setCoord] = useState(null);
  const [geo, setGeo] = useState(null);
  const [tipos, setTipos] = useState([]);
  const [coordinadores, setCoordinadores] = useState([]);
  const [tipo, setTipo] = useState("");        // actividad_id
  const [cantidad, setCantidad] = useState("");
  const [duracion, setDuracion] = useState("");     // perifoneo: minutos (opcional)
  const [asistentes, setAsistentes] = useState(""); // asamblea: asistentes (opcional)
  const [liderEquipo, setLiderEquipo] = useState("");
  const [coordinador, setCoordinador] = useState("");
  const [notas, setNotas] = useState("");
  const [fotos, setFotos] = useState([]);
  const [guardando, setGuardando] = useState(false);
  const [guardada, setGuardada] = useState(null);
  const [nHoy, setNHoy] = useState(0);
  const [msg, setMsg] = useState(null);
  const [cola, setCola] = useState({ pendientes: 0, errores: 0 });

  useEffect(() => suscribir(setCola), []);

  // Catálogo de tipos de actividad.
  useEffect(() => {
    fetch(`${API}/captura/actividades/tipos`, { credentials: "include", headers: cabecera })
      .then((r) => r.json()).then((d) => { if (d.ok) setTipos(d.tipos || []); }).catch(() => {});
  }, []);

  // Lista de coordinadores (para el selector filtrable).
  useEffect(() => {
    fetch(`${API}/captura/coordinadores`, { credentials: "include", headers: cabecera })
      .then((r) => r.json()).then((d) => { if (d.ok) setCoordinadores(d.coordinadores || []); }).catch(() => {});
  }, []);

  // Mapa: clic para fijar coordenada; se recrea al volver de la pantalla de éxito.
  useEffect(() => {
    if (!L || !mapRef.current || guardada) return;
    if (mapaRef.current) return;
    const m = L.map(mapRef.current, { zoomControl: true }).setView([19.335, -99.14], 15);
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19 }).addTo(m);
    m.on("click", (e) => fijarCoord(e.latlng.lat, e.latlng.lng));
    mapaRef.current = m;
    setTimeout(() => { try { m.invalidateSize(); } catch {} }, 150);
    return () => { try { m.remove(); } catch {} mapaRef.current = null; marcadorRef.current = null; };
  }, [L, guardada]);

  const fijarCoord = useCallback((lat, lon) => {
    setCoord({ lat, lon });
    const m = mapaRef.current;
    if (m && L) {
      if (marcadorRef.current) marcadorRef.current.setLatLng([lat, lon]);
      else marcadorRef.current = L.marker([lat, lon]).addTo(m);
      m.setView([lat, lon], 16);
    }
    setGeo(null);
    fetch(`${API}/captura/geo?lat=${lat}&lon=${lon}`, { credentials: "include", headers: cabecera })
      .then((r) => r.json()).then((d) => { if (d.ok) setGeo(d.geo); }).catch(() => {});
  }, [L]);

  const usarGPS = () => {
    if (!navigator.geolocation) { setMsg({ tipo: "err", texto: "GPS no disponible" }); return; }
    navigator.geolocation.getCurrentPosition(
      (p) => fijarCoord(p.coords.latitude, p.coords.longitude),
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

  const listo = coord && tipo;
  const queFalta = !coord ? "fijar la ubicación" : !tipo ? "el tipo de actividad" : "";

  // Lo que pide la actividad elegida (catálogo; si el servidor aún no manda los campos de la
  // fase 6, el volanteo sigue pidiendo cantidad como antes).
  const tipoSel = tipos.find((t) => String(t.id) === tipo);
  const pideCantidad = tipoSel ? (tipoSel.pide_cantidad ?? tipoSel.clave === "volanteo") : false;
  const datoExtra = tipoSel?.dato_extra || null;

  const guardar = async () => {
    if (!listo || guardando) return;
    setGuardando(true); setMsg(null);
    const cand = candado ? await candado.verificar() : { ok: true }; // candado de GPS (8b)
    if (!cand.ok) { setMsg({ tipo: "err", texto: cand.mensaje }); setGuardando(false); return; }
    try {
      await encolar({
        endpoint: `${API}/captura/actividades`,
        cabecera,
        etiqueta: `Actividad · ${coord.lat.toFixed(4)}, ${coord.lon.toFixed(4)}`,
        payload: {
          lat: coord.lat, lon: coord.lon, gps: cand.gps,
          actividad_id: Number(tipo),
          // las que piden cantidad: la tecleada; las demás: 1. Los datos opcionales van vacíos si no se capturan.
          cantidad: pideCantidad ? (cantidad || 1) : 1,
          duracion_min: datoExtra === "duracion" && duracion !== "" ? Number(duracion) : null,
          asistentes: datoExtra === "asistentes" && asistentes !== "" ? Number(asistentes) : null,
          lider_equipo: liderEquipo, coordinador, notas, fotos,
        },
      });
      setNHoy((n) => n + 1);
      setGuardada({ ok: true });
    } catch {
      setMsg({ tipo: "err", texto: "No se pudo guardar. Intenta de nuevo." });
    } finally {
      setGuardando(false);
    }
  };

  function reiniciar() {
    setCoord(null); setGeo(null); setTipo(""); setCantidad(""); setDuracion(""); setAsistentes("");
    setLiderEquipo(""); setCoordinador(""); setNotas(""); setFotos([]);
  }

  if (guardada) {
    return (
      <div className="ca-envo">
        <div className="ca-exito">
          <div className="ca-exito-check">✓</div>
          <h2 className="ca-exito-titulo">Actividad guardada</h2>
          <p className="ca-exito-sub">{nHoy} actividades hoy · se sincroniza sola</p>
          <button className="ca-guardar" onClick={() => { setGuardada(null); reiniciar(); }}>
            Capturar otra
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="ca-envo">
      <div className="ca-barra">
        <div className="ca-titulo">Promoción del voto</div>
        <div className="ca-barra-der">
          {cola?.pendientes > 0 && <span className="ca-sync">↑ {cola.pendientes} por subir</span>}
          {cola?.errores > 0 && <span className="ca-sync err">⚠ {cola.errores}</span>}
          <span className="ca-contador">{nHoy} hoy</span>
        </div>
      </div>

      <div ref={mapRef} className="ca-mapa" />
      {!coord && (
        <div className="ca-hint">
          Toca el botón <b>“Usar mi ubicación”</b> para empezar la captura, o marca el punto tocando el mapa.
        </div>
      )}

      <div className="ca-acciones">
        <button className="ca-gps" onClick={usarGPS}>📍 Usar mi ubicación (GPS)</button>
        <span className="ca-o">o toca el mapa</span>
      </div>

      {coord && (
        <div className="ca-geo">
          <div className="ca-geo-fila"><span>Ubicación</span><b>{coord.lat.toFixed(5)}, {coord.lon.toFixed(5)}</b></div>
          {geo ? (
            <div className="ca-geo-fila"><span>Sección</span><b>{geo.seccion ?? "—"}</b></div>
          ) : (
            <div className="ca-geo-fila"><span>Sección</span><b className="ca-geo-pend">se calcula al subir</b></div>
          )}
        </div>
      )}

      {coord && (
        <>
          <label className="ca-lbl">Tipo de actividad</label>
          <div className="ca-tipos">
            {tipos.map((t) => (
              <button key={t.id} className={"ca-tipo" + (tipo === String(t.id) ? " on" : "")}
                onClick={() => setTipo(String(t.id))}>{t.nombre}{t.unidad && <small className="ca-tipo-u">{t.unidad}</small>}</button>
            ))}
          </div>

          {/* Cantidad solo en las actividades que la piden (volantes, lonas, apoyos); las demás cuentan 1 */}
          {pideCantidad && (
            <>
              <label className="ca-lbl" htmlFor="ca-cantidad">Cantidad de {tipoSel?.unidad || "volantes"}</label>
              <input id="ca-cantidad" className="ca-input" type="number" min="1" inputMode="numeric"
                value={cantidad} onChange={(e) => setCantidad(e.target.value.replace(/\D/g, ""))} placeholder="Ej. 200" />
            </>
          )}
          {datoExtra === "duracion" && (
            <>
              <label className="ca-lbl" htmlFor="ca-duracion">Duración del recorrido en minutos (opcional)</label>
              <input id="ca-duracion" className="ca-input" type="number" min="1" max="1440" inputMode="numeric"
                value={duracion} onChange={(e) => setDuracion(e.target.value.replace(/\D/g, ""))} placeholder="Ej. 90" />
            </>
          )}
          {datoExtra === "asistentes" && (
            <>
              <label className="ca-lbl" htmlFor="ca-asistentes">Asistentes (opcional)</label>
              <input id="ca-asistentes" className="ca-input" type="number" min="0" inputMode="numeric"
                value={asistentes} onChange={(e) => setAsistentes(e.target.value.replace(/\D/g, ""))} placeholder="Déjalo vacío si no se pudo contar" />
            </>
          )}

          <label className="ca-lbl">Líder de equipo</label>
          <input className="ca-input" value={liderEquipo} onChange={(e) => setLiderEquipo(e.target.value)} placeholder="Nombre del líder de equipo" />

          <label className="ca-lbl">Coordinador</label>
          <SelectorCoordinador coordinadores={coordinadores} valor={coordinador} onCambiar={setCoordinador} />

          <label className="ca-lbl">Notas (opcional)</label>
          <textarea className="ca-textarea" maxLength={500} value={notas}
            onChange={(e) => setNotas(e.target.value)} placeholder="Observaciones…" />

          <label className="ca-lbl">Fotos ({fotos.length}/3)</label>
          <div className="ca-fotos">
            {fotos.map((f, i) => (
              <div className="ca-foto" key={i}>
                <img src={f} alt={`Foto ${i + 1}`} />
                <button onClick={() => setFotos((p) => p.filter((_, j) => j !== i))}>×</button>
              </div>
            ))}
            {fotos.length < 3 && (
              <label className="ca-foto-add">+
                <input type="file" accept="image/*" capture="environment" multiple onChange={agregarFotos} hidden />
              </label>
            )}
          </div>
        </>
      )}

      {msg && <div className={"ca-msg " + (msg.tipo === "ok" ? "ok" : "err")}>{msg.texto}</div>}
      {!listo && coord && <div className="ca-falta">Falta: {queFalta}</div>}

      <button className="ca-guardar" disabled={!listo || guardando || candado?.bloqueado} onClick={guardar}>
        {guardando ? "Guardando…" : "Guardar actividad"}
      </button>
    </div>
  );
}
