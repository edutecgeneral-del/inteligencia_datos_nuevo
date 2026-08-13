import {
  ComposedChart, Area, Line, Scatter, XAxis, YAxis, CartesianGrid,
  Tooltip, ResponsiveContainer, ReferenceLine,
} from "recharts";

/*
 * Gráficos del panel de Encuestas. Todo agnóstico: reciben datos y colores,
 * nada hardcodeado. Pensados para un tomador de decisiones:
 *  - número grande primero, gráfico como respaldo
 *  - banda de confianza como sombra tenue (no compite con la línea)
 *  - cortes de encuesta superpuestos como puntos
 */

/* Formatea 'YYYY-MM-DD' → '11 ago' sin dependencias */
const MESES = ["ene","feb","mar","abr","may","jun","jul","ago","sep","oct","nov","dic"];
function fechaCorta(iso) {
  if (!iso) return "";
  const [a, m, d] = iso.split("-").map(Number);
  return `${d} ${MESES[m - 1]}`;
}

/* Tooltip de decisor: valor grande + rango de confianza en texto pequeño */
function TooltipTracking({ active, payload, label, sufijo = "%" }) {
  if (!active || !payload || !payload.length) return null;
  const p = payload.find((x) => x.dataKey === "valor");
  const punto = p?.payload;
  if (!punto) return null;
  const lo = punto.lo, hi = punto.hi;
  return (
    <div className="enc-tip">
      <div className="enc-tip-fecha">{fechaCorta(punto.fecha)}</div>
      <div className="enc-tip-valor">{punto.valor?.toFixed(1)}{sufijo}</div>
      {lo != null && hi != null && (
        <div className="enc-tip-rango">Intervalo de confianza: {lo.toFixed(1)}–{hi.toFixed(1)}{sufijo}</div>
      )}
      {punto.n != null && <div className="enc-tip-n">n = {punto.n.toLocaleString("es-MX")}</div>}
    </div>
  );
}

/*
 * GraficoTracking — línea de promedio móvil con banda de confianza tenue.
 * props:
 *  - serie: [{fecha, valor, banda, n}]  (del endpoint)
 *  - color: color de la línea (hex)
 *  - cortes: [{fecha, valor}] opcional — puntos de encuestas puntuales a superponer
 *  - dominio: [min,max] del eje Y
 *  - sufijo: '%' u otro
 */
