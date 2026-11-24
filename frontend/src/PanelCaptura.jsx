// PanelCaptura.jsx — puerta de captura DENTRO de la plataforma (acceso por login).
//
// Antes tenía sus propias pestañas. Ahora es un cascarón delgado: muestra la MISMA
// app de captura que usan los brigadistas en campo (AppCaptura), para no mantener dos
// navegaciones distintas. La única diferencia es la puerta de entrada:
//   • campo  → AppCaptura sin props (pide código).
//   • aquí   → AppCaptura con el contexto del capturista ya resuelto desde la sesión.
//
// El contexto se resuelve con /api/acceso/me, el mismo endpoint que la app de campo:
// lee la cookie de sesión (la del equipo, en este caso) y devuelve la membresía de
// campaña con sus módulos. Así ambas puertas obtienen el capturista con idéntico formato.
import { useEffect, useState } from "react";
import AppCaptura from "./AppCaptura.jsx";
import { opcionesCampana } from "./campanaActiva.js";
import "./PanelCaptura.css";

const API = import.meta.env.VITE_API_URL || "http://localhost:3001";

export default function PanelCaptura() {
  const [capturista, setCapturista] = useState(null);
  const [verificando, setVerificando] = useState(true);

  useEffect(() => {
    // Fase 1: con la campaña elegida en el tablero (x-campana-id), el contexto de
    // captura es el de esa campaña y no el de la membresía más reciente.
    fetch(`${API}/api/acceso/me`, opcionesCampana())
      .then((r) => r.json())
      .then((d) => { if (d.ok && d.capturista) setCapturista(d.capturista); })
      .catch(() => {})
      .finally(() => setVerificando(false));
  }, []);

  if (verificando) return <div className="pcap-vacio">Cargando captura…</div>;

  if (!capturista) {
    return (
      <div className="pcap-vacio">
        Tu usuario no tiene permiso para capturar en esta campaña.
      </div>
    );
  }

  // Misma app de campo, con el contexto ya resuelto desde la sesión del equipo.
  return (
    <>
      <RevisionCandado />
      <AppCaptura capturistaInicial={capturista} />
    </>
  );
}

// Capturas de la app de campo que el servidor ubicó FUERA del ámbito aunque el teléfono las
// había validado (candado de GPS, fase 8 · 8b). Quedan aquí para que un coordinador o el
// administrador las acepte (se registran tal cual) o las descarte. Solo lo ve quien puede editar.
function RevisionCandado() {
  const [datos, setDatos] = useState(null);
  const [abierto, setAbierto] = useState(false);
  const [ocupado, setOcupado] = useState(null);
  const [msg, setMsg] = useState(null);
  const cargar = () => fetch(`${API}/api/captura/revision`, opcionesCampana())
    .then((r) => (r.ok ? r.json() : null)).then((d) => setDatos(d?.ok ? d : null)).catch(() => setDatos(null));
  useEffect(() => { cargar(); }, []);
  if (!datos || !datos.revision.length) return null;

  const decidir = async (fila, accion) => {
    if (accion === "descartar" && !window.confirm("¿Descartar esta captura? No se guardará.")) return;
    setOcupado(fila.id); setMsg(null);
    try {
      const op = opcionesCampana();
      const r = await fetch(`${API}/api/captura/revision/${fila.id}/${accion}`, {
        ...op, method: "POST", headers: { ...(op.headers || {}), "Content-Type": "application/json" } });
      const d = await r.json();
      if (!d.ok) throw new Error(d.error || "No se pudo");
      setMsg({ tipo: "ok", texto: accion === "aceptar" ? "Captura registrada" : "Captura descartada" });
      await cargar();
    } catch (e) { setMsg({ tipo: "err", texto: e.message }); } finally { setOcupado(null); }
  };
  const fecha = (f) => (f ? new Date(f).toLocaleString("es-MX", { dateStyle: "short", timeStyle: "short" }) : "—");
  const dist = (m) => (m == null ? "—" : m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${Math.round(m)} m`);

  return (
    <div className="pcap-rev">
      <button className="pcap-rev-h" onClick={() => setAbierto((v) => !v)} aria-expanded={abierto}>
        <span>Capturas fuera del ámbito por revisar</span>
        <span className={"pcap-rev-n" + (datos.pendientes ? "" : " cero")}>{datos.pendientes}</span>
        <span className="pcap-rev-fl">{abierto ? "▾" : "▸"}</span>
      </button>
      {abierto && (
        <div className="pcap-rev-cuerpo">
          <p className="pcap-rev-ayuda">
            El teléfono las validó dentro del ámbito, pero el servidor las ubicó fuera (más allá de la tolerancia de 500 m).
            Si las aceptas se registran tal como llegaron; si las descartas no se guardan.
          </p>
          {msg && <div className={"pcap-rev-msg " + msg.tipo}>{msg.texto}</div>}
          <table className="pcap-rev-tabla">
            <thead><tr><th>Módulo</th><th>Capturista</th><th>Capturada</th><th>Fuera por</th><th>Precisión GPS</th><th>Estado</th><th></th></tr></thead>
            <tbody>
              {datos.revision.map((f) => (
                <tr key={f.id}>
                  <td>{f.modulo_nombre}{f.es_prueba && <span className="pcap-rev-prueba">simulacro</span>}</td>
                  <td>{f.capturista || "—"}</td>
                  <td>{fecha(f.capturado_en || f.recibido_en)}</td>
                  <td>{dist(f.distancia_m)}</td>
                  <td>{f.precision_m != null ? `±${Math.round(f.precision_m)} m` : "—"}</td>
                  <td>{f.estado === "pendiente" ? "Pendiente" : f.estado === "aceptada" ? `Aceptada${f.revisado_por ? ` · ${f.revisado_por}` : ""}` : `Descartada${f.revisado_por ? ` · ${f.revisado_por}` : ""}`}</td>
                  <td className="pcap-rev-acc">
                    {f.estado === "pendiente" && (<>
                      <a href={`https://www.google.com/maps?q=${f.lat},${f.lon}`} target="_blank" rel="noreferrer">Ver punto</a>
                      <button disabled={ocupado === f.id} onClick={() => decidir(f, "aceptar")}>Aceptar</button>
                      <button className="sec" disabled={ocupado === f.id} onClick={() => decidir(f, "descartar")}>Descartar</button>
                    </>)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
