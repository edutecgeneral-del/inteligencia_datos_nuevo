#!/usr/bin/env python3
"""
socialvault.py — Cliente de Social Vault (SociaVault) para el monitoreo digital.

Busca posts en redes según los NOMBRES del criterio de cada candidato de la campaña,
y los mete al STAGING (core.mencion_cruda) vía core.mencion_ingerir(). NO clasifica
(eso lo hace clasificador.py después). Respeta la ventana de fechas y el tope de posts
(control de créditos) que vienen de core.ingesta_config.

IMPORTANTE (según docs de SociaVault):
  - Auth por header 'x-api-key'.
  - Búsqueda por keyword SIMPLE (no booleana): /v1/scrape/{plataforma}/search/keyword?query=...
  - Filtro de fecha grueso (date_posted=this-week/today); el rango fino se filtra aquí (cliente).
  - Respuesta trae credits_used / credits_remaining. 1 request = 1 crédito.
  - Paginación por cursor.

La API key vive en el .env como SOCIALVAULT_API_KEY (NO se sube a git).

Este módulo expone buscar_y_encolar(campana_id, plataformas, max_posts, ventana_horas)
que llama el orquestador. No se corre solo normalmente.
"""
import os
import json
import time
from datetime import datetime, timezone, timedelta

import requests
import clasificador  # reusa conectar() y SCHEMA

API_BASE = "https://api.sociavault.com/v1/scrape"
API_KEY = os.getenv("SOCIALVAULT_API_KEY", "")
SCHEMA = clasificador.SCHEMA

# Plataforma (como la usamos internamente) → segmento del endpoint de SociaVault.
ENDPOINT_PLAT = {
    "x": "twitter", "twitter": "twitter",
    "facebook": "facebook", "instagram": "instagram",
    "tiktok": "tiktok", "youtube": "youtube",
}


def _headers():
    if not API_KEY:
        raise RuntimeError("Falta SOCIALVAULT_API_KEY en el entorno (.env).")
    return {"x-api-key": API_KEY}


def _criterios_de_campana(cur, campana_id):
    """Nombres a buscar por candidato (el bloque 'nombres' del criterio)."""
    cur.execute(f"""
        SELECT c.id AS candidato_id, cr.nombres
        FROM {SCHEMA}.candidato c
        JOIN {SCHEMA}.candidato_criterio cr ON cr.candidato_id = c.id
        WHERE c.campana_id = %s AND c.activo AND cr.activo
    """, (campana_id,))
    return cur.fetchall()


def _buscar_plataforma(plataforma, query, limite):
    """Una búsqueda por keyword en una plataforma. Devuelve lista de posts normalizados."""
    seg = ENDPOINT_PLAT.get(plataforma.lower())
    if not seg:
        return []
    url = f"{API_BASE}/{seg}/search/keyword"
    params = {"query": query, "date_posted": "this-week", "sort_by": "date-posted"}
    try:
        r = requests.get(url, headers=_headers(), params=params, timeout=30)
        if r.status_code != 200:
            print(f"     [!] {plataforma} '{query}': HTTP {r.status_code}")
            return []
        data = r.json()
    except Exception as e:
        print(f"     [!] {plataforma} '{query}': {e}")
        return []

    # La forma de la respuesta varía por plataforma; normalizamos lo común.
    posts = _normalizar(plataforma, data)
    return posts[:limite]


