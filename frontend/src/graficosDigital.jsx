import {
  LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ReferenceDot, ReferenceLine,
  PieChart, Pie, Cell, ResponsiveContainer, Bar, ComposedChart, BarChart,
} from "recharts";

/*
 * Gráficos del MÓDULO MONITOREO DIGITAL. Agnósticos: reciben datos y colores
 * del JSON de las funciones digital_*_config. Nada hardcodeado.
 */

const MESES = ["ene","feb","mar","abr","may","jun","jul","ago","sep","oct","nov","dic"];
function fechaCorta(iso) {
  if (!iso) return "";
  const [a, m, d] = iso.split("-").map(Number);
  return `${d} ${MESES[m - 1]}`;
}

/* Colores de plataforma: tonos neutros consistentes (no marcas registradas) */
const COLOR_PLATAFORMA = {
  X: "#1DA1F2",          // celeste
  Facebook: "#1877F2",   // azul
  Instagram: "#E1306C",  // rosado
  TikTok: "#25F4EE",     // cyan
  YouTube: "#FF0000",    // rojo
  Bluesky: "#2787e3",
};
export function colorPlataforma(p) { return COLOR_PLATAFORMA[p] || "#8a8178"; }

/* ============================================================
 * LineasMenciones — serie diaria multi-candidato con PICOS marcados.
 * props: {
 *   serie: [{candidato_id, fecha, menciones}],
 *   candidatos: [{id, nombre, color, es_postulante}],
 *   picos: [{candidato_id, fecha, menciones, etiqueta}]
 *   eventos: [{fecha, etiqueta}]  — Configuración → Eventos; línea vertical con etiqueta
 * }
 * ============================================================ */
