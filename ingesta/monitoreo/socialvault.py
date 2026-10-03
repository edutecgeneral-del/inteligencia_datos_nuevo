#!/usr/bin/env python3
# =====================================================================
# socialvault.py — Cliente de Social Vault para el MÓDULO ELECTORAL (campañas)
# =====================================================================
# Adaptado del motor PROBADO de ingesta_sociavault.py (panel de gestión):
#   - Reusa el mismo http_sociavault y el parser REAL de Twitter (parse_twitter),
#     que navega data.result.timeline.instructions[].entries[]...legacy.
#   - CAMBIA el destino: en vez de ingerir_mencion (territorial/pilares), encola en el
#     STAGING electoral (core.mencion_cruda) vía core.mencion_ingerir(campana, post).
#   - CAMBIA los términos: usa el bloque `nombres` del criterio de cada candidato
#     de la campaña (core.candidato_criterio), no las anclas de municipio.
#
# El endpoint de cada plataforma se lee de core.fuentes.props->>'endpoint' (como el original).
# La clasificación (candidato/sentimiento/tema) la hace clasificador.py después.
#
# API key: SOCIALVAULT_API_KEY (o SOCIAVAULT_API_KEY) en el entorno/.env.
# =====================================================================

import os, sys, json, time, urllib.request, urllib.parse
from datetime import datetime, timezone, timedelta
from email.utils import parsedate_to_datetime

import clasificador  # reusa conectar() y SCHEMA

API_HOST = "https://api.sociavault.com"
API_KEY = os.getenv("SOCIALVAULT_API_KEY") or os.getenv("SOCIAVAULT_API_KEY") or ""
SCHEMA = clasificador.SCHEMA


def http_sociavault(endpoint, params):
    url = API_HOST + endpoint + "?" + urllib.parse.urlencode(params)
    req = urllib.request.Request(url, headers={"X-API-Key": API_KEY})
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


def parse_twitter(resp):
    """Parser REAL de Twitter (del motor probado): navega la estructura de SociaVault."""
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
                    "plataforma": "X",
                    "id_externo": f"tw-{rid}",
                    "texto": legacy.get("full_text", ""),
                    "titulo": None,
                    "fecha": _fecha_twitter(legacy.get("created_at", "")),
                    "url": f"https://x.com/{autor}/status/{rid}" if autor and rid else "",
                    "autor": autor,
                    "followers": ulegacy.get("followers_count", 0),
                    "likes": legacy.get("favorite_count", 0),
                    "retweets": legacy.get("retweet_count", 0),
                    "replies": legacy.get("reply_count", 0),
                    "quotes": legacy.get("quote_count", 0),
                    "bookmarks": legacy.get("bookmark_count", 0),
                    # views vienen fuera de legacy, en result.views.count (string)
                    "views": _int_o_none((result.get("views", {}) or {}).get("count")),
                    "props": {},
                })
    except Exception as e:
        print(f"   ! parse_twitter: {e}", file=sys.stderr)
    return out


def _int_o_none(v):
    """Convierte a int; None/"" quedan None (para distinguir 0 real de 'no aplica')."""
    if v is None or v == "": return None
    try: return int(v)
    except (ValueError, TypeError): return None


def _fecha_twitter(s):
    try:
        dt = parsedate_to_datetime(s)
        return dt.isoformat() if dt else None
    except Exception:
        return None


