#!/usr/bin/env python3
# =====================================================================
# ingesta_bluesky.py — GAM Centro de Inteligencia (afinado + geo a calle)
# =====================================================================
# - Estrategia "seguridad amplia" (Opción 2): busca delito+CDMX, filtra a GAM
#   con clasificar_pertenencia. Bluesky tiene poco volumen; anclar a GAM mata
#   la señal (medido: ~1 post/30d anclado vs 15 caían en GAM con amplio).
# - Texto COMPLETO del post (ventaja de Bluesky sobre Google News).
# - CASCADA DE GEO A CALLE: core.extraer_direccion detecta calle → Nominatim
#   geocodifica → ingerir_mencion valida con ST_Contains. Si no hay calle o
#   Nominatim falla, cae a colonia (como siempre).
#
# Uso:
#   export DATABASE_URL="postgresql://postgres.<ref>:<pass>@aws-1-us-west-2.pooler.supabase.com:5432/postgres"
#   python3 ingesta_bluesky.py --dry-run
#   python3 ingesta_bluesky.py
#   python3 ingesta_bluesky.py --ventana 48
# =====================================================================

import os, sys, re, json, time, argparse, urllib.request, urllib.parse
from datetime import datetime, timezone, timedelta
import psycopg2, psycopg2.extras

BLUESKY_HOST = "https://api.bsky.app"        # host que permite searchPosts sin auth
SEARCH_PATH  = "/xrpc/app.bsky.feed.searchPosts"
MUNICIPIO_ID = 1
FUENTE_CLAVE = "bluesky"
VENTANA_HORAS = 24
NOMINATIM = "https://nominatim.openstreetmap.org/search"
ANCLA_NOMINATIM = "Gustavo A. Madero, CDMX"   # contexto para geocodificar calles

# --- Estrategia SEGURIDAD AMPLIA (Opción 2): delito + CDMX, filtrar a GAM ---
# Términos compactos (Bluesky es de bajo volumen; menos búsquedas, más amplias).
TERMINOS = [
    # seguridad amplia
    "balacera CDMX", "asalto CDMX", "homicidio CDMX", "extorsion CDMX",
    "detienen CDMX delito", "narcomenudeo CDMX",
    # protección civil amplia
    "incendio CDMX", "inundacion CDMX", "accidente CDMX",
    # hiperlocal (estos sí anclados, traen señal de GAM)
    "Gustavo A. Madero", "GAM CDMX",
]

# --- Sentimiento heurístico ---
NEG = re.compile(r"asalt|robo|balacera|disparo|muert|asesin|viol|secuestr|extorsi|incend|inundaci|herido|baleado|cadaver", re.IGNORECASE)
def sentimiento(t):
    return (-0.4, "negativo") if NEG.search(t) else (0.0, "neutro")

# --- Fetch Bluesky ---
def buscar_bluesky(q, limit=100, lang="es"):
    url = BLUESKY_HOST + SEARCH_PATH + "?" + urllib.parse.urlencode({"q": q, "limit": limit, "lang": lang})
    req = urllib.request.Request(url, headers={"User-Agent": "GAM-Inteligencia/1.0"})
    try:
        with urllib.request.urlopen(req, timeout=25) as r:
            return json.loads(r.read().decode())
    except Exception as e:
        print(f"   ! error '{q}': {e}", file=sys.stderr)
        return {"posts": []}

def reciente(iso, horas):
    try:
        return (datetime.now(timezone.utc) - datetime.fromisoformat(iso.replace("Z","+00:00"))) <= timedelta(hours=horas)
    except Exception:
        return False

def uri_a_url(uri, handle):
    m = re.search(r"/([^/]+)$", uri or "")
    rkey = m.group(1) if m else ""
    return f"https://bsky.app/profile/{handle}/post/{rkey}" if rkey and handle else ""

# --- Geocodificación a calle con Nominatim (con validación en el adaptador) ---
# Bounding box de GAM (pre-filtro rápido; ST_Contains hace la validación fina en BD)
GAM_BBOX = {"min_lat":19.44488,"max_lat":19.57996,"min_lng":-99.17631,"max_lng":-99.05081}

