// MarcaCliente.jsx — logo y nombre visible del cliente (Administración → Identidad gráfica).
import { esMarcaCliente } from "./useIdentidad.js";

// Logo y nombre visible del cliente. Solo con la marca propia del cliente (origen 'cliente');
// con el respaldo por ámbito no se muestra nada, como antes. Lo usan el encabezado de los
// módulos y el inicio de Campañas.
export default function MarcaCliente({ identidad, clase }) {
  if (!esMarcaCliente(identidad)) return null;
  const logo = identidad.logo_url;
  const nombre = identidad.nombre_display;
  if (!logo && !nombre) return null;
  return (
    <div className={clase}>
      {logo && <img className={`${clase}-logo`} src={logo} alt={nombre || "Logo"} />}
      {nombre && <span className={`${clase}-nombre`}>{nombre}</span>}
    </div>
  );
}