def parse_youtube(resp):
    """YouTube: data.videos (claves numéricas). Estructura validada en diagnóstico."""
    out = []
    try:
        videos = resp.get("data", {}).get("videos", {})
        items = list(videos.values()) if isinstance(videos, dict) else (videos or [])
        for v in items:
            if not isinstance(v, dict) or v.get("type") != "video":
                continue
            ch = v.get("channel", {}) or {}
            out.append({
                "plataforma": "YouTube",
                "id_externo": f"yt-{v.get('id','')}",
                "texto": v.get("title", ""),   # el título del video es el texto a clasificar
                "titulo": v.get("title", ""),
                "fecha": v.get("publishedTime"),  # ya viene ISO (2026-09-01T00:08:27Z)
                "url": v.get("url", ""),
                "autor": ch.get("title") or ch.get("handle") or "",
                "followers": None,
                "likes": _int_o_none(v.get("likeCountInt")),
                "retweets": None,   # N/A en YouTube (no hay reposts)
                "replies": _int_o_none(v.get("commentCountInt")),
                "quotes": None,     # N/A
                "bookmarks": None,  # N/A
                "views": _int_o_none(v.get("viewCountInt")),
                "props": {"canal": ch.get("title"), "duracion_seg": v.get("lengthSeconds")},
            })
    except Exception as e:
        print(f"   ! parse_youtube: {e}", file=sys.stderr)
    return out


def parse_tiktok(resp):
    """TikTok: data.search_item_list (claves numéricas), cada uno con aweme_info."""
    out = []
    try:
        lista = resp.get("data", {}).get("search_item_list", {})
        items = list(lista.values()) if isinstance(lista, dict) else (lista or [])
        for it in items:
            a = it.get("aweme_info", it) if isinstance(it, dict) else {}
            if not a:
                continue
            aid = a.get("aweme_id") or a.get("id") or ""
            autor = (a.get("author", {}) or {}).get("unique_id") or (a.get("author", {}) or {}).get("nickname") or ""
            stats = a.get("statistics", {}) or {}
            ct = a.get("create_time")
            fecha = None
            if ct:
                try:
                    fecha = datetime.fromtimestamp(int(ct), tz=timezone.utc).isoformat()
                except Exception:
                    pass
            out.append({
                "plataforma": "TikTok",
                "id_externo": f"tt-{aid}",
                "texto": a.get("desc", ""),
                "titulo": None,
                "fecha": fecha,
                "url": f"https://www.tiktok.com/@{autor}/video/{aid}" if autor and aid else "",
                "autor": autor,
                "followers": None,
                "likes": stats.get("digg_count"),
                "retweets": stats.get("share_count"),   # shares de TikTok
                "replies": stats.get("comment_count"),
                "quotes": None,     # N/A en TikTok
                "bookmarks": _int_o_none(stats.get("collect_count")),  # "guardados" de TikTok
                "views": _int_o_none(stats.get("play_count")),
                "props": {},
            })
    except Exception as e:
        print(f"   ! parse_tiktok: {e}", file=sys.stderr)
    return out


# Parsers por clave de fuente. Las 3 con búsqueda por menciones validadas.
PARSERS = {"twitter": parse_twitter, "youtube": parse_youtube, "tiktok": parse_tiktok}


def _extraer_cursor(clave, resp):
    """Extrae el token de paginación de la respuesta, según la plataforma. None si no hay más."""
    try:
        data = resp.get("data", {}) if isinstance(resp, dict) else {}
        if clave == "twitter":
            # el cursor 'Bottom' viene en las instructions del timeline
            instrucciones = data.get("result", {}).get("timeline", {}).get("instructions", [])
            for inst in instrucciones:
                for entry in inst.get("entries", []):
                    cont = entry.get("content", {})
                    if cont.get("entryType") == "TimelineTimelineCursor" and cont.get("cursorType") == "Bottom":
                        return cont.get("value")
                # algunos formatos ponen el cursor en 'replaceEntry'/'operation'
            return None
        elif clave == "youtube":
            return data.get("continuation") or data.get("nextPageToken")
        elif clave == "tiktok":
            # tiktok usa cursor + has_more
            if data.get("has_more") in (1, True, "1"):
                return data.get("cursor")
            return None
    except Exception:
        return None
    return None


def _construir_requests(clave, nombres):
    """Búsquedas por plataforma para un candidato, usando sus variantes de nombre.
    Twitter usa type=Latest; YouTube/TikTok solo query.
    El '@' inicial se quita para la query (la API de búsqueda lo rechaza)."""
    terms = [n.lstrip("@") for n in nombres[:5]]  # sin @ para buscar
    if clave == "twitter":
        return [{"query": n, "type": "Latest"} for n in terms]
    return [{"query": n} for n in terms]


