// PanelAdministracion.jsx — Administración del tablero de Campañas (fase 5 · bloque 5a).
//
// Solo para el superusuario (el backend lo exige en cada ruta /api/admin/*).
// Izquierda: lista de clientes. Derecha: el cliente elegido, en tres pestañas:
//   · Datos      — nombre, activo, límites de admins y coordinadores
//   · Identidad  — colores, tipografía, logo, logo del login y textura (con vista previa)
//   · Campañas   — alta/edición (ámbito existente, elección, partido, umbrales),
//                  archivo/reactivación, admins de cada campaña y (fase 5f-2) limpieza
//                  de los datos de prueba del desarrollo
//
// Los ámbitos no se crean aquí: llevan cartografía y se cargan en la base.
import { useEffect, useMemo, useState } from "react";
import { rutaAsset } from "./useIdentidad.js";
import { dominioLegible } from "./dominio.js";
import "./PanelAdministracion.css";

const API = (import.meta.env.VITE_API_URL || "http://localhost:3001") + "/api/admin";

async function pedir(ruta, { metodo = "GET", cuerpo } = {}) {
  const r = await fetch(`${API}${ruta}`, {
    method: metodo,
    credentials: "include",
    headers: cuerpo ? { "Content-Type": "application/json" } : undefined,
    body: cuerpo ? JSON.stringify(cuerpo) : undefined,
  });
  let d = {};
  try { d = await r.json(); } catch { /* respuesta vacía */ }
  if (!r.ok || d.ok === false) {
    const e = new Error(d.error || `Error ${r.status}`);
    e.status = r.status; e.datos = d;
    throw e;
  }
  return d;
}

const PESTANAS = [
  { clave: "campanas", nombre: "Campañas" },
  { clave: "identidad", nombre: "Identidad gráfica" },
  { clave: "datos", nombre: "Datos del cliente" },
];

export default function PanelAdministracion() {
  const [estado, setEstado] = useState("cargando"); // cargando | ok | sin-acceso | error
  const [error, setError] = useState(null);
  const [clientes, setClientes] = useState([]);
  const [catalogos, setCatalogos] = useState(null);
  const [selId, setSelId] = useState(null);     // id de cliente | "nuevo"
  const [pestana, setPestana] = useState("campanas");
  const [aviso, setAviso] = useState(null);

  async function cargar(mantener = true) {
    try {
      const [c, k] = await Promise.all([pedir("/clientes"), catalogos ? Promise.resolve(catalogos) : pedir("/catalogos")]);
      setClientes(c.clientes);
      if (!catalogos) setCatalogos(k);
      if (!mantener || selId == null) setSelId(c.clientes[0]?.id ?? "nuevo");
      setEstado("ok");
    } catch (e) {
      if (e.status === 401 || e.status === 403) setEstado("sin-acceso");
      else { setError(e.message); setEstado("error"); }
    }
  }
  useEffect(() => { cargar(false); }, []);

  function avisar(texto) { setAviso(texto); setTimeout(() => setAviso(null), 4000); }

  const cliente = clientes.find((c) => c.id === selId) || null;

  if (estado === "cargando") return <div className="adm"><div className="adm-vacio">Cargando…</div></div>;
  if (estado === "sin-acceso") {
    return <div className="adm"><div className="adm-bloqueo">
      <div className="adm-bloqueo-tit">Sin acceso</div>
      <p>La administración de clientes y campañas es solo para el superusuario.</p>
    </div></div>;
  }
  if (estado === "error") return <div className="adm"><div className="adm-error">{error}</div></div>;

  return (
    <div className="adm">
      {aviso && <div className="adm-toast">{aviso}</div>}
      <aside className="adm-lista">
        <div className="adm-lista-cab">
          <span>Clientes</span>
          <button className="adm-btn adm-btn-sec" onClick={() => { setSelId("nuevo"); setPestana("datos"); }}>+ Nuevo</button>
        </div>
        {clientes.map((c) => (
          <button key={c.id} className={"adm-cli" + (c.id === selId ? " on" : "") + (c.activo ? "" : " inactivo")}
                  onClick={() => setSelId(c.id)}>
            <span className="adm-cli-punto" style={{ background: c.identidad?.color_primario || "#c9c6bd" }} />
            <span className="adm-cli-nombre">{c.nombre}</span>
            <span className="adm-cli-n">{c.campanas.length}</span>
          </button>
        ))}
        {!clientes.length && <div className="adm-vacio">Aún no hay clientes.</div>}
        <div className="adm-lista-sep" />
        <button className={"adm-cli adm-cli-super" + (selId === "superusuarios" ? " on" : "")} onClick={() => setSelId("superusuarios")}>
          <span className="adm-cli-nombre">Superusuarios</span>
        </button>
      </aside>

      <section className="adm-detalle">
        {selId === "superusuarios" ? <Superusuarios avisar={avisar} /> : selId === "nuevo" ? (
          <>
            <h2 className="adm-tit">Nuevo cliente</h2>
            <FormCliente onGuardado={async (id) => { await cargar(); setSelId(id); setPestana("identidad"); avisar("Cliente creado. Ahora define su identidad y su primera campaña."); }} />
          </>
        ) : cliente ? (
          <>
            <h2 className="adm-tit">{cliente.nombre}{!cliente.activo && <span className="adm-chip gris">Inactivo</span>}</h2>
            <EnlacesCliente cliente={cliente} avisar={avisar} />
            <div className="adm-tabs">
              {PESTANAS.map((p) => (
                <button key={p.clave} className={"adm-tab" + (pestana === p.clave ? " on" : "")} onClick={() => setPestana(p.clave)}>{p.nombre}</button>
              ))}
            </div>
            {pestana === "datos" && <FormCliente key={cliente.id} cliente={cliente} onGuardado={async () => { await cargar(); avisar("Datos guardados"); }} />}
            {pestana === "identidad" && <FormIdentidad key={`${cliente.id}:${cliente.identidad?.actualizado_en || ""}`} cliente={cliente} clientes={clientes}
              onGuardado={async () => { await cargar(); avisar("Identidad guardada"); }}
              onCopiada={async (origen) => { await cargar(); avisar(`Identidad copiada de ${origen}`); }} />}
            {pestana === "campanas" && <Campanas key={cliente.id} cliente={cliente} catalogos={catalogos} onCambio={cargar} avisar={avisar} />}
          </>
        ) : <div className="adm-vacio">Elige un cliente.</div>}
      </section>
    </div>
  );
}

