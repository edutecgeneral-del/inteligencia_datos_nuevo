// PanelBrigadeo.jsx — panel derecho de la capa de brigadeo (puerta a puerta).
// Selector de calendario (afecta mapa, métricas y tabla vía onFecha) + 3 sub-vistas
// conmutables (Resumen / Diálogos / Contactos y opinión) para no desbordar el panel.
import { useEffect, useState } from "react";
import "./PanelBrigadeo.css";

const API = (import.meta.env.VITE_API_URL || "http://localhost:3001") + "/api";
const nf = (v) => (v == null ? "—" : Number(v).toLocaleString("es-MX"));
const pf = (v) => (v == null ? "—" : `${Number(v)}%`);

// Tarjeta de cifra. 'tono' pinta el valor (para % que abrieron, avance, etc.).
function Cifra({ valor, etiqueta, tono, ancho }) {
  return (
    <div className={"bd-cifra" + (ancho ? " ancho" : "")}>
      <div className="bd-cifra-n" style={tono ? { color: tono } : undefined}>{valor}</div>
      <div className="bd-cifra-l">{etiqueta}</div>
    </div>
  );
}

// Barras horizontales con la cifra parte/total (%) DENTRO de la barra (o afuera si es corta).
// Total = suma de las barras de esa gráfica.
function Barras({ datos, colorDe }) {
  const total = datos.reduce((a, d) => a + d.valor, 0);
  const max = Math.max(1, ...datos.map((d) => d.valor));
  return (
    <div className="bd-barras">
      {datos.map((d) => {
        const pct = total > 0 ? Math.round((100 * d.valor) / total) : 0;
        const w = (100 * d.valor) / max;
        const dentro = w >= 42; // ¿cabe el texto dentro?
        const texto = `${nf(d.valor)}/${nf(total)} (${pct}%)`;
        return (
          <div className="bd-barra-fila" key={d.clave}>
            <span className="bd-barra-lbl">{d.etiqueta}</span>
            <div className="bd-barra-track">
              <div className="bd-barra" style={{ width: `${w}%`, background: colorDe(d.clave) }}>
                {dentro && <span className="bd-barra-txt dentro">{texto}</span>}
              </div>
              {!dentro && <span className="bd-barra-txt fuera">{texto}</span>}
            </div>
          </div>
        );
      })}
    </div>
  );
}

const COLOR_DUR = { menos_4: "#e0a52a", ideal: "#2e9e5b", mas_7: "#d1434a" };
const COLOR_EDAD = { jovenes: "#4FA3E3", adultos: "#7C6BB0", mayores: "#C86B9C" };
const COLOR_OPI = { positiva: "#2e9e5b", regular: "#e0a52a", negativa: "#d1434a", no_sabe: "#9aa0a6" };
const COLOR_CONTACTO = { ambos: "#1F5D8A", solo_tel: "#4FA3E3", solo_correo: "#7C6BB0", ninguno: "#c2c7cf" };

