#!/usr/bin/env python3
# =====================================================================
# ingesta_medios_electoral.py — Adaptador ELECTORAL de ingesta mediática
# =====================================================================
# Reusa las funciones de FETCH de los adaptadores de gestión (ingesta_rss.py,
# ingesta_sitemap.py) para bajar notas de los medios del Directorio Curado,
# pero aplica el flujo ELECTORAL: filtro por candidato + tema electoral +
# Score Mediático → core.nota_mediatica (vía core.nota_mediatica_ingerir).
#
# NO toca el sistema de gestión (obras/seguridad). Es un flujo aparte.
#
# Fuentes: las mismas filas de core.fuentes (proveedor rss/sitemap) que ya existen.
# Config: campaña activa del ámbito, criterio del candidato, taxonomía de temas —
#         todo vive en la base (como el resto del sistema).
#
# Uso: ./venv/bin/python ingesta_medios_electoral.py --campana 1 --ventana-h 72
# =====================================================================

import os, sys, json, argparse
from datetime import datetime, timezone
import psycopg2, psycopg2.extras

# Reusar las funciones de fetch de los adaptadores de gestión (misma carpeta)
try:
    from ingesta_rss import bajar_feed, parsear_items, parsear_fecha as parsear_fecha_rss
    from ingesta_sitemap import bajar as bajar_sitemap, parsear_sitemap, extraer_cuerpo, parsear_fecha as parsear_fecha_sm
    FETCH_OK = True
except Exception as e:
    print(f"[!] No se pudieron importar los adaptadores de fetch: {e}", file=sys.stderr)
    FETCH_OK = False

DB_URL = os.getenv("DATABASE_URL")
SCHEMA = os.getenv("DB_SCHEMA", "core")

def log(m): print(m, flush=True)
def conectar(): return psycopg2.connect(DB_URL)

def fuentes_noticias(conn, proveedores=("rss", "sitemap")):
    """Todas las fuentes de noticias activas (para el flujo electoral)."""
    with conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor) as cur:
        cur.execute(f"""
            SELECT clave, nombre, props FROM {SCHEMA}.fuentes
            WHERE props->>'proveedor' = ANY(%s)
        """, (list(proveedores),))
        return cur.fetchall()

def ingerir_nota(conn, campana_id, medio, titulo, texto, url, fecha, id_externo):
    """Pasa una nota por el flujo electoral (filtro candidato + tema + score)."""
    nota = {
        "medio": medio, "titulo": titulo or "", "texto": texto or "",
        "url": url, "autor": None,
        "fecha": (fecha or datetime.now(timezone.utc)).isoformat() if hasattr(fecha, "isoformat") else (fecha or datetime.now(timezone.utc).isoformat()),
        "id_externo": id_externo,
    }
    with conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor) as cur:
        cur.execute(f"SELECT {SCHEMA}.nota_mediatica_ingerir(%s, %s::jsonb) AS r",
                    (campana_id, json.dumps(nota)))
        r = cur.fetchone()["r"]
    conn.commit()
    return r

def procesar_rss(conn, campana_id, fuente, ventana_h):
    props = fuente["props"]; clave = fuente["clave"]; nombre = fuente["nombre"]
    url = props.get("url") or props.get("feed_url")
    if not url: return 0, 0
    encolados = 0; vistos = 0
    try:
        xml = bajar_feed(url)
        items = parsear_items(xml)
    except Exception as e:
        log(f"   ! {nombre}: error al bajar/parsear ({e})"); return 0, 0
    for it in items:
        vistos += 1
        fecha = None
        try: fecha = parsear_fecha_rss(it.get("fecha") or it.get("pubDate") or "")
        except Exception: pass
        id_ext = it.get("guid") or it.get("link") or (nombre + "-" + (it.get("titulo","")[:40]))
        r = ingerir_nota(conn, campana_id, nombre, it.get("titulo"), it.get("descripcion") or it.get("resumen"),
                         it.get("link"), fecha, id_ext)
        if r and r.get("insertado"): encolados += 1
    return encolados, vistos

def procesar_sitemap(conn, campana_id, fuente, ventana_h, max_notas=40):
    props = fuente["props"]; nombre = fuente["nombre"]
    url = props.get("url") or props.get("sitemap_url")
    if not url: return 0, 0
    encolados = 0; vistos = 0
    try:
        xml = bajar_sitemap(url)
        entradas = parsear_sitemap(xml)[:max_notas]
    except Exception as e:
        log(f"   ! {nombre}: error sitemap ({e})"); return 0, 0
    for ent in entradas:
        vistos += 1
        loc = ent.get("loc") or ent.get("url")
        titulo = ent.get("titulo") or ""
        fecha = None
        try: fecha = parsear_fecha_sm(ent.get("fecha") or ent.get("lastmod") or "")
        except Exception: pass
        # Para sitemap, el título suele venir en la entrada; el cuerpo se puede omitir en electoral
        # (el filtro por candidato usa título; si se requiere cuerpo, extraer_cuerpo(loc))
        id_ext = loc or (nombre + "-" + titulo[:40])
        r = ingerir_nota(conn, campana_id, nombre, titulo, titulo, loc, fecha, id_ext)
        if r and r.get("insertado"): encolados += 1
    return encolados, vistos

def main():
    ap = argparse.ArgumentParser(description="Ingesta mediática ELECTORAL → core.nota_mediatica")
    ap.add_argument("--campana", type=int, required=True)
    ap.add_argument("--ventana-h", type=int, default=72)
    ap.add_argument("--solo", type=str, default=None, help="rss|sitemap para limitar")
    args = ap.parse_args()

    if not FETCH_OK:
        log("[✗] Faltan los adaptadores de fetch (ingesta_rss.py / ingesta_sitemap.py) en la carpeta."); return

    conn = conectar()
    provs = (args.solo,) if args.solo else ("rss", "sitemap")
    fuentes = fuentes_noticias(conn, provs)
    log(f"── Ingesta mediática electoral · campaña {args.campana} · {len(fuentes)} fuentes ──")
    tot_enc = 0; tot_vis = 0
    for f in fuentes:
        prov = f["props"].get("proveedor")
        if prov == "rss":
            enc, vis = procesar_rss(conn, args.campana, f, args.ventana_h)
        elif prov == "sitemap":
            enc, vis = procesar_sitemap(conn, args.campana, f, args.ventana_h)
        else:
            continue
        tot_enc += enc; tot_vis += vis
        log(f"   {f['nombre']}: {enc} notas de candidato / {vis} revisadas")
    log(f"── Total: {tot_enc} notas encoladas de {tot_vis} revisadas ──")
    log("   (El sentimiento se calcula con el clasificador mediático — correr después.)")
    conn.close()

if __name__ == "__main__":
    main()