// ───────────────────────────────────────────────── Enlace de entrada del cliente
// /<ámbito>-<id cliente> (p. ej. /dl30-8): abre el login con la identidad gráfica del
// cliente y, al entrar, su campaña en ese ámbito. Uno por ámbito donde el cliente tiene campañas
// visibles. El número es el id del cliente (no su nombre). Entrar sigue pidiendo usuario y contraseña.
function EnlacesCliente({ cliente, avisar }) {
  // Con el dominio legible (campaña360, no su forma xn--…), para copiarlo y mandarlo así.
  const base = `${window.location.protocol}//${dominioLegible(window.location.host)}${import.meta.env.BASE_URL}`;
  const enlaces = cliente.enlaces || [];
  async function copiar(url) {
    try { await navigator.clipboard.writeText(url); avisar("Enlace copiado"); }
    catch { window.prompt("Copia el enlace:", url); }
  }
  return (
    <div className="adm-enlaces">
      <div className="adm-enlaces-tit">Enlace de entrada</div>
      {!enlaces.length ? (
        <p className="adm-ayuda">Se genera al crear la primera campaña del cliente (uno por ámbito).</p>
      ) : enlaces.map((e) => {
        const url = base + e.ruta;
        return (
          <div className="adm-enlace" key={e.ruta}>
            {enlaces.length > 1 && <span className="adm-enlace-amb">{e.ambito}</span>}
            <code className="adm-enlace-url" title={url}>{url}</code>
            <button className="adm-btn adm-btn-sec adm-btn-chico" onClick={() => copiar(url)}>Copiar</button>
            <a className="adm-btn adm-btn-sec adm-btn-chico" href={url} target="_blank" rel="noopener noreferrer">Abrir</a>
          </div>
        );
      })}
      {!!enlaces.length && (
        <p className="adm-ayuda">
          Abre el inicio de sesión con la identidad gráfica del cliente y, al entrar, su campaña.
          {!cliente.activo && " Mientras el cliente esté inactivo, su equipo no puede entrar."}
        </p>
      )}
    </div>
  );
}

// ───────────────────────────────────────────────── Datos del cliente
function FormCliente({ cliente, onGuardado }) {
  const [f, setF] = useState({
    nombre: cliente?.nombre ?? "", activo: cliente?.activo ?? true,
    max_admins: cliente?.max_admins ?? "", max_coordinadores: cliente?.max_coordinadores ?? "",
  });
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState(null);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value });

  async function guardar(e) {
    e.preventDefault();
    if (cliente?.activo && !f.activo && !window.confirm(
      `¿Desactivar a «${cliente.nombre}»? Nadie de su equipo podrá entrar a sus campañas (ni con usuario ni con código) hasta que lo vuelvas a activar.`)) return;
    setGuardando(true); setError(null);
    try {
      const d = cliente
        ? await pedir(`/clientes/${cliente.id}`, { metodo: "PUT", cuerpo: f })
        : await pedir("/clientes", { metodo: "POST", cuerpo: f });
      await onGuardado(d.id);
    } catch (e2) { setError(e2.message); } finally { setGuardando(false); }
  }

  return (
    <form className="adm-form" onSubmit={guardar}>
      <Campo etiqueta="Nombre del cliente" ayuda="Normalmente el nombre del candidato o de la organización.">
        <input value={f.nombre} onChange={set("nombre")} required maxLength={120} />
      </Campo>
      <div className="adm-fila">
        <Campo etiqueta="Límite de administradores" ayuda="Vacío = sin límite.">
          <input type="number" min="1" value={f.max_admins} onChange={set("max_admins")} />
        </Campo>
        <Campo etiqueta="Límite de coordinadores" ayuda="Vacío = sin límite.">
          <input type="number" min="1" value={f.max_coordinadores} onChange={set("max_coordinadores")} />
        </Campo>
      </div>
      {cliente && (
        <div>
          <label className="adm-check"><input type="checkbox" checked={f.activo} onChange={set("activo")} /> Cliente activo</label>
          <div className="adm-ayuda">
            Si lo desactivas, nadie de su equipo (administradores, coordinadores ni capturistas) puede entrar a sus
            campañas, ni en el tablero ni en la app de campo. Tú, como superusuario, las sigues viendo. No se borra nada.
          </div>
        </div>
      )}
      {error && <div className="adm-error">{error}</div>}
      <div className="adm-acciones">
        <button className="adm-btn" disabled={guardando}>{guardando ? "Guardando…" : cliente ? "Guardar cambios" : "Crear cliente"}</button>
      </div>
    </form>
  );
}

// ───────────────────────────────────────────────── Identidad gráfica
const COLORES = [
  { k: "color_primario", et: "Primario", ayuda: "Encabezados, botones y acentos fuertes." },
  { k: "color_secundario", et: "Secundario", ayuda: "Apoyo del primario." },
  { k: "color_acento", et: "Acento", ayuda: "Detalles y resaltados." },
  { k: "color_login", et: "Fondo del login", ayuda: "Color de fondo de la pantalla de entrada." },
];
// Medidas: ver el manual de Administración (§5.4). El encabezado muestra el logo en máx.
// 140 × 28 px, el inicio en máx. 220 × 48 px y el login a 300 px de ancho (220 en celular).
const IMAGENES = [
  { k: "logo", col: "logo_url", et: "Logo",
    ayuda: "Encabezado del tablero (máx. 140 × 28 px) e inicio (máx. 220 × 48 px); respaldo del login. Recomendado: horizontal, 900 px de ancho, fondo transparente." },
  { k: "logo_login", col: "logo_login_url", et: "Logo del login",
    ayuda: "Logo grande del login, 300 px de ancho y alto automático. Si no se define, se usa el logo. Recomendado: 900 × 300 px, horizontal." },
  { k: "textura", col: "textura_url", et: "Textura del login",
    ayuda: "Franja izquierda del login: 30 % del ancho (máx. 460 px) por todo el alto; se recorta, no se repite. Recomendado: 920 × 2400 px." },
];

