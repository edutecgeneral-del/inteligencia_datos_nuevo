// AppCaptura.jsx — contenedor de la app de captura de campo.
//
// Flujo paralelo al de la plataforma (no pasa por el Login usuario/contraseña).
// El capturista entra por CÓDIGO, y según sus módulos va a un lugar u otro:
//
//   sin sesión           → <AccesoCodigo>  (teclea su código)
//   con sesión, 1 módulo → captura de ese módulo (directo)
//   con sesión, N módulos→ <SelectorModulo> (elige qué capturar) → captura
//
// Al arrancar consulta /auth/me: si ya hay una sesión de capturista viva
// (cookie), la retoma sin volver a pedir el código.
import { useState, useEffect } from "react";
import AccesoCodigo from "./AccesoCodigo.jsx";
import CapturaBrigadeo from "./CapturaBrigadeo.jsx";
import CapturaMovilizacion from "./CapturaMovilizacion.jsx";
import CapturaActividades from "./CapturaActividades.jsx";
import CapturaDefensa from "./CapturaDefensa.jsx";
import { iniciarSincronizacion } from "./colaOffline.js";
import "./AppCaptura.css";
import { useCandado, AvisoCandado } from "./candadoGps.jsx";

const API = import.meta.env.VITE_API_URL || "http://localhost:3001";

// Pantalla de captura real por módulo. Ambas puertas (código y login) usan estas.
const PANTALLA_MODULO = {
  brigadeo: CapturaBrigadeo,
  movilizacion: CapturaMovilizacion,
  actividades: CapturaActividades,
  defensa: CapturaDefensa,
  // actividades, rutas, incidencias: se agregan conforme se construyan.
};

// Etiquetas legibles de los módulos de captura (para el selector).
const NOMBRE_MODULO = {
  brigadeo: "Inteligencia de campo",
  actividades: "Promoción del voto",
  movilizacion: "Movilización",
  rutas: "Rutas",
  incidencias: "Incidencias",
  defensa: "Defensa del voto",
};

// Metadatos para el selector: ícono (emoji) y descripción corta por módulo.
const META_MODULO = {
  brigadeo:     { icono: "🚪", desc: "Diálogos puerta a puerta" },
  actividades:  { icono: "📣", desc: "Perifoneo, lonas, eventos" },
  movilizacion: { icono: "🚐", desc: "Traslado el día de la jornada" },
  rutas:        { icono: "🗺️", desc: "Planeación de recorridos" },
  metas:        { icono: "🎯", desc: "Objetivos de campaña" },
  incidencias:  { icono: "⚠️", desc: "Reporte de incidencias" },
  defensa:      { icono: "🛡️", desc: "Tu casilla el día de la jornada" },
};

// Dos puertas, una sola app de captura:
//  • Puerta de CAMPO (código): se usa sin props → arranca en la pantalla de código.
//  • Puerta de PLATAFORMA (login): se le pasa `capturistaInicial` (contexto ya resuelto
//    desde la sesión del equipo) → salta la pantalla de código y muestra la captura.
// Todo lo demás (selector de módulo, pantallas de captura) es idéntico en ambas.
export default function AppCaptura({ capturistaInicial = null }) {
  const [capturista, setCapturista] = useState(capturistaInicial); // contexto del capturista
  const [modulos, setModulos] = useState(capturistaInicial?.modulos || []);
  const [moduloActivo, setModuloActivo] = useState(null); // siempre pasa por el selector
  const [verificando, setVerificando] = useState(!capturistaInicial);
  // Por qué se cerró la sesión de código (p. ej. la campaña se archivó en Administración).
  const [avisoSesion, setAvisoSesion] = useState(null);

  // Entró por login (contexto ya dado) → no hay que buscar nada.
  const modoLogin = !!capturistaInicial;

  // Candado de GPS (fase 8 · 8b): solo en la puerta de CAMPO (código). En el tablero no aplica.
  const candado = useCandado({ activo: !modoLogin && !!capturista, campanaId: capturista?.campana_id });
  // Al entrar a un módulo se vuelve a revisar la ubicación (el aviso queda al día de inmediato).
  const verificarCandado = candado.verificar;
  useEffect(() => { if (moduloActivo) verificarCandado(); }, [moduloActivo, verificarCandado]);

  // Arrancar la sincronización de la cola offline (reintento al volver señal,
  // periódico y al abrir). Sube visitas que quedaron pendientes de sesiones previas.
  useEffect(() => { iniciarSincronizacion(); }, []);

  // Solo la puerta de CAMPO consulta si hay sesión de código viva.
  useEffect(() => {
    if (modoLogin) return; // la puerta de login ya trae el contexto
    fetch(`${API}/api/acceso/me`, { credentials: "include" })
      .then((r) => r.json())
      .then((d) => {
        if (d.ok && d.capturista) {
          recibirCapturista(d.capturista, d.modulos || []);
        } else if (d.error) {
          setAvisoSesion(d.error);
        }
      })
      .catch(() => {})
      .finally(() => setVerificando(false));
  }, [modoLogin]);

  // Tras validar el código (o retomar sesión), guarda el contexto.
  // El capturista SIEMPRE pasa por el selector de módulo (aunque tenga uno solo),
  // porque las asignaciones cambian seguido y conviene que confirme qué va a capturar.
  function recibirCapturista(cap, mods) {
    setCapturista(cap);
    setModulos(mods);
    setModuloActivo(null); // siempre al selector
  }

  async function salir() {
    // En la puerta de campo, "salir" cierra la sesión de código y vuelve a la
    // pantalla del código. En la puerta de login, el equipo solo vuelve al selector
    // de módulo (no cerramos su sesión de plataforma desde aquí).
    if (modoLogin) { setModuloActivo(null); return; }
    try { await fetch(`${API}/api/acceso/salir`, { method: "POST", credentials: "include" }); }
    catch { /* limpiamos igual */ }
    setCapturista(null); setModulos([]); setModuloActivo(null);
  }

  if (verificando) {
    return <div className="cap-cargando">Cargando…</div>;
  }

  // 1) Sin contexto de capturista:
  //    • puerta de campo → pantalla de código.
  //    • puerta de login sin membresía de campaña → aviso (el equipo no usa código).
  if (!capturista) {
    if (modoLogin) {
      return <div className="cap-placeholder" style={{ margin: 20 }}>
        Tu usuario no tiene una membresía de campaña para capturar.
      </div>;
    }
    return <AccesoCodigo aviso={avisoSesion} onAcceso={(cap) => {
      recibirCapturista(cap, cap.modulos || []);
    }} />;
  }

  // 2) Con sesión pero sin módulo elegido → selector (siempre se muestra).
  if (!moduloActivo) {
    return (
      <SelectorModulo
        capturista={capturista}
        onElegir={setModuloActivo}
        onSalir={salir}
      />
    );
  }

  // 3) Con módulo elegido → la pantalla de captura real de ese módulo.
  const Pantalla = PANTALLA_MODULO[moduloActivo];
  return (
    <div className="cap-shell">
      <header className="cap-topbar">
        <span className="cap-modulo">{NOMBRE_MODULO[moduloActivo] || moduloActivo}</span>
        <span className="cap-quien">{capturista.nombre}</span>
        <button className="cap-salir" onClick={() => setModuloActivo(null)} aria-label="Volver">Volver</button>
      </header>
      <AvisoCandado candado={candado} />
      <div className="cap-cuerpo">
        {Pantalla
          ? <Pantalla campanaId={capturista.campana_id} candado={candado} />
          : <div className="cap-placeholder">
              La captura de <b>{NOMBRE_MODULO[moduloActivo] || moduloActivo}</b> aún no está disponible.
            </div>}
      </div>
    </div>
  );
}

