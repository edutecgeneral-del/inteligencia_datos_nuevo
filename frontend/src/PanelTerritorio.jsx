import { useState, useEffect } from "react";
import "./PanelTerritorio.css";
import GeoportalTerritorio from "./GeoportalTerritorio";

/*
 * MÓDULO 3 — TERRITORIO (sistema de campañas).
 * 3 apartados: (1) Mapa de Calor Electoral [pendiente], (2) Mapa de Promoción del
 * Voto [VIVO], (3) Movilización y Defensa [pendiente]. Nada hardcodeado.
 */

const API = (import.meta.env.VITE_API_URL || "http://localhost:3001") + "/api/territorio";

const APARTADOS = [
  { clave: "calor",       nombre: "Mapa de calor electoral", vivo: false },
  { clave: "promocion",   nombre: "Promoción del voto",      vivo: true },
  { clave: "movilizacion", nombre: "Movilización y defensa", vivo: false },
];

export default function PanelTerritorio({ municipioId = 1, ambitoId, usuario }) {
  const ambito = ambitoId ?? municipioId;
  const [activo, setActivo] = useState("promocion");

  return (
    <div className="terr-panel">
      <div className="terr-head">
        <div>
          <h2 className="terr-titulo">Territorio</h2>
          <p className="terr-sub">Centro de mando en el terreno · promoción del voto</p>
        </div>
      </div>

      <div className="terr-tabs" role="tablist">
        {APARTADOS.map((a) => (
          <button key={a.clave} role="tab" aria-selected={activo === a.clave}
            className={"terr-tab" + (activo === a.clave ? " activo" : "") + (a.vivo ? "" : " pendiente")}
            onClick={() => setActivo(a.clave)}>
            {a.nombre}{a.vivo && <span className="terr-tab-dot" />}
          </button>
        ))}
      </div>

      {activo === "promocion" ? (
        <ApartadoPromocion ambito={ambito} />
      ) : (
        <div className="terr-vacio">
          <div className="terr-vacio-t">{APARTADOS.find((a) => a.clave === activo)?.nombre} · en construcción</div>
          <p className="terr-vacio-x">
            {activo === "calor"
              ? "Mapa de calor electoral por sección (tipo de votante, participación). Se construye en una fase posterior."
              : "Movilización y defensa del voto: casillas, representantes e incidencias en tiempo real. Fase posterior."}
          </p>
        </div>
      )}
    </div>
  );
}

/* ============================================================
 * Apartado 2 — MAPA DE PROMOCIÓN DEL VOTO
 * ============================================================ */