// ───────────────────────────────────────────────── Copiar la identidad de otro cliente
// La copia queda como identidad PROPIA de este cliente (las imágenes subidas se duplican):
// después se puede cambiar cualquiera de los dos sin afectar al otro. El nombre visible no se copia.
function CopiarIdentidad({ cliente, clientes, onCopiada }) {
  const fuentes = (clientes || []).filter((c) => c.id !== cliente.id && c.identidad);
  const [desde, setDesde] = useState("");
  const [copiando, setCopiando] = useState(false);
  const [error, setError] = useState(null);
  if (!fuentes.length) return null;
  async function copiar() {
    const origen = fuentes.find((c) => String(c.id) === desde);
    if (!origen) return;
    const ok = window.confirm(
      `Se reemplazarán los colores, la tipografía, el logo, el logo del login y la textura de «${cliente.nombre}» ` +
      `por una COPIA de los de «${origen.nombre}».\n\nEl nombre visible de «${cliente.nombre}» no cambia. ` +
      `La copia es independiente: lo que cambies después en uno no afecta al otro.`);
    if (!ok) return;
    setCopiando(true); setError(null);
    try {
      await pedir(`/clientes/${cliente.id}/identidad/copiar`, { metodo: "POST", cuerpo: { desde: origen.id } });
      await onCopiada(origen.nombre);
    } catch (e) { setError(e.message); setCopiando(false); }
  }
  return (
    <div className="adm-copiar">
      <div className="adm-copiar-fila">
        <span className="adm-copiar-et">Copiar la identidad de otro cliente</span>
        <select value={desde} onChange={(e) => setDesde(e.target.value)}>
          <option value="">Elige un cliente…</option>
          {fuentes.map((c) => <option key={c.id} value={c.id}>{c.nombre}{c.identidad?.nombre_display ? ` · ${c.identidad.nombre_display}` : ""}</option>)}
        </select>
        <button type="button" className="adm-btn adm-btn-sec" disabled={!desde || copiando} onClick={copiar}>
          {copiando ? "Copiando…" : "Copiar"}
        </button>
      </div>
      <div className="adm-ayuda">Queda como identidad propia de este cliente: después puedes ajustarla sin tocar la del otro.</div>
      {error && <div className="adm-error">{error}</div>}
    </div>
  );
}

function FormIdentidad({ cliente, clientes, onGuardado, onCopiada }) {
  const ide = cliente.identidad || {};
  const [f, setF] = useState({
    // Con identidad ya guardada se respeta un nombre vacío (el logo ya dice el nombre);
    // solo la primera vez se propone el nombre del cliente.
    nombre_display: cliente.identidad ? (ide.nombre_display ?? "") : cliente.nombre,
    color_primario: ide.color_primario ?? "", color_secundario: ide.color_secundario ?? "",
    color_acento: ide.color_acento ?? "", color_login: ide.color_login ?? "",
    tipografia: ide.tipografia ?? "", tipografia_url: ide.tipografia_url ?? "",
    activo: ide.activo ?? true,
  });
  // Imágenes: undefined = conservar; null = quitar; "data:…" = nueva.
  const [imgs, setImgs] = useState({});
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState(null);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value });

  function vista(img) {
    if (imgs[img.k] === null) return null;
    if (imgs[img.k]) return imgs[img.k];
    return rutaAsset(ide[img.col]);
  }
  function elegirArchivo(k, archivo) {
    if (!archivo) return;
    if (archivo.size > 2 * 1024 * 1024) { setError("La imagen pesa más de 2 MB"); return; }
    const lector = new FileReader();
    lector.onload = () => setImgs((x) => ({ ...x, [k]: lector.result }));
    lector.readAsDataURL(archivo);
  }
  async function guardar(e) {
    e.preventDefault(); setGuardando(true); setError(null);
    const cuerpo = { ...f };
    for (const img of IMAGENES) if (img.k in imgs) cuerpo[img.k] = imgs[img.k];
    try {
      await pedir(`/clientes/${cliente.id}/identidad`, { metodo: "PUT", cuerpo });
      setImgs({});
      await onGuardado();
    } catch (e2) { setError(e2.message); } finally { setGuardando(false); }
  }

  const primario = /^#[0-9a-f]{6}$/i.test(f.color_primario) ? f.color_primario : "#9D1C2E";
  const acento = /^#[0-9a-f]{6}$/i.test(f.color_acento) ? f.color_acento : "#C8A55B";
  const logo = vista(IMAGENES[0]);

  return (
    <form className="adm-form" onSubmit={guardar}>
      <CopiarIdentidad cliente={cliente} clientes={clientes} onCopiada={onCopiada} />
      {/* Vista previa del encabezado del tablero: logo (máx. 140 × 28 px) y nombre visible. */}
      <div className="adm-prev" style={{ borderColor: primario }}>
        <div className="adm-prev-barra">
          {logo ? <img src={logo} alt="" /> : <span className="adm-prev-sinlogo">Sin logo</span>}
          {f.nombre_display && <span className="adm-prev-nombre">{f.nombre_display}</span>}
          <span className="adm-prev-migas" style={{ color: primario }}>INICIO <span>/</span> TERRITORIO</span>
        </div>
        <div className="adm-prev-cuerpo">
          <span className="adm-prev-boton" style={{ background: primario }}>Botón</span>
          <span className="adm-prev-acento" style={{ color: acento, borderColor: acento }}>Acento</span>
        </div>
      </div>

      <Campo etiqueta="Nombre visible" ayuda="Aparece junto al logo en el encabezado del tablero y en el inicio, bajo el logo del login y en la pestaña del navegador. Déjalo vacío si el logo ya dice el nombre.">
        <input value={f.nombre_display} onChange={set("nombre_display")} maxLength={120} />
      </Campo>

      <div className="adm-colores">
        {COLORES.map((c) => (
          <Campo key={c.k} etiqueta={c.et} ayuda={c.ayuda}>
            <div className="adm-color">
              <input type="color" value={/^#[0-9a-f]{6}$/i.test(f[c.k]) ? f[c.k] : "#ffffff"} onChange={set(c.k)} />
              <input value={f[c.k]} onChange={set(c.k)} placeholder="#RRGGBB" maxLength={7} />
            </div>
          </Campo>
        ))}
      </div>

      <div className="adm-fila">
        <Campo etiqueta="Tipografía" ayuda="Nombre de la familia, p. ej. Noto Sans.">
          <input value={f.tipografia} onChange={set("tipografia")} />
        </Campo>
        <Campo etiqueta="URL de la tipografía" ayuda="Enlace https de Google Fonts u otro.">
          <input value={f.tipografia_url} onChange={set("tipografia_url")} placeholder="https://fonts.googleapis.com/…" />
        </Campo>
      </div>

      <div className="adm-imagenes">
        {IMAGENES.map((img) => {
          const src = vista(img);
          return (
            <div key={img.k} className="adm-img">
              <div className="adm-img-et">{img.et}</div>
              <div className="adm-img-caja">{src ? <img src={src} alt="" /> : <span>Sin imagen</span>}</div>
              <div className="adm-img-acc">
                <label className="adm-btn adm-btn-sec">
                  Subir
                  <input type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" hidden
                         onChange={(e) => elegirArchivo(img.k, e.target.files?.[0])} />
                </label>
                {src && <button type="button" className="adm-link" onClick={() => setImgs((x) => ({ ...x, [img.k]: null }))}>Quitar</button>}
              </div>
              <div className="adm-ayuda">{img.ayuda} PNG, JPG, WebP o SVG, hasta 2 MB.</div>
            </div>
          );
        })}
      </div>

      <label className="adm-check"><input type="checkbox" checked={f.activo} onChange={set("activo")} /> Usar esta identidad (si se desactiva, el tablero toma la del ámbito)</label>
      {error && <div className="adm-error">{error}</div>}
      <div className="adm-acciones">
        <button className="adm-btn" disabled={guardando}>{guardando ? "Guardando…" : "Guardar identidad"}</button>
      </div>
    </form>
  );
}

