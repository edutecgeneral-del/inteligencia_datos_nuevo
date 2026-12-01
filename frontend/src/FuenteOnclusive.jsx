// FuenteOnclusive.jsx — Conexión de la campaña con Onclusive Social (Onclusive · O1).
// Va en Digital → Configuración. Solo el superusuario la edita (los demás ven el estado). La ingesta corre en el servidor (orquestador): trae las menciones del
// espacio de trabajo (todo menos X) y el clasificador las asigna a cada candidato con sus criterios.
import { useEffect, useState } from "react";
import { opcionesCampana } from "./campanaActiva.js";

const API = (import.meta.env.VITE_API_URL || "http://localhost:3001") + "/api/campana-config/onclusive";

async function pedir(ruta, metodo = "GET", cuerpo) {
  const r = await fetch(API + ruta, opcionesCampana({
    method: metodo,
    headers: cuerpo ? { "Content-Type": "application/json" } : undefined,
    body: cuerpo ? JSON.stringify(cuerpo) : undefined,
  }));
  let d = {};
  try { d = await r.json(); } catch { /* sin cuerpo */ }
  if (!r.ok || d.ok === false) throw new Error(d.error || `Error ${r.status}`);
  return d;
}
const FRECUENCIAS = [
  { min: 60, etiqueta: "Cada hora" }, { min: 180, etiqueta: "Cada 3 horas" }, { min: 360, etiqueta: "Cada 6 horas" },
  { min: 720, etiqueta: "Cada 12 horas" }, { min: 1440, etiqueta: "Una vez al día" },
];
const fechaHora = (v) => (v ? new Date(v).toLocaleString("es-MX", { dateStyle: "medium", timeStyle: "short" }) : "—");

