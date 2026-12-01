// PanelBrigadeo.jsx — panel derecho de la capa de brigadeo (puerta a puerta).
// Selector de calendario (afecta mapa, métricas y tabla vía onFecha) + 3 sub-vistas
// conmutables (Resumen / Diálogos / Contactos y opinión) para no desbordar el panel.
import { useEffect, useState } from "react";
import "./PanelBrigadeo.css";
import { opcionesCampana } from './campanaActiva.js';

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

// Detalle del punto de brigadeo seleccionado (punto 7).
const OPI_ET = { positiva: "Positiva", regular: "Regular", negativa: "Negativa", no_sabe: "No sabe" };
function DetallePunto({ props, onFotos }) {
  if (!props) return null;
  const esEfectivo = props.resultado === "efectivo";
  const fotos = Array.isArray(props.fotos) ? props.fotos : [];
  const fila = (etiqueta, valor, tono) => (
    <div className="bd-det-fila"><span>{etiqueta}</span>
      <b style={tono ? { color: tono } : undefined}>{valor}</b></div>
  );
  return (
    <div className="bd-caja bd-det">
      <div className="bd-caja-h">Registro seleccionado</div>
      {fila("Brigadista", props.brigadista || "—")}
      {fila("Diálogo efectivo", esEfectivo ? "Sí" : "No", esEfectivo ? "#2e9e5b" : "#d1434a")}
      {esEfectivo && fila("Duración ideal", props.duracion_ideal ? "Sí" : "No",
        props.duracion_ideal ? "#2e9e5b" : "#e0a52a")}
      {esEfectivo && fila("Conoce al candidato", props.conoce == null ? "—" : (props.conoce ? "Sí" : "No"))}
      {esEfectivo && fila("Opinión", OPI_ET[props.opinion] || "—")}
      {Array.isArray(props.abiertas) && props.abiertas.length > 0 && (
        <div className="bd-det-abiertas">
          {props.abiertas.map((x, i) => (
            <div key={i} className="bd-det-abierta"><span>{x.pregunta}</span><q>{x.texto}</q></div>
          ))}
        </div>
      )}
      {fotos.length > 0 && (
        <div className="bd-det-foto" onClick={() => onFotos(fotos, `Fotos · ${props.brigadista || "Visita"}`)}>
          <img src={fotos[0]} alt="Registro" />
          {fotos.length > 1 && <span className="bd-det-foto-n">+{fotos.length - 1}</span>}
        </div>
      )}
    </div>
  );
}

// Semáforo para porcentajes: verde ≥70, amarillo 50-69, rojo <50.
function semaforo(pct) {
  if (pct == null) return undefined;
  const v = Number(pct);
  if (v >= 70) return "#2e9e5b";
  if (v >= 50) return "#e0a52a";
  return "#d1434a";
}

