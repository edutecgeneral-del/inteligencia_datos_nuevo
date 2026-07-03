#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
ingesta_rss.py — Motor genérico de ingesta por RSS para GAM Centro de Inteligencia.

Filosofía (idéntica al resto del sistema): toda la inteligencia vive en la base.
Este adaptador solo baja feeds y entrega cada nota a core.ingerir_mencion(), que
clasifica, valida pertenencia, calcula sentimiento, geolocaliza, deduplica y calcula
la alerta. Agregar un medio = una fila en core.fuentes (proveedor='rss'), NO código.

Cada fila de core.fuentes con props.proveedor='rss' define:
    rss_url          URL del feed
    ambito           'cdmx' | 'nacional'  (informativo)
    requiere_filtro  true  → solo se ingieren notas que mencionan GAM/anclas
                     false → feed ya es local (ej. La Jornada Capital); pasa todo
    formato          'rss' | 'arc'        (informativo; ambos se parsean igual)

Uso:
    export DATABASE_URL="postgresql://postgres.<proj>:<pass>@aws-1-...pooler.supabase.com:5432/postgres"
    python3 ingesta_rss.py                 # todas las fuentes RSS activas
    python3 ingesta_rss.py --dry-run       # no escribe; muestra qué haría
    python3 ingesta_rss.py --fuentes rss_lajornada,rss_eluniversal
    python3 ingesta_rss.py --ventana 48    # solo notas de las últimas 48 h

