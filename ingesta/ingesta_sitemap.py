#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
ingesta_sitemap.py — Motor genérico de ingesta por SITEMAP de noticias.
ESCALABLE A CUALQUIER MUNICIPIO. Geo lo más fino posible: calle → si no, colonia.

Para medios sin RSS pero con sitemap de noticias (N+, Azteca, ADN 40, Milenio,
Animal Político). Del sitemap saca título + fecha + ENLACE DIRECTO; de las notas
que sí son del municipio baja el CUERPO completo (Opción A) para dar más señal a
la clasificación, el sentimiento y sobre todo la geolocalización.

Toda la inteligencia vive en la base; este adaptador solo:
  1. baja el sitemap (o expande el índice) del medio,
  2. pre-filtra por el municipio (anclas de core.municipio_monitoreo),
  3. de los candidatos, baja el cuerpo de la nota,
  4. intenta geo a CALLE vía Nominatim (anclado al municipio, validado por bbox),
  5. entrega a core.ingerir_mencion (que valida calle o cae a colonia), deduplica
     y calcula alerta.

ESCALABILIDAD: --municipio N. Todo (anclas, colonias, bbox, ancla Nominatim) se lee
de la base para ese municipio. GAM = 1 por defecto.

Uso (en el VPS):
    export DATABASE_URL="postgresql://postgres.<proj>:<pass>@aws-1-...pooler.supabase.com:5432/postgres"
    pip install psycopg2-binary
    python3 ingesta_sitemap.py --dry-run
    python3 ingesta_sitemap.py --municipio 1 --ventana 48
    python3 ingesta_sitemap.py --fuentes sitemap_nmas,sitemap_adn40 --max-notas 20