// Avance por brigadista: barra apilada (efectivos/rechazados/cancelados) + % efectividad.
// Scroll vertical si hay muchos. Total de brigadistas y viviendas arriba.
const COL_DIAG = { efectivos: "#2e9e5b", rechazados: "#d1434a", cancelados: "#e0a52a" };
function AvanceBrigadistas({ data, agrupar, onAgrupar, expandido, onExpandir, onVolver, fecha, onFecha, fechas = [] }) {
  if (!data) return null;
  const filas = data.brigadistas || [];
  const maxDiag = Math.max(1, ...filas.map((f) => f.total_dialogos || 0));

  // Vista NORMAL (compacta): título + botón para expandir.
  if (!expandido) {
    return (
      <div className="bd-caja">
        <div className="bd-caja-h">Avance por capturista</div>
        <div className="bd-brig-tot">
          <b>{data.total_grupos}</b> {agrupar === "brigada" ? "brigadas" : "capturistas"} · <b>{Number(data.total_visitas).toLocaleString("es-MX")}</b> viviendas
        </div>

        <button className="bd-verdetalle" onClick={onExpandir}>Ver detalle por capturista →</button>
      </div>
    );
  }

  // Vista EXPANDIDA (panel completo): volver + calendario + toggle + gráfica.
  return (
    <div className="bd-exp">
      <button className="bd-volver" onClick={onVolver}>‹ Volver</button>
      <div className="bd-grafica-h">Detalle por {agrupar === "brigada" ? "brigada" : "capturista"}</div>
      {/* Calendario dentro de la vista expandida (Fase B) */}
      {onFecha && (
        <>
          <div className="bd-cal">
            <label>Día</label>
            <input type="date" value={fecha || ""}
              min={fechas[0] || undefined} max={fechas[fechas.length - 1] || undefined}
              onChange={(e) => onFecha(e.target.value || null)} />
            {fecha && <button className="bd-cal-x" onClick={() => onFecha(null)} title="Ver histórico">✕</button>}
          </div>
          {!fecha && <div className="bd-cal-nota">Histórico (toda la campaña)</div>}
        </>
      )}
      <div className="bd-brig-selagr">
        <button className={"bd-brig-selb" + (agrupar === "brigada" ? " on" : "")} onClick={() => onAgrupar("brigada")}>Por brigada</button>
        <button className={"bd-brig-selb" + (agrupar === "brigadista" ? " on" : "")} onClick={() => onAgrupar("brigadista")}>Por capturista</button>
      </div>
      <div className="bd-brig-tot">
        <b>{data.total_grupos}</b> {agrupar === "brigada" ? "brigadas" : "capturistas"} · <b>{Number(data.total_visitas).toLocaleString("es-MX")}</b> viviendas visitadas
      </div>
      <div className="bd-brig-leyenda">
        <span><i style={{ background: COL_DIAG.efectivos }} /> Efectivos</span>
        <span><i style={{ background: COL_DIAG.rechazados }} /> Rechazados</span>
        <span><i style={{ background: COL_DIAG.cancelados }} /> Cancelados</span>
      </div>
      <div className="bd-brig-scroll expandido">
        {filas.map((f) => {
          const w = (v) => `${(100 * v) / maxDiag}%`;
          return (
            <div className="bd-brig-fila" key={f.nombre}>
              <div className="bd-brig-top">
                <span className="bd-brig-nom" title={f.nombre}>{f.nombre}</span>
                <span className="bd-brig-ef" style={{ color: semaforo(f.efectividad) }}>{f.efectividad}%</span>
              </div>
              <div className="bd-brig-track">
                {f.efectivos > 0 && <div className="bd-brig-seg" style={{ width: w(f.efectivos), background: COL_DIAG.efectivos }} title={`Efectivos: ${f.efectivos}`} />}
                {f.rechazados > 0 && <div className="bd-brig-seg" style={{ width: w(f.rechazados), background: COL_DIAG.rechazados }} title={`Rechazados: ${f.rechazados}`} />}
                {f.cancelados > 0 && <div className="bd-brig-seg" style={{ width: w(f.cancelados), background: COL_DIAG.cancelados }} title={`Cancelados: ${f.cancelados}`} />}
              </div>
            </div>
          );
        })}
        {filas.length === 0 && <div className="bd-vacio-mini">Sin datos con los filtros actuales.</div>}
      </div>
    </div>
  );
}

