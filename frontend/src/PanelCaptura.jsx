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
  return <AppCaptura capturistaInicial={capturista} />;
}
