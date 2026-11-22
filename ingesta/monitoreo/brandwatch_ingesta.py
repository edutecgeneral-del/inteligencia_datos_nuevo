#!/usr/bin/env python3
"""
brandwatch_ingesta.py — Ingesta de menciones de Brandwatch (Consumer Research API)
hacia core.mencion_candidato, consistente con el resto de la tubería de monitoreo.

Modelo query-based: Brandwatch recolecta por una QUERY (booleana) definida en un
proyecto; aquí se jalan las menciones por rango de fecha (cursor, 5000/página) y se
insertan directo en mencion_candidato (Brandwatch ya trae sentimiento).

Reglas de plataforma / capa:
  - Social (Facebook, Instagram, YouTube, Bluesky, Reddit, TikTok)  -> capa 'redes'
  - Noticias, Blogs, Foros                                          -> capa 'medios'
  - X (Twitter): por licencia de datos, el API NO devuelve texto/autor/fecha por
    mención (solo métricas agregadas) -> SE OMITE la ingesta por-mención. El volumen/
    sentimiento de X se maneja con los endpoints agregados de Brandwatch (aparte).

Variables de entorno (en ingesta/monitoreo/.env, junto al DATABASE_URL del backend):
  DATABASE_URL          cadena de conexión Postgres (la misma del backend)
  BRANDWATCH_USER       correo del usuario API de Brandwatch
  BRANDWATCH_PASS       contraseña
  BRANDWATCH_PROJECT    id del proyecto (ej. 1998412027)
  BRANDWATCH_QUERY      id de la query (ej. 2004148429)

Uso:
  ./venv/bin/python brandwatch_ingesta.py --campana 2 --candidato 5 \
       --desde 2026-01-01 [--hasta 2026-10-14] [--dry-run]

Dependencias:  pip install psycopg2-binary python-dotenv
"""
import os, sys, json, time, argparse, urllib.parse, urllib.request, urllib.error
from datetime import datetime, timezone

try:
    from dotenv import load_dotenv
    load_dotenv(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".env"))
except Exception:
    pass

import psycopg2, psycopg2.extras

API = "https://api.brandwatch.com"
SCHEMA = os.getenv("DB_SCHEMA", "core")

# pageTypeName / pageType  ->  (plataforma_normalizada, capa)
PLATAFORMA = {
    "x": ("X", "redes"), "twitter": ("X", "redes"),
    "facebook": ("Facebook", "redes"), "facebook public": ("Facebook", "redes"),
    "instagram": ("Instagram", "redes"), "instagram public": ("Instagram", "redes"),
    "youtube": ("YouTube", "redes"),
    "tiktok": ("TikTok", "redes"),
    "bluesky": ("Bluesky", "redes"),
    "reddit": ("Reddit", "redes"),
    "threads": ("Threads", "redes"),
    "online news": ("Noticias", "medios"), "news": ("Noticias", "medios"),
    "blogs": ("Blog", "medios"), "blog": ("Blog", "medios"),
    "forums": ("Foro", "medios"), "forum": ("Foro", "medios"),
    "review": ("Review", "medios"),
}
SENT = {"positive": ("positivo", 1), "negative": ("negativo", -1), "neutral": ("neutral", 0)}

def log(*a): print(*a, flush=True)

# ───────────────────────── Brandwatch API ─────────────────────────
def token():
    u = os.getenv("BRANDWATCH_USER"); p = os.getenv("BRANDWATCH_PASS")
    if not u or not p:
        sys.exit("Faltan BRANDWATCH_USER / BRANDWATCH_PASS en el entorno (.env).")
    q = urllib.parse.urlencode({"username": u, "grant_type": "api-password",
                                "client_id": "brandwatch-api-client"})
    body = urllib.parse.urlencode({"password": p}).encode()
    req = urllib.request.Request(f"{API}/oauth/token?{q}", data=body, method="POST")
    try:
        d = json.load(urllib.request.urlopen(req, timeout=60))
        return d["access_token"]
    except urllib.error.HTTPError as e:
        sys.exit(f"Auth Brandwatch falló: HTTP {e.code} {e.read().decode()[:300]}")

