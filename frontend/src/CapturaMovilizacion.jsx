// CapturaMovilizacion.jsx
// Pantalla de captura mobile-first del módulo MOVILIZACIÓN.
// Hereda el contexto (campaña/ámbito/secciones) del backend protegido — no se teclea nada libre.
// Flujo: elegir sección de jornada → por cada persona: coordenada (GPS o clic) → confirmar
// casilla → estatus → fotos → guardar. La sección se hereda de la jornada; sólo se confirma casilla.
import { useEffect, useRef, useState, useCallback } from "react";
import { useLeaflet } from "./useLeaflet.js";
import "./CapturaMovilizacion.css";

const API = (import.meta.env.VITE_API_URL || "http://localhost:3001") + "/api";
// Origen del backend, para prefijar rutas de fotos relativas si hiciera falta.
const ORIGEN = (import.meta.env.VITE_API_URL || "http://localhost:3001").replace(/\/api.*$/, "");

const ESTATUS = [
  { clave: "contactado",   etiqueta: "Contactado",   color: "#e0a52a" },
  { clave: "transportado", etiqueta: "Transportado", color: "#1F5D8A" },
  { clave: "confirmado",   etiqueta: "Confirmado",   color: "#2e9e5b" },
];

// Comprime una imagen de la cámara a JPEG (~1280px) para no subir 5 MB por foto.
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

export default function CapturaMovilizacion({ campanaId }) {
  const L = useLeaflet();
  const [ctx, setCtx] = useState(null);          // { campana_id, ambito_id, secciones[] }
  const [error, setError] = useState("");
  const [jornada, setJornada] = useState(null);  // { seccion_id, seccion }
  const cabecera = campanaId != null ? { "x-campana-id": String(campanaId) } : {};

  // Cargar el contexto de la jornada (secciones asignadas).
  useEffect(() => {
    let vivo = true;
    fetch(`${API}/captura/movilizacion/contexto`, { credentials: "include", headers: cabecera })
      .then((r) => r.json())
      .then((d) => { if (!vivo) return; if (d.ok) setCtx(d); else setError(d.error || "Sin acceso"); })
      .catch(() => vivo && setError("No se pudo cargar el contexto"));
    return () => { vivo = false; };
  }, [campanaId]);

  if (error) return <div className="cap-envo"><div className="cap-error">{error}</div></div>;
  if (!ctx) return <div className="cap-envo"><div className="cap-cargando">Cargando…</div></div>;

  // Paso 1: elegir la sección de jornada.
  if (!jornada) {
    return (
      <div className="cap-envo">
        <h2 className="cap-h">Iniciar jornada</h2>
        <p className="cap-sub">Elige la sección en la que vas a trabajar hoy.</p>
        <div className="cap-secs">
          {ctx.secciones.length === 0 && <div className="cap-vacio">No tienes secciones asignadas.</div>}
          {ctx.secciones.map((s) => (
            <button key={s.seccion_id} className={"cap-sec" + (s.es_principal ? " ppal" : "")}
              onClick={() => setJornada(s)}>
              Sección {s.seccion}{s.es_principal ? " ★" : ""}
            </button>
          ))}
        </div>
      </div>
    );
  }

  return (
    <Capturador L={L} ctx={ctx} jornada={jornada} cabecera={cabecera}
      onCambiarSeccion={() => setJornada(null)} />
  );
}