def _fuentes_sociavault(cur, claves):
    cur.execute(f"""
        SELECT clave, props->>'endpoint' AS endpoint
        FROM {SCHEMA}.fuentes
        WHERE props->>'proveedor' = 'sociavault'
    """)
    return {r[0]: r[1] for r in cur.fetchall() if r[0] in claves and r[1]}


def _criterios_de_campana(cur, campana_id):
    cur.execute(f"""
        SELECT c.id, cr.nombres
        FROM {SCHEMA}.candidato c
        JOIN {SCHEMA}.candidato_criterio cr ON cr.candidato_id = c.id
        WHERE c.campana_id = %s AND c.activo AND cr.activo
    """, (campana_id,))
    return cur.fetchall()


def _reciente(iso, horas):
    if not iso: return False
    try:
        dt = datetime.fromisoformat(iso.replace("Z", "+00:00"))
        if dt.tzinfo is None: dt = dt.replace(tzinfo=timezone.utc)
        return (datetime.now(timezone.utc) - dt) <= timedelta(hours=horas)
    except Exception:
        return False


def buscar_y_encolar(campana_id, plataformas, max_posts, ventana_horas):
    """Trae posts (según los nombres de cada candidato) y los encola en el staging electoral.
    Devuelve cuántos posts se encolaron."""
    if not API_KEY:
        print("   [!] Sin SOCIALVAULT_API_KEY — se omite la búsqueda.")
        return 0

    conn = clasificador.conectar()
    cur = conn.cursor()

    claves = set()
    for p in plataformas:
        claves.add("twitter" if p.lower() in ("x", "twitter") else p.lower())
    endpoints = _fuentes_sociavault(cur, claves)
    if not endpoints:
        print("   [!] Ninguna fuente SociaVault activa para esas plataformas.")
        cur.close(); conn.close(); return 0

    criterios = _criterios_de_campana(cur, campana_id)
    if not criterios:
        print("   [!] La campaña no tiene candidatos con criterio.")
        cur.close(); conn.close(); return 0

    encolados = 0; creditos = 0; vistos = set()
    MAX_PAGINAS = 100   # freno de seguridad anti-bucle (en la práctica frena antes por ventana/fin)

    for clave, endpoint in endpoints.items():
        parser = PARSERS.get(clave)
        if not parser:
            print(f"   · sin parser para '{clave}', se omite (falta validar su estructura).")
            continue
        encolados_plat = 0
        for candidato_id, nombres in criterios:
            reqs = _construir_requests(clave, nombres)
            for params in reqs:
                cursor = None
                pagina = 0
                seguir = True
                while seguir and pagina < MAX_PAGINAS:
                    p = dict(params)
                    if cursor:
                        p["cursor"] = cursor
                    resp = http_sociavault(endpoint, p)
                    pagina += 1
                    if resp is None:
                        creditos += 1; break
                    creditos += resp.get("credits_used", 1)

                    posts = parser(resp)
                    if not posts:
                        break
                    hubo_reciente = False
                    for post in posts:
                        if post["id_externo"] in vistos: continue
                        vistos.add(post["id_externo"])
                        if not post["texto"]: continue
                        if _reciente(post["fecha"], ventana_horas):
                            hubo_reciente = True
                            cur.execute(f"SELECT {SCHEMA}.mencion_ingerir(%s, %s::jsonb)",
                                        (campana_id, json.dumps(post)))
                            res = cur.fetchone()[0]
                            if res and res.get("insertado"):
                                encolados_plat += 1; encolados += 1
                    conn.commit()

                    # Paginar solo si esta página aún traía cosas dentro de la ventana
                    cursor = _extraer_cursor(clave, resp)
                    if not cursor or not hubo_reciente:
                        seguir = False
                    time.sleep(1.0)
        print(f"   {clave}: {encolados_plat} encolados")

    print(f"   Total: {encolados} encolados · créditos usados: {creditos}")
    cur.close(); conn.close()
    return encolados
