#!/usr/bin/env python3
# =====================================================================
# ingesta_sociavault.py — Motor GENÉRICO multi-plataforma (SociaVault)
# =====================================================================
# Un solo motor para todas las plataformas de SociaVault con búsqueda.
# Lo común vive aquí; lo específico de cada plataforma son DOS funciones
# enchufables (construir_requests + parsear). Agregar una plataforma =
# escribir esas dos + INSERT en core.fuentes. El motor NO cambia.
#
# Reutiliza TODO lo ya construido en la base:
#   clasificar_subcategoria · clasificar_pertenencia · buscar_evento_similar
#   extraer_direccion · ingerir_mencion (con punto de calle)
#
# CONTROL DE CRÉDITOS: --max-creditos detiene la corrida al alcanzar el tope
# (SociaVault es de pago; esto evita sustos). Por defecto conservador.
#
# Uso:
#   export DATABASE_URL="postgresql://...pooler.supabase.com:5432/postgres"
#   export SOCIAVAULT_API_KEY="sk_live_..."
#   python3 ingesta_sociavault.py --dry-run
#   python3 ingesta_sociavault.py --plataformas twitter --max-creditos 15
#   python3 ingesta_sociavault.py --plataformas twitter,reddit --max-creditos 30 --ventana 48
# =====================================================================

import os, sys, re, json, time, argparse, urllib.request, urllib.parse
from datetime import datetime, timezone, timedelta
from email.utils import parsedate_to_datetime
import psycopg2, psycopg2.extras

API_HOST = "https://api.sociavault.com"
MUNICIPIO_ID = 1
VENTANA_HORAS = 24
NOMINATIM = "https://nominatim.openstreetmap.org/search"
ANCLA_NOMINATIM = "Gustavo A. Madero, CDMX"
GAM_BBOX = {"min_lat":19.44488,"max_lat":19.57996,"min_lng":-99.17631,"max_lng":-99.05081}

# Subreddits relevantes para GAM/CDMX (config de Reddit; ajustable)
SUBREDDITS_REDDIT = ["mexico", "Mexico_Videos", "CiudadDeMexico"]

NEG = re.compile(r"asalt|robo|balacera|disparo|muert|asesin|viol|secuestr|extorsi|incend|inundaci|herido|baleado|cadaver|atropell|choque", re.IGNORECASE)
def sentimiento(t):
    return (-0.4, "negativo") if NEG.search(t) else (0.0, "neutro")

# =====================================================================
# PARTE GENÉRICA — HTTP, créditos, geo, config
# =====================================================================

def http_sociavault(endpoint, params, api_key):
    """Llamada genérica a cualquier endpoint de SociaVault."""
    url = API_HOST + endpoint + "?" + urllib.parse.urlencode(params)
    req = urllib.request.Request(url, headers={"X-API-Key": api_key})
    try:
        with urllib.request.urlopen(req, timeout=40) as r:
            return json.loads(r.read().decode())
    except urllib.error.HTTPError as e:
        cuerpo = ""
        try: cuerpo = e.read().decode()[:160]
        except Exception: pass
        print(f"   ! HTTP {e.code}: {cuerpo}", file=sys.stderr)
        return None
    except Exception as e:
        print(f"   ! error: {e}", file=sys.stderr)
        return None

def cargar_plataformas_activas(cur, filtro):
    """Lee de core.fuentes las fuentes SociaVault. filtro = lista de claves o None."""
    cur.execute("""SELECT clave, nombre, props FROM core.fuentes
                   WHERE props->>'proveedor' = 'sociavault'""")
    out = []
    for r in cur.fetchall():
        if filtro and r["clave"] not in filtro:
            continue
        out.append({"clave": r["clave"], "nombre": r["nombre"],
                    "endpoint": r["props"].get("endpoint"), "props": r["props"]})
    return out