export function GraficoTracking({ serie, color, cortes = [], dominio = [0, 100], sufijo = "%" }) {
  // preparar datos: calcular lo/hi de la banda a partir de valor±banda
  const data = (serie || []).map((p) => {
    const v = Number(p.valor), b = Number(p.banda ?? 0);
    return {
      fecha: p.fecha,
      valor: v,
      n: p.n,
      lo: v - b,
      hi: v + b,
      banda: [v - b, v + b], // para el Area apilada
    };
  });

  // superponer cortes sobre las mismas fechas (match por fecha)
  const porFecha = Object.fromEntries(data.map((d, i) => [d.fecha, i]));
  const dataConCortes = data.map((d) => ({ ...d, corte: null }));
  (cortes || []).forEach((c) => {
    const i = porFecha[c.fecha];
    if (i != null) dataConCortes[i].corte = Number(c.valor);
  });

  return (
    <div className="enc-grafico">
      <ResponsiveContainer width="100%" height={260}>
        <ComposedChart data={dataConCortes} margin={{ top: 8, right: 12, bottom: 4, left: 4 }}>
          <CartesianGrid vertical={false} stroke="var(--enc-grid)" strokeWidth={0.5} />
          <XAxis
            dataKey="fecha"
            tickFormatter={fechaCorta}
            tick={{ fontSize: 11, fill: "var(--enc-ink-mute)" }}
            tickLine={false}
            axisLine={{ stroke: "var(--enc-axis)" }}
            minTickGap={40}
          />
          <YAxis
            domain={dominio}
            tickFormatter={(v) => `${v}${sufijo}`}
            tick={{ fontSize: 11, fill: "var(--enc-ink-mute)" }}
            tickLine={false}
            axisLine={false}
            width={38}
          />
          <Tooltip content={<TooltipTracking sufijo={sufijo} />} />
          {/* Banda de confianza: relleno tenue del color, sin borde */}
          <Area
            dataKey="banda"
            stroke="none"
            fill={color}
            fillOpacity={0.1}
            isAnimationActive={false}
            activeDot={false}
            legendType="none"
          />
          {/* Línea del promedio móvil */}
          <Line
            dataKey="valor"
            stroke={color}
            strokeWidth={2}
            dot={false}
            activeDot={{ r: 4, strokeWidth: 2, stroke: "var(--enc-surface)" }}
            isAnimationActive={false}
          />
          {/* Cortes de encuesta: puntos superpuestos */}
          <Scatter dataKey="corte" fill="var(--enc-corte)" shape="circle" isAnimationActive={false} />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}

/*
 * BarrasHorizontales — para intención por candidato y para problemas percibidos.
 * props:
 *  - items: [{nombre, pct, color, ...}]
 *  - destacado: (item)=>bool  opcional, resalta una barra (p.ej. el postulante)
 *  - sufijo
 */
export function BarrasHorizontales({ items = [], destacado = () => false, sufijo = "%" }) {
  const max = Math.max(1, ...items.map((i) => Number(i.pct)));
  return (
    <div className="enc-barras">
      {items.map((it, k) => {
        const pct = Number(it.pct);
        const ancho = Math.round((pct / max) * 100);
        const esDest = destacado(it);
        return (
          <div className={"enc-barra-fila" + (esDest ? " destacado" : "")} key={k}>
            <div className="enc-barra-lbl" title={it.nombre}>
              {it.nombre}
              {it.partido && <span className="enc-barra-partido">{it.partido}</span>}
            </div>
            <div className="enc-barra-track">
              <div
                className="enc-barra-fill"
                style={{ width: `${ancho}%`, background: it.color || "var(--enc-acento)" }}
              />
            </div>
            <div className="enc-barra-val">{pct.toFixed(1)}{sufijo}</div>
          </div>
        );
      })}
    </div>
  );
}

/* ============================================================
 * FichasCandidato — intención de voto por candidato en fichas.
 * Cada ficha: % grande, nombre (de la base), partido, y flecha de
 * tendencia (delta vs. corte anterior). El postulante se resalta.
 * props: { candidatos: [{nombre, partido, color, pct, delta, es_postulante}] }
 * ============================================================ */
export function FichasCandidato({ candidatos = [] }) {
  return (
    <div className="enc-fichas">
      {candidatos.map((c, k) => (
        <div className={"enc-ficha" + (c.es_postulante ? " postulante" : "")} key={k}
             style={c.es_postulante ? { borderColor: c.color } : undefined}>
          <div className="enc-ficha-top">
            <span className="enc-ficha-pct" style={{ color: c.color }}>
              {Number(c.pct).toFixed(1)}<span className="enc-ficha-simb">%</span>
            </span>
            {c.delta != null && (
              <span className={"enc-ficha-delta " + (c.delta > 0 ? "sube" : c.delta < 0 ? "baja" : "igual")}>
                {c.delta > 0 ? "▲" : c.delta < 0 ? "▼" : "="} {Math.abs(c.delta).toFixed(1)}
              </span>
            )}
          </div>
          <div className="enc-ficha-nom" title={c.nombre}>{c.nombre}</div>
          {c.partido && <div className="enc-ficha-part">{c.partido}</div>}
        </div>
      ))}
    </div>
  );
}

/* ============================================================
 * EstatusPostulante — nombre del candidato cliente + punto semáforo.
 * El color del punto sale del estatus calculado en la base; la leyenda
 * se arma con los rangos que vienen del JSON (nada hardcodeado).
 * props: { postulante: {nombre, pct, estatus}, rangos: [{clave,color,etiqueta}] }
 * ============================================================ */
export function EstatusPostulante({ postulante, rangos = [] }) {
  if (!postulante) return null;
  const rango = rangos.find((r) => r.clave === postulante.estatus);
  const color = rango?.color || "#b4b2a9";
  return (
    <div className="enc-estatus">
      <div className="enc-estatus-id">
        <span className="enc-estatus-punto" style={{ background: color }}
              title={rango?.etiqueta || ""} />
        <span className="enc-estatus-nom">{postulante.nombre}</span>
        <span className="enc-estatus-pct">{Number(postulante.pct).toFixed(1)}%</span>
        {rango && <span className="enc-estatus-tag" style={{ color }}>{rango.etiqueta}</span>}
      </div>
      <div className="enc-estatus-leyenda">
        {rangos.map((r) => (
          <span className="enc-estatus-ley-it" key={r.clave}>
            <span className="enc-estatus-ley-pt" style={{ background: r.color }} />
            {r.etiqueta}
          </span>
        ))}
      </div>
    </div>
  );
}
