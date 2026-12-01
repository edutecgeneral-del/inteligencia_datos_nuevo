#!/usr/bin/env python3
"""
onclusive.py — Cliente de Onclusive Social (antes Digimind) para el monitoreo digital.

Trae las menciones del espacio de trabajo configurado para la campaña (core.onclusive_config) y
las mete a la bandeja (core.mencion_cruda) con core.mencion_ingerir(). De ahí las clasifica el
clasificador de siempre (candidato por sus criterios, sentimiento recalculado y tema).

  · X (Twitter) NO se trae por la API: Onclusive la entrega sin texto ni autor (licencia de X).
    Las menciones de X entran por la carga manual del archivo que se exporta de Onclusive.
  · El tono que asigna Onclusive se guarda aparte (props.sentimiento_fuente) del recalculado.
  · Noticias, blogs, foros, web, TV, radio y podcast van a la capa 'medios'; lo demás a 'redes'.

API (ds_api.pdf): https://social.digimind.com/d/<cliente>/api/  · autenticación HTTP Basic
  · 250 lecturas por minuto para toda la cuenta → pausa entre páginas.
  · /mentions/fulltext pagina con pageToken (200 por página).

Variables de entorno (en ingesta/monitoreo/.env):
  DATABASE_URL       la misma cadena del backend
  ONCLUSIVE_CLAVE    clave con la que el backend cifra la contraseña de cada conexión

Uso manual:
  ./venv/bin/python onclusive.py --campana 2            # una corrida (como el orquestador)
  ./venv/bin/python onclusive.py --campana 2 --dry-run  # trae y cuenta, no escribe nada
"""
import os, sys, json, time, base64, argparse, urllib.parse, urllib.request, urllib.error
from datetime import datetime, timedelta, timezone

try:
    from dotenv import load_dotenv
    load_dotenv(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".env"))
except Exception:
    pass

SCHEMA = os.getenv("DB_SCHEMA", "core")
BASE = "https://social.digimind.com/d/{cliente}/api"
PAUSA = 0.3            # s entre llamadas (≈200/min, debajo del límite de 250)
POR_PAGINA = 200
TOPE_CORRIDA = 20000   # menciones máximas por corrida (protege una primera carga muy grande)
SOLAPE_H = 24          # se vuelve a pedir el último día: Onclusive recolecta con retraso

# media de Onclusive → (plataforma, capa). TWITTER no se trae.
MEDIOS = {
    "NEWS": ("Noticias", "medios"), "BLOG": ("Blog", "medios"), "FORUM": ("Foro", "medios"),
    "WEB": ("Web", "medios"), "TV": ("TV", "medios"), "RADIO": ("Radio", "medios"),
    "PODCAST": ("Podcast", "medios"),
    "FACEBOOK": ("Facebook", "redes"), "INSTAGRAM": ("Instagram", "redes"),
    "TIKTOK": ("TikTok", "redes"), "REDDIT": ("Reddit", "redes"), "THREADS": ("Threads", "redes"),
    "LINKEDIN": ("LinkedIn", "redes"), "BLUESKY": ("Bluesky", "redes"), "PINTEREST": ("Pinterest", "redes"),
    "TUMBLR": ("Tumblr", "redes"),
}
# Códigos de mediatype para el filtro (todo menos X/Twitter = 12).
MEDIATYPES = [2, 3, 5, 7, 11, 13, 35, 36, 37, 41, 42, 44, 45, 56, 57, 60]
TONO = {"POSITIVE": "positivo", "NEGATIVE": "negativo", "NEUTRAL": "neutral"}


def log(*a):
    print(*a, flush=True)


class ErrorOnclusive(Exception):
    pass