def cargar_terminos(cur, municipio_id):
    """Términos de búsqueda: anclas del municipio + grupos dirigidos por pilar."""
    cur.execute("SELECT anclas_busqueda FROM core.municipio_monitoreo WHERE municipio_id=%s", (municipio_id,))
    row = cur.fetchone()
    anclas = (row["anclas_busqueda"] if row else None) or ["Gustavo A. Madero"]
    cur.execute("""SELECT pm.props FROM core.pilar_monitoreo pm
                   JOIN core.pilares p ON p.id=pm.pilar_id
                   WHERE pm.activo=true AND COALESCE(p.estado,'')<>'inactivo' ORDER BY p.orden""")
    grupos = []
    for r in cur.fetchall():
        for g in (r["props"] or {}).get("grupos", []):
            if g.get("terminos"):
                grupos.append(g["terminos"])
    return anclas, grupos

# ---- Cascada de geo (idéntica para TODAS las plataformas) ----
def nominatim_geocode(direccion):
    q = f"{direccion}, {ANCLA_NOMINATIM}"
    url = NOMINATIM + "?" + urllib.parse.urlencode({"q": q, "format":"json","limit":1,"countrycodes":"mx"})
    req = urllib.request.Request(url, headers={"User-Agent":"GAM-Inteligencia/1.0 (monitoreo municipal GAM)"})
    try:
        with urllib.request.urlopen(req, timeout=20) as r:
            data = json.loads(r.read().decode())
            if not data: return None
            lat, lng = float(data[0]["lat"]), float(data[0]["lon"])
            if (GAM_BBOX["min_lat"]<=lat<=GAM_BBOX["max_lat"] and GAM_BBOX["min_lng"]<=lng<=GAM_BBOX["max_lng"]):
                return (lat, lng)
            return None
    except Exception:
        return None

def geo_cascada(cur, texto):
    """extraer_direccion (BD) → Nominatim. Devuelve (lat,lng,direccion) o (None,None,None)."""
    try:
        cur.execute("SELECT tiene_direccion, direccion FROM core.extraer_direccion(%s)", (texto,))
        d = cur.fetchone()
        if d and d["tiene_direccion"]:
            geo = nominatim_geocode(d["direccion"])
            if geo:
                time.sleep(1.1)  # respetar Nominatim 1/seg
                return geo[0], geo[1], d["direccion"]
    except Exception as e:
        print(f"   · geo: {e}", file=sys.stderr)
    return None, None, None

# =====================================================================
# PARTE ESPECÍFICA POR PLATAFORMA — construir_requests + parsear
# =====================================================================

# ---------- TWITTER/X (validado) ----------
def construir_requests_twitter(anclas, grupos, ventana):
    """Twitter: búsqueda global. Anclas geográficas + ancla+grupo dirigido."""
    reqs = []
    for a in anclas:
        reqs.append({"query": a, "type": "Latest"})
    principal = anclas[0]
    for terminos in grupos:
        reqs.append({"query": f"{principal} ({' OR '.join(terminos)})", "type": "Latest"})
    return reqs

def parse_twitter(resp):
    """Navega data.result.timeline.instructions[].entries[] y normaliza tweets."""
    out = []
    try:
        data = resp.get("data", {})
        instrucciones = data.get("result", {}).get("timeline", {}).get("instructions", [])
        for inst in instrucciones:
            if inst.get("type") and inst.get("type") != "TimelineAddEntries":
                continue
            for entry in inst.get("entries", []):
                ic = entry.get("content", {}).get("itemContent")
                if not ic: continue
                result = ic.get("tweet_results", {}).get("result", {})
                if not result: continue
                if result.get("__typename") == "TweetWithVisibilityResults":
                    result = result.get("tweet", {})
                legacy = result.get("legacy", {})
                if not legacy: continue
                user = result.get("core", {}).get("user_results", {}).get("result", {}) or {}
                ulegacy = user.get("legacy", {})
                autor = ulegacy.get("screen_name", "")
                rid = result.get("rest_id", "")
                out.append({
                    "id_externo": f"tw-{rid}",
                    "texto": legacy.get("full_text", ""),
                    "fecha": _fecha_twitter(legacy.get("created_at","")),
                    "url": f"https://x.com/{autor}/status/{rid}" if autor and rid else "",
                    "props": {"autor": autor, "likes": legacy.get("favorite_count",0),
                              "retweets": legacy.get("retweet_count",0),
                              "replies": legacy.get("reply_count",0),
                              "followers": ulegacy.get("followers_count",0)},
                })
    except Exception as e:
        print(f"   ! parse_twitter: {e}", file=sys.stderr)
    return out

