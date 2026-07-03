#!/usr/bin/env python3
# =====================================================================
# prueba_sociavault.py — Medir volumen y RECENCIA de Twitter/X para GAM
# =====================================================================
# Objetivo: decidir con datos si Twitter/X (vía SociaVault) tiene la señal
# reciente de GAM que Bluesky NO tenía. Gasta POCOS créditos a propósito.
#
# Usa type=Latest (más recientes primero) — clave para tiempo real.
# Navega la estructura anidada real de la respuesta de Twitter.
# Extrae TODOS los campos (texto, autor, engagement, fecha).
# NO escribe a la base: solo mide y muestra.
#
# Uso:
#   export SOCIAVAULT_API_KEY="sk_live_tu_key_aqui"
#   python3 prueba_sociavault.py
# =====================================================================

import os, sys, json, time, urllib.request, urllib.parse
from datetime import datetime, timezone, timedelta
from email.utils import parsedate_to_datetime

API_BASE = "https://api.sociavault.com/v1/scrape/twitter/search"

# Pocos términos, bien elegidos, para gastar ~5 créditos en la prueba.
# Mezcla: geográficos puros (máxima señal GAM) + delito+CDMX (volumen).
TERMINOS_PRUEBA = [
    "Gustavo A. Madero",
    "GAM CDMX",
    "balacera CDMX",
    "incendio CDMX",
    "accidente Gustavo A Madero",
]

def buscar(query, api_key, tipo="Latest"):
    """Una búsqueda en Twitter vía SociaVault. type=Latest = más recientes."""
    url = API_BASE + "?" + urllib.parse.urlencode({"query": query, "type": tipo})
    req = urllib.request.Request(url, headers={"X-API-Key": api_key})
    try:
        with urllib.request.urlopen(req, timeout=40) as r:
            return json.loads(r.read().decode())
    except urllib.error.HTTPError as e:
        cuerpo = ""
        try: cuerpo = e.read().decode()[:200]
        except Exception: pass
        print(f"   ! HTTP {e.code} en '{query}': {cuerpo}", file=sys.stderr)
        return None
    except Exception as e:
        print(f"   ! error '{query}': {e}", file=sys.stderr)
        return None

def extraer_tweets(respuesta):
    """Navega la estructura anidada de Twitter y devuelve lista de tweets limpios.
    Estructura: data.result.timeline.instructions[].entries[]
                -> entry.content.itemContent.tweet_results.result
    Salta el carrusel de 'People' (entries de usuarios, no tweets)."""
    tweets = []
    try:
        data = respuesta.get("data", {})
        instrucciones = data.get("result", {}).get("timeline", {}).get("instructions", [])
        for inst in instrucciones:
            if inst.get("type") and inst.get("type") != "TimelineAddEntries":
                continue
            for entry in inst.get("entries", []):
                content = entry.get("content", {})
                # Saltar módulos (carrusel de personas) y cursores
                item_content = content.get("itemContent")
                if not item_content:
                    continue
                tr = item_content.get("tweet_results", {})
                result = tr.get("result", {})
                if not result:
                    continue
                # A veces el tweet viene envuelto en "tweet"
                if result.get("__typename") == "TweetWithVisibilityResults":
                    result = result.get("tweet", {})
                legacy = result.get("legacy", {})
                if not legacy:
                    continue
                # Autor
                core = result.get("core", {})
                user = (result.get("core", {}).get("user_results", {}).get("result", {})
                        or {})
                user_legacy = user.get("legacy", {})
                autor = (user_legacy.get("screen_name")
                         or core.get("screen_name") or "")
                tweets.append({
                    "rest_id": result.get("rest_id", ""),
                    "texto": legacy.get("full_text", ""),
                    "created_at": legacy.get("created_at", ""),
                    "likes": legacy.get("favorite_count", 0),
                    "retweets": legacy.get("retweet_count", 0),
                    "replies": legacy.get("reply_count", 0),
                    "quotes": legacy.get("quote_count", 0),
                    "views": (result.get("views", {}) or {}).get("count", ""),
                    "autor": autor,
                    "followers": user_legacy.get("followers_count", 0),
                })
    except Exception as e:
        print(f"   ! error parseando: {e}", file=sys.stderr)
    return tweets