// Selector de módulo. El perfil DESTACA su panel principal (tarjeta grande); los
// demás quedan bajo "¿te reasignaron?" porque la captura está abierta según el rol.
function SelectorModulo({ capturista, onElegir, onSalir }) {
  const [verOtros, setVerOtros] = useState(false);

  const catalogo = capturista.catalogo?.length
    ? capturista.catalogo
    : (capturista.modulos || []).map((c) => ({ clave: c, nombre: NOMBRE_MODULO[c] || c }));

  const principal = capturista.modulo_principal
    ? catalogo.find((m) => m.clave === capturista.modulo_principal)
    : null;
  const otros = catalogo.filter((m) => m.clave !== principal?.clave);

  const meta = (clave) => META_MODULO[clave] || { icono: "📋", desc: "" };

  return (
    <div className="cap-sel">
      <div className="cap-sel-card">
        <div className="cap-sel-saludo">
          <p className="cap-sel-hola">Hola, {capturista.nombre?.split(" ")[0]}</p>
          {capturista.campana && <p className="cap-sel-campana">{capturista.campana}</p>}
        </div>

        {principal ? (
          <>
            <p className="cap-sel-lbl">Tu asignación</p>
            <button className="cap-sel-principal" onClick={() => onElegir(principal.clave)}>
              <span className="cap-sel-p-icono">{meta(principal.clave).icono}</span>
              <span className="cap-sel-p-texto">
                <span className="cap-sel-p-nombre">{principal.nombre}</span>
                <span className="cap-sel-p-desc">{meta(principal.clave).desc}</span>
              </span>
              <span className="cap-sel-p-flecha">→</span>
            </button>

            {otros.length > 0 && (
              !verOtros ? (
                <button className="cap-sel-reasignado" onClick={() => setVerOtros(true)}>
                  <span>¿Te reasignaron hoy?</span>
                  <span className="cap-sel-reasignado-sub">Captura en otro panel</span>
                </button>
              ) : (
                <div className="cap-sel-otros">
                  <p className="cap-sel-lbl">Otros paneles</p>
                  {otros.map((m) => (
                    <button key={m.clave} className="cap-sel-item" onClick={() => onElegir(m.clave)}>
                      <span className="cap-sel-i-icono">{meta(m.clave).icono}</span>
                      <span className="cap-sel-i-texto">
                        <span className="cap-sel-i-nombre">{m.nombre}</span>
                        <span className="cap-sel-i-desc">{meta(m.clave).desc}</span>
                      </span>
                      <span className="cap-sel-i-flecha">→</span>
                    </button>
                  ))}
                </div>
              )
            )}
          </>
        ) : (
          <>
            <p className="cap-sel-lbl">¿Qué vas a capturar?</p>
            {catalogo.map((m) => (
              <button key={m.clave} className="cap-sel-item" onClick={() => onElegir(m.clave)}>
                <span className="cap-sel-i-icono">{meta(m.clave).icono}</span>
                <span className="cap-sel-i-texto">
                  <span className="cap-sel-i-nombre">{m.nombre}</span>
                  <span className="cap-sel-i-desc">{meta(m.clave).desc}</span>
                </span>
                <span className="cap-sel-i-flecha">→</span>
              </button>
            ))}
          </>
        )}

        <button className="cap-sel-salir" onClick={onSalir}>Salir</button>
      </div>
    </div>
  );
}