def nominatim_geocode(direccion):
    q = f"{direccion}, {ANCLA_NOMINATIM}"
    url = NOMINATIM + "?" + urllib.parse.urlencode(
        {"q": q, "format": "json", "limit": 1, "countrycodes": "mx"})
    req = urllib.request.Request(url, headers={
        "User-Agent": "GAM-Inteligencia/1.0 (monitoreo municipal GAM)"})
    try:
        with urllib.request.urlopen(req, timeout=20) as r:
            data = json.loads(r.read().decode())
            if not data:
                return None
            lat, lng = float(data[0]["lat"]), float(data[0]["lon"])
            # pre-filtro bbox (la validación real ST_Contains la hace ingerir_mencion)
            if (GAM_BBOX["min_lat"] <= lat <= GAM_BBOX["max_lat"]
                    and GAM_BBOX["min_lng"] <= lng <= GAM_BBOX["max_lng"]):
                return (lat, lng)
            return None
    except Exception:
        return None

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--ventana", type=int, default=VENTANA_HORAS)
    args = ap.parse_args()

    dburl = os.environ.get("DATABASE_URL")
    if not dburl and not args.dry_run:
        print("ERROR: define DATABASE_URL.", file=sys.stderr); sys.exit(1)

    print("=" * 68)
    print(f"INGESTA BLUESKY (amplia + geo a calle) — {args.ventana}h — {'DRY-RUN' if args.dry_run else 'ESCRITURA'}")
    print("=" * 68)

    # FETCH + dedup en memoria
    vistos, posts = set(), []
    for t in TERMINOS:
        for p in buscar_bluesky(t).get("posts", []):
            uri = p.get("uri","")
            if uri in vistos: continue
            vistos.add(uri)
            rec = p.get("record", {})
            texto = (rec.get("text") or "").strip()
            fecha = rec.get("createdAt","")
            if not texto or not reciente(fecha, args.ventana): continue
            autor = p.get("author",{}).get("handle","")
            posts.append({
                "id_externo": uri, "texto": texto, "fecha": fecha,
                "url": uri_a_url(uri, autor),
                "props": {"autor": autor, "likes": p.get("likeCount",0),
                          "reposts": p.get("repostCount",0), "replies": p.get("replyCount",0)},
            })
        time.sleep(0.3)

    print(f"\nPosts recientes únicos: {len(posts)}")
    if not posts:
        print("Nada en esta ventana. (Bluesky tiene poco volumen hiperlocal de GAM.)"); return

    conn = None
    if not args.dry_run:
        conn = psycopg2.connect(dburl); conn.autocommit = False
        cur = conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor)

    stats = {"insertado":0,"agregado_a_evento":0,"duplicado":0,"descartado":0,"error":0}
    geo_calle = 0

    for p in posts:
        # --- CASCADA DE GEO A CALLE ---
        # 1) ¿el texto trae una calle? (consulta a extraer_direccion en BD)
        lat = lng = None; direccion = None
        if not args.dry_run:
            cur.execute("SELECT tiene_direccion, direccion FROM core.extraer_direccion(%s)", (p["texto"],))
            d = cur.fetchone()
            if d and d["tiene_direccion"]:
                # 2) geocodificar esa calle con Nominatim (+ ancla GAM)
                geo = nominatim_geocode(d["direccion"])
                if geo:
                    lat, lng = geo
                    direccion = d["direccion"]
                    geo_calle += 1
                    time.sleep(1.1)  # respetar límite Nominatim 1/seg

        if args.dry_run:
            print(f"  · \"{p['texto'][:70]}\"")
            continue

        # 3) ingerir (la función valida ST_Contains y decide nivel)
        senti, slabel = sentimiento(p["texto"])
        try:
            cur.execute(
                """SELECT accion, veredicto, pilar, nivel_geo
                   FROM core.ingerir_mencion(%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)""",
                (MUNICIPIO_ID, FUENTE_CLAVE, p["id_externo"], p["texto"],
                 p["texto"][:120], p["url"], p["fecha"], senti, slabel, "redes",
                 json.dumps(p["props"]), lat, lng, direccion),
            )
            r = cur.fetchone()
            stats[r["accion"]] = stats.get(r["accion"],0)+1
        except Exception as e:
            print(f"   ! error: {e}", file=sys.stderr); conn.rollback(); stats["error"]+=1; continue

    if args.dry_run:
        print(f"\n(DRY-RUN) {len(posts)} posts. (No se geocodificó ni escribió.)")
        return

    conn.commit()
    print("\n" + "-"*68)
    print(f"Insertados: {stats['insertado']}   Agregados a evento: {stats['agregado_a_evento']}")
    print(f"Duplicados: {stats['duplicado']}   Descartados: {stats['descartado']}   Errores: {stats['error']}")
    print(f"Geocodificados a CALLE (Nominatim): {geo_calle}")
    print("=" * 68)
    cur.close(); conn.close()

if __name__ == "__main__":
    main()