Solo psycopg2 como dependencia externa; el resto es librería estándar.
"""
import os, sys, re, time, argparse, urllib.request, urllib.parse, socket, json
from datetime import datetime, timezone, timedelta
from email.utils import parsedate_to_datetime
from xml.etree import ElementTree as ET

try:
    import psycopg2, psycopg2.extras
except ImportError:
    sys.exit("Falta psycopg2. Instala:  pip install psycopg2-binary")

from municipio_filtro import construir_matcher, es_del_municipio

socket.setdefaulttimeout(20)
UA = "Mozilla/5.0 (GAM-Inteligencia/1.0; monitoreo civico) sitemap-monitor"
NOMINATIM = "https://nominatim.openstreetmap.org/search"

def log(m): print(m, flush=True)

# --------------------------------------------------------------------------
# Config por municipio (todo desde la base → escalable)
# --------------------------------------------------------------------------
def cargar_config_municipio(conn, municipio_id):
    cfg = {"municipio_id": municipio_id, "anclas": [], "colonias": [],
           "bbox": None, "nominatim_ancla": None, "nombre": ""}
    with conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor) as cur:
        cur.execute("""
            SELECT m.nombre, mm.anclas_busqueda, mm.props->>'nominatim_ancla' AS ancla
            FROM core.municipio_monitoreo mm JOIN core.municipios m ON m.id=mm.municipio_id
            WHERE mm.municipio_id=%s
        """, (municipio_id,))
        r = cur.fetchone()
        if not r:
            sys.exit(f"El municipio {municipio_id} no está en core.municipio_monitoreo.")
        cfg["nombre"] = r["nombre"]
        cfg["anclas"] = list(r["anclas_busqueda"] or [])
        cfg["nominatim_ancla"] = r["ancla"] or (cfg["anclas"][0] + ", México" if cfg["anclas"] else r["nombre"])
        # Colonias (para reforzar el pre-filtro; solo nombres largos, evita genéricos)
        cur.execute("SELECT nombre FROM core.colonias WHERE municipio_id=%s", (municipio_id,))
        cfg["colonias"] = [row["nombre"] for row in cur.fetchall() if row["nombre"] and len(row["nombre"]) >= 6]
        # Bounding box automático desde las colonias
        cur.execute("""
            SELECT ST_XMin(e) x0, ST_YMin(e) y0, ST_XMax(e) x1, ST_YMax(e) y1
            FROM (SELECT ST_Extent(geom) e FROM core.colonias WHERE municipio_id=%s) s
        """, (municipio_id,))
        b = cur.fetchone()
        if b and b["x0"] is not None:
            cfg["bbox"] = (float(b["x0"]), float(b["y0"]), float(b["x1"]), float(b["y1"]))
    return cfg

def fuentes_sitemap(conn, filtro=None):
    with conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor) as cur:
        cur.execute("""
            SELECT clave, nombre, props FROM core.fuentes
            WHERE props->>'proveedor'='sitemap'
              AND COALESCE((props->>'activo')::bool,false)=true
        """)
        filas = cur.fetchall()
    if filtro:
        filas = [f for f in filas if f["clave"] in filtro]
    return filas

# --------------------------------------------------------------------------
# Descarga / parseo de sitemaps
# --------------------------------------------------------------------------
def bajar(url, binario=True):
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    data = urllib.request.urlopen(req).read()
    return data if binario else data.decode("utf-8", "ignore")

def parsear_sitemap(xml_bytes):
    """Devuelve (es_indice, items). items: {loc, titulo, fecha}. Maneja namespaces."""
    try:
        root = ET.fromstring(xml_bytes)
    except ET.ParseError:
        return (False, [])
    tag_root = root.tag.lower().split("}")[-1]
    # Índice de sitemaps
    if tag_root == "sitemapindex":
        subs = [texto_de(sm, "loc") for sm in root if sm.tag.lower().endswith("sitemap")]
        return (True, [s for s in subs if s])
    # Sitemap de urls
    items = []
    for url in root:
        if not url.tag.lower().endswith("url"):
            continue
        loc = texto_de(url, "loc")
        titulo, fecha = "", None
        for ch in url:
            t = ch.tag.lower().split("}")[-1]
            if t == "news":  # <news:news> contiene title y publication_date
                for sub in ch:
                    st = sub.tag.lower().split("}")[-1]
                    if st == "title": titulo = (sub.text or "").strip()
                    elif st == "publication_date": fecha = (sub.text or "").strip()
            elif t == "lastmod" and not fecha:
                fecha = (ch.text or "").strip()
        items.append({"loc": loc, "titulo": titulo, "fecha": fecha})
    return (False, items)

def texto_de(el, nombre_local):
    for ch in el:
        if ch.tag.lower().split("}")[-1] == nombre_local:
            return (ch.text or "").strip()
    return ""

def parsear_fecha(s):
    if not s: return None
    try: return parsedate_to_datetime(s)
    except Exception: pass
    s2 = s.replace("Z", "+00:00")
    for fmt in ("%Y-%m-%dT%H:%M:%S%z","%Y-%m-%dT%H:%M:%S.%f%z","%Y-%m-%dT%H:%M:%S","%Y-%m-%d"):
        try:
            dt = datetime.strptime(s2, fmt)
            return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)
        except Exception: continue
    return None

# --------------------------------------------------------------------------
# Cuerpo del artículo (Opción A) — sin dependencias pesadas
# --------------------------------------------------------------------------
def extraer_cuerpo(html):
    """Saca texto útil: og:description + primeros párrafos. Suficiente para
    clasificar y, sobre todo, encontrar la calle/colonia (suele ir al inicio)."""
    txt = ""
    m = re.search(r'<meta[^>]+property=["\']og:description["\'][^>]+content=["\']([^"\']+)', html, re.I)
    if m: txt += m.group(1) + ". "
    # Párrafos
    parrafos = re.findall(r"<p[^>]*>(.*?)</p>", html, re.S | re.I)
    for p in parrafos[:8]:
        limpio = re.sub(r"<[^>]+>", " ", p)
        limpio = re.sub(r"&[a-zA-Z#0-9]+;", " ", limpio)
        limpio = re.sub(r"\s+", " ", limpio).strip()
        if len(limpio) > 40:
            txt += limpio + " "
        if len(txt) > 1500:
            break
    return txt.strip()

# --------------------------------------------------------------------------
# Geo a CALLE vía Nominatim (anclado al municipio, validado por bbox)
# --------------------------------------------------------------------------
_ultima_nominatim = [0.0]
def geocodificar_calle(conn, texto, cfg):
    """Intenta calle: extraer_direccion (base) → Nominatim → valida bbox.
    Devuelve (lat,lng) o None (→ ingerir_mencion caerá a colonia)."""
    with conn.cursor() as cur:
        cur.execute("SELECT core.extraer_direccion(%s)", (texto,))
        calle = cur.fetchone()[0]
    if not calle or len(calle) < 5:
        return None
    consulta = f"{calle}, {cfg['nominatim_ancla']}"
    # Respetar 1 req/seg de Nominatim
    dt = time.time() - _ultima_nominatim[0]
    if dt < 1.1: time.sleep(1.1 - dt)
    _ultima_nominatim[0] = time.time()
    params = urllib.parse.urlencode({"q": consulta, "format": "json", "limit": 1})
    try:
        req = urllib.request.Request(NOMINATIM + "?" + params,
                                     headers={"User-Agent": UA})
        res = json.loads(urllib.request.urlopen(req).read().decode("utf-8", "ignore"))
    except Exception:
        return None
    if not res:
        return None
    lat, lng = float(res[0]["lat"]), float(res[0]["lon"])
    # Validar contra bbox del municipio (evita falsos positivos de calles homónimas)
    if cfg["bbox"]:
        x0, y0, x1, y1 = cfg["bbox"]
        if not (x0 <= lng <= x1 and y0 <= lat <= y1):
            return None
    return (lat, lng)

# --------------------------------------------------------------------------
# Ingesta
# --------------------------------------------------------------------------
def ingerir(conn, fuente_clave, municipio_id, titulo, texto, url, fecha, lat, lng):
    with conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor) as cur:
        cur.execute("""
            SELECT * FROM core.ingerir_mencion(
                %s,%s,%s,%s,%s,%s,%s,
                NULL,NULL,'medios',%s::jsonb,%s,%s,NULL)
        """, (municipio_id, fuente_clave, url, texto, titulo, url, fecha,
              '{}', lat, lng))
        r = cur.fetchone()
    conn.commit()
    return r

def procesar_fuente(conn, fuente, cfg, matcher, ventana_h, max_notas, dry_run):
    clave, nombre, props = fuente["clave"], fuente["nombre"], fuente["props"]
    url = props.get("sitemap_url")
    log(f"\n── {nombre}  [{clave}]")
    if not url:
        log("   ✗ sin sitemap_url"); return {}
    try:
        xml = bajar(url)
    except Exception as e:
        log(f"   ✗ no se pudo bajar el sitemap: {type(e).__name__} {getattr(e,'code','')}")
        return {}
    es_indice, contenido = parsear_sitemap(xml)
    if es_indice:
        # Toma el primer sub-sitemap (el más reciente) para no bajar todo el histórico
        if not contenido:
            log("   ✗ índice vacío"); return {}
        log(f"   índice con {len(contenido)} sub-sitemaps; uso el primero")
        try:
            xml = bajar(contenido[0])
            _, contenido = parsear_sitemap(xml)
        except Exception as e:
            log(f"   ✗ no se pudo bajar sub-sitemap: {type(e).__name__}"); return {}
    items = contenido
    log(f"   sitemap: {len(items)} notas")

    corte = datetime.now(timezone.utc) - timedelta(hours=ventana_h) if ventana_h else None
    st = {"revisados":0,"candidatos":0,"nuevo":0,"agregado":0,"duplicado":0,
          "descartado":0,"geo_calle":0,"geo_colonia":0,"error":0,"fuera_ventana":0}
    procesados = 0

    for it in items:
        st["revisados"] += 1
        if corte:
            f = parsear_fecha(it["fecha"])
            if f and f < corte:
                st["fuera_ventana"] += 1; continue
        titulo = it["titulo"] or ""
        # Pre-filtro barato por título
        if not es_del_municipio(titulo, matcher):
            continue
        st["candidatos"] += 1
        if max_notas and procesados >= max_notas:
            log(f"   (límite --max-notas={max_notas} alcanzado)"); break
        procesados += 1

        # Opción A: bajar el cuerpo de la nota
        cuerpo = ""
        try:
            html = bajar(it["loc"], binario=False)
            cuerpo = extraer_cuerpo(html)
        except Exception:
            pass
        texto_full = (titulo + ". " + cuerpo).strip()
        fecha = parsear_fecha(it["fecha"]) or datetime.now(timezone.utc)

        if dry_run:
            log(f"   [DRY] {titulo[:66]}")
            continue

        # Geo a calle (si no, ingerir_mencion cae a colonia)
        latlng = None
        try:
            latlng = geocodificar_calle(conn, texto_full, cfg)
        except Exception:
            latlng = None
        lat, lng = (latlng if latlng else (None, None))

        try:
            r = ingerir(conn, clave, cfg["municipio_id"], titulo, texto_full,
                        it["loc"], fecha, lat, lng)
        except Exception as e:
            conn.rollback(); st["error"] += 1
            log(f"   ! error: {type(e).__name__}: {str(e)[:70]}"); continue

        accion = r.get("accion"); nivel_geo = r.get("nivel_geo"); nivel = r.get("nivel_alerta")
        if nivel_geo == "calle": st["geo_calle"] += 1
        elif nivel_geo in ("colonia","colonia_texto"): st["geo_colonia"] += 1
        if accion in ("creado","nuevo"):
            st["nuevo"] += 1
            log(f"   ✓ NUEVO [{nivel}/{nivel_geo}] {titulo[:52]}")
        elif accion == "agregado":
            st["agregado"] += 1
            log(f"   + agregado [{nivel}/{nivel_geo}] {titulo[:48]}")
        elif accion == "duplicado": st["duplicado"] += 1
        elif accion == "descartado": st["descartado"] += 1

    log(f"   → revisados={st['revisados']} candidatos={st['candidatos']} "
        f"nuevo={st['nuevo']} agregado={st['agregado']} dup={st['duplicado']} "
        f"descartado={st['descartado']} | geo_calle={st['geo_calle']} "
        f"geo_colonia={st['geo_colonia']} err={st['error']}")
    return st

def main():
    ap = argparse.ArgumentParser(description="Ingesta genérica por sitemap → core.ingerir_mencion")
    ap.add_argument("--municipio", type=int, default=1, help="municipio_id (default 1 = GAM)")
    ap.add_argument("--fuentes", help="claves separadas por coma")
    ap.add_argument("--ventana", type=int, default=48, help="horas hacia atrás (0 = sin límite)")
    ap.add_argument("--max-notas", type=int, default=40, help="tope de notas a bajar por fuente")
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args()

    dsn = os.environ.get("DATABASE_URL")
    if not dsn: sys.exit("Define DATABASE_URL.")
    conn = psycopg2.connect(dsn)

    cfg = cargar_config_municipio(conn, args.municipio)
    matcher = construir_matcher(conn, args.municipio)
    log(f"Municipio: {cfg['nombre']} (#{cfg['municipio_id']})  |  anclas={cfg['anclas']}  "
        f"colonias={matcher['n_colonias']}  patrones={len(matcher['patrones'])}  bbox={'sí' if cfg['bbox'] else 'no'}")
    log(f"Ancla Nominatim: {cfg['nominatim_ancla']}")

    filtro = set(args.fuentes.split(",")) if args.fuentes else None
    fuentes = fuentes_sitemap(conn, filtro)
    if not fuentes:
        log("No hay fuentes de sitemap activas."); return
    log(f"Fuentes sitemap activas: {len(fuentes)}  |  ventana={args.ventana}h  "
        f"max_notas={args.max_notas}  dry_run={args.dry_run}")

    tot = {"nuevo":0,"agregado":0,"duplicado":0,"descartado":0,"geo_calle":0,"geo_colonia":0}
    for f in fuentes:
        s = procesar_fuente(conn, f, cfg, matcher, args.ventana, args.max_notas, args.dry_run)
        for k in tot: tot[k] += s.get(k, 0)

    log("\n" + "═"*66)
    log(f" TOTAL: nuevos={tot['nuevo']} agregados={tot['agregado']} "
        f"duplicados={tot['duplicado']} descartados={tot['descartado']}")
    log(f" GEO:   a calle={tot['geo_calle']}  a colonia={tot['geo_colonia']}")
    log("═"*66)
    conn.close()

if __name__ == "__main__":
    main()