export default function PanelBrigadeo({ ambito, fecha, onFecha }) {
  const [m, setM] = useState(null);       // métricas
  const [g, setG] = useState(null);       // gráficas
  const [fechas, setFechas] = useState([]);
  const [vista, setVista] = useState("resumen");
  const [cargando, setCargando] = useState(true);

  // Fechas disponibles (una vez).
  useEffect(() => {
    fetch(`${API}/geoportal/brigadeo-fechas?ambito=${ambito}`)
      .then((r) => r.json()).then((d) => d.ok && setFechas(d.fechas || [])).catch(() => {});
  }, [ambito]);

  // Métricas + gráficas, re-cargando cuando cambia la fecha.
  useEffect(() => {
    setCargando(true);
    const qf = fecha ? `&fecha=${fecha}` : "";
    Promise.all([
      fetch(`${API}/geoportal/brigadeo-metricas?ambito=${ambito}${qf}`).then((r) => r.json()),
      fetch(`${API}/geoportal/brigadeo-graficas?ambito=${ambito}${qf}`).then((r) => r.json()),
    ]).then(([dm, dg]) => {
      if (dm.ok) setM(dm.metricas);
      if (dg.ok) setG(dg.graficas);
    }).catch(() => {}).finally(() => setCargando(false));
  }, [ambito, fecha]);

  // Color del % que abrieron (verde alto, rojo bajo).
  const tonoAbrieron = m?.pct_abrieron == null ? undefined
    : m.pct_abrieron >= 50 ? "#2e9e5b" : "#d1434a";

  return (
    <div className="bd">
      {/* Calendario: afecta mapa, métricas, gráficas y tabla */}
      <div className="bd-cal">
        <label>Día</label>
        <input type="date" value={fecha || ""}
          min={fechas[0] || undefined} max={fechas[fechas.length - 1] || undefined}
          onChange={(e) => onFecha(e.target.value || null)} />
        {fecha && <button className="bd-cal-x" onClick={() => onFecha(null)} title="Ver histórico">✕</button>}
      </div>
      {!fecha && <div className="bd-cal-nota">Mostrando histórico (toda la campaña)</div>}

      {/* Selector de sub-vista */}
      <div className="bd-tabs">
        {[["resumen", "Resumen"], ["dialogos", "Diálogos"], ["contactos", "Contactos y opinión"]].map(([k, et]) => (
          <button key={k} className={"bd-tab" + (vista === k ? " on" : "")} onClick={() => setVista(k)}>{et}</button>
        ))}
      </div>

      {cargando && <div className="bd-cargando">Cargando…</div>}
      {!cargando && m && (
        <div className="bd-cuerpo">
          {vista === "resumen" && (
            <>
              <div className="bd-cifras">
                <Cifra valor={nf(m.dias)} etiqueta="Días trabajados" />
                <Cifra valor={nf(m.visitas)} etiqueta="Viviendas visitadas" />
                <Cifra valor={pf(m.pct_abrieron)} etiqueta="% Abrieron la puerta" tono={tonoAbrieron} />
                <Cifra valor={pf(m.pct_no_abrieron)} etiqueta="% No abrieron" />
                <Cifra valor={nf(m.efectivos)} etiqueta="Diálogos efectivos" tono="#2e9e5b" ancho />
                <Cifra valor={pf(m.efectividad)} etiqueta="Efectividad del diálogo" />
                <Cifra valor={m.avance_meta != null ? pf(m.avance_meta) : "Sin meta"} etiqueta="Avance a la meta" />
              </div>
            </>
          )}

          {vista === "dialogos" && (
            <>
              <div className="bd-cifras">
                <Cifra valor={nf(m.rechazados)} etiqueta={`Rechazados (${pf(m.pct_rechazados)})`} />
                <Cifra valor={nf(m.cancelados)} etiqueta="Cancelados" />
                <Cifra valor={nf(m.efectivos)} etiqueta="Efectivos" tono="#2e9e5b" />
                <Cifra valor={nf(m.prom_efectivos_dia_brig)} etiqueta="Prom. efectivos/día por brigadista" ancho />
                <Cifra valor={pf(m.pct_efectivos_ideal)} etiqueta="Efectivos con duración ideal (4-7 min)" ancho />
              </div>
              <div className="bd-grafica">
                <div className="bd-grafica-h">Duración de los diálogos efectivos</div>
                <Barras colorDe={(k) => COLOR_DUR[k]} datos={[
                  { clave: "menos_4", etiqueta: "Menos de 4 min", valor: g?.duracion?.menos_4 || 0 },
                  { clave: "ideal", etiqueta: "Ideal (4-7 min)", valor: g?.duracion?.ideal || 0 },
                  { clave: "mas_7", etiqueta: "Más de 7 min", valor: g?.duracion?.mas_7 || 0 },
                ]} />
              </div>
              <div className="bd-grafica">
                <div className="bd-grafica-h">Diálogos por grupo etario</div>
                <Barras colorDe={(k) => COLOR_EDAD[k]} datos={[
                  { clave: "jovenes", etiqueta: "Jóvenes (18-24)", valor: g?.etario?.jovenes || 0 },
                  { clave: "adultos", etiqueta: "Adultos (25-59)", valor: g?.etario?.adultos || 0 },
                  { clave: "mayores", etiqueta: "Mayores (60+)", valor: g?.etario?.mayores || 0 },
                ]} />
              </div>
            </>
          )}

          {vista === "contactos" && (
            <>
              <div className="bd-cifras">
                <Cifra valor={nf(m.contactos)} etiqueta="Contactos recabados" tono="#1F5D8A" ancho />
              </div>
              <div className="bd-grafica">
                <div className="bd-grafica-h">Datos de localización recabados</div>
                <Barras colorDe={(k) => COLOR_CONTACTO[k]} datos={[
                  { clave: "ambos", etiqueta: "Tel. y correo", valor: g?.contactos?.ambos || 0 },
                  { clave: "solo_tel", etiqueta: "Solo teléfono", valor: g?.contactos?.solo_tel || 0 },
                  { clave: "solo_correo", etiqueta: "Solo correo", valor: g?.contactos?.solo_correo || 0 },
                  { clave: "ninguno", etiqueta: "Sin datos", valor: g?.contactos?.ninguno || 0 },
                ]} />
              </div>
              <div className="bd-grafica">
                <div className="bd-grafica-h">Opinión del candidato</div>
                <Barras colorDe={(k) => COLOR_OPI[k]} datos={[
                  { clave: "positiva", etiqueta: "Positiva", valor: g?.opinion?.positiva || 0 },
                  { clave: "regular", etiqueta: "Regular", valor: g?.opinion?.regular || 0 },
                  { clave: "negativa", etiqueta: "Negativa", valor: g?.opinion?.negativa || 0 },
                  { clave: "no_sabe", etiqueta: "No sabe", valor: g?.opinion?.no_sabe || 0 },
                ]} />
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