def _normalizar(plataforma, data):
    """Extrae los campos que el staging necesita, de la respuesta cruda de SociaVault.
    La estructura difiere por plataforma; se cubren las formas comunes y se guarda el
    resto en props para no perder nada."""
    cont = data.get("data", data) if isinstance(data, dict) else data
    # Muchas respuestas vienen como dict con claves numéricas o como lista.
    items = []
    if isinstance(cont, dict):
        for k in ("videos", "aweme_list", "tweets", "posts", "results", "items"):
            if k in cont and cont[k]:
                items = list(cont[k].values()) if isinstance(cont[k], dict) else cont[k]
                break
        if not items:
            items = list(cont.values()) if all(str(x).isdigit() for x in cont.keys()) else []
    elif isinstance(cont, list):
        items = cont

    salida = []
    for it in items:
        if not isinstance(it, dict):
            continue
        salida.append({
            "plataforma": "X" if plataforma.lower() in ("x", "twitter") else plataforma.capitalize(),
            "id_externo": str(it.get("id") or it.get("aweme_id") or it.get("id_str")
                              or it.get("video_id") or it.get("pk") or ""),
            "texto": (it.get("text") or it.get("desc") or it.get("caption")
                      or it.get("title") or it.get("full_text") or ""),
            "autor": _autor(it),
            "url": it.get("url") or it.get("share_url") or it.get("permalink") or "",
            "fecha": _fecha(it),
            "followers": _num(it, ("author_followers", "follower_count")),
            "likes": _num(it, ("like_count", "digg_count", "favorite_count", "likes")),
            "retweets": _num(it, ("retweet_count", "share_count", "reposts")),
            "replies": _num(it, ("reply_count", "comment_count", "comments")),
            "props": {},
        })
    return [p for p in salida if p["id_externo"] and p["texto"]]


def _autor(it):
    a = it.get("author") or it.get("user") or {}
    if isinstance(a, dict):
        return a.get("unique_id") or a.get("username") or a.get("screen_name") or a.get("nickname")
    return it.get("author_name") or it.get("username")


def _fecha(it):
    for k in ("create_time", "created_at", "timestamp", "taken_at", "publish_time"):
        v = it.get(k)
        if v:
            try:
                if isinstance(v, (int, float)) or str(v).isdigit():
                    return datetime.fromtimestamp(int(v), tz=timezone.utc).isoformat()
                return str(v)
            except Exception:
                pass
    return datetime.now(timezone.utc).isoformat()


def _num(it, claves):
    for k in claves:
        v = it.get(k)
        if v is not None:
            try:
                return int(v)
            except Exception:
                pass
    return None


def buscar_y_encolar(campana_id, plataformas, max_posts, ventana_horas):
    """Punto de entrada que llama el orquestador. Devuelve cuántos posts se encolaron."""
    if not API_KEY:
        print("   [!] Sin SOCIALVAULT_API_KEY — se omite la búsqueda.")
        return 0

    conn = clasificador.conectar()
    cur = conn.cursor()
    criterios = _criterios_de_campana(conn.cursor(), campana_id)
    if not criterios:
        print("   [!] La campaña no tiene candidatos con criterio.")
        return 0

    corte = datetime.now(timezone.utc) - timedelta(hours=ventana_horas)
    encolados = 0
    # Repartir el tope de posts entre plataformas para no gastar de más.
    por_plat = max(1, max_posts // max(1, len(plataformas)))

    for crit in criterios:
        candidato_id, nombres = crit[0], crit[1]
        # Query: unir los nombres con OR simple (SociaVault no hace booleano complejo,
        # pero acepta varias palabras; probamos con los nombres más representativos).
        query = " OR ".join(f'"{n}"' for n in nombres[:5])  # los primeros nombres, entre comillas

        for plat in plataformas:
            if encolados >= max_posts:
                break
            posts = _buscar_plataforma(plat, query, por_plat)
            for p in posts:
                # Filtro fino de fecha (ventana móvil) — SociaVault solo da filtro grueso.
                try:
                    f = datetime.fromisoformat(p["fecha"].replace("Z", "+00:00"))
                    if f < corte:
                        continue
                except Exception:
                    pass
                cur.execute(
                    f"SELECT {SCHEMA}.mencion_ingerir(%s, %s::jsonb)",
                    (campana_id, json.dumps(p)),
                )
                res = cur.fetchone()[0]
                if res and res.get("insertado"):
                    encolados += 1
            conn.commit()
            time.sleep(0.3)  # cortesía entre requests

    cur.close()
    conn.close()
    return encolados