export function LineasMenciones({ serie = [], candidatos = [], picos = [], eventos = [] }) {
  // pivotear: una fila por fecha, una columna por candidato
  const porFecha = {};
  serie.forEach((s) => {
    if (!porFecha[s.fecha]) porFecha[s.fecha] = { fecha: s.fecha };
    porFecha[s.fecha]["c" + s.candidato_id] = Number(s.menciones);
  });
  // Eventos dentro del rango de la serie. Si su día no tiene menciones, se agrega la
  // fecha sin valores (las líneas la saltan con connectNulls) para poder dibujar la marca.
  const fechasSerie = Object.keys(porFecha).sort();
  const enRango = fechasSerie.length
    ? eventos.filter((e) => e.fecha >= fechasSerie[0] && e.fecha <= fechasSerie[fechasSerie.length - 1])
    : [];
  enRango.forEach((e) => { if (!porFecha[e.fecha]) porFecha[e.fecha] = { fecha: e.fecha }; });
  const eventosPorFecha = {};
  enRango.forEach((e) => { (eventosPorFecha[e.fecha] = eventosPorFecha[e.fecha] || []).push(e.etiqueta); });
  const data = Object.values(porFecha).sort((a, b) => a.fecha.localeCompare(b.fecha));

  return (
    <div style={{ width: "100%" }}>
      <ResponsiveContainer width="100%" height={260}>
        <LineChart data={data} margin={{ top: 18, right: 16, bottom: 4, left: 4 }}>
          <CartesianGrid vertical={false} stroke="var(--dg5-grid, #e1e0d9)" strokeWidth={0.5} />
          <XAxis dataKey="fecha" tickFormatter={fechaCorta} tickLine={false}
            axisLine={{ stroke: "var(--dg5-axis, #c3c2b7)" }}
            tick={{ fontSize: 11, fill: "var(--dg5-ink-mute, #8a8178)" }} minTickGap={28} />
          <YAxis allowDecimals={false} tickLine={false} axisLine={false} width={30}
            tick={{ fontSize: 11, fill: "var(--dg5-ink-mute, #8a8178)" }} />
          <Tooltip content={<TooltipPicos candidatos={candidatos} picos={picos} eventosPorFecha={eventosPorFecha} />} />
          {/* eventos: línea vertical punteada con su etiqueta */}
          {Object.entries(eventosPorFecha).map(([fecha, etiquetas]) => {
            const txt = etiquetas.join(" · ");
            return (
              <ReferenceLine key={"ev" + fecha} x={fecha} stroke="#5b4fc4" strokeDasharray="4 3" strokeWidth={1.2}
                label={{ value: txt.length > 28 ? txt.slice(0, 27) + "…" : txt, position: "insideTopLeft",
                         fill: "#5b4fc4", fontSize: 10, fontWeight: 600 }} />
            );
          })}
          {candidatos.map((c) => (
            <Line key={c.id} dataKey={"c" + c.id} name={"c" + c.id}
              stroke={c.color || "#8a8178"}
              strokeWidth={c.es_postulante ? 2.5 : 1.5}
              dot={false} activeDot={{ r: 4 }} connectNulls
            />
          ))}
          {/* picos: marcador limpio (punto rojo). El detalle se ve en el tooltip. */}
          {picos.map((p, k) => (
            <ReferenceDot key={k} x={p.fecha} y={Number(p.menciones)} r={6}
              fill="#d03b3b" stroke="#fff" strokeWidth={2} ifOverflow="extendDomain" />
          ))}
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

/* ============================================================
 * DonaPlataformas — distribución % de menciones por plataforma.
 * props: { distribucion: [{plataforma, menciones, pct}] }
 * ============================================================ */
export function DonaPlataformas({ distribucion = [] }) {
  const data = distribucion.map((d) => ({
    name: d.plataforma, value: Number(d.menciones), pct: d.pct,
  }));
  return (
    <div className="dg5-dona">
      <ResponsiveContainer width="100%" height={200}>
        <PieChart>
          <Pie data={data} dataKey="value" nameKey="name"
            innerRadius={52} outerRadius={82} paddingAngle={2} strokeWidth={0}>
            {data.map((d, k) => <Cell key={k} fill={colorPlataforma(d.name)} />)}
          </Pie>
          <Tooltip formatter={(v, n, e) => [`${v} menciones (${e?.payload?.pct ?? ""}%)`, n]}
            contentStyle={{ fontSize: 12, borderRadius: 8, border: "0.5px solid var(--dg5-border, #e5dfd8)" }} />
        </PieChart>
      </ResponsiveContainer>
      <div className="dg5-dona-ley">
        {data.map((d, k) => (
          <span className="dg5-dona-it" key={k}>
            <span className="dg5-dona-pt" style={{ background: colorPlataforma(d.name) }} />
            {d.name} <b>{d.pct}%</b>
          </span>
        ))}
      </div>
    </div>
  );
}

/* ============================================================
 * BarrasUnicos — usuarios únicos diarios por candidato (barras agrupadas)
 * + línea de tendencia móvil 7d del candidato cliente.
 * props: { serie: [{candidato_id, fecha, unicos, tendencia}], candidatos }
 * ============================================================ */
export function BarrasUnicos({ serie = [], candidatos = [] }) {
  const porFecha = {};
  serie.forEach((s) => {
    if (!porFecha[s.fecha]) porFecha[s.fecha] = { fecha: s.fecha };
    porFecha[s.fecha]["c" + s.candidato_id] = Number(s.unicos);
    porFecha[s.fecha]["t" + s.candidato_id] = Number(s.tendencia);
  });
  const data = Object.values(porFecha).sort((a, b) => a.fecha.localeCompare(b.fecha));
  const post = candidatos.find((c) => c.es_postulante);

  return (
    <div style={{ width: "100%" }}>
      <ResponsiveContainer width="100%" height={240}>
        <ComposedChart data={data} margin={{ top: 8, right: 14, bottom: 4, left: 4 }} barCategoryGap="22%">
          <CartesianGrid vertical={false} stroke="var(--dg5-grid, #e1e0d9)" strokeWidth={0.5} />
          <XAxis dataKey="fecha" tickFormatter={fechaCorta} tickLine={false}
            axisLine={{ stroke: "var(--dg5-axis, #c3c2b7)" }}
            tick={{ fontSize: 11, fill: "var(--dg5-ink-mute, #8a8178)" }} minTickGap={26} />
          <YAxis allowDecimals={false} tickLine={false} axisLine={false} width={28}
            tick={{ fontSize: 11, fill: "var(--dg5-ink-mute, #8a8178)" }} />
          <Tooltip
            labelFormatter={fechaCorta}
            formatter={(v, name) => {
              if (String(name).startsWith("t")) {
                const c = candidatos.find((x) => "t" + x.id === name);
                return [v, `Tendencia 7d${c ? " · " + c.nombre : ""}`];
              }
              const c = candidatos.find((x) => "c" + x.id === name);
              return [v, c ? c.nombre : name];
            }}
            contentStyle={{ fontSize: 12, borderRadius: 8, border: "0.5px solid var(--dg5-border, #e5dfd8)" }}
          />
          {candidatos.map((c) => (
            <Bar key={c.id} dataKey={"c" + c.id} name={"c" + c.id}
              fill={c.color || "#8a8178"} fillOpacity={c.es_postulante ? 1 : 0.55}
              radius={[2, 2, 0, 0]} maxBarSize={14} />
          ))}
          {post && (
            <Line dataKey={"t" + post.id} name={"t" + post.id}
              stroke={post.color || "#1a1614"} strokeWidth={2} strokeDasharray="5 3"
              dot={false} activeDot={false} />
          )}
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}

/* ============================================================
 * BarrasVocerias — contribución % de cada cuenta oficial.
 * props: { vocerias: [{handle, nombre, subtipo, contribucion_pct}] }
 * ============================================================ */
const ETIQ_SUBTIPO = { candidato: "Candidato", vocero: "Vocero", tematica: "Temática" };
export function etiquetaSubtipo(s) { return ETIQ_SUBTIPO[s] || s || "—"; }

export function BarrasVocerias({ vocerias = [] }) {
  const max = Math.max(1, ...vocerias.map((v) => Number(v.contribucion_pct || 0)));
  return (
    <div className="dg5-voc-barras">
      {vocerias.map((v, k) => (
        <div className="dg5-voc-fila" key={k}>
          <div className="dg5-voc-lbl" title={v.nombre || v.handle}>
            @{v.handle}
            <span className="dg5-voc-sub">{etiquetaSubtipo(v.subtipo)}</span>
          </div>
          <div className="dg5-voc-track">
            <div className="dg5-voc-fill" style={{ width: `${(Number(v.contribucion_pct||0)/max)*100}%` }} />
          </div>
          <div className="dg5-voc-pct">{v.contribucion_pct}%</div>
        </div>
      ))}
    </div>
  );
}

/* ============================================================
 * BarrasTemasCandidato — distribución temática horizontal, una serie por candidato.
 * props: {
 *   distribucion: [{candidato_id, temas:{clave:pct}}],
 *   temas: [{clave, nombre, color}],
 *   candidatos: [{id, nombre, color, es_postulante}]
 * }
 * Muestra, por tema, una barra por candidato (agrupadas).
 * ============================================================ */
export function BarrasTemasCandidato({ distribucion = [], temas = [], candidatos = [] }) {
  const pctDe = (cid, clave) => {
    const d = distribucion.find((x) => x.candidato_id === cid);
    return d && d.temas ? Number(d.temas[clave] || 0) : 0;
  };
  return (
    <div className="dg5-temas-dist">
      {temas.map((t) => (
        <div className="dg5-tema-bloque" key={t.clave}>
          <div className="dg5-tema-nom">
            <span className="dg5-tema-pt" style={{ background: t.color || "#8a8178" }} />
            {t.nombre}
          </div>
          <div className="dg5-tema-barras">
            {candidatos.map((c) => {
              const pct = pctDe(c.id, t.clave);
              return (
                <div className="dg5-tema-cand" key={c.id} title={`${c.nombre}: ${pct}%`}>
                  <div className="dg5-tema-track">
                    <div className="dg5-tema-fill"
                      style={{ width: `${pct}%`, background: c.color || "#8a8178",
                               opacity: c.es_postulante ? 1 : 0.5 }} />
                  </div>
                  <span className="dg5-tema-val">{pct}%</span>
                </div>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}

/* ============================================================
 * MatrizCalor — sentimiento neto por tema×candidato.
 * Color: rojo (neto negativo) → gris (0) → verde (positivo).
 * props: { matriz:[{candidato_id, tema_clave, neto, menciones}], temas, candidatos }
 * ============================================================ */
export function colorNeto(neto) {
  if (neto == null) return "var(--dg5-surface-2, #faf8f5)";
  const v = Math.max(-1, Math.min(1, Number(neto)));
  if (v >= 0) {
    // gris → verde
    const a = v; // 0..1
    return `rgba(12,163,12,${(0.12 + a * 0.68).toFixed(3)})`;
  }
  const a = -v;
  return `rgba(208,59,59,${(0.12 + a * 0.68).toFixed(3)})`;
}

export function MatrizCalor({ matriz = [], temas = [], candidatos = [] }) {
  const celda = (cid, clave) => matriz.find((m) => m.candidato_id === cid && m.tema_clave === clave);
  return (
    <div className="dg5-matriz-wrap">
      <table className="dg5-matriz">
        <thead>
          <tr>
            <th className="dg5-matriz-esq"></th>
            {candidatos.map((c) => (
              <th key={c.id} className="dg5-matriz-ch">
                <span className="dg5-matriz-cpt" style={{ background: c.color }} />
                {c.nombre}{c.es_postulante ? " ●" : ""}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {temas.map((t) => (
            <tr key={t.clave}>
              <td className="dg5-matriz-rh">{t.nombre}</td>
              {candidatos.map((c) => {
                const cel = celda(c.id, t.clave);
                const neto = cel ? cel.neto : null;
                return (
                  <td key={c.id} className="dg5-matriz-cel"
                    style={{ background: colorNeto(neto) }}
                    title={cel ? `${t.nombre} · ${c.nombre}: neto ${neto} (${cel.menciones} menc.)` : "sin datos"}>
                    {neto != null ? (neto > 0 ? "+" : "") + neto : "·"}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <div className="dg5-matriz-ley">
        <span>Sentimiento neto:</span>
        <span className="dg5-matriz-gradiente" />
        <span className="dg5-matriz-ley-lbl">−1 crítico</span>
        <span className="dg5-matriz-ley-lbl">0</span>
        <span className="dg5-matriz-ley-lbl">+1 favorable</span>
      </div>
    </div>
  );
}

/* ============================================================
 * BarrasVisitasPerfil — visitas a perfiles por plataforma (barras verticales).
 * props: { perfiles: [{plataforma, visitas}] }
 * ============================================================ */
export function BarrasVisitasPerfil({ perfiles = [] }) {
  const data = perfiles.map((p) => ({ name: p.plataforma, visitas: Number(p.visitas) }));
  return (
    <ResponsiveContainer width="100%" height={200}>
      <BarChart data={data} margin={{ top: 8, right: 14, bottom: 4, left: 4 }}>
        <CartesianGrid vertical={false} stroke="var(--dg5-grid, #e1e0d9)" strokeWidth={0.5} />
        <XAxis dataKey="name" tickLine={false} axisLine={{ stroke: "var(--dg5-axis, #c3c2b7)" }}
          tick={{ fontSize: 11.5, fill: "var(--dg5-ink-soft, #453e3a)" }} />
        <YAxis tickLine={false} axisLine={false} width={40}
          tick={{ fontSize: 11, fill: "var(--dg5-ink-mute, #8a8178)" }}
          tickFormatter={(v) => v >= 1000 ? (v/1000).toFixed(1) + "k" : v} />
        <Tooltip formatter={(v) => [Number(v).toLocaleString("es-MX") + " visitas", ""]}
          contentStyle={{ fontSize: 12, borderRadius: 8, border: "0.5px solid var(--dg5-border, #e5dfd8)" }} />
        <Bar dataKey="visitas" radius={[4, 4, 0, 0]} maxBarSize={54}>
          {data.map((d, k) => <Cell key={k} fill={colorPlataforma(d.name)} />)}
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}

/* ============================================================
 * DonaOrigenes — visitas web por origen del tráfico.
 * props: { origenes: [{origen, visitas, pct}] }
 * ============================================================ */
const COLOR_ORIGEN = {
  organico: "#1baf7a", redes: "#2a78d6", busqueda: "#eda100",
  directo: "#8a4fc4", referido: "#c46a1b", pauta: "#d03b3b",
};
const ETIQ_ORIGEN = {
  organico: "Orgánico", redes: "Redes sociales", busqueda: "Búsqueda",
  directo: "Directo", referido: "Referido", pauta: "Pauta",
};
export function DonaOrigenes({ origenes = [] }) {
  const data = origenes.map((o) => ({ name: ETIQ_ORIGEN[o.origen] || o.origen, key: o.origen, value: Number(o.visitas), pct: o.pct }));
  return (
    <div className="dg5-dona">
      <ResponsiveContainer width="100%" height={200}>
        <PieChart>
          <Pie data={data} dataKey="value" nameKey="name" innerRadius={52} outerRadius={82} paddingAngle={2} strokeWidth={0}>
            {data.map((d, k) => <Cell key={k} fill={COLOR_ORIGEN[d.key] || "#8a8178"} />)}
          </Pie>
          <Tooltip formatter={(v, n, e) => [`${Number(v).toLocaleString("es-MX")} (${e?.payload?.pct ?? ""}%)`, n]}
            contentStyle={{ fontSize: 12, borderRadius: 8, border: "0.5px solid var(--dg5-border, #e5dfd8)" }} />
        </PieChart>
      </ResponsiveContainer>
      <div className="dg5-dona-ley">
        {data.map((d, k) => (
          <span className="dg5-dona-it" key={k}>
            <span className="dg5-dona-pt" style={{ background: COLOR_ORIGEN[d.key] || "#8a8178" }} />
            {d.name} <b>{d.pct}%</b>
          </span>
        ))}
      </div>
    </div>
  );
}

/* etiqueta y color del tipo de cuenta impulsora */
const TIPO_CUENTA = {
  propia: { lbl: "Propia", color: "#9d1c2e" },
  medio: { lbl: "Medio", color: "#2a78d6" },
  influencer: { lbl: "Influencer", color: "#8a4fc4" },
  ciudadano: { lbl: "Ciudadano", color: "#1baf7a" },
  adversario: { lbl: "Adversario", color: "#d03b3b" },
  sin_clasificar: { lbl: "Sin clasificar", color: "#8a8178" },
};
export function tipoCuenta(t) { return TIPO_CUENTA[t] || TIPO_CUENTA.sin_clasificar; }

/* ============================================================
 * PastelSOV — pastel de Share of Voice por candidato (orgánico o pagado).
 * props: { datos: [{candidato_id, pct, ...}], candidatos, campo (default 'pct') }
 * ============================================================ */
export function PastelSOV({ datos = [], candidatos = [] }) {
  const nombreDe = (cid) => candidatos.find((c) => c.id === cid)?.nombre || `#${cid}`;
  const colorDe = (cid) => candidatos.find((c) => c.id === cid)?.color || "#8a8178";
  const data = datos.map((d) => ({ name: nombreDe(d.candidato_id), cid: d.candidato_id, value: Number(d.pct) }));
  return (
    <div className="dg5-dona">
      <ResponsiveContainer width="100%" height={190}>
        <PieChart>
          <Pie data={data} dataKey="value" nameKey="name" outerRadius={78} paddingAngle={2} strokeWidth={0}>
            {data.map((d, k) => <Cell key={k} fill={colorDe(d.cid)} />)}
          </Pie>
          <Tooltip formatter={(v, n) => [`${v}%`, n]}
            contentStyle={{ fontSize: 12, borderRadius: 8, border: "0.5px solid var(--dg5-border, #e5dfd8)" }} />
        </PieChart>
      </ResponsiveContainer>
      <div className="dg5-dona-ley">
        {data.map((d, k) => (
          <span className="dg5-dona-it" key={k}>
            <span className="dg5-dona-pt" style={{ background: colorDe(d.cid) }} />
            {d.name} <b>{d.value}%</b>
          </span>
        ))}
      </div>
    </div>
  );
}

/* ============================================================
 * BarraApiladaRetorno — retorno de pauta: orgánico vs pagado (una barra apilada).
 * props: { retorno: {pct_organico, pct_pagado, organico, pagado} }
 * ============================================================ */
export function BarraApiladaRetorno({ retorno = {} }) {
  const org = Number(retorno.pct_organico || 0);
  const pag = Number(retorno.pct_pagado || 0);
  return (
    <div className="dg5-retorno">
      <div className="dg5-retorno-barra">
        <div className="dg5-retorno-seg org" style={{ width: `${org}%` }}
          title={`Orgánico: ${org}% (${Number(retorno.organico||0).toLocaleString("es-MX")})`}>
          {org >= 12 ? `${org}%` : ""}
        </div>
        <div className="dg5-retorno-seg pag" style={{ width: `${pag}%` }}
          title={`Pagado: ${pag}% (${Number(retorno.pagado||0).toLocaleString("es-MX")})`}>
          {pag >= 12 ? `${pag}%` : ""}
        </div>
      </div>
      <div className="dg5-retorno-ley">
        <span className="dg5-retorno-it"><span className="dg5-retorno-pt org" /> Orgánico · {Number(retorno.organico||0).toLocaleString("es-MX")} interacciones</span>
        <span className="dg5-retorno-it"><span className="dg5-retorno-pt pag" /> Pagado · {Number(retorno.pagado||0).toLocaleString("es-MX")} interacciones</span>
      </div>
    </div>
  );
}

/* Tooltip personalizado: muestra el volumen y, si el día es un PICO, su detalle. */
function TooltipPicos({ active, payload, label, candidatos = [], picos = [], eventosPorFecha = {} }) {
  if (!active || !payload || !payload.length) return null;
  const fecha = label;
  const pico = picos.find((p) => p.fecha === fecha);
  const meses = ["ene","feb","mar","abr","may","jun","jul","ago","sep","oct","nov","dic"];
  const fechaFmt = (() => {
    const s = String(fecha).slice(0, 10); const [y, m, d] = s.split("-").map(Number);
    return `${d} ${meses[(m || 1) - 1]} ${y}`;
  })();
  const colorSent = (t) => t === "positivo" ? "#2d7a3e" : t === "negativo" ? "#b1252b" : "#7a7a7a";
  const etiSent = (t) => t === "positivo" ? "Positivo" : t === "negativo" ? "Negativo" : t === "neutral" ? "Neutro" : "";
  return (
    <div style={{ background: "#fff", border: "1px solid #e5dfd8", borderRadius: 8, padding: "8px 12px", fontSize: 12, boxShadow: "0 2px 10px rgba(0,0,0,.08)", maxWidth: 240 }}>
      <div style={{ fontWeight: 600, marginBottom: 4 }}>{fechaFmt}</div>
      {payload.map((row, i) => {
        const cand = candidatos.find((x) => "c" + x.id === row.dataKey);
        return <div key={i} style={{ color: row.color }}>{cand ? cand.nombre : row.name}: <b>{row.value}</b> menciones</div>;
      })}
      {(eventosPorFecha[String(fecha).slice(0, 10)] || []).map((et, i) => (
        <div key={"ev" + i} style={{ marginTop: 4, color: "#5b4fc4", fontWeight: 600 }}>▍ Evento: {et}</div>
      ))}
      {pico && (
        <div style={{ marginTop: 6, paddingTop: 6, borderTop: "1px solid #efeae2" }}>
          <div style={{ color: "#d03b3b", fontWeight: 700, fontSize: 11 }}>● PICO detectado</div>
          <div style={{ marginTop: 2 }}>Tema: <b>{pico.tema_detonante || pico.etiqueta}</b></div>
          {pico.sentimiento && <div>Sentimiento: <span style={{ color: colorSent(pico.sentimiento), fontWeight: 600 }}>{etiSent(pico.sentimiento)}</span></div>}
        </div>
      )}
    </div>
  );
}
