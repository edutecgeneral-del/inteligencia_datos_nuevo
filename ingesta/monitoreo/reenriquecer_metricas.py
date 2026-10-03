#!/usr/bin/env python3
# =====================================================================
# reenriquecer_metricas.py — Rellena quotes/bookmarks/views de posts YA capturados
# =====================================================================
# Las menciones ingeridas antes de capturar las 6 métricas tienen quotes/bookmarks/
# views en NULL. Este script toma los posts de X de MAYOR engagement (los que
# aparecen en "Contenidos de mayor impacto") y re-consulta cada uno a Social Vault
# por su URL para traer las 3 métricas faltantes. 1 crédito por post.
#
# Anclado a campaña/ámbito (como todo el pipeline). Solo X (las otras plataformas
# ya traen sus métricas en la ingesta normal).
#
# Uso:
#   export DATABASE_URL=... ; export SOCIALVAULT_API_KEY=...
#   ./venv/bin/python reenriquecer_metricas.py --campana 1 [--top 50]
# =====================================================================
import os, sys, json, time, argparse, urllib.request, urllib.parse, re
import clasificador

API_HOST = "https://api.sociavault.com"
API_KEY = os.getenv("SOCIALVAULT_API_KEY") or os.getenv("SOCIAVAULT_API_KEY") or ""
SCHEMA = clasificador.SCHEMA

def log(m): print(m, flush=True)

def _int(v):
    if v is None or v == "": return None
    try: return int(v)
    except (ValueError, TypeError): return None

def tweet_id_de_url(url):
    m = re.search(r'/status/(\d+)', url or "")
    return m.group(1) if m else None

def traer_metricas_tweet(endpoint_post, tweet_id):
    """Consulta un tweet por id y devuelve (quotes, bookmarks, views)."""
    url = API_HOST + endpoint_post + "?" + urllib.parse.urlencode({"tweet_id": tweet_id})
    req = urllib.request.Request(url, headers={"X-API-Key": API_KEY})
    try:
        with urllib.request.urlopen(req, timeout=40) as r:
            resp = json.loads(r.read().decode())
    except Exception as e:
        log(f"   ! {tweet_id}: {e}"); return None
    # navegar a legacy + views (estructura de Social Vault)
    try:
        result = resp.get("data", {}).get("result", {}) or resp.get("data", {})
        if result.get("__typename") == "TweetWithVisibilityResults":
            result = result.get("tweet", {})
        legacy = result.get("legacy", {}) or {}
        return (
            _int(legacy.get("quote_count")),
            _int(legacy.get("bookmark_count")),
            _int((result.get("views", {}) or {}).get("count")),
        )
    except Exception as e:
        log(f"   ! parse {tweet_id}: {e}"); return None

def main():
    ap = argparse.ArgumentParser(description="Re-enriquecer métricas de posts top por engagement.")
    ap.add_argument("--campana", type=int, required=True)
    ap.add_argument("--top", type=int, default=50, help="cuántos posts top re-enriquecer")
    args = ap.parse_args()
    if not API_KEY: sys.exit("Define SOCIALVAULT_API_KEY")

    conn = clasificador.conectar()
    cur = conn.cursor()

    # endpoint del post de twitter (de core.fuentes)
    cur.execute(f"""SELECT props->>'endpoint_post' FROM {SCHEMA}.fuentes
                    WHERE clave='twitter' AND props ? 'endpoint_post'""")
    row = cur.fetchone()
    # fallback al endpoint estándar de tweet-by-id de Social Vault
    endpoint_post = (row[0] if row and row[0] else "/v1/scrape/twitter/tweet")

    # posts de X, de mayor engagement, que les falten las 3 métricas (anclado a campaña)
    cur.execute(f"""
        SELECT id, url
        FROM {SCHEMA}.mencion_candidato
        WHERE campana_id=%s AND plataforma='X' AND tipo_mencion='post'
          AND url ~ '/status/[0-9]+'
          AND (quotes IS NULL OR bookmarks IS NULL OR views IS NULL)
        ORDER BY (coalesce(likes,0)+coalesce(retweets,0)+coalesce(replies,0)) DESC
        LIMIT %s
    """, (args.campana, args.top))
    posts = cur.fetchall()
    log(f"── Re-enriquecer · campaña {args.campana} · {len(posts)} posts top de X ──")

    actualizados = 0; creditos = 0
    for pid, url in posts:
        tid = tweet_id_de_url(url)
        if not tid: continue
        met = traer_metricas_tweet(endpoint_post, tid)
        creditos += 1
        if met is None: continue
        q, b, v = met
        cur.execute(f"""UPDATE {SCHEMA}.mencion_candidato
                        SET quotes=coalesce(%s,quotes), bookmarks=coalesce(%s,bookmarks), views=coalesce(%s,views)
                        WHERE id=%s""", (q, b, v, pid))
        actualizados += 1
        if actualizados % 10 == 0: conn.commit()
        time.sleep(0.8)
    conn.commit()
    log(f"── Actualizados: {actualizados} · créditos usados: {creditos} ──")
    cur.close(); conn.close()

if __name__ == "__main__":
    main()
