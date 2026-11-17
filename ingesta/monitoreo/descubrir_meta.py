#!/usr/bin/env python3
# =====================================================================
# descubrir_meta.py — Motor de descubrimiento de posts de Meta vía Google
# =====================================================================
# Rompe la limitación de Meta (no hay búsqueda de menciones) usando el ÍNDICE
# DE GOOGLE: busca site:instagram.com / site:facebook.com con las variantes del
# nombre del candidato, toma los LINKS de los posts, y con Social Vault trae
# cada post completo (autor + contenido + comentarios). Todo se entrega al
# flujo de menciones que ya existe (clasifica candidato/sentimiento/tema).
#
# POR CAMPAÑA (fase 2): todo lo que se guarda (URLs y menciones) es de la campaña
# indicada con --campana; el ámbito sale de la campaña. Las queries se generan de
# candidato_criterio de esa campaña (core.descubrir_queries_google). Cero hardcode.
#
# Cadena:
#   1. core.descubrir_queries_google(ambito) → queries site:
#   2. Social Vault /google/search?query=... → URLs de posts (data.results)
#   3. guardar URLs nuevas en core.post_descubierto
#   4. por cada URL nueva: Social Vault /{plataforma}/post-info → post
#   5. entregar al flujo de menciones
#
# Uso:
#   export DATABASE_URL="postgresql://..."
#   export SOCIALVAULT_API_KEY="sk_live_..."
#   ./venv/bin/python descubrir_meta.py --campana 1 [--max-posts 50] [--dry-run]
# =====================================================================

import os, sys, re, json, time, argparse, urllib.request, urllib.parse
import psycopg2, psycopg2.extras

DB_URL = os.getenv("DATABASE_URL")
SV_KEY = os.getenv("SOCIALVAULT_API_KEY")
SV_BASE = "https://api.sociavault.com/v1/scrape"
SCHEMA = os.getenv("DB_SCHEMA", "core")

def log(m): print(m, flush=True)
def conectar(): return psycopg2.connect(DB_URL)

def sv_get(path, params):
    """GET a Social Vault con la API key."""
    url = SV_BASE + path + "?" + urllib.parse.urlencode(params)
    req = urllib.request.Request(url, headers={"x-api-key": SV_KEY, "User-Agent": "GAM-Inteligencia/1.0"})
    with urllib.request.urlopen(req, timeout=45) as r:
        return json.loads(r.read().decode())

# ---------- 1. queries de Google (de la base, multi-ámbito) ----------
def cargar_queries(conn, ambito_id):
    with conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor) as cur:
        cur.execute(f"SELECT plataforma, query FROM {SCHEMA}.descubrir_queries_google(%s)", (ambito_id,))
        return cur.fetchall()

# ---------- 2. Google search → URLs de posts ----------
POST_PATTERNS = {
    "instagram": re.compile(r"instagram\.com/(p|reel|tv)/[\w-]+", re.I),
    "facebook": re.compile(r"facebook\.com/[^/]+/(posts|videos)/|facebook\.com/permalink|facebook\.com/story\.php|facebook\.com/watch/?\?v=|facebook\.com/reel/", re.I),
}
def es_url_de_post(plataforma, url):
    pat = POST_PATTERNS.get(plataforma)
    return bool(pat and pat.search(url or ""))

def tipo_de_url(url):
    if re.search(r"/reel/", url, re.I): return "reel"
    if re.search(r"/(p|tv)/", url, re.I): return "post"
    if re.search(r"/posts/|permalink|story\.php|/videos/|/watch", url, re.I): return "post"
    return "otro"

def buscar_google(query, num=50):
    """Google search vía Social Vault. Param correcto: 'query'. Respuesta: data.results (dict indexado)."""
    try:
        data = sv_get("/google/search", {"query": query, "num": num})
    except Exception as e:
        log(f"   ! error Google '{query[:50]}': {e}"); return []
    d = data.get("data") or {}
    org = d.get("results") or d.get("organic_results") or []
    if isinstance(org, dict): org = list(org.values())
    urls = []
    for r in org:
        if isinstance(r, dict):
            u = r.get("url") or r.get("link")
            if u: urls.append(u)
    return urls

# ---------- 3. guardar URLs nuevas ----------
def guardar_urls(conn, campana_id, ambito_id, plataforma, urls, query):
    nuevas = 0
    with conn.cursor() as cur:
        for u in urls:
            if not es_url_de_post(plataforma, u):
                continue
            try:
                cur.execute(f"""
                    INSERT INTO {SCHEMA}.post_descubierto
                      (campana_id, ambito_id, plataforma, url, tipo_url, fuente, query_origen, estado)
                    VALUES (%s,%s,%s,%s,%s,'google',%s,'nuevo')
                    ON CONFLICT (campana_id, url) DO NOTHING
                """, (campana_id, ambito_id, plataforma, u, tipo_de_url(u), query))
                if cur.rowcount > 0: nuevas += 1
            except Exception as e:
                conn.rollback(); log(f"   ! error guardando url: {e}"); continue
    conn.commit()
    return nuevas