def paginar(tok, proyecto, query, desde, hasta, page_size=5000):
    """Itera todas las menciones del rango, página por página."""
    page = 0
    while True:
        params = urllib.parse.urlencode({
            "queryId": query, "startDate": desde, "endDate": hasta,
            "pageSize": page_size, "page": page})
        url = f"{API}/projects/{proyecto}/data/mentions?{params}"
        req = urllib.request.Request(url, headers={"Authorization": f"bearer {tok}"})
        for intento in range(3):
            try:
                d = json.load(urllib.request.urlopen(req, timeout=180)); break
            except urllib.error.HTTPError as e:
                if e.code in (429, 500, 502, 503) and intento < 2:
                    time.sleep(5 * (intento + 1)); continue
                raise
        res = d.get("results", [])
        if not res: break
        for m in res: yield m
        # paginación simple tope 10k; para históricos grandes, cursor:
        page += 1
        if page * page_size >= 10000:
            cur = d.get("nextCursor")
            if cur: yield from _por_cursor(tok, proyecto, query, desde, hasta, cur, page_size)
            break

def _por_cursor(tok, proyecto, query, desde, hasta, cursor, page_size):
    while cursor:
        params = urllib.parse.urlencode({
            "queryId": query, "startDate": desde, "endDate": hasta,
            "pageSize": page_size, "cursor": cursor})
        url = f"{API}/projects/{proyecto}/data/mentions?{params}"
        req = urllib.request.Request(url, headers={"Authorization": f"bearer {tok}"})
        d = json.load(urllib.request.urlopen(req, timeout=180))
        res = d.get("results", [])
        if not res: break
        for m in res: yield m
        cursor = d.get("nextCursor")

# ───────────────────────── Mapeo de campos ─────────────────────────
def _i(v):
    try: return int(v)
    except (TypeError, ValueError): return None

def mapear(m):
    """Brandwatch mention -> dict para mencion_candidato, o None si se omite."""
    raw = (m.get("pageTypeName") or m.get("pageType") or "").lower()
    plat, capa = PLATAFORMA.get(raw, (m.get("pageTypeName") or raw or "Otro", "medios"))
    # X / Twitter: sin contenido por mención -> se omite (se maneja con agregados)
    if plat == "X":
        return None
    fecha = m.get("date")
    texto = m.get("snippet") or m.get("fullText")
    if not fecha or not texto:
        return None  # sin fecha o sin texto no sirve para el feed
    slab, snum = SENT.get((m.get("sentiment") or "neutral").lower(), ("neutral", 0))

    likes = retweets = replies = quotes = bookmarks = views = followers = None
    p = plat
    if p == "Facebook":
        likes, retweets, replies = _i(m.get("facebookLikes")), _i(m.get("facebookShares")), _i(m.get("facebookComments"))
    elif p == "Instagram":
        likes, replies, followers = _i(m.get("instagramLikeCount")), _i(m.get("instagramCommentCount")), _i(m.get("instagramFollowerCount"))
    elif p == "YouTube":
        likes, replies, views, followers = _i(m.get("youtubeLikes")), _i(m.get("youtubeComments")), _i(m.get("youtubeViews")), _i(m.get("youtubeSubscriberCount"))
    elif p == "TikTok":
        likes, retweets, replies, views = _i(m.get("tiktokLikes")), _i(m.get("tiktokShares")), _i(m.get("tiktokComments")), _i(m.get("tiktokViews"))
    elif p == "Bluesky":
        likes, retweets, replies, quotes = _i(m.get("blueskyLikes")), _i(m.get("blueskyReposts")), _i(m.get("blueskyReplies")), _i(m.get("blueskyQuotes"))
    elif p == "Reddit":
        likes, replies = _i(m.get("redditScore")), _i(m.get("redditComments"))
    else:  # noticias / blogs / foros
        retweets = _i(m.get("socialShares") or m.get("shares"))

    return {
        "capa": capa, "plataforma": plat, "fecha": fecha,
        "autor": m.get("author") or m.get("fullname"),
        "titulo": m.get("title"), "texto": texto, "url": m.get("url"),
        "sent_label": slab, "sent_num": snum,
        "followers": followers, "likes": likes, "retweets": retweets,
        "replies": replies, "quotes": quotes, "bookmarks": bookmarks, "views": views,
        "reach": _i(m.get("reachEstimate")), "impresiones": _i(m.get("impressions")),
        "id_externo": m.get("resourceId") or m.get("guid"),
    }

