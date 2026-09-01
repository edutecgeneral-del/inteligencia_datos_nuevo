// colaOffline.js — cola de capturas resistente a mala señal.
//
// Principio: guardar SIEMPRE primero en el teléfono (IndexedDB), luego intentar
// subir. Si no hay señal, la visita queda en cola y se reintenta sola:
//   • cuando vuelve la conexión (evento 'online')
//   • periódicamente (red de seguridad)
//   • al abrir la app (por si quedaron pendientes de antes)
//
// Es genérico: sirve para brigadeo y cualquier otro módulo de captura. Cada item
// guarda su endpoint y su payload; la cola no sabe de qué módulo es.
//
// Una visita que el servidor RECHAZA (no por señal, sino por dato inválido) se
// marca 'error' tras varios intentos y queda visible para revisión — nunca se pierde.

const DB = "captura_campo";
const STORE = "cola";
const VERSION = 1;
const MAX_INTENTOS = 5;         // tras esto, se marca 'error' (revisar), no se borra
const PERIODO_MS = 30000;       // reintento periódico cada 30 s

let _db = null;
const oyentes = new Set();       // callbacks para avisar cambios (contador de pendientes)

// —————————————————— IndexedDB ——————————————————
function abrir() {
  if (_db) return Promise.resolve(_db);
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) {
        const os = db.createObjectStore(STORE, { keyPath: "id", autoIncrement: true });
        os.createIndex("estado", "estado", { unique: false });
      }
    };
    req.onsuccess = () => { _db = req.result; resolve(_db); };
    req.onerror = () => reject(req.error);
  });
}

function tx(modo) {
  return abrir().then((db) => db.transaction(STORE, modo).objectStore(STORE));
}

// —————————————————— API pública ——————————————————

// Encola una captura y dispara un intento de subida inmediato.
// item: { endpoint, payload, etiqueta }  (etiqueta = texto corto para la UI)
export async function encolar(item) {
  const os = await tx("readwrite");
  const registro = {
    ...item,
    estado: "pendiente",      // pendiente | subiendo | error
    intentos: 0,
    creado_en: Date.now(),
    ultimo_error: null,
  };
  await promal(os.add(registro));
  notificar();
  // Intento inmediato (si hay señal); si falla, queda en cola.
  procesar();
  return true;
}

// Lista todos los items (para la UI de pendientes/errores).
export async function listar() {
  const os = await tx("readonly");
  return promal(os.getAll());
}

// Cuenta cuántos hay por estado.
export async function contar() {
  const items = await listar();
  return {
    pendientes: items.filter((i) => i.estado === "pendiente" || i.estado === "subiendo").length,
    errores: items.filter((i) => i.estado === "error").length,
    total: items.length,
  };
}

// Suscribe un callback a cambios en la cola (devuelve función para desuscribir).
export function suscribir(cb) {
  oyentes.add(cb);
  // Primer disparo con el conteo real (asíncrono). Nunca llamar cb() sin datos:
  // el suscriptor espera un objeto {pendientes, errores, total}.
  contar().then((c) => { try { cb(c); } catch {} }).catch(() => {});
  return () => oyentes.delete(cb);
}

async function notificar() {
  const c = await contar();
  oyentes.forEach((cb) => { try { cb(c); } catch {} });
}

// Reintenta manualmente un item en error (lo vuelve a 'pendiente').
export async function reintentar(id) {
  const os = await tx("readwrite");
  const it = await promal(os.get(id));
  if (it) { it.estado = "pendiente"; it.intentos = 0; it.ultimo_error = null; await promal(os.put(it)); }
  notificar();
  procesar();
}

// —————————————————— Procesamiento de la cola ——————————————————
let procesando = false;

export async function procesar() {
  if (procesando) return;
  if (typeof navigator !== "undefined" && navigator.onLine === false) return; // sin señal, ni intentar
  procesando = true;
  try {
    const items = (await listar())
      .filter((i) => i.estado === "pendiente")
      .sort((a, b) => a.creado_en - b.creado_en); // más viejas primero (orden de captura)

    for (const it of items) {
      const ok = await subirUno(it);
      if (!ok) break; // si una falla por red, probablemente no hay señal: parar y reintentar luego
    }
  } finally {
    procesando = false;
  }
}

async function subirUno(it) {
  // marcar 'subiendo'
  await actualizar(it.id, { estado: "subiendo" });
  try {
    const r = await fetch(it.endpoint, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json", ...(it.cabecera || {}) },
      body: JSON.stringify(it.payload),
    });
    // Respuesta del servidor
    let data = null;
    try { data = await r.json(); } catch {}
    if (r.ok && data?.ok) {
      // subida exitosa → quitar de la cola
      await borrar(it.id);
      notificar();
      return true;
    }
    // El servidor respondió pero RECHAZÓ (dato inválido). Reintentar hasta MAX.
    const intentos = (it.intentos || 0) + 1;
    if (intentos >= MAX_INTENTOS) {
      await actualizar(it.id, { estado: "error", intentos, ultimo_error: data?.error || `HTTP ${r.status}` });
    } else {
      await actualizar(it.id, { estado: "pendiente", intentos, ultimo_error: data?.error || `HTTP ${r.status}` });
    }
    notificar();
    return true; // el servidor respondió: hay señal, seguir con las demás
  } catch (e) {
    // Falló el fetch → probablemente NO hay señal. Dejar 'pendiente', no contar intento.
    await actualizar(it.id, { estado: "pendiente" });
    notificar();
    return false; // señal caída: parar el lote
  }
}

async function actualizar(id, cambios) {
  const os = await tx("readwrite");
  const it = await promal(os.get(id));
  if (it) { Object.assign(it, cambios); await promal(os.put(it)); }
}
async function borrar(id) {
  const os = await tx("readwrite");
  await promal(os.delete(id));
}

// Envuelve un IDBRequest en promesa.
function promal(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

// —————————————————— Disparadores de reintento ——————————————————
let iniciado = false;
export function iniciarSincronizacion() {
  if (iniciado || typeof window === "undefined") return;
  iniciado = true;
  window.addEventListener("online", procesar);   // al volver la señal
  setInterval(procesar, PERIODO_MS);              // red de seguridad periódica
  procesar();                                     // al abrir la app
}