# ---------- 4. post-info por URL ----------
def traer_post(plataforma, url):
    path = "/instagram/post-info" if plataforma == "instagram" else "/facebook/post"
    try:
        return sv_get(path, {"url": url})
    except Exception as e:
        log(f"   ! error post-info {url[:50]}: {e}"); return None

def extraer_campos_ig(data):
    """Saca autor, caption, id de la respuesta de instagram/post-info."""
    try:
        m = data["data"]["data"]["xdt_shortcode_media"]
    except Exception:
        return None
    cap = ""
    try: cap = m["edge_media_to_caption"]["edges"][0]["node"]["text"]
    except Exception: pass
    owner = m.get("owner", {}) or {}
    return {
        "owner_handle": owner.get("username"),
        "owner_nombre": owner.get("full_name"),
        "texto": cap,
        "id_externo": m.get("shortcode") or m.get("id"),
    }

# ---------- 5. entregar al flujo de menciones ----------
def ingerir_mencion(conn, campana_id, plataforma, url, campos):
    """Inserta el post descubierto como mención de redes (post). El clasificador hace el resto."""
    with conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor) as cur:
        cur.execute(f"""
            INSERT INTO {SCHEMA}.mencion_candidato
              (campana_id, plataforma, tipo_mencion, capa, autor, texto, url, fecha_mencion, candidato_id)
            VALUES (%s,%s,'post','redes',%s,%s,%s, now(), NULL)
            ON CONFLICT DO NOTHING
            RETURNING id
        """, (campana_id, plataforma.capitalize(), campos.get("owner_nombre") or campos.get("owner_handle"),
              campos.get("texto"), url))
        r = cur.fetchone()
    conn.commit()
    return r is not None

def fijar_campana(conn, campana_id):
    """Valida la campaña, devuelve su ámbito y la fija en la sesión (app.campana_id) para
    que las funciones de la base (territorio_campana_activa) usen ESTA campaña."""
    with conn.cursor() as cur:
        cur.execute(f"SELECT ambito_id FROM {SCHEMA}.campana WHERE id = %s", (campana_id,))
        fila = cur.fetchone()
        if not fila:
            sys.exit(f"La campaña {campana_id} no existe.")
        cur.execute("SELECT set_config('app.campana_id', %s, false)", (str(campana_id),))
    conn.commit()
    return fila[0]

def main():
    ap = argparse.ArgumentParser(description="Descubrimiento de posts de Meta vía Google → Social Vault")
    ap.add_argument("--campana", type=int, required=True,
                    help="campaña dueña de lo que se descubra (el ámbito sale de la campaña)")
    ap.add_argument("--max-posts", type=int, default=50, help="tope de posts nuevos a procesar")
    ap.add_argument("--num-google", type=int, default=50, help="resultados por query de Google")
    ap.add_argument("--dry-run", action="store_true", help="solo busca y guarda URLs; no trae posts")
    args = ap.parse_args()

    if not DB_URL: sys.exit("Define DATABASE_URL")
    if not SV_KEY: sys.exit("Define SOCIALVAULT_API_KEY")

    conn = conectar()
    campana = args.campana
    ambito = fijar_campana(conn, campana)
    queries = cargar_queries(conn, ambito)
    log(f"── Descubrimiento Meta · campaña {campana} · ámbito {ambito} · {len(queries)} queries ──")

    total_nuevas = 0
    for q in queries:
        urls = buscar_google(q["query"], args.num_google)
        nuevas = guardar_urls(conn, campana, ambito, q["plataforma"], urls, q["query"])
        total_nuevas += nuevas
        log(f"   [{q['plataforma']}] {q['query'][:55]} → {len(urls)} urls, {nuevas} nuevas")
        time.sleep(0.5)
    log(f"── URLs nuevas de posts encoladas: {total_nuevas} ──")

    if args.dry_run:
        log("(dry-run) no se traen posts."); conn.close(); return

    with conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor) as cur:
        cur.execute(f"""
            SELECT id, plataforma, url FROM {SCHEMA}.post_descubierto
            WHERE campana_id=%s AND estado='nuevo' ORDER BY id LIMIT %s
        """, (campana, args.max_posts))
        pendientes = cur.fetchall()

    procesados = 0; ingeridos = 0
    for p in pendientes:
        data = traer_post(p["plataforma"], p["url"])
        campos = extraer_campos_ig(data) if (data and p["plataforma"] == "instagram") else None
        estado = "procesado"; owner = None
        if campos:
            owner = campos.get("owner_handle")
            if ingerir_mencion(conn, campana, p["plataforma"], p["url"], campos):
                ingeridos += 1
        else:
            estado = "error" if data is None else "procesado"
        with conn.cursor() as cur:
            cur.execute(f"""UPDATE {SCHEMA}.post_descubierto
                SET estado=%s, owner_handle=%s, procesado_en=now() WHERE id=%s""",
                (estado, owner, p["id"]))
        conn.commit()
        procesados += 1
        time.sleep(0.4)

    log(f"── Procesados: {procesados} · ingeridos como mención: {ingeridos} ──")
    log("   (Facebook post-info: ajustar extractor según el esquema real de la respuesta.)")
    conn.close()

if __name__ == "__main__":
    main()