export default function FuenteOnclusive({ onAviso }) {
  const [d, setD] = useState(null);
  const [f, setF] = useState(null);
  const [espacios, setEspacios] = useState(null);
  const [error, setError] = useState(null);
  const [ocupado, setOcupado] = useState(null);

  async function cargar() {
    try {
      const x = await pedir("");
      setD(x);
      const c = x.conexion;
      setF({
        cliente_codigo: c?.cliente_codigo || "", usuario: c?.usuario || "", contrasena: "",
        topic_id: c?.topic_id ?? "", frecuencia_min: c?.frecuencia_min ?? 360,
        desde: c?.desde ? String(c.desde).slice(0, 10) : "", activo: !!c?.activo,
      });
      if (c?.topic_id) setEspacios((e) => e || [{ id: c.topic_id, nombre: c.topic_nombre || `Espacio ${c.topic_id}` }]);
      setError(null);
    } catch (e) { setError(e.message); }
  }
  useEffect(() => { cargar(); }, []);

  if (error && !d) return <section className="cfc-sec"><div className="cfc-error">{error}</div></section>;
  if (!d || !f) return <section className="cfc-sec"><div className="cfc-vacio">Cargando…</div></section>;
  const c = d.conexion;
  const editable = d.puede_configurar;
  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value });

  async function probar() {
    setOcupado("probar"); setError(null);
    try {
      const x = await pedir("/probar", "POST", { cliente_codigo: f.cliente_codigo, usuario: f.usuario, contrasena: f.contrasena });
      setEspacios(x.espacios);
      if (x.espacios.length === 1 && !f.topic_id) setF((v) => ({ ...v, topic_id: x.espacios[0].id }));
      onAviso?.(`Conexión correcta: ${x.espacios.length} espacio(s) de trabajo`);
    } catch (e) { setError(e.message); } finally { setOcupado(null); }
  }
  async function guardar(e) {
    e.preventDefault(); setOcupado("guardar"); setError(null);
    try {
      await pedir("", "PUT", { ...f, topic_id: f.topic_id === "" ? null : Number(f.topic_id), frecuencia_min: Number(f.frecuencia_min) });
      await cargar(); onAviso?.("Conexión con Onclusive guardada");
    } catch (e2) { setError(e2.message); } finally { setOcupado(null); }
  }
  async function traerAhora() {
    setOcupado("traer"); setError(null);
    try { await pedir("/traer-ahora", "POST"); await cargar(); onAviso?.("Se traerá en la próxima vuelta del servidor (unos minutos)"); }
    catch (e) { setError(e.message); } finally { setOcupado(null); }
  }

  return (
    <section className="cfc-sec">
      <div className="cfc-sec-cab">
        <div>
          <h3>Fuente de datos: Onclusive Social</h3>
          <p>
            Trae las menciones del espacio de trabajo de Onclusive (noticias, Facebook, Instagram, TikTok, YouTube…; X no,
            porque Onclusive la entrega sin texto). Cada mención se asigna a un candidato con sus <b>criterios de búsqueda</b>{" "}
            (Configuración de campaña → Candidatos); lo que no es de ningún candidato se descarta. Varias campañas pueden usar
            la misma cuenta y el mismo espacio.
          </p>
        </div>
      </div>

      {!d.clave_servidor && (
        <div className="cfc-alerta">
          El servidor todavía no tiene la clave para guardar contraseñas (ONCLUSIVE_CLAVE en su .env). Sin ella no se puede guardar la conexión.
        </div>
      )}
      {d.resumen?.sin_criterio > 0 && (
        <div className="cfc-alerta">
          {d.resumen.sin_criterio === 1 ? "Un candidato no tiene" : `${d.resumen.sin_criterio} candidatos no tienen`} criterios de búsqueda:
          sus menciones se van a descartar hasta que se capturen.
        </div>
      )}

      {c && (
        <div className="cfc-estado">
          <div><span>Estado</span><b className={c.activo ? "on" : "off"}>{c.activo ? "Activa" : "Pausada"}</b></div>
          <div><span>Espacio</span><b>{c.topic_nombre || "—"}</b></div>
          <div><span>Última corrida</span><b>{fechaHora(c.ultima_corrida)}</b>
            {c.ultimo_mensaje && <small className={c.ultima_ok === false ? "mal" : ""}>{c.ultimo_mensaje}</small>}</div>
          <div><span>Próxima</span><b>{!c.activo ? "—" : c.proxima_corrida ? fechaHora(c.proxima_corrida) : "En la próxima vuelta"}</b></div>
          <div><span>Menciones asignadas</span><b>{(d.resumen?.clasificadas ?? 0).toLocaleString("es-MX")}</b>
            {d.resumen?.en_bandeja > 0 && <small>{d.resumen.en_bandeja.toLocaleString("es-MX")} por clasificar</small>}</div>
          {editable && c.activo && <button type="button" className="cfc-btn sec" disabled={!!ocupado} onClick={traerAhora}>Traer ahora</button>}
        </div>
      )}

      {!editable && (
        <p className="cfc-ayuda">{c ? "La conexión la configura el superusuario." : "Esta campaña aún no tiene conexión. La configura el superusuario."}</p>
      )}
      {editable && <form className="cfc-form" onSubmit={guardar}>
        <div className="cfc-grid">
          <label className="cfc-campo"><span>Código de cuenta (Onclusive)</span>
            <input value={f.cliente_codigo} onChange={set("cliente_codigo")} disabled={!editable} placeholder="p. ej. hc1" maxLength={40} required />
          </label>
          <label className="cfc-campo cfc-ancho"><span>Usuario (correo)</span>
            <input value={f.usuario} onChange={set("usuario")} disabled={!editable} autoComplete="off" maxLength={160} required />
          </label>
          <label className="cfc-campo cfc-ancho"><span>Contraseña</span>
            <input type="password" value={f.contrasena} onChange={set("contrasena")} disabled={!editable} autoComplete="new-password"
              placeholder={c ? "Guardada · escribe otra para cambiarla" : ""} />
          </label>
        </div>
        <p className="cfc-ayuda">Es el código de la cuenta contratada en Onclusive (no el cliente del tablero): aparece en la dirección al entrar, social.digimind.com/d/<b>código</b>/…</p>
        {editable && (
          <div className="cfc-acc cfc-izq">
            <button type="button" className="cfc-btn sec" disabled={!!ocupado || !f.cliente_codigo || !f.usuario} onClick={probar}>
              {ocupado === "probar" ? "Probando…" : "Probar conexión"}
            </button>
          </div>
        )}
        <div className="cfc-grid">
          <label className="cfc-campo cfc-ancho"><span>Espacio de trabajo</span>
            <select value={f.topic_id} onChange={set("topic_id")} disabled={!editable || !espacios}>
              <option value="">{espacios ? "Elige…" : "Prueba la conexión para ver los espacios"}</option>
              {(espacios || []).map((x) => <option key={x.id} value={x.id}>{x.nombre}</option>)}
            </select>
          </label>
          <label className="cfc-campo"><span>Actualizar</span>
            <select value={f.frecuencia_min} onChange={set("frecuencia_min")} disabled={!editable}>
              {(d.frecuencias || FRECUENCIAS).map((x) => <option key={x.min} value={x.min}>{x.etiqueta}</option>)}
            </select>
          </label>
          <label className="cfc-campo"><span>Primera carga desde</span>
            <input type="date" value={f.desde} onChange={set("desde")} disabled={!editable || !!c?.ultima_fecha_traida} />
          </label>
        </div>
        <p className="cfc-ayuda">
          {c?.ultima_fecha_traida
            ? `Ya se trajo hasta ${fechaHora(c.ultima_fecha_traida)}; cada corrida sigue desde ahí.`
            : "Sin fecha, la primera carga trae los últimos 7 días."}
        </p>
        <label className="cfc-check"><input type="checkbox" checked={f.activo} onChange={set("activo")} disabled={!editable} /> Conexión activa</label>
        {error && <div className="cfc-error">{error}</div>}
        {editable && (
          <div className="cfc-acc">
            <button className="cfc-btn" disabled={!!ocupado || !d.clave_servidor}>{ocupado === "guardar" ? "Guardando…" : "Guardar conexión"}</button>
          </div>
        )}
      </form>}
    </section>
  );
}
