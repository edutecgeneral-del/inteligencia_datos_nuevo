#!/usr/bin/env python3
# =====================================================================
# meta.py — Cliente de Social Vault para META (Facebook e Instagram)
# =====================================================================
# DISTINTO a socialvault.py: Meta NO permite búsqueda por menciones.
# Aquí se recorren CUENTAS específicas (core.cuenta_social, plataforma FB/IG)
# y se traen SUS posts. El candidato ya está definido por la cuenta (candidato_id),
# así que NO se aplica el criterio de identificación — se encola directo con su candidato.
#
# El clasificador después les pone sentimiento y tema (igual que a los de X).
# La estructura de respuesta se afina tras la primera prueba real (como se hizo con X).
#
# Endpoints (core.fuentes):
#   instagram/posts?handle=X
#   facebook/profile/posts?url=X
# =====================================================================

import os, sys, json, time, urllib.request, urllib.parse
from datetime import datetime, timezone, timedelta

import clasificador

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


def parse_instagram(resp, cuenta):
    """Instagram posts: data.items (dict con claves numéricas). Estructura documentada;
    se afina tras la primera prueba real."""
    out = []
    try:
        items = resp.get("data", {}).get("items", {})
        lista = list(items.values()) if isinstance(items, dict) else (items or [])
        for it in lista:
            if not isinstance(it, dict): continue
            code = it.get("code", "")
            cap = it.get("caption", {})
            texto = cap.get("text", "") if isinstance(cap, dict) else (cap or "")
            ts = it.get("taken_at")
            fecha = datetime.fromtimestamp(int(ts), tz=timezone.utc).isoformat() if ts else None
            out.append({
                "plataforma": "Instagram",
                "id_externo": f"ig-{code or it.get('pk','')}",
                "texto": texto, "titulo": None, "fecha": fecha,
                "url": f"https://www.instagram.com/p/{code}/" if code else "",
                "autor": cuenta["handle"],
                "followers": None,
                "likes": it.get("like_count"),
                "retweets": None,
                "replies": it.get("comment_count"),
                "props": {"vistas": it.get("play_count"), "cuenta_tipo": cuenta.get("subtipo")},
            })
    except Exception as e:
        print(f"   ! parse_instagram: {e}", file=sys.stderr)
    return out


def parse_facebook(resp, cuenta):
    """Facebook profile posts. Estructura documentada; se afina tras la primera prueba real."""
    out = []
    try:
        cont = resp.get("data", resp) if isinstance(resp, dict) else resp
        posts = cont.get("posts", cont) if isinstance(cont, dict) else cont
        lista = list(posts.values()) if isinstance(posts, dict) else (posts or [])
        for it in lista:
            if not isinstance(it, dict): continue
            pid = it.get("id") or it.get("post_id") or ""
            fecha = it.get("createdAt") or it.get("created_at") or it.get("time")
            out.append({
                "plataforma": "Facebook",
                "id_externo": f"fb-{pid}",
                "texto": it.get("text") or it.get("message") or it.get("caption") or "",
                "titulo": None, "fecha": fecha,
                "url": it.get("url") or it.get("permalink") or "",
                "autor": cuenta["handle"],
                "followers": None,
                "likes": it.get("likes") or it.get("like_count") or it.get("reactions"),
                "retweets": it.get("shares") or it.get("share_count"),
                "replies": it.get("comments") or it.get("comment_count"),
                "props": {"cuenta_tipo": cuenta.get("subtipo")},
            })
    except Exception as e:
        print(f"   ! parse_facebook: {e}", file=sys.stderr)
    return out


PARSERS = {"instagram": parse_instagram, "facebook": parse_facebook}


def _endpoints_meta(cur):
    cur.execute(f"""
        SELECT clave, props->>'endpoint' AS endpoint, props->>'param_cuenta' AS param
        FROM {SCHEMA}.fuentes
        WHERE clave IN ('facebook','instagram') AND props->>'modo'='cuentas'
    """)
    return {r[0]: {"endpoint": r[1], "param": r[2]} for r in cur.fetchall()}