Requisitos: psycopg2-binary  (pip install psycopg2-binary)
Solo librería estándar para bajar/parsear el feed (urllib + xml).
"""
import os, sys, re, argparse, urllib.request, socket
from datetime import datetime, timezone, timedelta
from email.utils import parsedate_to_datetime
from xml.etree import ElementTree as ET

try:
    import psycopg2
    import psycopg2.extras
except ImportError:
    sys.exit("Falta psycopg2. Instala:  pip install psycopg2-binary")

from municipio_filtro import construir_matcher, es_del_municipio
from geo_calle import cargar_config_municipio, geocodificar_calle
from texto_util import limpiar_cdata

socket.setdefaulttimeout(15)
UA = "Mozilla/5.0 (GAM-Inteligencia/1.0; +https://gob.mx) RSS-monitor"
MUNICIPIO_DEFAULT = 1

# El filtro de pertenencia por municipio vive en municipio_filtro.py (guiado por la base).

# ---------------------------------------------------------------------------

def log(msg): print(msg, flush=True)

def conectar():
    dsn = os.environ.get("DATABASE_URL")
    if not dsn:
        sys.exit("Define DATABASE_URL (cadena del pooler de Supabase).")
    return psycopg2.connect(dsn)

def fuentes_rss_activas(conn, filtro_claves=None):
    q = """
        SELECT clave, nombre, props
        FROM core.fuentes
        WHERE props->>'proveedor' = 'rss'
          AND COALESCE((props->>'activo')::bool, false) = true
    """
    with conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor) as cur:
        cur.execute(q)
        filas = cur.fetchall()
    if filtro_claves:
        filas = [f for f in filas if f["clave"] in filtro_claves]
    return filas

def bajar_feed(url):
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    return urllib.request.urlopen(req).read()

def texto(el):
    s = (el.text or "").strip() if el is not None else ""
    return limpiar_cdata(s)

def limpiar_html(s):
    s = re.sub(r"<[^>]+>", " ", s or "")
    s = re.sub(r"&[a-zA-Z#0-9]+;", " ", s)
    return re.sub(r"\s+", " ", s).strip()

def parsear_items(xml_bytes):
    """Parsea RSS 2.0 y Atom. Devuelve lista de dicts: titulo, link, desc, fecha, guid."""
    items = []
    try:
        root = ET.fromstring(xml_bytes)
    except ET.ParseError:
        return items
    # RSS 2.0: channel/item
    for it in root.iter():
        tag = it.tag.lower().split("}")[-1]
        if tag != "item" and tag != "entry":
            continue
        d = {"titulo": "", "link": "", "desc": "", "fecha": None, "guid": ""}
        for child in it:
            ct = child.tag.lower().split("}")[-1]
            if ct == "title": d["titulo"] = texto(child)
            elif ct == "link":
                # RSS: texto; Atom: atributo href
                d["link"] = texto(child) or child.attrib.get("href", "")
            elif ct in ("description", "summary", "content", "encoded"):
                if not d["desc"]: d["desc"] = limpiar_html(texto(child))
            elif ct in ("pubdate", "published", "updated", "date"):
                if not d["fecha"]: d["fecha"] = texto(child)
            elif ct == "guid" or ct == "id":
                d["guid"] = texto(child)
        if not d["guid"]:
            d["guid"] = d["link"]
        items.append(d)
    return items

def parsear_fecha(s):
    if not s: return None
    try:
        return parsedate_to_datetime(s)          # RFC 822 (RSS)
    except Exception:
        pass
    for fmt in ("%Y-%m-%dT%H:%M:%S%z", "%Y-%m-%dT%H:%M:%SZ", "%Y-%m-%d %H:%M:%S"):
        try:
            dt = datetime.strptime(s, fmt)
            return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)
        except Exception:
            continue
    return None

def ingerir(conn, fuente_clave, item, municipio_id, cfg, dry_run):
    titulo = item["titulo"]
    desc = item["desc"]
    # El texto que analiza la base = título + descripción (más señal que Google News)
    texto_full = (titulo + ". " + desc).strip()
    fecha = parsear_fecha(item["fecha"]) or datetime.now(timezone.utc)
    id_externo = item["guid"] or item["link"]
    if dry_run:
        return ("DRY", None, None, None)
    # Geo a CALLE (misma cascada que sitemap); si no logra calle, ingerir_mencion cae a colonia
    lat = lng = None
    try:
        latlng = geocodificar_calle(conn, texto_full, cfg)
        if latlng:
            lat, lng = latlng
    except Exception:
        lat = lng = None
    with conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor) as cur:
        cur.execute("""
            SELECT * FROM core.ingerir_mencion(
                %s,        -- p_municipio_id
                %s,        -- p_fuente_clave
                %s,        -- p_id_externo
                %s,        -- p_texto
                %s,        -- p_titulo
                %s,        -- p_url
                %s,        -- p_fecha
                NULL, NULL,-- sentimiento/label (la base recalcula)
                'medios',  -- p_capa
                %s::jsonb, -- p_props
                %s, %s, NULL  -- lat, lng (geo a calle si se logró), direccion
            )
        """, (municipio_id, fuente_clave, id_externo, texto_full, titulo,
              item["link"], fecha, '{}', lat, lng))
        r = cur.fetchone()
    conn.commit()
    return (r.get("accion"), r.get("veredicto"), r.get("nivel_alerta"), r.get("nivel_geo"))

def procesar_fuente(conn, fuente, matcher, municipio_id, cfg, ventana_h, dry_run):
    clave, nombre, props = fuente["clave"], fuente["nombre"], fuente["props"]
    requiere_filtro = not (props.get("requiere_filtro") is False)
    url = props.get("rss_url")
    log(f"\n── {nombre}  [{clave}]  filtro_GAM={'sí' if requiere_filtro else 'no (feed local)'}")
    if not url:
        log("   ✗ sin rss_url en props; salto"); return {}
    try:
        xml = bajar_feed(url)
    except Exception as e:
        log(f"   ✗ no se pudo bajar el feed: {type(e).__name__} {getattr(e,'code','')}")
        return {}
    items = parsear_items(xml)
    log(f"   feed: {len(items)} items")

    corte = datetime.now(timezone.utc) - timedelta(hours=ventana_h) if ventana_h else None
    stats = {"revisados":0,"filtrados_fuera":0,"fuera_ventana":0,
             "nuevo":0,"agregado":0,"duplicado":0,"descartado":0,"error":0,
             "geo_calle":0,"geo_colonia":0}

    for it in items:
        stats["revisados"] += 1
        # Ventana temporal
        if corte:
            f = parsear_fecha(it["fecha"])
            if f and f < corte:
                stats["fuera_ventana"] += 1; continue
        # Pre-filtro GAM (solo feeds nacionales)
        if requiere_filtro and not es_del_municipio(it["titulo"] + " " + it["desc"], matcher):
            stats["filtrados_fuera"] += 1; continue
        try:
            accion, veredicto, nivel, nivel_geo = ingerir(conn, clave, it, municipio_id, cfg, dry_run)
        except Exception as e:
            conn.rollback(); stats["error"] += 1
            log(f"   ! error ingiriendo: {type(e).__name__}: {str(e)[:80]}")
            continue
        if dry_run:
            log(f"   [DRY] {it['titulo'][:70]}")
            continue
        if nivel_geo == "calle": stats["geo_calle"] += 1
        elif nivel_geo in ("colonia", "colonia_texto"): stats["geo_colonia"] += 1
        if accion == "creado" or accion == "nuevo": stats["nuevo"] += 1; log(f"   ✓ NUEVO [{nivel}/{nivel_geo}] {it['titulo'][:56]}")
        elif accion == "agregado": stats["agregado"] += 1; log(f"   + agregado a evento [{nivel}] {it['titulo'][:50]}")
        elif accion == "duplicado": stats["duplicado"] += 1
        elif accion == "descartado": stats["descartado"] += 1
        else: log(f"   ? accion={accion} veredicto={veredicto}")
    log(f"   → revisados={stats['revisados']} nuevo={stats['nuevo']} "
        f"agregado={stats['agregado']} dup={stats['duplicado']} "
        f"descartado={stats['descartado']} filtrados={stats['filtrados_fuera']} "
        f"fuera_ventana={stats['fuera_ventana']} err={stats['error']} "
        f"| geo_calle={stats['geo_calle']} geo_colonia={stats['geo_colonia']}")
    return stats

def main():
    ap = argparse.ArgumentParser(description="Ingesta genérica por RSS → core.ingerir_mencion")
    ap.add_argument("--municipio", type=int, default=MUNICIPIO_DEFAULT, help="municipio_id (default 1 = GAM)")
    ap.add_argument("--dry-run", action="store_true", help="no escribe; muestra qué haría")
    ap.add_argument("--fuentes", help="claves separadas por coma (ej. rss_lajornada,rss_eluniversal)")
    ap.add_argument("--ventana", type=int, default=72, help="horas hacia atrás a considerar (0 = sin límite)")
    args = ap.parse_args()

    filtro = set(args.fuentes.split(",")) if args.fuentes else None
    conn = conectar()
    matcher = construir_matcher(conn, args.municipio)
    cfg = cargar_config_municipio(conn, args.municipio)
    fuentes = fuentes_rss_activas(conn, filtro)
    if not fuentes:
        log("No hay fuentes RSS activas en core.fuentes (props.proveedor='rss', activo=true)."); return
    log(f"Municipio: {cfg['nombre']} (#{cfg['municipio_id']})  |  ancla Nominatim: {cfg['nominatim_ancla']}")
    log(f"Fuentes RSS activas: {len(fuentes)}  |  ventana={args.ventana}h  |  dry_run={args.dry_run}")

    total = {"nuevo":0,"agregado":0,"duplicado":0,"descartado":0,"geo_calle":0,"geo_colonia":0}
    for f in fuentes:
        st = procesar_fuente(conn, f, matcher, args.municipio, cfg, args.ventana, args.dry_run)
        for k in total: total[k] += st.get(k, 0)

    log("\n" + "═" * 60)
    log(f" TOTAL:  nuevos={total['nuevo']}  agregados={total['agregado']}  "
        f"duplicados={total['duplicado']}  descartados={total['descartado']}")
    log(f" GEO:    a calle={total['geo_calle']}  a colonia={total['geo_colonia']}")
    log("═" * 60)
    conn.close()

if __name__ == "__main__":
    main()