def horas_desde(created_at):
    try:
        dt = parsedate_to_datetime(created_at)  # formato Twitter: "Wed Dec 01 19:13:23 +0000 2010"
        if dt.tzinfo is None: dt = dt.replace(tzinfo=timezone.utc)
        return (datetime.now(timezone.utc) - dt).total_seconds() / 3600
    except Exception:
        return None

def main():
    api_key = os.environ.get("SOCIAVAULT_API_KEY")
    if not api_key:
        print("ERROR: define SOCIAVAULT_API_KEY con tu API key de SociaVault.", file=sys.stderr)
        print('  export SOCIAVAULT_API_KEY="sk_live_..."', file=sys.stderr)
        sys.exit(1)

    print("=" * 70)
    print("PRUEBA SOCIAVAULT — Twitter/X, volumen y RECENCIA para GAM")
    print(f"type=Latest · {len(TERMINOS_PRUEBA)} búsquedas (~{len(TERMINOS_PRUEBA)} créditos)")
    print("=" * 70)

    total_tweets = 0
    total_creditos = 0
    recientes_24h = 0
    recientes_72h = 0
    todos = []

    for q in TERMINOS_PRUEBA:
        resp = buscar(q, api_key, tipo="Latest")
        if resp is None:
            continue
        total_creditos += resp.get("credits_used", 1)
        tweets = extraer_tweets(resp)
        # Recencia: el más nuevo de cada búsqueda
        horas = [h for h in (horas_desde(t["created_at"]) for t in tweets) if h is not None]
        mas_nuevo = min(horas) if horas else None
        n24 = sum(1 for h in horas if h <= 24)
        n72 = sum(1 for h in horas if h <= 72)
        recientes_24h += n24
        recientes_72h += n72
        total_tweets += len(tweets)
        todos.extend(tweets)

        nuevo_str = f"{mas_nuevo:.0f}h" if mas_nuevo is not None else "—"
        print(f"\n[{q}]")
        print(f"   tweets: {len(tweets)}  | ≤24h: {n24}  ≤72h: {n72}  | más nuevo: {nuevo_str}")
        # Mostrar 2 ejemplos
        for t in tweets[:2]:
            h = horas_desde(t["created_at"])
            hs = f"{h:.0f}h" if h is not None else "?"
            print(f"     · ({hs}) @{t['autor']}: {t['texto'][:80]}")
        time.sleep(1.0)

    print("\n" + "=" * 70)
    print(f"RESUMEN:  {total_tweets} tweets totales  |  créditos usados: {total_creditos}")
    print(f"  Recientes ≤24h: {recientes_24h}   ≤72h: {recientes_72h}")
    if total_tweets:
        pct24 = 100 * recientes_24h / total_tweets
        print(f"  % reciente (≤24h): {pct24:.0f}%")
        print("\n  VEREDICTO:")
        if recientes_24h >= 5:
            print("  ✓ Twitter/X SÍ tiene señal reciente de GAM. Vale la pena el adaptador.")
        elif recientes_72h >= 5:
            print("  ~ Hay algo de señal (≤72h) pero poca en 24h. Evaluar ventana más amplia.")
        else:
            print("  ✗ Poca señal reciente, similar a Bluesky. Reconsiderar.")
    else:
        print("  Sin tweets — revisar la API key o la estructura de respuesta.")
    print("=" * 70)

    # Guardar muestra cruda para inspección
    with open("/tmp/sociavault_muestra.json", "w") as f:
        json.dump(todos, f, ensure_ascii=False, indent=2)
    print("Muestra guardada en /tmp/sociavault_muestra.json")

if __name__ == "__main__":
    main()
