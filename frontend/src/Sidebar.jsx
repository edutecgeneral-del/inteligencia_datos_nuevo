// Sidebar.jsx — Barra lateral institucional GAM.
// Secciones, pilares con acordeón de sub-vistas, estado activo, items "próximo".
// AÑADIDO: botón de colapsar (props colapsado / onToggle). Apartados sin cambios.

import { NAV, ICONS } from "./navegacion";

function Icono({ name }) {
  return (
    <span
      className="icon"
      dangerouslySetInnerHTML={{
        __html: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ICONS[name] || ""}</svg>`,
      }}
    />
  );
}

// Ícono de chevron para el botón de colapsar (cambia de sentido según estado)
const chevron = (colapsado) =>
  colapsado
    ? '<polyline points="9 18 15 12 9 6"/>'
    : '<polyline points="15 18 9 12 15 6"/>';

export default function Sidebar({ activo, onSelect, colapsado, onToggle }) {
  return (
    <aside className={`sidebar${colapsado ? " collapsed" : ""}`}>
      <div className="sidebar-brand">
        <div className="brand-mark" />
        <div className="brand-text">
          Centro de Inteligencia
          <small>Gustavo A. Madero</small>
        </div>
      </div>

      <nav className="sidebar-nav">
        {NAV.map((item, i) => {
          if (item.sec) {
            return <div className="nav-section-label" key={`sec-${i}`}>{item.sec}</div>;
          }

          const esActivo =
            activo === item.key ||
            (item.views && item.views.some((v) => v.key === activo));

          if (item.soon) {
            return (
              <div className="nav-item soon" key={item.key} title={item.label}>
                <Icono name={item.icon} />
                <span className="label">
                  {item.label} <span className="badge-soon">· próximo</span>
                </span>
              </div>
            );
          }

          return (
            <div key={item.key}>
              <button
                className={`nav-item${esActivo ? " active" : ""}`}
                onClick={() => onSelect(item.key)}
                title={item.label}
              >
                <Icono name={item.icon} />
                <span className="label">{item.label}</span>
              </button>

              {item.views &&
                esActivo &&
                item.views.map((v) => (
                  <button
                    key={v.key}
                    className={`nav-item subview${activo === v.key ? " active" : ""}`}
                    onClick={() => onSelect(v.key)}
                  >
                    <span className="label">{v.label}</span>
                  </button>
                ))}
            </div>
          );
        })}
      </nav>

      <div className="sidebar-footer">
        <button
          className="collapse-toggle"
          onClick={onToggle}
          title={colapsado ? "Expandir" : "Colapsar"}
          aria-label={colapsado ? "Expandir barra lateral" : "Colapsar barra lateral"}
          dangerouslySetInnerHTML={{
            __html: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${chevron(colapsado)}</svg>`,
          }}
        />
        <span className="txt">
          <span className="fuerza">¡Late con Fuerza!</span>
          <br />
          Sistema de Monitoreo Estratégico
        </span>
      </div>
    </aside>
  );
}