# ───────────────────────── API ─────────────────────────
def pedir(cfg, ruta, params):
    """GET a la API con autenticación Basic; reintenta en 429/5xx."""
    url = BASE.format(cliente=cfg["cliente_codigo"]) + ruta + "?" + urllib.parse.urlencode(params, doseq=True)
    cred = base64.b64encode(f"{cfg['usuario']}:{cfg['contrasena']}".encode()).decode()
    req = urllib.request.Request(url, headers={"Authorization": f"Basic {cred}", "Accept": "application/json"})
    for intento in range(4):
        time.sleep(PAUSA)
        try:
            with urllib.request.urlopen(req, timeout=120) as r:
                return json.load(r)
        except urllib.error.HTTPError as e:
            if e.code in (429, 500, 502, 503, 504) and intento < 3:
                time.sleep(15 * (intento + 1)); continue
            if e.code in (401, 403):
                raise ErrorOnclusive("Onclusive rechazó el usuario o la contraseña (o la cuenta no tiene acceso a la API)")
            raise ErrorOnclusive(f"Onclusive respondió HTTP {e.code}: {e.read().decode(errors='replace')[:200]}")
        except urllib.error.URLError as e:
            if intento < 3:
                time.sleep(10 * (intento + 1)); continue
            raise ErrorOnclusive(f"No se pudo conectar con Onclusive: {e.reason}")
    raise ErrorOnclusive("Onclusive no respondió")


def iso(dt):
    return dt.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.000Z")


def menciones(cfg, desde, hasta):
    """Itera las menciones (sin X) del espacio de trabajo entre dos fechas, de la más vieja a la más nueva."""
    filtro = " OR ".join(f"mediatype:{m}" for m in MEDIATYPES)
    token, vistos = "*", 0
    while True:
        d = pedir(cfg, "/mentions/fulltext", {
            "topic": cfg["topic_id"], "dateRangeType": "CUSTOM", "fromDate": iso(desde), "toDate": iso(hasta),
            "filter": filtro, "sort": "date asc", "maxResults": POR_PAGINA, "pageToken": token,
            "timeZone": "America/Mexico_City"})
        lote = d.get("mentions") or []
        for m in lote:
            yield m
        vistos += len(lote)
        sig = d.get("nextPageToken")
        if not lote or not sig or sig == token or vistos >= TOPE_CORRIDA:
            return
        token = sig


# ───────────────────────── Mapeo ─────────────────────────
def _i(v):
    try:
        return int(float(v))
    except (TypeError, ValueError):
        return None


def mapear(m):
    """Mención de Onclusive → post para core.mencion_ingerir, o None si no sirve."""
    media = str(m.get("media") or "").upper()
    if media in ("TWITTER", "X"):
        return None
    url = m.get("url") or None
    if media == "VIDEO":
        plat, capa = ("YouTube", "redes") if url and "youtu" in url else ("Video", "redes")
    else:
        plat, capa = MEDIOS.get(media, (media.title() or "Otro", "medios"))
    titulo = (m.get("title") or "").strip() or None
    texto = (m.get("content") or "").strip() or None
    if not texto and not titulo:
        return None
    ms = _i(m.get("date"))
    if not ms or not m.get("id"):
        return None
    fecha = datetime.fromtimestamp(ms / 1000, tz=timezone.utc)
    autor = m.get("author") or {}
    nombre_autor = (autor.get("displayName") or autor.get("name") or "").strip() or None
    if not nombre_autor and capa == "medios" and url:
        nombre_autor = urllib.parse.urlparse(url).netloc.removeprefix("www.") or None
    tono = TONO.get(str(m.get("tonality") or "").upper())
    return {
        "fuente_clave": "onclusive",
        "plataforma": plat,
        "id_externo": f"onc-{m['id']}",
        "fecha": fecha.isoformat(),
        "autor": nombre_autor,
        "titulo": titulo if titulo != texto else None,
        "texto": texto or titulo,
        "url": url,
        "followers": _i(m.get("audience")),
        "props": {
            "capa": capa, "fuente_dato": "onclusive", "sentimiento_fuente": tono,
            "conversacion": True,   # también va a la conversación general de la campaña
            "tono_onclusive": m.get("tonality"), "reach": _i(m.get("estimatedReach")),
            "interacciones": _i(m.get("estimatedInteractions")), "ranking": _i(m.get("ranking")),
            "pais": m.get("country"), "idioma": m.get("language"),
            "etiquetas": [t.get("value") for t in (m.get("tags") or []) if t.get("value")],
        },
    }, fecha