function Capturador({ L, ctx, jornada, cabecera, onCambiarSeccion }) {
  const mapRef = useRef(null);
  const mapaRef = useRef(null);
  const marcadorRef = useRef(null);
  const [coord, setCoord] = useState(null);        // { lat, lon, modo, precision }
  const [geo, setGeo] = useState(null);            // sección detectada
  const [casillas, setCasillas] = useState([]);
  const [casilla, setCasilla] = useState("");
  const [estatus, setEstatus] = useState("confirmado");
  const [fotos, setFotos] = useState([]);          // dataURLs
  const [guardando, setGuardando] = useState(false);
  const [msg, setMsg] = useState(null);            // { tipo, texto }
  const [nCapturados, setNCapturados] = useState(0);

  // Casillas de la sección de jornada.
  useEffect(() => {
    fetch(`${API}/captura/movilizacion/casillas/${jornada.seccion_id}`,
      { credentials: "include", headers: cabecera })
      .then((r) => r.json())
      .then((d) => { if (d.ok) setCasillas(d.casillas || []); })
      .catch(() => {});
  }, [jornada.seccion_id]);

  // Mini-mapa: clic para fijar coordenada manual.
  useEffect(() => {
    if (!L || mapaRef.current || !mapRef.current) return;
    const m = L.map(mapRef.current, { zoomControl: true }).setView([19.335, -99.14], 15);
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19 }).addTo(m);
    m.on("click", (e) => fijarCoord(e.latlng.lat, e.latlng.lng, "manual", null));
    mapaRef.current = m;
    setTimeout(() => { try { m.invalidateSize(); } catch {} }, 150);
  }, [L]);

  const fijarCoord = useCallback((lat, lon, modo, precision) => {
    setCoord({ lat, lon, modo, precision });
    const m = mapaRef.current;
    if (m && L) {
      if (marcadorRef.current) marcadorRef.current.setLatLng([lat, lon]);
      else marcadorRef.current = L.marker([lat, lon]).addTo(m);
      m.setView([lat, lon], 16);
    }
    // Derivar geografía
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

  const seccionDetectada = geo?.seccion ?? null;
  const difiere = seccionDetectada != null && Number(seccionDetectada) !== Number(jornada.seccion);

  const guardar = async () => {
    if (!coord) { setMsg({ tipo: "err", texto: "Fija la ubicación primero" }); return; }
    if (!casilla) { setMsg({ tipo: "err", texto: "Confirma la casilla" }); return; }
    setGuardando(true); setMsg(null);
    try {
      const r = await fetch(`${API}/captura/movilizacion`, {
        method: "POST", credentials: "include",
        headers: { "Content-Type": "application/json", ...cabecera },
        body: JSON.stringify({
          lat: coord.lat, lon: coord.lon, captura_modo: coord.modo, captura_precision: coord.precision,
          estatus, seccion_padron: jornada.seccion, seccion_confirmada: jornada.seccion_id,
          casilla_confirmada: casilla, fotos,
        }),
      });
      const d = await r.json();
      if (!d.ok) throw new Error(d.error || "Error al guardar");
      setNCapturados((n) => n + 1);
      setMsg({ tipo: "ok", texto: `Punto guardado (#${d.id})` });
      // Reset para el siguiente, conservando la sección de jornada.
      setCoord(null); setGeo(null); setCasilla(""); setEstatus("confirmado"); setFotos([]);
      if (marcadorRef.current && mapaRef.current) { mapaRef.current.removeLayer(marcadorRef.current); marcadorRef.current = null; }
    } catch (e) {
      setMsg({ tipo: "err", texto: e.message });
    } finally { setGuardando(false); }
  };

  return (
    <div className="cap-envo">
      <div className="cap-barra">
        <div>
          <div className="cap-jornada">Sección {jornada.seccion}</div>
          <div className="cap-contador">{nCapturados} capturados hoy</div>
        </div>
        <button className="cap-cambiar" onClick={onCambiarSeccion}>Cambiar</button>
      </div>

      <div ref={mapRef} className="cap-mapa" />

      <div className="cap-acciones">
        <button className="cap-gps" onClick={usarGPS}>📍 Usar mi ubicación (GPS)</button>
        <span className="cap-o">o toca el mapa</span>
      </div>

      {coord && (
        <div className="cap-geo">
          <div className="cap-geo-fila"><span>Ubicación</span><b>{coord.lat.toFixed(5)}, {coord.lon.toFixed(5)}</b></div>
          <div className="cap-geo-fila"><span>Sección detectada</span>
            <b className={difiere ? "cap-warn" : ""}>{seccionDetectada ?? "—"}</b></div>
          {difiere && <div className="cap-aviso">La sección detectada ({seccionDetectada}) no coincide con tu jornada ({jornada.seccion}). Se registrará en tu sección de jornada.</div>}
        </div>
      )}

      <label className="cap-lbl">Casilla donde vota</label>
      <select className="cap-select" value={casilla} onChange={(e) => setCasilla(e.target.value)}>
        <option value="">Selecciona la casilla…</option>
        {casillas.map((c) => (
          <option key={c.casilla_clave} value={c.casilla_clave}>
            {c.casilla_clave} · {c.tipo}{c.ubicacion ? ` — ${c.ubicacion}` : ""}
          </option>
        ))}
      </select>

      <label className="cap-lbl">Estatus</label>
      <div className="cap-estatus">
        {ESTATUS.map((s) => (
          <button key={s.clave} className={"cap-est" + (estatus === s.clave ? " on" : "")}
            style={estatus === s.clave ? { background: s.color, borderColor: s.color, color: "#fff" } : {}}
            onClick={() => setEstatus(s.clave)}>{s.etiqueta}</button>
        ))}
      </div>

      <label className="cap-lbl">Fotos ({fotos.length}/3)</label>
      <div className="cap-fotos">
        {fotos.map((f, i) => (
          <div className="cap-foto" key={i}>
            <img src={f} alt={`Foto ${i + 1}`} />
            <button onClick={() => setFotos((p) => p.filter((_, j) => j !== i))}>×</button>
          </div>
        ))}
        {fotos.length < 3 && (
          <label className="cap-foto-add">
            +
            <input type="file" accept="image/*" capture="environment" multiple onChange={agregarFotos} hidden />
          </label>
        )}
      </div>

      {msg && <div className={"cap-msg " + (msg.tipo === "ok" ? "ok" : "err")}>{msg.texto}</div>}

      <button className="cap-guardar" disabled={guardando || !coord || !casilla} onClick={guardar}>
        {guardando ? "Guardando…" : "Guardar punto"}
      </button>
    </div>
  );
}
