// AltaIndividual.jsx — dar de alta a una persona (uno por uno).
// Modelo de jerarquía: eliges el ROL (de los que tu nivel puede crear, vía
// /roles-asignables). Las SECCIONES solo aplican al capturista (coordinador/admin
// son del ámbito completo). La pertenencia se ancla sola al creador en el backend.
// CASILLAS (opcional, solo capturista): las que representa el día de la jornada.
// Una casilla = representante de casilla; varias = representante general.
import { useEffect, useState } from "react";

const API = (import.meta.env.VITE_API_URL || "http://localhost:3001") + "/api";

// Nombre legible de cada rol (fallback si el backend no manda nombre).
const NOMBRE_ROL = {
  capturista: "Capturista",
  coordinador: "Coordinador",
  admin_cliente: "Administrador",
  cliente: "Cliente",
};

export default function AltaIndividual({ campanaId, onAlta }) {
  const vacio = { nombre: "", apellido_pat: "", apellido_mat: "", telefono: "", correo: "", rol: "", secciones: "", casillas: "" };
  const [f, setF] = useState(vacio);
  const [roles, setRoles] = useState([]);       // roles que puedo crear
  const [cargandoRoles, setCargandoRoles] = useState(true);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState("");
  const [alta, setAlta] = useState(null);
  const cabecera = campanaId != null ? { "x-campana-id": String(campanaId) } : {};

  // Cargar los roles asignables según mi nivel.
  useEffect(() => {
    fetch(`${API}/roles-asignables`, { credentials: "include", headers: cabecera })
      .then((r) => r.json())
      .then((d) => {
        if (d.ok) {
          setRoles(d.roles || []);
          // Preseleccionar el rol más bajo (capturista suele ser el último).
          const def = d.roles?.[d.roles.length - 1]?.clave || "";
          setF((p) => ({ ...p, rol: def }));
        }
      })
      .catch(() => {})
      .finally(() => setCargandoRoles(false));
  }, [campanaId]);

  const set = (k, v) => setF((p) => ({ ...p, [k]: v }));
  const esCapturista = f.rol === "capturista";
  const listo = f.nombre.trim() && f.apellido_pat.trim() && f.rol;

  const guardar = async () => {
    if (!listo || guardando) return;
    setGuardando(true); setError("");
    try {
      // Solo mandamos secciones si es capturista.
      const cuerpo = {
        nombre: f.nombre, apellido_pat: f.apellido_pat, apellido_mat: f.apellido_mat,
        telefono: f.telefono, correo: f.correo, rol: f.rol,
        secciones: esCapturista ? f.secciones : "",
        casillas: esCapturista ? f.casillas : "",
      };
      const r = await fetch(`${API}/alta-individual`, {
        method: "POST", credentials: "include",
        headers: { "Content-Type": "application/json", ...cabecera },
        body: JSON.stringify(cuerpo),
      });
      const d = await r.json();
      if (!d.ok) { setError(d.error || "No se pudo dar de alta"); return; }
      setAlta({ codigo: d.codigo, nombre: d.nombre, alcance: d.alcance, rol: f.rol,
                acceso: d.acceso_tablero || null });   // usuario/contraseña del tablero (fase 1)
      onAlta?.();
    } catch {
      setError("No se pudo conectar con el servidor");
    } finally {
      setGuardando(false);
    }
  };

  if (alta) {
    return (
      <div className="ind-exito">
        <div className="ind-exito-check">✓</div>
        <div className="ind-exito-nombre">{alta.nombre}</div>
        <div className="ind-exito-rol">{NOMBRE_ROL[alta.rol] || alta.rol}</div>
        <div className="ind-exito-lbl">Código de acceso</div>
        <div className="ind-codigo">{alta.codigo}</div>
        <div className="ind-alcance">{alta.alcance}</div>
        {alta.acceso && <CredencialesTablero acceso={alta.acceso} />}
        <button className="ind-otro" onClick={() => { setAlta(null); setF((p) => ({ ...vacio, rol: p.rol })); }}>
          Dar de alta a otro
        </button>
      </div>
    );
  }

  return (
    <div className="ind">
      <div className="ind-grid">
        <input className="ind-input" placeholder="Nombre *" value={f.nombre} onChange={(e) => set("nombre", e.target.value)} />
        <input className="ind-input" placeholder="Apellido paterno *" value={f.apellido_pat} onChange={(e) => set("apellido_pat", e.target.value)} />
        <input className="ind-input" placeholder="Apellido materno" value={f.apellido_mat} onChange={(e) => set("apellido_mat", e.target.value)} />
        <input className="ind-input" type="tel" placeholder="Teléfono" value={f.telefono} onChange={(e) => set("telefono", e.target.value)} />
        <input className="ind-input" type="email" placeholder="Correo (opcional)" value={f.correo} onChange={(e) => set("correo", e.target.value)} />
        <select className="ind-input" value={f.rol} onChange={(e) => set("rol", e.target.value)} disabled={cargandoRoles}>
          {cargandoRoles && <option>Cargando roles…</option>}
          {!cargandoRoles && roles.length === 0 && <option value="">Sin roles disponibles</option>}
          {roles.map((r) => (
            <option key={r.clave} value={r.clave}>{r.nombre || NOMBRE_ROL[r.clave] || r.clave}</option>
          ))}
        </select>
      </div>

      {/* Secciones: solo para capturista (coordinador/admin = ámbito completo) */}
      {esCapturista && (
        <>
          <label className="ind-lbl">Secciones (opcional)</label>
          <input className="ind-input full" placeholder="Ej. 349-352 o 349,360-365 · vacío = todo el ámbito"
            value={f.secciones} onChange={(e) => set("secciones", e.target.value)} />
          <label className="ind-lbl" htmlFor="ind-casillas">Casillas que representa (opcional)</label>
          <input id="ind-casillas" className="ind-input full" placeholder="Ej. 398-B · 398-B, 399-C1 · 398 (toda la sección)"
            value={f.casillas} onChange={(e) => set("casillas", e.target.value)} />
          <div className="ind-nota">
            Solo para el día de la jornada. <b>Una casilla</b> = representante de casilla;
            <b> varias</b> = representante general. Vacío = no es representante.
          </div>
        </>
      )}
      {!esCapturista && f.rol && (
        <div className="ind-nota">Este rol abarca todo el ámbito (sin secciones específicas).</div>
      )}

      {error && <div className="ind-error">{error}</div>}

      <button className="ind-guardar" onClick={guardar} disabled={!listo || guardando}>
        {guardando ? "Dando de alta…" : "Dar de alta y generar código"}
      </button>
    </div>
  );
}

// Usuario y contraseña para entrar al tablero (coordinadores y admins de cliente).
// Se muestran una sola vez: el sistema solo guarda la contraseña cifrada.
export function CredencialesTablero({ acceso }) {
  return (
    <div className="ind-cred">
      <div className="ind-exito-lbl">Acceso al tablero</div>
      <div className="ind-cred-fila"><span>Usuario</span><code>{acceso.usuario}</code></div>
      <div className="ind-cred-fila"><span>Contraseña</span><code>{acceso.password}</code></div>
      <div className="ind-cred-nota">
        Anótala y entrégasela a la persona: no se podrá volver a ver. Si se pierde, genera una
        nueva desde el Directorio (botón 🔑).
      </div>
    </div>
  );
}
