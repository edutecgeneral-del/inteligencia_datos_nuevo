#!/usr/bin/env python3
# =====================================================================
# prueba_reddit.py — Ver la ESTRUCTURA real de Reddit vía SociaVault
# =====================================================================
# Objetivo: confirmar la forma cruda de la respuesta del endpoint
# reddit/subreddit/search ANTES de confiar en el parser tentativo, y medir
# si hay señal de GAM/CDMX. Gasta POCOS créditos (3 búsquedas ≈ 3 créditos).
#
# NO escribe a la base. Guarda el JSON crudo para inspección y trata de
# auto-detectar dónde vienen los posts dentro de la estructura.
#
# Uso:
#   export SOCIAVAULT_API_KEY="sk_live_..."
#   python3 prueba_reddit.py
# =====================================================================

import os, sys, json, time, urllib.request, urllib.parse
from datetime import datetime, timezone

API = "https://api.sociavault.com/v1/scrape/reddit/subreddit/search"

# Pocas búsquedas, bien elegidas. Subreddits grandes de México + términos de GAM.
PRUEBAS = [
    {"subreddit": "mexico",          "query": "Gustavo A. Madero", "timeframe": "month", "sort": "new", "type": "posts"},
    {"subreddit": "mexico",          "query": "CDMX",              "timeframe": "week",  "sort": "new", "type": "posts"},
    {"subreddit": "CiudadDeMexico",  "query": "GAM",               "timeframe": "month", "sort": "new", "type": "posts"},
]

def llamar(params, api_key):
    url = API + "?" + urllib.parse.urlencode(params)
    req = urllib.request.Request(url, headers={"X-API-Key": api_key})
    try:
        with urllib.request.urlopen(req, timeout=40) as r:
            return json.loads(r.read().decode())
    except urllib.error.HTTPError as e:
        cuerpo = ""
        try: cuerpo = e.read().decode()[:300]
        except Exception: pass
        print(f"   ! HTTP {e.code}: {cuerpo}", file=sys.stderr)
        return None
    except Exception as e:
        print(f"   ! error: {e}", file=sys.stderr)
        return None

def explorar_estructura(obj, prefijo="", profundidad=0, max_prof=4):
    """Imprime el árbol de claves para entender dónde viven los posts."""
    if profundidad > max_prof:
        return
    if isinstance(obj, dict):
        for k, v in obj.items():
            tipo = type(v).__name__
            if isinstance(v, list):
                print(f"   {prefijo}{k}: list[{len(v)}]")
                if v and profundidad < max_prof:
                    explorar_estructura(v[0], prefijo + f"{k}[0].", profundidad+1, max_prof)
            elif isinstance(v, dict):
                print(f"   {prefijo}{k}: dict({len(v)} claves)")
                explorar_estructura(v, prefijo + f"{k}.", profundidad+1, max_prof)
            else:
                val = str(v)[:50]
                print(f"   {prefijo}{k}: {tipo} = {val}")

def buscar_posts_heuristica(data):
    """Intenta encontrar la lista de posts probando rutas comunes."""
    candidatos = []
    def rec(o, ruta):
        if isinstance(o, list) and o and isinstance(o[0], dict):
            # ¿parece lista de posts? (tiene title o selftext o created)
            muestra = o[0]
            claves = set(muestra.keys()) | set(muestra.get("data",{}).keys() if isinstance(muestra.get("data"),dict) else [])
            if claves & {"title","selftext","created_utc","permalink","subreddit"}:
                candidatos.append((ruta, len(o), muestra))
        if isinstance(o, dict):
            for k,v in o.items():
                rec(v, ruta+"."+k)
        elif isinstance(o, list) and o:
            rec(o[0], ruta+"[0]")
    rec(data, "data")
    return candidatos

def main():
    api_key = os.environ.get("SOCIAVAULT_API_KEY")
    if not api_key:
        print("ERROR: define SOCIAVAULT_API_KEY", file=sys.stderr); sys.exit(1)

    print("=" * 70)
    print("PRUEBA REDDIT (estructura + volumen) — 3 búsquedas ≈ 3 créditos")
    print("=" * 70)

    primera_cruda = None
    total_posts = 0
    saldo = None

    for params in PRUEBAS:
        print(f"\n[r/{params['subreddit']} · '{params['query']}' · {params['timeframe']}]")
        resp = llamar(params, api_key)
        if resp is None:
            continue
        saldo = resp.get("credits_remaining", saldo)
        if primera_cruda is None:
            primera_cruda = resp

        # Heurística: encontrar la lista de posts
        cands = buscar_posts_heuristica(resp.get("data", resp))
        if cands:
            ruta, n, muestra = cands[0]
            total_posts += n
            print(f"   posts encontrados: {n}  (ruta: {ruta})")
            # Mostrar 2 títulos de muestra con su fecha
            lista = resp
            # navegar la ruta detectada de forma simple: re-buscar
            d = muestra.get("data", muestra)
            titulo = d.get("title","")[:70]
            created = d.get("created_utc")
            if created:
                h = (datetime.now(timezone.utc)-datetime.fromtimestamp(created,timezone.utc)).total_seconds()/3600
                print(f"   ejemplo: ({h:.0f}h) {titulo}")
            else:
                print(f"   ejemplo: {titulo}")
        else:
            print("   ⚠ no se detectó lista de posts con la heurística — ver JSON crudo")
        time.sleep(1.0)

    # Guardar la primera respuesta cruda completa para inspección
    if primera_cruda is not None:
        with open("/tmp/reddit_crudo.json", "w") as f:
            json.dump(primera_cruda, f, ensure_ascii=False, indent=2)
        print("\n" + "=" * 70)
        print("ESTRUCTURA de la primera respuesta (árbol de claves):")
        print("=" * 70)
        explorar_estructura(primera_cruda, max_prof=4)
        print("\n→ JSON crudo completo guardado en /tmp/reddit_crudo.json")

    print("\n" + "=" * 70)
    print(f"Posts totales detectados: {total_posts}" + (f"   Saldo créditos: {saldo}" if saldo is not None else ""))
    if total_posts == 0:
        print("Si hay 0 posts, puede ser: (a) sin señal de GAM en Reddit, o")
        print("(b) la estructura difiere — revisa /tmp/reddit_crudo.json y me lo compartes.")
    print("=" * 70)

if __name__ == "__main__":
    main()