// ───────────────────────────────────────────────── Campañas
function Campanas({ cliente, catalogos, onCambio, avisar }) {
  const [editando, setEditando] = useState(null);     // null | "nueva" | campaña
  const [agregandoAdmin, setAgregandoAdmin] = useState(null); // campaña
  const [credenciales, setCredenciales] = useState(null);
  const [archivando, setArchivando] = useState(null);
  const [limpiando, setLimpiando] = useState(null);
  const [error, setError] = useState(null);

  const elecciones = useMemo(() => new Map(catalogos.elecciones.map((e) => [e.id, e])), [catalogos]);

  async function reactivar(c) {
    try { await pedir(`/campanas/${c.id}/reactivar`, { metodo: "POST" }); await onCambio(); avisar("Campaña reactivada"); }
    catch (e) { setError(e.message); }
  }
  async function quitarAdmin(c, a) {
    if (!window.confirm(`¿Quitar a ${a.nombre} como administrador de «${c.nombre}»? Ya no podrá entrar a esa campaña.`)) return;
    try { await pedir(`/membresias/${a.membresia_id}/quitar`, { metodo: "POST" }); await onCambio(); avisar("Administrador quitado"); }
    catch (e) { setError(e.message); }
  }

  return (
    <div>
      <div className="adm-acciones adm-acciones-izq">
        <button className="adm-btn" onClick={() => setEditando("nueva")}>+ Nueva campaña</button>
      </div>
      {error && <div className="adm-error">{error}</div>}
      {credenciales && <Credenciales datos={credenciales} onCerrar={() => setCredenciales(null)} />}

      {!cliente.campanas.length && <div className="adm-vacio">Este cliente aún no tiene campañas.</div>}
      <div className="adm-camps">
        {cliente.campanas.map((c) => {
          const el = elecciones.get(c.eleccion_id);
          return (
            <div key={c.id} className={"adm-camp" + (c.estado === "archivada" ? " archivada" : "")}>
              <div className="adm-camp-cab">
                <div>
                  <div className="adm-camp-nombre">{c.nombre}</div>
                  <div className="adm-camp-meta">
                    {c.ambito} · {el ? `${el.cargo} (${el.proceso ?? "sin proceso"})` : "sin elección"}{c.anio ? ` · ${c.anio}` : ""}
                  </div>
                </div>
                {c.estado === "archivada"
                  ? <span className="adm-chip gris">Archivada · {c.archivado_modo === "oculta" ? "oculta" : "solo lectura"}</span>
                  : <span className="adm-chip verde">Activa</span>}
              </div>
              <div className="adm-camp-lectura">
                <span><b>{c.partido_ancla}</b> · {c.etiqueta_bloque}</span>
                <span>Duro ≥ {Number(c.umbral_duro)}% · Oposición &lt; {Number(c.umbral_oposicion)}%</span>
                <span>{c.miembros} persona(s) en la campaña</span>
              </div>
              <div className="adm-camp-admins">
                <span className="adm-camp-et">Administradores:</span>
                {c.admins.length ? c.admins.map((a) => (
                  <span key={a.membresia_id} className="adm-admin">
                    {a.nombre} <code>{a.usuario}</code>
                    <button className="adm-x" title="Quitar administrador" onClick={() => quitarAdmin(c, a)}>×</button>
                  </span>
                )) : <span className="adm-alerta">Sin administrador</span>}
              </div>
              <div className="adm-camp-acc">
                <button className="adm-btn adm-btn-sec" onClick={() => setEditando(c)}>Editar</button>
                <button className="adm-btn adm-btn-sec" onClick={() => setAgregandoAdmin(c)}>Agregar administrador</button>
                {c.estado === "archivada"
                  ? <button className="adm-btn adm-btn-sec" onClick={() => reactivar(c)}>Reactivar</button>
                  : <button className="adm-btn adm-btn-sec" onClick={() => setArchivando(c)}>Archivar</button>}
                <button className="adm-btn adm-btn-sec" onClick={() => setLimpiando(c)}>Datos de prueba</button>
              </div>
            </div>
          );
        })}
      </div>

      {editando && (
        <Modal titulo={editando === "nueva" ? "Nueva campaña" : `Editar «${editando.nombre}»`} onCerrar={() => setEditando(null)}>
          <FormCampana cliente={cliente} catalogos={catalogos} campana={editando === "nueva" ? null : editando}
            onGuardado={async (d) => {
              setEditando(null); await onCambio();
              if (d?.admin?.password) setCredenciales(d.admin);
              avisar(editando === "nueva" ? "Campaña creada" : d?.reclasificada ? "Campaña guardada; el mapa se reclasificó" : "Campaña guardada");
            }} />
        </Modal>
      )}
      {agregandoAdmin && (
        <Modal titulo={`Agregar admin a «${agregandoAdmin.nombre}»`} onCerrar={() => setAgregandoAdmin(null)}>
          <FormAdminSolo cliente={cliente} campana={agregandoAdmin}
            onGuardado={async (admin) => { setAgregandoAdmin(null); await onCambio(); if (admin?.password) setCredenciales(admin); avisar("Administrador agregado"); }} />
        </Modal>
      )}
      {limpiando && (
        <Modal titulo={`Datos de prueba de «${limpiando.nombre}»`} onCerrar={() => setLimpiando(null)}>
          <LimpiezaPrueba campana={limpiando} avisar={avisar} />
        </Modal>
      )}
      {archivando && (
        <Modal titulo={`Archivar «${archivando.nombre}»`} onCerrar={() => setArchivando(null)}>
          <Archivar campana={archivando} onHecho={async () => { setArchivando(null); await onCambio(); avisar("Campaña archivada"); }} />
        </Modal>
      )}
    </div>
  );
}