def _cuentas_meta(cur, campana_id, plataforma):
    """Cuentas activas de una plataforma Meta, con su candidato."""
    cur.execute(f"""
        SELECT handle, candidato_id, subtipo, nombre_display
        FROM {SCHEMA}.cuenta_social
        WHERE campana_id=%s AND plataforma=%s AND activo
    """, (campana_id, plataforma))
    return [{"handle": r[0], "candidato_id": r[1], "subtipo": r[2], "nombre": r[3]} for r in cur.fetchall()]


def _reciente(iso, horas):
    if not iso: return True  # si no hay fecha, no filtrar (mejor traerlo)
    try:
        dt = datetime.fromisoformat(str(iso).replace("Z","+00:00"))
        if dt.tzinfo is None: dt = dt.replace(tzinfo=timezone.utc)
        return (datetime.now(timezone.utc) - dt) <= timedelta(hours=horas)
    except Exception:
        return True


def buscar_y_encolar(campana_id, ventana_horas, max_posts_por_cuenta=60, max_paginas=5):
    """Recorre las cuentas de FB/IG y encola sus posts, PAGINANDO hasta alcanzar la ventana
    de fechas o max_paginas. Devuelve cuántos encoló."""
    if not API_KEY:
        print("   [!] Sin SOCIALVAULT_API_KEY — se omite Meta.")
        return 0

    conn = clasificador.conectar()
    cur = conn.cursor()
    endpoints = _endpoints_meta(cur)
    if not endpoints:
        print("   [!] Sin endpoints Meta configurados.")
        cur.close(); conn.close(); return 0

    encolados = 0; creditos = 0

    for clave, cfg in endpoints.items():
        plataforma = "Facebook" if clave == "facebook" else "Instagram"
        parser = PARSERS[clave]
        cuentas = _cuentas_meta(cur, campana_id, plataforma)
        for cuenta in cuentas:
            valor = (f"https://www.facebook.com/{cuenta['handle']}"
                     if clave == "facebook" else cuenta["handle"])
            n_cuenta = 0
            cursor = None       # token de paginación
            pagina = 0
            seguir = True
            while seguir and pagina < max_paginas and n_cuenta < max_posts_por_cuenta:
                params = {cfg["param"]: valor}
                if cursor:
                    # nombre del parámetro de cursor según plataforma
                    params["next_max_id" if clave == "instagram" else "cursor"] = cursor
                resp = http_sociavault(cfg["endpoint"], params)
                pagina += 1
                if resp is None:
                    creditos += 1; break
                creditos += resp.get("credits_used", 1)

                posts = parser(resp, cuenta)
                if not posts:
                    break
                todos_viejos = True
                for post in posts:
                    if n_cuenta >= max_posts_por_cuenta: break
                    if not post["texto"]:
                        continue
                    if _reciente(post["fecha"], ventana_horas):
                        todos_viejos = False
                        post["props"]["candidato_id"] = cuenta["candidato_id"]
                        cur.execute(f"SELECT {SCHEMA}.mencion_ingerir(%s, %s::jsonb)",
                                    (campana_id, json.dumps(post)))
                        res = cur.fetchone()[0]
                        if res and res.get("insertado"):
                            encolados += 1; n_cuenta += 1
                conn.commit()

                # ¿Hay más páginas? (según la respuesta)
                data = resp.get("data", {}) if isinstance(resp, dict) else {}
                if clave == "instagram":
                    cursor = data.get("next_max_id") if data.get("more_available") else None
                else:
                    cursor = data.get("next_cursor") or data.get("cursor") or (resp.get("next_cursor") if isinstance(resp, dict) else None)
                # si esta página ya era toda más vieja que la ventana, no seguir paginando
                if todos_viejos or not cursor:
                    seguir = False
                time.sleep(0.8)

            print(f"   {plataforma}/{cuenta['handle']}: {n_cuenta} encolados ({pagina} pág)")
            time.sleep(1.0)

    print(f"   Meta total: {encolados} encolados · créditos: {creditos}")
    cur.close(); conn.close()
    return encolados