// modo 'general'  → métricas generales (calendario, pestañas, cifras y gráficas): panel "Panorama general".
// modo 'detalle'  → sólo lo propio de la capa de brigadeos: detalle del punto seleccionado y avance
//                   por capturista (panel derecho; el calendario y la gráfica de la capa los pone el shell).
export default function PanelBrigadeo({ ambito, fecha, onFecha, filtros, seleccion, onFotos, capaActiva, modo = "general", rango }) {
  const [m, setM] = useState(null);       // métricas
  const [g, setG] = useState(null);       // gráficas
  const [brig, setBrig] = useState(null); // avance por brigadista (punto 6)
  const [agrupar, setAgrupar] = useState("brigadista"); // 'brigadista' | 'brigada'
  const [expandido, setExpandido] = useState(false);    // vista de detalle a panel completo

  // Si la capa de brigadas se desactiva, salir de la vista expandida.
  useEffect(() => { if (!capaActiva && expandido) setExpandido(false); }, [capaActiva, expandido]);
  const [fechas, setFechas] = useState([]);
  const [vista, setVista] = useState("resumen");
  const [cargando, setCargando] = useState(true);

  // Fechas disponibles (una vez).
  useEffect(() => {
    fetch(`${API}/geoportal/brigadeo-fechas?ambito=${ambito}`, opcionesCampana())
      .then((r) => r.json()).then((d) => d.ok && setFechas(d.fechas || [])).catch(() => {});
  }, [ambito]);

  // Filtros de sección/colonia (del sidebar) → query string.
  const qFiltros = (() => {
    const p = [];
    if (filtros?.seccion?.length) p.push(`secciones=${filtros.seccion.join(",")}`);
    if (filtros?.ut_colonia?.length) p.push(`colonias=${filtros.ut_colonia.join(",")}`);
    return p.length ? "&" + p.join("&") : "";
  })();

  // Métricas + gráficas, re-cargando cuando cambia la fecha.
  useEffect(() => {
    if (modo === "detalle") return; // el detalle de capa no usa las métricas generales
    setCargando(true);
    const qf = fecha ? `&fecha=${fecha}` : "";
    Promise.all([
      fetch(`${API}/geoportal/brigadeo-metricas?ambito=${ambito}${qf}`, opcionesCampana()).then((r) => r.json()),
      fetch(`${API}/geoportal/brigadeo-graficas?ambito=${ambito}${qf}`, opcionesCampana()).then((r) => r.json()),
    ]).then(([dm, dg]) => {
      if (dm.ok) setM(dm.metricas);
      if (dg.ok) setG(dg.graficas);
    }).catch(() => {}).finally(() => setCargando(false));
  }, [ambito, fecha, modo]);

  // Avance por brigadista/brigada — afectado por fecha, filtros de sección/colonia y modo.
  useEffect(() => {
    const qf = fecha ? `&fecha=${fecha}` : "";
    const qr = (rango?.desde ? `&desde=${rango.desde}` : "") + (rango?.hasta ? `&hasta=${rango.hasta}` : "");
    fetch(`${API}/geoportal/brigadeo-por-brigadista?ambito=${ambito}${qf}${qr}${qFiltros}&agrupar=${agrupar}`, opcionesCampana())
      .then((r) => r.json()).then((d) => { if (d.ok) setBrig(d.data); }).catch(() => {});
  }, [ambito, fecha, rango?.desde, rango?.hasta, qFiltros, agrupar]);

  // Vista expandida: solo la gráfica de detalle por capturista, a panel completo.
  if (expandido) {
    return (
      <div className="bd">
        <AvanceBrigadistas data={brig} agrupar={agrupar} onAgrupar={setAgrupar}
          expandido={true} onVolver={() => setExpandido(false)}
          fecha={fecha} onFecha={onFecha} fechas={fechas} />
      </div>
    );
  }

  // Detalle de capa (panel derecho): punto seleccionado + avance por capturista.
  if (modo === "detalle") {
    return (
      <div className="bd">
        {seleccion && <DetallePunto props={seleccion} onFotos={onFotos} />}
        {capaActiva && (
          <AvanceBrigadistas data={brig} agrupar={agrupar} onAgrupar={setAgrupar}
            expandido={false} onExpandir={() => setExpandido(true)} />
        )}
      </div>
    );
  }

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
                {/* Fila 1: efectividad del diálogo + avance de meta (% con semáforo) */}
                <Cifra valor={pf(m.efectividad)} etiqueta="Efectividad del diálogo" tono={semaforo(m.efectividad)} />
                {/* Meta de diálogos efectivos: sale de Planeación (Promoción del voto → Brigadeo).
                    El avance es lo acumulado hasta el día elegido (o a hoy). */}
                <Cifra valor={m.avance_meta != null ? pf(m.avance_meta) : "Sin meta"}
                  etiqueta={m.meta > 0
                    ? `Avance de la meta (${nf(m.efectivos_acumulados ?? m.efectivos)} de ${nf(m.meta)} diálogos efectivos)`
                    : "Avance de la meta · se define en Planeación"}
                  tono={semaforo(m.avance_meta)} />
                {/* Fila 2: diálogos efectivos + viviendas visitadas (sin semáforo) */}
                <Cifra valor={nf(m.efectivos)} etiqueta="Diálogos efectivos" />
                <Cifra valor={nf(m.visitas)} etiqueta="Viviendas visitadas" />
                {/* Fila 3: abrieron + no abrieron (% con semáforo) */}
                <Cifra valor={pf(m.pct_abrieron)} etiqueta="Abrieron la puerta" tono={semaforo(m.pct_abrieron)} />
                <Cifra valor={pf(m.pct_no_abrieron)} etiqueta="No abrieron" tono={semaforo(m.pct_no_abrieron)} />
                {/* Fila 4: días trabajados + brigadas activas */}
                <Cifra valor={nf(m.dias)} etiqueta="Días trabajados" />
                <Cifra valor={nf(m.brigadas_activas)} etiqueta="Brigadas activas" />
              </div>
              {/* Gráfica de opinión del candidato (movida aquí desde Contactos, punto 2) */}
              <div className="bd-grafica">
                <div className="bd-grafica-h">Opinión del candidato</div>
                <Barras colorDe={(k) => COLOR_OPI[k]} datos={[
                  { clave: "positiva", etiqueta: "Positiva", valor: g?.opinion?.positiva || 0 },
                  { clave: "regular", etiqueta: "Regular", valor: g?.opinion?.regular || 0 },
                  { clave: "negativa", etiqueta: "Negativa", valor: g?.opinion?.negativa || 0 },
                  { clave: "no_sabe", etiqueta: "No sabe", valor: g?.opinion?.no_sabe || 0 },
                ]} />
              </div>
              {/* El detalle del punto y el avance por capturista (propios de la capa) viven en
                  modo "detalle", en el panel derecho. */}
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
            </>
          )}
        </div>
      )}
    </div>
  );
}