# ───────────────────────── Base de datos ─────────────────────────
def config(conn, campana):
    clave = os.getenv("ONCLUSIVE_CLAVE")
    if not clave:
        raise ErrorOnclusive("Falta ONCLUSIVE_CLAVE en el .env de la ingesta (la misma del backend)")
    cur = conn.cursor()
    cur.execute(f"""SELECT cliente_codigo, usuario, extensions.pgp_sym_decrypt(contrasena, %s) AS contrasena,
                           topic_id, desde, ultima_fecha_traida
                      FROM {SCHEMA}.onclusive_config WHERE campana_id = %s""", (clave, campana))
    fila = cur.fetchone(); cur.close()
    if not fila:
        raise ErrorOnclusive(f"La campaña {campana} no tiene conexión con Onclusive")
    c = dict(zip(["cliente_codigo", "usuario", "contrasena", "topic_id", "desde", "ultima_fecha_traida"], fila))
    if not c["topic_id"]:
        raise ErrorOnclusive("La conexión no tiene espacio de trabajo elegido")
    return c


def ventana(c, ahora):
    """Desde dónde pedir: lo último traído menos el solape; en la primera carga, 'desde' o 7 días."""
    if c.get("ultima_fecha_traida"):
        return c["ultima_fecha_traida"] - timedelta(hours=SOLAPE_H)
    if c.get("desde"):
        return datetime(c["desde"].year, c["desde"].month, c["desde"].day, tzinfo=timezone.utc)
    return ahora - timedelta(days=7)


def buscar_y_encolar(campana, conn=None, dry_run=False):
    """Una corrida para la campaña. Devuelve (encoladas, duplicadas, omitidas, fecha más reciente)."""
    import clasificador  # misma conexión que el resto de la ingesta
    propia = conn is None
    conn = conn or clasificador.conectar()
    try:
        c = config(conn, campana)
        ahora = datetime.now(timezone.utc)
        desde = ventana(c, ahora)
        log(f"   Onclusive: espacio {c['topic_id']} desde {desde:%Y-%m-%d %H:%M} UTC")
        cur = conn.cursor()
        nuevas = dup = omitidas = 0
        ultima = None
        por_plat = {}
        for m in menciones(c, desde, ahora):
            r = mapear(m)
            if r is None:
                omitidas += 1; continue
            post, fecha = r
            ultima = fecha if ultima is None or fecha > ultima else ultima
            if dry_run:
                nuevas += 1; por_plat[post["plataforma"]] = por_plat.get(post["plataforma"], 0) + 1; continue
            cur.execute(f"SELECT {SCHEMA}.mencion_ingerir(%s, %s::jsonb)", (campana, json.dumps(post, ensure_ascii=False)))
            res = cur.fetchone()[0]
            if res.get("insertado"):
                nuevas += 1; por_plat[post["plataforma"]] = por_plat.get(post["plataforma"], 0) + 1
            else:
                dup += 1
        if not dry_run:
            conn.commit()
        cur.close()
        detalle = ", ".join(f"{k} {v}" for k, v in sorted(por_plat.items(), key=lambda x: -x[1]))
        log(f"   Onclusive: {nuevas} nuevas, {dup} ya estaban, {omitidas} omitidas" + (f" ({detalle})" if detalle else ""))
        return nuevas, dup, omitidas, ultima
    finally:
        if propia:
            conn.close()


def marcar(campana, ok, mensaje, ultima=None):
    import clasificador
    conn = clasificador.conectar(); cur = conn.cursor()
    cur.execute(f"SELECT {SCHEMA}.onclusive_marcar(%s, %s, %s, %s)", (campana, ok, mensaje, ultima))
    conn.commit(); cur.close(); conn.close()


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description="Trae menciones de Onclusive Social a la bandeja de una campaña.")
    ap.add_argument("--campana", type=int, required=True)
    ap.add_argument("--dry-run", action="store_true", help="trae y cuenta, no escribe nada")
    a = ap.parse_args()
    try:
        n, d, o, u = buscar_y_encolar(a.campana, dry_run=a.dry_run)
        if not a.dry_run:
            marcar(a.campana, True, f"OK · {n} nuevas", u)
    except ErrorOnclusive as e:
        log(f"   [✗] {e}")
        if not a.dry_run:
            marcar(a.campana, False, str(e))
        sys.exit(1)
