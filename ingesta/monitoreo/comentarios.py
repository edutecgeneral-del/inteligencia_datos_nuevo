#!/usr/bin/env python3
# =====================================================================
# comentarios.py — Voz del público: comentarios de Meta sobre el candidato de la campaña
# =====================================================================
# De los POSTS de Meta ya guardados (mencion_candidato, plataforma FB/IG, de sus cuentas propias),
# trae sus COMENTARIOS = la reacción del público. Es lo más cercano a "qué dice la gente"
# que Meta permite (no hay búsqueda pública de menciones).
#
# FILTRO EN MEMORIA (petición del usuario: NO almacenar descartados):
#   - descarta vacíos, solo-emojis, muy cortos (<3 palabras), y spam (links/repetidos)
#   - solo los comentarios REALES llegan a la base
#
# Se guardan en mencion_candidato con tipo_mencion='comentario' y post_padre_ext=<id del post>.
# El candidato se hereda del post. El clasificador les pone sentimiento y tema.
# =====================================================================

import os, sys, json, time, re, urllib.request, urllib.parse
from datetime import datetime, timezone

import clasificador

API_HOST = "https://api.sociavault.com"
API_KEY = os.getenv("SOCIALVAULT_API_KEY") or os.getenv("SOCIAVAULT_API_KEY") or ""
SCHEMA = clasificador.SCHEMA

EMOJI_RE = re.compile(
    "[\U0001F300-\U0001FAFF\U00002600-\U000027BF\U0001F1E6-\U0001F1FF\u2190-\u21FF\u2B00-\u2BFF]+",
    flags=re.UNICODE)
URL_RE = re.compile(r"https?://|www\.", re.I)


def http(endpoint, params):
    url = API_HOST + endpoint + "?" + urllib.parse.urlencode(params)
    req = urllib.request.Request(url, headers={"X-API-Key": API_KEY})
    try:
        with urllib.request.urlopen(req, timeout=40) as r:
            return json.loads(r.read().decode())
    except Exception as e:
        print(f"   ! coment error: {e}", file=sys.stderr)
        return None


def comentario_vale(texto, vistos):
    """Filtro en memoria: True si el comentario es real y vale la pena guardar."""
    if not texto:
        return False
    t = texto.strip()
    # quitar emojis para evaluar el contenido textual
    sin_emoji = EMOJI_RE.sub("", t).strip()
    if len(sin_emoji) < 4:            # vacío o solo emojis
        return False
    palabras = sin_emoji.split()
    if len(palabras) < 3:             # muy corto ("jaja", "muy bien")
        return False
    if URL_RE.search(t):              # spam con links
        return False
    clave = sin_emoji.lower()[:80]
    if clave in vistos:               # repetido (spam/bot)
        return False
    vistos.add(clave)
    return True


def _posts_propios_meta(cur, campana_id, limite=40):
    """Posts de Meta (FB/IG) ya guardados, de los que traeremos comentarios.
    Los más recientes primero; son los relevantes (ya son del candidato de la campaña)."""
    cur.execute(f"""
        SELECT id_externo, plataforma, url, fuente_id
        FROM {SCHEMA}.mencion_candidato
        WHERE campana_id=%s AND plataforma IN ('Facebook','Instagram')
          AND tipo_mencion='post'
          -- solo los que trajo Meta (cuentas propias); los de Onclusive u otras fuentes no
          AND fuente_id IN (SELECT id FROM {SCHEMA}.fuentes WHERE clave IN ('facebook','instagram'))
        ORDER BY fecha_mencion DESC
        LIMIT %s
    """, (campana_id, limite))
    return cur.fetchall()


def _cfg_comentarios(cur):
    cur.execute(f"""
        SELECT clave, props->>'endpoint_comentarios' AS ep, props->>'param_comentarios' AS param
        FROM {SCHEMA}.fuentes WHERE clave IN ('facebook','instagram')
    """)
    return {r[0]: {"ep": r[1], "param": r[2]} for r in cur.fetchall()}


def parse_comentarios(resp, plataforma):
    """Extrae comentarios de la respuesta (estructura se afina tras prueba real)."""
    out = []
    cont = resp.get("data", resp) if isinstance(resp, dict) else resp
    items = cont.get("comments", cont) if isinstance(cont, dict) else cont
    lista = list(items.values()) if isinstance(items, dict) else (items or [])
    for c in lista:
        if not isinstance(c, dict): continue
        autor = c.get("author", {})
        autor = autor.get("name") if isinstance(autor, dict) else (autor or c.get("username"))
        ts = c.get("createdAt") or c.get("created_at") or c.get("timestamp")
        out.append({
            "id": str(c.get("id") or c.get("comment_id") or c.get("pk") or ""),
            "texto": c.get("text") or c.get("comment") or "",
            "autor": autor or "",
            "fecha": ts,
            "likes": c.get("likes") or c.get("like_count"),
            "replies": c.get("replies") or c.get("reply_count"),
        })
    return out


def traer_comentarios(campana_id, max_por_post=50):
    if not API_KEY:
        print("   [!] Sin API key — se omiten comentarios.")
        return 0
    conn = clasificador.conectar()
    cur = conn.cursor()
    cfg = _cfg_comentarios(cur)
    posts = _posts_propios_meta(cur, campana_id)
    if not posts:
        print("   [!] No hay posts de Meta para traer comentarios.")
        cur.close(); conn.close(); return 0

    guardados = 0; descartados = 0; creditos = 0; vistos = set()

    for id_ext, plataforma, url, fuente_id in posts:
        clave = "facebook" if plataforma == "Facebook" else "instagram"
        c = cfg.get(clave)
        if not c or not c["ep"]:
            continue
        # parámetro: ambas plataformas usan la URL del post
        if clave == "facebook":
            valor = url
        else:
            # Instagram: usa la URL del post (reconstruida del code si hace falta)
            valor = url or f"https://www.instagram.com/p/{id_ext.replace('ig-','')}/"
        resp = http(c["ep"], {c["param"]: valor})
        creditos += 1
        if resp is None:
            continue
        n_post = 0
        for com in parse_comentarios(resp, plataforma):
            if n_post >= max_por_post: break
            if not comentario_vale(com["texto"], vistos):
                descartados += 1
                continue  # NUNCA toca la base
            # Insertar directo en mencion_candidato (candidato heredado del post, tipo comentario)
            fecha = com["fecha"] or datetime.now(timezone.utc).isoformat()
            cur.execute(f"""
                INSERT INTO {SCHEMA}.mencion_candidato
                  (ambito_id, campana_id, fuente_id, id_externo, plataforma, capa,
                   fecha_mencion, texto, autor, likes, replies,
                   candidato_id, tipo_mencion, post_padre_ext, es_semilla, created_at)
                VALUES
                  (2, %s, %s, %s, %s, 'redes', %s, %s, %s, %s, %s,
                   6, 'comentario', %s, false, now())
                ON CONFLICT (campana_id, fuente_id, id_externo) DO NOTHING
            """, (campana_id, fuente_id, f"cm-{com['id']}", plataforma,
                  fecha, com["texto"], com["autor"], com.get("likes"), com.get("replies"),
                  id_ext))
            if cur.rowcount > 0:
                guardados += 1; n_post += 1
        conn.commit()
        time.sleep(0.8)

    print(f"   Comentarios: {guardados} guardados, {descartados} descartados (no almacenados) · créditos: {creditos}")
    cur.close(); conn.close()
    return guardados
