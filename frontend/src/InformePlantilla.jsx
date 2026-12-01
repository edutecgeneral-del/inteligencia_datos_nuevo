// InformePlantilla.jsx — Plantilla de Word del informe del Tracker (bloque S2).
// Es de la campaña: de ella salen los estilos, el encabezado con logo, el pie y los márgenes del informe
// que se descarga desde Digital › Tracker de subcampañas. Cambiarla pide el permiso 'configurar'.
import { useEffect, useState } from "react";
import { opcionesCampana } from "./campanaActiva.js";
import "./ConfiguracionCampana.css";

const API = (import.meta.env.VITE_API_URL || "http://localhost:3001") + "/api/campana-config/informe-plantilla";

const aBase64 = (archivo) => new Promise((ok, mal) => {
  const r = new FileReader();
  r.onload = () => ok(String(r.result).split(",")[1] || "");
  r.onerror = () => mal(new Error("No se pudo leer el archivo"));
  r.readAsDataURL(archivo);
});

export default function InformePlantilla() {
  const [d, setD] = useState(null);
  const [error, setError] = useState(null);
  const [aviso, setAviso] = useState(null);
  const [subiendo, setSubiendo] = useState(false);

  async function cargar() {
    try {
      const r = await fetch(API, opcionesCampana());
      const j = await r.json();
      if (!r.ok || j.ok === false) throw new Error(j.error || `Error ${r.status}`);
      setD(j); setError(null);
    } catch (e) { setError(e.message); }
  }
  useEffect(() => { cargar(); }, []);

  async function subir(e) {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    if (!/\.docx$/i.test(f.name)) { setError("La plantilla debe ser un archivo de Word (.docx)"); return; }
    if (f.size > 5 * 1024 * 1024) { setError("La plantilla no puede pasar de 5 MB"); return; }
    setSubiendo(true); setError(null);
    try {
      const r = await fetch(API, opcionesCampana({ method: "PUT", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ nombre: f.name, archivo: await aBase64(f) }) }));
      const j = await r.json().catch(() => ({}));
      if (!r.ok || j.ok === false) throw new Error(j.error || `Error ${r.status}`);
      await cargar(); setAviso("Plantilla guardada"); setTimeout(() => setAviso(null), 3500);
    } catch (e2) { setError(e2.message); }
    setSubiendo(false);
  }
  async function descargar() {
    const r = await fetch(`${API}/archivo`, opcionesCampana());
    if (!r.ok) { setError("No se pudo descargar la plantilla"); return; }
    const url = URL.createObjectURL(await r.blob());
    const a = document.createElement("a"); a.href = url; a.download = d.plantilla.nombre; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }

  if (!d) return error ? <div className="cfc-error">{error}</div> : null;
  const p = d.plantilla;
  return (
    <section className="cfc-sec" aria-label="Plantilla del informe">
      {aviso && <div className="cfc-toast">{aviso}</div>}
      <div className="cfc-sec-cab">
        <div>
          <h3>Plantilla del informe</h3>
          <p>Documento de Word del que el informe del Tracker toma los estilos, el encabezado con logo, el pie y los márgenes.
            El contenido se arma con los datos del corte.</p>
        </div>
      </div>
      <div className="cfc-fila">
        {p ? <>
          <span className="cfc-nombre">{p.nombre}</span>
          <span className="cfc-tenue">{Math.round(p.bytes / 1024)} KB · {new Date(p.actualizado_en).toLocaleDateString("es-MX", { day: "numeric", month: "short", year: "numeric" })}{p.actualizado_por ? ` · ${p.actualizado_por}` : ""}</span>
          <button className="cfc-link" onClick={descargar}>Descargar</button>
        </> : <span className="cfc-tenue">Sin plantilla: el informe no se puede descargar hasta que subas una.</span>}
        {d.puede_configurar && (
          <label className="cfc-btn sec" style={{ marginLeft: "auto" }}>
            {subiendo ? "Subiendo…" : p ? "Cambiar plantilla" : "Subir plantilla"}
            <input type="file" accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document" hidden onChange={subir} disabled={subiendo} aria-label="Archivo de la plantilla" />
          </label>
        )}
      </div>
      {error && <div className="cfc-error">{error}</div>}
    </section>
  );
}