def _fecha_twitter(s):
    try:
        dt = parsedate_to_datetime(s)
        return dt.isoformat() if dt else None
    except Exception:
        return None

# ---------- REDDIT (tentativo — se afina con la prueba real) ----------
def construir_requests_reddit(anclas, grupos, ventana):
    """Reddit: búsqueda DENTRO de subreddits. Combina subreddit × término geográfico."""
    tf = "day" if ventana <= 24 else ("week" if ventana <= 168 else "month")
    reqs = []
    for sub in SUBREDDITS_REDDIT:
        for a in anclas:
            reqs.append({"subreddit": sub, "query": a, "timeframe": tf, "sort": "new", "type": "posts"})
    return reqs

def parse_reddit(resp):
    """TENTATIVO: estructura típica de Reddit (data.children[].data).
    Se valida/ajusta con la prueba real de Reddit."""
    out = []
    try:
        data = resp.get("data", {})
        # Posibles formas: data.children[] | data.posts[] | data.results[]
        items = data.get("children") or data.get("posts") or data.get("results") or []
        for it in items:
            d = it.get("data", it)  # a veces viene envuelto en .data
            texto = " ".join(filter(None, [d.get("title",""), d.get("selftext","")])).strip()
            if not texto: continue
            pid = d.get("id") or d.get("name") or ""
            created = d.get("created_utc")
            fecha = datetime.fromtimestamp(created, timezone.utc).isoformat() if created else None
            permalink = d.get("permalink","")
            out.append({
                "id_externo": f"rd-{pid}",
                "texto": texto,
                "fecha": fecha,
                "url": f"https://reddit.com{permalink}" if permalink else d.get("url",""),
                "props": {"autor": d.get("author",""), "subreddit": d.get("subreddit",""),
                          "ups": d.get("ups",0), "num_comments": d.get("num_comments",0)},
            })
    except Exception as e:
        print(f"   ! parse_reddit: {e}", file=sys.stderr)
    return out

# Registro de plataformas: enchufar una nueva = agregar aquí + INSERT en core.fuentes
PLATAFORMAS = {
    "twitter": {"construir": construir_requests_twitter, "parsear": parse_twitter},
    "reddit":  {"construir": construir_requests_reddit,  "parsear": parse_reddit},
}

# =====================================================================
# MOTOR
# =====================================================================