function FormCampana({ cliente, catalogos, campana, onGuardado }) {
  const nueva = !campana;
  const [f, setF] = useState({
    nombre: campana?.nombre ?? "",
    ambito_id: campana?.ambito_id ?? "",
    eleccion_id: campana?.eleccion_id ?? "",
    anio: campana?.anio ?? "",
    fecha_eleccion: campana?.fecha_eleccion ? String(campana.fecha_eleccion).slice(0, 10) : "",
    partido_ancla: campana?.partido_ancla ?? "",
    etiqueta_bloque: campana?.etiqueta_bloque ?? "",
    umbral_duro: campana?.umbral_duro != null ? Number(campana.umbral_duro) : 55,
    umbral_oposicion: campana?.umbral_oposicion != null ? Number(campana.umbral_oposicion) : 35,
  });
  const [etiquetaManual, setEtiquetaManual] = useState(!nueva);
  const [admin, setAdmin] = useState({ modo: "nuevo", nombre: "", apellido_pat: "", apellido_mat: "", telefono: "", usuario: "" });
  const [confirmar, setConfirmar] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState(null);

  const ambito = catalogos.ambitos.find((a) => a.id === Number(f.ambito_id));
  const elecciones = catalogos.elecciones.filter((e) => !ambito || e.entidad == null || ambito.entidad_cve == null || Number(e.entidad) === Number(ambito.entidad_cve));

  function set(k) {
    return (e) => {
      const v = e.target.value;
      const x = { ...f, [k]: v };
      if (k === "partido_ancla" && !etiquetaManual) x.etiqueta_bloque = v ? `${v} y su coalición` : "";
      if (k === "ambito_id") x.eleccion_id = "";
      setF(x);
      if (k === "etiqueta_bloque") setEtiquetaManual(true);
      setConfirmar(false);
    };
  }

  const ud = Number(f.umbral_duro), uo = Number(f.umbral_oposicion);
  const umbralesMal = !(ud > 0 && ud <= 100 && uo >= 0 && uo < ud);
  const cambiaLectura = !nueva && (f.partido_ancla !== campana.partido_ancla || f.etiqueta_bloque !== campana.etiqueta_bloque
    || ud !== Number(campana.umbral_duro) || uo !== Number(campana.umbral_oposicion) || Number(f.eleccion_id) !== campana.eleccion_id);

  async function guardar(e) {
    e.preventDefault(); setError(null);
    if (umbralesMal) { setError("Los umbrales deben estar entre 0 y 100 y el de oposición debe ser menor que el duro"); return; }
    if (cambiaLectura && !confirmar) { setConfirmar(true); return; }
    setGuardando(true);
    try {
      const cuerpo = { ...f, cliente_id: cliente.id };
      let d;
      if (nueva) d = await pedir("/campanas", { metodo: "POST", cuerpo: { ...cuerpo, admin } });
      else d = await pedir(`/campanas/${campana.id}`, { metodo: "PUT", cuerpo: { ...cuerpo, confirmar_reclasificar: cambiaLectura } });
      await onGuardado(d);
    } catch (e2) {
      if (e2.datos?.requiere_confirmacion) setConfirmar(true);
      setError(e2.message);
    } finally { setGuardando(false); }
  }

  return (
    <form className="adm-form" onSubmit={guardar}>
      <Campo etiqueta="Nombre de la campaña" ayuda="P. ej. «D30 · Diputación Local 2027».">
        <input value={f.nombre} onChange={set("nombre")} required maxLength={120} />
      </Campo>
      <div className="adm-fila">
        <Campo etiqueta="Ámbito" ayuda={nueva ? "Solo los ámbitos ya cargados con su cartografía." : "El ámbito no se cambia: los datos capturados ya dependen de él."}>
          <select value={f.ambito_id} onChange={set("ambito_id")} required disabled={!nueva}>
            <option value="">Elige…</option>
            {catalogos.ambitos.map((a) => <option key={a.id} value={a.id}>{a.nombre}</option>)}
          </select>
        </Campo>
        <Campo etiqueta="Elección que se analiza" ayuda="Define qué resultados históricos se leen para clasificar las secciones.">
          <select value={f.eleccion_id} onChange={set("eleccion_id")} required disabled={!f.ambito_id}>
            <option value="">Elige…</option>
            {elecciones.map((e) => <option key={e.id} value={e.id}>{e.cargo} · {e.proceso ?? "sin proceso"}</option>)}
          </select>
        </Campo>
      </div>
      <div className="adm-fila">
        <Campo etiqueta="Año de la campaña"><input type="number" min="2000" max="2100" value={f.anio} onChange={set("anio")} /></Campo>
        <Campo etiqueta="Fecha de la elección"><input type="date" value={f.fecha_eleccion} onChange={set("fecha_eleccion")} /></Campo>
      </div>

      <fieldset className="adm-grupo">
        <legend>Lectura electoral</legend>
        <p className="adm-ayuda">El partido y los umbrales clasifican cada sección como dura, blanda o de oposición en el análisis, el geoportal y el relato.</p>
        <div className="adm-fila">
          <Campo etiqueta="Partido de referencia">
            <select value={f.partido_ancla} onChange={set("partido_ancla")} required>
              <option value="">Elige…</option>
              {catalogos.partidos.map((p) => <option key={p.siglas} value={p.siglas}>{p.siglas} — {p.nombre}</option>)}
            </select>
          </Campo>
          <Campo etiqueta="Etiqueta del bloque" ayuda="Cómo se nombra al partido y sus aliados en el tablero.">
            <input value={f.etiqueta_bloque} onChange={set("etiqueta_bloque")} required maxLength={120} />
          </Campo>
        </div>
        <div className="adm-fila">
          <Campo etiqueta="Umbral de voto duro (%)" ayuda="Desde este porcentaje la sección es dura.">
            <input type="number" min="1" max="100" step="0.5" value={f.umbral_duro} onChange={set("umbral_duro")} required />
          </Campo>
          <Campo etiqueta="Umbral de oposición (%)" ayuda="Debajo de este porcentaje la sección es de oposición.">
            <input type="number" min="0" max="99" step="0.5" value={f.umbral_oposicion} onChange={set("umbral_oposicion")} required />
          </Campo>
        </div>
        {umbralesMal && <div className="adm-alerta">El umbral de oposición debe ser menor que el duro, y ambos entre 0 y 100.</div>}
      </fieldset>

      {nueva && (
        <fieldset className="adm-grupo">
          <legend>Administrador de la campaña</legend>
          <AdminCampos cliente={cliente} admin={admin} setAdmin={setAdmin} />
        </fieldset>
      )}

      {confirmar && cambiaLectura && (
        <div className="adm-confirmar">
          <b>Esto reclasifica todo el mapa de la campaña.</b> Al cambiar el partido, la elección o los umbrales,
          todas las secciones se vuelven a clasificar como duras, blandas o de oposición en el análisis, el geoportal
          y el relato. Pulsa «Confirmar y guardar» para continuar.
        </div>
      )}
      {error && <div className="adm-error">{error}</div>}
      <div className="adm-acciones">
        <button className="adm-btn" disabled={guardando || umbralesMal}>
          {guardando ? "Guardando…" : confirmar && cambiaLectura ? "Confirmar y guardar" : nueva ? "Crear campaña" : "Guardar cambios"}
        </button>
      </div>
    </form>
  );
}

