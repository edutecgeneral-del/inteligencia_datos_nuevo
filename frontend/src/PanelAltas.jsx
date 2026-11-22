// PanelAltas.jsx — módulo de administración de capturistas (dentro de la plataforma).
// Pestañas: Directorio (lista con búsqueda + filtros), Carga masiva (CSV), Alta individual y
// Representantes (cobertura de casillas para la defensa del voto).
// Solo para roles con permiso 'dar_alta' (coordinador/admin).
//
// Dos cosas se resuelven al montar, ambas contra la sesión (fuente de verdad = backend):
//   1) la campaña activa (el middleware la exige por cabecera 'x-campana-id')
//   2) si el usuario puede dar de alta (si el backend niega, mostramos "sin acceso")
import { useEffect, useState } from "react";
import DirectorioCapturistas from "./DirectorioCapturistas.jsx";
import CargaMasivaCSV from "./CargaMasivaCSV.jsx";
import AltaIndividual from "./AltaIndividual.jsx";
import RepresentantesCobertura from "./RepresentantesCobertura.jsx";
import "./PanelAltas.css";

const API = import.meta.env.VITE_API_URL || "http://localhost:3001";

const PESTANAS = [
  { clave: "directorio", nombre: "Directorio" },
  { clave: "csv",        nombre: "Carga masiva (CSV)" },
  { clave: "individual", nombre: "Alta individual" },
  { clave: "representantes", nombre: "Representantes de casilla" },
];

export default function PanelAltas({ campanaId: campanaProp, contexto }) {
  const [pestana, setPestana] = useState("directorio");
  const [version, setVersion] = useState(0);
  const refrescar = () => setVersion((v) => v + 1);

  const [campanaId, setCampanaId] = useState(
    campanaProp ?? contexto?.membresias?.[0]?.campana_id ?? contexto?.campana_id ?? null
  );
  const [estado, setEstado] = useState("cargando"); // cargando | ok | sin-acceso | sin-campana

  // Resolver campaña (si falta) y verificar permiso, ambos contra la sesión.
  useEffect(() => {
    let vivo = true;
    async function preparar() {
      // 1) Campaña
      let cid = campanaId;
      if (cid == null) {
        try {
          const d = await (await fetch(`${API}/api/acceso/me`, { credentials: "include" })).json();
          if (d.ok && d.capturista?.campana_id) cid = d.capturista.campana_id;
        } catch {}
        if (!vivo) return;
        if (cid == null) { setEstado("sin-campana"); return; }
        setCampanaId(cid);
      }
      // 2) Permiso: pedimos la lista; si el backend responde 403, no hay acceso.
      try {
        const r = await fetch(`${API}/api/capturistas`, {
          credentials: "include", headers: { "x-campana-id": String(cid) },
        });
        if (!vivo) return;
        if (r.status === 403) { setEstado("sin-acceso"); return; }
        setEstado("ok");
      } catch {
        if (vivo) setEstado("ok"); // error de red: dejamos entrar y que cada pestaña maneje
      }
    }
    preparar();
    return () => { vivo = false; };
  }, []);

  if (estado === "cargando") {
    return <div className="alt-envo"><div className="dir-vacio">Cargando…</div></div>;
  }
  if (estado === "sin-campana") {
    return <div className="alt-envo">
      <div className="dir-error">No se pudo determinar la campaña activa de tu sesión.</div>
    </div>;
  }
  if (estado === "sin-acceso") {
    return <div className="alt-envo">
      <div className="alt-sin-acceso">
        <div className="alt-sin-acceso-icono">🔒</div>
        <div className="alt-sin-acceso-tit">Sin acceso</div>
        <p>Este módulo es para coordinadores y administradores. Tu rol no puede dar de alta capturistas.</p>
      </div>
    </div>;
  }

  return (
    <div className="alt-envo">
      <div className="alt-tabs">
        {PESTANAS.map((p) => (
          <button key={p.clave}
            className={"alt-tab" + (pestana === p.clave ? " on" : "")}
            onClick={() => setPestana(p.clave)}>
            {p.nombre}
          </button>
        ))}
      </div>

      <div className="alt-cuerpo">
        {pestana === "directorio" && <DirectorioCapturistas campanaId={campanaId} version={version} />}
        {pestana === "csv" && <CargaMasivaCSV campanaId={campanaId} onAltas={refrescar} />}
        {pestana === "individual" && <AltaIndividual campanaId={campanaId} onAlta={refrescar} />}
        {pestana === "representantes" && <RepresentantesCobertura campanaId={campanaId} version={version} />}
      </div>
    </div>
  );
}