def reciente(iso, horas):
    if not iso: return False
    try:
        dt = datetime.fromisoformat(iso.replace("Z","+00:00"))
        if dt.tzinfo is None: dt = dt.replace(tzinfo=timezone.utc)
        return (datetime.now(timezone.utc)-dt) <= timedelta(hours=horas)
    except Exception:
        return False

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--ventana", type=int, default=VENTANA_HORAS)
    ap.add_argument("--plataformas", default="twitter", help="coma-separadas: twitter,reddit")
    ap.add_argument("--max-creditos", type=int, default=15, help="tope de créditos por corrida")
    args = ap.parse_args()

    filtro = [p.strip() for p in args.plataformas.split(",") if p.strip()]
    api_key = os.environ.get("SOCIAVAULT_API_KEY")
    dburl = os.environ.get("DATABASE_URL")
    if not api_key:
        print("ERROR: define SOCIAVAULT_API_KEY", file=sys.stderr); sys.exit(1)
    if not dburl:
        print("ERROR: define DATABASE_URL", file=sys.stderr); sys.exit(1)

    conn = psycopg2.connect(dburl); conn.autocommit = False
    cur = conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor)

    print("=" * 70)
    print(f"INGESTA SOCIAVAULT (motor genérico) — {args.ventana}h — {'DRY-RUN' if args.dry_run else 'ESCRITURA'}")
    print(f"Plataformas: {filtro}   Tope créditos: {args.max_creditos}")
    print("=" * 70)

    plataformas = cargar_plataformas_activas(cur, filtro)
    anclas, grupos = cargar_terminos(cur, MUNICIPIO_ID)

    creditos = 0
    tope_alcanzado = False
    todos = []   # posts normalizados

    for plat in plataformas:
        clave = plat["clave"]
        if clave not in PLATAFORMAS:
            print(f"  · sin parser para '{clave}', se omite", file=sys.stderr); continue
        if tope_alcanzado: break
        estrategia = PLATAFORMAS[clave]
        requests_plat = estrategia["construir"](anclas, grupos, args.ventana)
        print(f"\n[{plat['nombre']}] {len(requests_plat)} búsquedas")

        vistos = set()
        for params in requests_plat:
            if creditos >= args.max_creditos:
                print(f"   · tope de créditos ({args.max_creditos}) alcanzado, deteniendo.")
                tope_alcanzado = True; break
            resp = http_sociavault(plat["endpoint"], params, api_key)
            if resp is None: 
                creditos += 1; continue
            creditos += resp.get("credits_used", 1)
            posts = estrategia["parsear"](resp)
            nuevos = 0
            for p in posts:
                if p["id_externo"] in vistos: continue
                vistos.add(p["id_externo"])
                if not p["texto"] or not reciente(p["fecha"], args.ventana): continue
                p["_fuente"] = clave
                todos.append(p); nuevos += 1
            time.sleep(1.0)
        print(f"   recolectados recientes: {sum(1 for t in todos if t.get('_fuente')==clave)}")

    saldo = None
    if 'resp' in dir() and resp: saldo = resp.get("credits_remaining")
    print(f"\nCréditos usados esta corrida: {creditos}" + (f"   Saldo restante: {saldo}" if saldo is not None else ""))
    print(f"Posts recientes totales: {len(todos)}")

    if not todos:
        print("Nada reciente en esta ventana."); cur.close(); conn.close(); return

    if args.dry_run:
        print("\n(DRY-RUN) previsualizando clasificación (sin escribir, sin geocodificar)...")
        prev = {}
        for p in todos:
            cur.execute("SELECT pilar_clave FROM core.clasificar_subcategoria(%s)", (p["texto"],))
            r = cur.fetchone()
            k = (r["pilar_clave"] if r else "descartado") or "descartado"
            prev[k] = prev.get(k,0)+1
        for k,v in sorted(prev.items()):
            print(f"   {k:18s}: {v}")
        conn.rollback(); cur.close(); conn.close(); return

    # ESCRITURA: cascada de geo + ingesta (idéntica para todas las plataformas)
    stats = {"insertado":0,"agregado_a_evento":0,"duplicado":0,"descartado":0,"error":0}
    geo_calle = 0
    for p in todos:
        lat, lng, direccion = geo_cascada(cur, p["texto"])
        if lat is not None: geo_calle += 1
        senti, slabel = sentimiento(p["texto"])
        try:
            cur.execute(
                """SELECT accion FROM core.ingerir_mencion(%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)""",
                (MUNICIPIO_ID, p["_fuente"], p["id_externo"], p["texto"],
                 p["texto"][:120], p["url"], p["fecha"], senti, slabel, "redes",
                 json.dumps(p["props"]), lat, lng, direccion))
            r = cur.fetchone()
            stats[r["accion"]] = stats.get(r["accion"],0)+1
        except Exception as e:
            print(f"   ! ingesta: {e}", file=sys.stderr); conn.rollback(); stats["error"]+=1; continue
    conn.commit()

    print("\n" + "-"*70)
    print(f"Insertados: {stats['insertado']}   Agregados a evento: {stats['agregado_a_evento']}")
    print(f"Duplicados: {stats['duplicado']}   Descartados: {stats['descartado']}   Errores: {stats['error']}")
    print(f"Geocodificados a CALLE: {geo_calle}")
    print(f"Créditos usados: {creditos}")
    print("=" * 70)
    cur.close(); conn.close()

if __name__ == "__main__":
    main()