function AdminCampos({ cliente, admin, setAdmin }) {
  const [existentes, setExistentes] = useState(null);
  useEffect(() => {
    pedir(`/clientes/${cliente.id}/admins`).then((d) => setExistentes(d.admins)).catch(() => setExistentes([]));
  }, [cliente.id]);
  const set = (k) => (e) => setAdmin({ ...admin, [k]: e.target.value });

  return (
    <>
      <div className="adm-radios">
        <label><input type="radio" checked={admin.modo === "nuevo"} onChange={() => setAdmin({ ...admin, modo: "nuevo" })} /> Crear un usuario nuevo</label>
        <label className={existentes?.length ? "" : "off"}>
          <input type="radio" disabled={!existentes?.length} checked={admin.modo === "existente"}
                 onChange={() => setAdmin({ ...admin, modo: "existente", usuario_id: existentes[0]?.usuario_id })} />
          Usar un administrador que ya tiene este cliente{existentes && !existentes.length ? " (no hay)" : ""}
        </label>
      </div>
      {admin.modo === "nuevo" ? (
        <>
          <div className="adm-fila">
            <Campo etiqueta="Nombre"><input value={admin.nombre} onChange={set("nombre")} required /></Campo>
            <Campo etiqueta="Apellido paterno"><input value={admin.apellido_pat} onChange={set("apellido_pat")} required /></Campo>
            <Campo etiqueta="Apellido materno"><input value={admin.apellido_mat} onChange={set("apellido_mat")} /></Campo>
          </div>
          <div className="adm-fila">
            <Campo etiqueta="Teléfono"><input value={admin.telefono} onChange={set("telefono")} /></Campo>
            <Campo etiqueta="Usuario (opcional)" ayuda="Minúsculas, números, punto o guion. Si se deja vacío se genera uno.">
              <input value={admin.usuario} onChange={(e) => setAdmin({ ...admin, usuario: e.target.value.toLowerCase() })} />
            </Campo>
          </div>
          <p className="adm-ayuda">La contraseña se genera sola y se muestra una sola vez al guardar.</p>
        </>
      ) : (
        <Campo etiqueta="Administrador">
          <select value={admin.usuario_id ?? ""} onChange={(e) => setAdmin({ ...admin, usuario_id: Number(e.target.value) })}>
            {(existentes || []).map((u) => <option key={u.usuario_id} value={u.usuario_id}>{u.nombre} ({u.usuario})</option>)}
          </select>
        </Campo>
      )}
    </>
  );
}

function FormAdminSolo({ cliente, campana, onGuardado }) {
  const [admin, setAdmin] = useState({ modo: "nuevo", nombre: "", apellido_pat: "", apellido_mat: "", telefono: "", usuario: "" });
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState(null);
  async function guardar(e) {
    e.preventDefault(); setGuardando(true); setError(null);
    try { const d = await pedir(`/campanas/${campana.id}/admins`, { metodo: "POST", cuerpo: admin }); await onGuardado(d.admin); }
    catch (e2) { setError(e2.message); } finally { setGuardando(false); }
  }
  return (
    <form className="adm-form" onSubmit={guardar}>
      <AdminCampos cliente={cliente} admin={admin} setAdmin={setAdmin} />
      {error && <div className="adm-error">{error}</div>}
      <div className="adm-acciones"><button className="adm-btn" disabled={guardando}>{guardando ? "Guardando…" : "Agregar administrador"}</button></div>
    </form>
  );
}

function Archivar({ campana, onHecho }) {
  const [modo, setModo] = useState("solo_lectura");
  const [error, setError] = useState(null);
  async function archivar() {
    try { await pedir(`/campanas/${campana.id}/archivar`, { metodo: "POST", cuerpo: { modo } }); await onHecho(); }
    catch (e) { setError(e.message); }
  }
  return (
    <div className="adm-form">
      <p className="adm-ayuda">
        Archivar no borra nada y se puede reactivar después. Mientras esté archivada nadie captura ni edita
        (tampoco el superusuario) y la app de campo deja de aceptar capturas de esta campaña.
      </p>
      <div className="adm-radios adm-radios-col">
        <label><input type="radio" checked={modo === "solo_lectura"} onChange={() => setModo("solo_lectura")} /> <b>Solo lectura</b>: su equipo la sigue viendo y consultando.</label>
        <label><input type="radio" checked={modo === "oculta"} onChange={() => setModo("oculta")} /> <b>Oculta</b>: desaparece para su equipo y nadie de él puede entrar. Tú la sigues viendo.</label>
      </div>
      {error && <div className="adm-error">{error}</div>}
      <div className="adm-acciones"><button className="adm-btn" onClick={archivar}>Archivar campaña</button></div>
    </div>
  );
}