function ApartadoPromocion({ ambito }) {
  const [estado, setEstado] = useState("cargando");
  const [cfg, setCfg] = useState(null);
  const [seleccion, setSeleccion] = useState(null);   // actividad clicada (panel lateral)
  const [carrusel, setCarrusel] = useState(null);     // {fotos, i} para el modal

  useEffect(() => {
    let vivo = true;
    setEstado("cargando");
    const params = new URLSearchParams();
    if (ambito != null) params.set("ambito", ambito);
    fetch(`${API}/promocion?${params}`, { credentials: "include" })
      .then((r) => r.json())
      .then((d) => { if (!vivo) return; setCfg(d); setEstado(d.estado === "con_datos" ? "listo" : "sin_datos"); })
      .catch(() => { if (vivo) setEstado("error"); });
    return () => { vivo = false; };
  }, [ambito]);

  if (estado === "cargando") return <div className="terr-loader">Cargando mapa de promoción…</div>;
  if (estado === "error") return <div className="terr-error">No se pudo cargar el módulo.</div>;
  if (estado === "sin_datos") {
    return <div className="terr-vacio"><div className="terr-vacio-t">Sin actividades registradas todavía</div>
      <p className="terr-vacio-x">Este apartado se activa al capturar actividades de campaña en el territorio.</p></div>;
  }

  const cob = cfg.cobertura || {};

  return (
    <div className="terr-apartado">
      {/* Cobertura acumulada */}
      <div className="terr-cobertura">
        <div className="terr-cob-info">
          <div className="terr-cob-lbl">Cobertura de secciones prioritarias</div>
          <div className="terr-cob-pct">{cob.pct != null ? `${cob.pct}%` : "—"}</div>
          <div className="terr-cob-det">
            {cob.prioritarias_cubiertas} de {cob.prioritarias} prioritarias con al menos una acción ·
            {" "}{cob.secciones_con_actividad}/{cob.total_secciones} secciones activas
          </div>
        </div>
        <div className="terr-cob-barra">
          <div className="terr-cob-fill" style={{ width: `${cob.pct || 0}%` }} />
        </div>
      </div>

      {/* Geoportal + panel lateral */}
      <div className="terr-mapa-fila">
        <div className="terr-mapa-col">
          <GeoportalTerritorio
            ambito={ambito}
            catalogoActividades={cfg.catalogo_actividades}
            catalogoTipos={cfg.catalogo_tipos}
            onSeleccionar={setSeleccion}
          />
        </div>

        {/* Panel lateral de detalle */}
        {seleccion && (
          <aside className="terr-lateral">
            <button className="terr-lateral-x" onClick={() => setSeleccion(null)}>×</button>
            <div className="terr-lateral-tipo">{seleccion.actividad}</div>
            {seleccion.tipo && <span className="terr-lateral-badge">{seleccion.tipo}</span>}
            <dl className="terr-lateral-datos">
              <div><dt>Fecha</dt><dd>{seleccion.fecha}{seleccion.hora ? ` · ${String(seleccion.hora).slice(0,5)}` : ""}</dd></div>
              <div><dt>Sección</dt><dd>{seleccion.seccion ?? "—"}</dd></div>
              {seleccion.colonia && <div><dt>Colonia</dt><dd>{seleccion.colonia}</dd></div>}
              <div><dt>Alcaldía / ámbito</dt><dd>{seleccion.alcaldia ?? "—"}</dd></div>
              <div><dt>Coordenadas</dt><dd>{Number(seleccion.lat).toFixed(5)}, {Number(seleccion.lng).toFixed(5)}</dd></div>
              <div><dt>Líder de brigada</dt><dd>{seleccion.lider_brigada ?? "—"}</dd></div>
              <div><dt>Capturó</dt><dd>{seleccion.capturado_por ?? "—"}</dd></div>
            </dl>
            {(seleccion.fotos || []).length > 0 && (
              <div className="terr-lateral-fotos">
                <div className="terr-lateral-fotos-t">Fotografías ({seleccion.fotos.length})</div>
                <div className="terr-lateral-thumbs">
                  {seleccion.fotos.map((url, i) => (
                    <img key={i} src={url} alt={`foto ${i + 1}`} className="terr-thumb"
                      onClick={() => setCarrusel({ fotos: seleccion.fotos, i })} />
                  ))}
                </div>
              </div>
            )}
          </aside>
        )}
      </div>

      {/* Plan de ruta */}
      <section className="terr-plan">
        <div className="terr-plan-head">
          <h4 className="terr-plan-t">Plan de ruta</h4>
          <span className="terr-plan-nota">actividades programadas · {(cfg.plan_ruta || []).length}</span>
        </div>
        {(cfg.plan_ruta || []).length === 0 ? (
          <p className="terr-plan-vacio">No hay actividades futuras programadas.</p>
        ) : (
          <div className="terr-plan-lista">
            {cfg.plan_ruta.map((p) => (
              <div className="terr-plan-item" key={p.id}>
                <div className="terr-plan-fecha">
                  <span className="terr-plan-dia">{p.fecha?.slice(8, 10)}</span>
                  <span className="terr-plan-mes">{mesCorto(p.fecha)}</span>
                </div>
                <div className="terr-plan-cuerpo">
                  <div className="terr-plan-act"><span className="terr-plan-pt" style={{ background: p.color }} />{p.actividad}</div>
                  <div className="terr-plan-meta">Sección {p.seccion ?? "—"}{p.hora ? ` · ${String(p.hora).slice(0,5)}` : ""}{p.lider ? ` · ${p.lider}` : ""}</div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Modal carrusel de fotos */}
      {carrusel && (
        <div className="terr-carrusel-fondo" onClick={() => setCarrusel(null)}>
          <div className="terr-carrusel" onClick={(e) => e.stopPropagation()}>
            <button className="terr-carrusel-x" onClick={() => setCarrusel(null)}>×</button>
            <img src={carrusel.fotos[carrusel.i]} alt={`foto ${carrusel.i + 1}`} className="terr-carrusel-img" />
            {carrusel.fotos.length > 1 && (
              <>
                <button className="terr-carrusel-nav prev"
                  onClick={() => setCarrusel((c) => ({ ...c, i: (c.i - 1 + c.fotos.length) % c.fotos.length }))}>‹</button>
                <button className="terr-carrusel-nav next"
                  onClick={() => setCarrusel((c) => ({ ...c, i: (c.i + 1) % c.fotos.length }))}>›</button>
                <div className="terr-carrusel-contador">{carrusel.i + 1} / {carrusel.fotos.length}</div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

const MESES = ["ene","feb","mar","abr","may","jun","jul","ago","sep","oct","nov","dic"];
function mesCorto(iso) { if (!iso) return ""; return MESES[Number(iso.slice(5, 7)) - 1]; }