# ───────────────────────── Ingesta ─────────────────────────
def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--campana", type=int, required=True)
    ap.add_argument("--candidato", type=int, required=True)
    ap.add_argument("--ambito", type=int, default=None,
                    help="opcional: el ámbito sale de la campaña; si se da, debe coincidir")
    ap.add_argument("--desde", default="2026-01-01")
    ap.add_argument("--hasta", default=None)
    ap.add_argument("--proyecto", default=os.getenv("BRANDWATCH_PROJECT"))
    ap.add_argument("--query", default=os.getenv("BRANDWATCH_QUERY"))
    ap.add_argument("--dry-run", action="store_true")
    a = ap.parse_args()
    if not a.proyecto or not a.query:
        sys.exit("Falta --proyecto/--query (o BRANDWATCH_PROJECT / BRANDWATCH_QUERY).")
    hasta = a.hasta or datetime.now(timezone.utc).strftime("%Y-%m-%d")
    desde_iso = f"{a.desde}T00:00:00"; hasta_iso = f"{hasta}T23:59:59"

    dburl = os.getenv("DATABASE_URL")
    if not dburl: sys.exit("Falta DATABASE_URL en el entorno (.env).")
    conn = psycopg2.connect(dburl); conn.autocommit = False
    cur = conn.cursor()

    # Los datos son de la CAMPAÑA: el ámbito sale de ella y el candidato debe ser suyo.
    cur.execute(f"SELECT ambito_id FROM {SCHEMA}.campana WHERE id=%s", (a.campana,))
    fila = cur.fetchone()
    if not fila: sys.exit(f"La campaña {a.campana} no existe.")
    if a.ambito is not None and a.ambito != fila[0]:
        sys.exit(f"--ambito {a.ambito} no es el de la campaña {a.campana} (es {fila[0]}).")
    a.ambito = fila[0]
    cur.execute(f"SELECT 1 FROM {SCHEMA}.candidato WHERE id=%s AND campana_id=%s", (a.candidato, a.campana))
    if not cur.fetchone(): sys.exit(f"El candidato {a.candidato} no es de la campaña {a.campana}.")

    # id_externos ya cargados para esta campaña (dedup)
    cur.execute(f"SELECT id_externo FROM {SCHEMA}.mencion_candidato WHERE campana_id=%s AND id_externo IS NOT NULL", (a.campana,))
    ya = {r[0] for r in cur.fetchall()}
    log(f"ya en BD (campaña {a.campana}): {len(ya)}")

    tok = token(); log("auth Brandwatch OK")
    ins = dict(); omit_x = 0; sin_contenido = 0; dup = 0; total = 0
    sql = (f"INSERT INTO {SCHEMA}.mencion_candidato "
           "(ambito_id,candidato_id,campana_id,capa,tipo_mencion,es_semilla,fecha_mencion,"
           "plataforma,autor,titulo,texto,url,sentimiento,sentimiento_label,"
           "followers,likes,retweets,replies,quotes,bookmarks,views,id_externo,props) "
           "VALUES (%s,%s,%s,%s,'post',false,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)")

    for m in paginar(tok, a.proyecto, a.query, desde_iso, hasta_iso):
        total += 1
        d = mapear(m)
        if d is None:
            raw = (m.get("pageTypeName") or "").lower()
            if raw in ("x", "twitter"): omit_x += 1
            else: sin_contenido += 1
            continue
        ext = d["id_externo"]
        if ext and ext in ya:
            dup += 1; continue
        if ext: ya.add(ext)
        ins[d["plataforma"]] = ins.get(d["plataforma"], 0) + 1
        if not a.dry_run:
            props = json.dumps({"reach": d["reach"], "impresiones": d["impresiones"], "fuente_dato": "brandwatch"})
            cur.execute(sql, (a.ambito, a.candidato, a.campana, d["capa"], d["fecha"],
                d["plataforma"], d["autor"], d["titulo"], d["texto"], d["url"],
                d["sent_num"], d["sent_label"], d["followers"], d["likes"], d["retweets"],
                d["replies"], d["quotes"], d["bookmarks"], d["views"], ext, props))

    if not a.dry_run:
        conn.commit()
    cur.close(); conn.close()

    log("\n──────── resumen ────────")
    log(f"recorridas: {total}  ·  X omitidas: {omit_x}  ·  sin contenido: {sin_contenido}  ·  duplicadas: {dup}")
    log(f"{'(dry-run) ' if a.dry_run else ''}insertadas: {sum(ins.values())}")
    for k, v in sorted(ins.items(), key=lambda x: -x[1]): log(f"   {k}: {v}")

if __name__ == "__main__":
    main()