// Fase 5f-2: limpieza de los datos de prueba del desarrollo (solo superusuario). Vista previa por
// tabla; borra solo lo marcado como prueba en las tablas elegidas, tras escribir el nombre exacto
// de la campaña. Menciones, monitoreo, configuración y usuarios nunca entran.
function LimpiezaPrueba({ campana, avisar }) {
  const [vista, setVista] = useState(null);
  const [error, setError] = useState(null);
  const [elegidas, setElegidas] = useState(new Set());
  const [confirmacion, setConfirmacion] = useState("");
  const [borrando, setBorrando] = useState(false);
  const [resultado, setResultado] = useState(null);

  async function cargar(conResultado = null) {
    try {
      const v = await pedir(`/campanas/${campana.id}/limpieza`);
      setVista(v);
      setElegidas(new Set(v.tablas.filter((t) => t.prueba > 0).map((t) => t.tabla)));
      setError(null);
      if (conResultado) setResultado(conResultado);
    } catch (e) { setError(e.message); }
  }
  useEffect(() => { cargar(); }, [campana.id]);

  if (error && !vista) return <div className="adm-error">{error}</div>;
  if (!vista) return <div className="adm-vacio">Cargando…</div>;

  const etiquetas = Object.fromEntries(vista.tablas.map((t) => [t.tabla, `${t.modulo} · ${t.etiqueta}`]));
  const modulos = [...new Set(vista.tablas.map((t) => t.modulo))];
  const aBorrar = vista.tablas.filter((t) => elegidas.has(t.tabla));
  const nRegistros = aBorrar.reduce((s, t) => s + t.prueba, 0);
  const nAdjuntos = aBorrar.reduce((s, t) => s + t.adjuntos, 0);
  // Igual que el backend: sin acentos, mayúsculas, espacios ni signos (el «·» no está en el teclado).
  const comparable = (s) => String(s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");
  const confirmado = comparable(confirmacion) !== "" && comparable(confirmacion) === comparable(vista.campana.nombre);
  const alternar = (tabla) => setElegidas((s) => { const n = new Set(s); if (n.has(tabla)) n.delete(tabla); else n.add(tabla); return n; });

  async function borrar() {
    setBorrando(true); setError(null);
    try {
      const r = await pedir(`/campanas/${campana.id}/limpieza`, { metodo: "POST", cuerpo: { tablas: [...elegidas], confirmacion } });
      setConfirmacion("");
      await cargar(r);
      avisar("Datos de prueba borrados");
    } catch (e) { setError(e.message); }
    finally { setBorrando(false); }
  }

  return (
    <div className="adm-form adm-limp">
      <p className="adm-ayuda">
        Borra solo los registros marcados como prueba en las tablas que elijas. Lo que se capture
        de ahora en adelante no lleva esa marca y no se toca. No se puede deshacer.
      </p>
      {resultado && (
        <div className="adm-limp-hecho" role="status">
          <b>Listo.</b> Se borraron{" "}
          {Object.entries(resultado.borrados).filter(([, n]) => n > 0).map(([t, n]) => `${n.toLocaleString("es-MX")} de ${etiquetas[t] || t}`).join("; ") || "0 registros"}
          {resultado.archivos > 0 && `; ${resultado.archivos} archivo(s) privado(s)`}
          {resultado.fotos > 0 && `; ${resultado.fotos} foto(s) del servidor`}.
        </div>
      )}
      <table className="adm-limp-tabla">
        <thead><tr><th /><th>Qué</th><th className="num">De prueba</th><th className="num">Total</th></tr></thead>
        {modulos.map((m) => (
          <tbody key={m}>
            <tr className="adm-limp-mod"><td colSpan={4}>{m}</td></tr>
            {vista.tablas.filter((t) => t.modulo === m).map((t) => (
              <tr key={t.tabla} className={t.prueba ? "" : "vacia"}>
                <td><input type="checkbox" aria-label={t.etiqueta} disabled={!t.prueba}
                  checked={elegidas.has(t.tabla)} onChange={() => alternar(t.tabla)} /></td>
                <td>{t.etiqueta}{t.adjuntos > 0 && <span className="adm-limp-adj"> · {t.adjuntos} archivo(s) o foto(s)</span>}</td>
                <td className="num">{t.prueba.toLocaleString("es-MX")}</td>
                <td className="num">{t.total.toLocaleString("es-MX")}</td>
              </tr>
            ))}
          </tbody>
        ))}
      </table>
      <div className="adm-limp-fuera">
        <b>Nunca se borran:</b>
        <ul>{vista.excluidos.map((x) => <li key={x}>{x}</li>)}</ul>
      </div>
      <Campo etiqueta={`Para confirmar, escribe el nombre de la campaña: ${vista.campana.nombre}`} ayuda="No importan acentos, mayúsculas ni signos como «·».">
        <input value={confirmacion} onChange={(e) => setConfirmacion(e.target.value)} placeholder={vista.campana.nombre} autoComplete="off" />
      </Campo>
      {error && <div className="adm-error">{error}</div>}
      <div className="adm-acciones">
        <span className="adm-limp-resumen">
          {nRegistros ? `${nRegistros.toLocaleString("es-MX")} registro(s) de prueba${nAdjuntos ? ` y ${nAdjuntos} archivo(s) o foto(s)` : ""}` : "Nada elegido para borrar"}
        </span>
        <button className="adm-btn adm-btn-peligro" disabled={!nRegistros || !confirmado || borrando} onClick={borrar}>
          {borrando ? "Borrando…" : "Borrar datos de prueba"}
        </button>
      </div>
    </div>
  );
}

function Credenciales({ datos, onCerrar, titulo = "Acceso del administrador" }) {
  const [copiado, setCopiado] = useState(false);
  const texto = `Usuario: ${datos.usuario}\nContraseña: ${datos.password}`;
  return (
    <div className="adm-cred">
      <div className="adm-cred-tit">{titulo}{datos.nombre ? ` · ${datos.nombre}` : ""}</div>
      <div className="adm-cred-datos">
        <div><span>Usuario</span><code>{datos.usuario}</code></div>
        <div><span>Contraseña</span><code>{datos.password}</code></div>
      </div>
      <p>Esta contraseña se muestra <b>una sola vez</b>. Cópiala y entrégasela a la persona.</p>
      <div className="adm-acciones adm-acciones-izq">
        <button className="adm-btn" onClick={async () => { try { await navigator.clipboard.writeText(texto); setCopiado(true); } catch { /* sin portapapeles */ } }}>
          {copiado ? "Copiado" : "Copiar"}
        </button>
        <button className="adm-btn adm-btn-sec" onClick={onCerrar}>Ya la guardé</button>
      </div>
    </div>
  );
}

// ───────────────────────────────────────────────── Superusuarios
// Acceso total a todos los clientes y campañas, a esta Administración y a la limpieza de datos
// de prueba. Se dan de alta con usuario y contraseña temporal (se muestra una sola vez).
function Superusuarios({ avisar }) {
  const [lista, setLista] = useState(null);
  const [error, setError] = useState(null);
  const [f, setF] = useState({ nombre: "", usuario: "", email: "" });
  const [guardando, setGuardando] = useState(false);
  const [credenciales, setCredenciales] = useState(null);

  async function cargar() {
    try { setLista((await pedir("/superusuarios")).superusuarios); setError(null); } catch (e) { setError(e.message); }
  }
  useEffect(() => { cargar(); }, []);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  async function crear(e) {
    e.preventDefault(); setGuardando(true); setError(null);
    try {
      const d = await pedir("/superusuarios", { metodo: "POST", cuerpo: f });
      setCredenciales(d.superusuario); setF({ nombre: "", usuario: "", email: "" });
      await cargar(); avisar("Superusuario dado de alta");
    } catch (e2) { setError(e2.message); } finally { setGuardando(false); }
  }
  async function estado(u, activo) {
    if (!activo && !window.confirm(`¿Desactivar a ${u.nombre || u.usuario}? Ya no podrá entrar al tablero.`)) return;
    try { await pedir(`/superusuarios/${u.id}/estado`, { metodo: "POST", cuerpo: { activo } }); await cargar(); avisar(activo ? "Superusuario activado" : "Superusuario desactivado"); }
    catch (e) { setError(e.message); }
  }
  async function contrasena(u) {
    if (!window.confirm(`¿Generar una contraseña nueva para ${u.nombre || u.usuario}? La anterior dejará de servir.`)) return;
    try { const d = await pedir(`/superusuarios/${u.id}/contrasena`, { metodo: "POST" }); setCredenciales(d); }
    catch (e) { setError(e.message); }
  }

  return (
    <>
      <h2 className="adm-tit">Superusuarios</h2>
      <p className="adm-ayuda adm-super-aviso">
        Un superusuario ve y cambia todo: todos los clientes y sus campañas, esta Administración y la limpieza de
        datos de prueba, y puede dar de alta a cualquier rol. Dalo solo a personas de mucha confianza.
      </p>
      {credenciales && <Credenciales titulo="Acceso del superusuario" datos={credenciales} onCerrar={() => setCredenciales(null)} />}
      {error && <div className="adm-error">{error}</div>}
      {!lista ? <div className="adm-vacio">Cargando…</div> : (
        <table className="adm-tabla">
          <thead><tr><th>Nombre</th><th>Usuario</th><th>Correo</th><th>Último acceso</th><th>Estado</th><th></th></tr></thead>
          <tbody>
            {lista.map((u) => (
              <tr key={u.id} className={u.activo ? "" : "inactivo"}>
                <td>{u.nombre || "—"}{u.soy_yo && <span className="adm-chip">tú</span>}</td>
                <td><code>{u.usuario}</code></td>
                <td>{u.email || "—"}</td>
                <td>{u.ultimo_acceso ? new Date(u.ultimo_acceso).toLocaleString("es-MX", { dateStyle: "medium", timeStyle: "short" }) : "Nunca"}</td>
                <td>{u.activo ? "Activo" : <span className="adm-chip gris">Inactivo</span>}</td>
                <td className="adm-tabla-acc">
                  {u.activo && <button className="adm-btn adm-btn-sec" onClick={() => contrasena(u)}>Nueva contraseña</button>}
                  {!u.soy_yo && (u.activo
                    ? <button className="adm-btn adm-btn-sec" onClick={() => estado(u, false)}>Desactivar</button>
                    : <button className="adm-btn adm-btn-sec" onClick={() => estado(u, true)}>Activar</button>)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <h3 className="adm-subtit">Dar de alta un superusuario</h3>
      <form className="adm-form" onSubmit={crear}>
        <div className="adm-fila">
          <Campo etiqueta="Nombre completo"><input value={f.nombre} onChange={set("nombre")} required maxLength={120} /></Campo>
          <Campo etiqueta="Usuario" ayuda="De 4 a 40 caracteres: minúsculas, números, punto, guion o guion bajo.">
            <input value={f.usuario} onChange={set("usuario")} required minLength={4} maxLength={40} pattern="[a-z0-9._-]{4,40}" autoCapitalize="none" />
          </Campo>
        </div>
        <Campo etiqueta="Correo (opcional)"><input type="email" value={f.email} onChange={set("email")} maxLength={120} /></Campo>
        <div className="adm-acciones">
          <button className="adm-btn" disabled={guardando}>{guardando ? "Dando de alta…" : "Dar de alta superusuario"}</button>
        </div>
      </form>
    </>
  );
}

function Modal({ titulo, onCerrar, children }) {
  return (
    <div className="adm-modal-fondo" onMouseDown={(e) => { if (e.target === e.currentTarget) onCerrar(); }}>
      <div className="adm-modal" role="dialog" aria-label={titulo}>
        <div className="adm-modal-cab">
          <span>{titulo}</span>
          <button className="adm-x" onClick={onCerrar} aria-label="Cerrar">×</button>
        </div>
        <div className="adm-modal-cuerpo">{children}</div>
      </div>
    </div>
  );
}

function Campo({ etiqueta, ayuda, children }) {
  return (
    <label className="adm-campo">
      <span className="adm-campo-et">{etiqueta}</span>
      {children}
      {ayuda && <span className="adm-ayuda">{ayuda}</span>}
    </label>
  );
}
