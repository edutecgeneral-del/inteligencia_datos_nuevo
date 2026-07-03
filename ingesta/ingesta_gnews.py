#!/usr/bin/env python3
# =====================================================================
# ingesta_gnews.py — GAM Centro de Inteligencia (motor genérico multi-pilar)
# =====================================================================
# Adaptador GENÉRICO: no sabe de pilares ni de delitos. Lee la config de
# búsqueda de la base (anclas del municipio + términos dirigidos por pilar),
# hace fetch de Google News, y manda cada nota a core.ingerir_mencion, que
# clasifica (pilar/subcategoría), filtra pertenencia y escribe/descarta.
#
# Agregar un pilar nuevo NO requiere tocar este archivo: se configura en la
# base (pilares + subcategorias.patron + pilar_monitoreo). Cero código.
#
# ESCALABLE: --municipio N. Todo (anclas, config de búsqueda, geo a calle) se
# lee de la base por municipio_id. Geo a calle vía el módulo compartido
# geo_calle.py (mismo que rss/sitemap): calle → si no, la base cae a colonia.
#
# Uso:
#   export DATABASE_URL="postgresql://postgres.<ref>:<pass>@aws-1-us-west-2.pooler.supabase.com:5432/postgres"
#   python3 ingesta_gnews.py --dry-run          # no escribe
#   python3 ingesta_gnews.py                     # escribe (municipio 1 = GAM)
#   python3 ingesta_gnews.py --ventana 168       # ventana 7 días
#   python3 ingesta_gnews.py --municipio 2       # otro municipio
# =====================================================================

import os, sys, re, json, time, argparse, urllib.request, urllib.parse
from datetime import datetime, timezone, timedelta
from email.utils import parsedate_to_datetime
from xml.etree import ElementTree as ET
import psycopg2, psycopg2.extras
from texto_util import limpiar_cdata
from geo_calle import cargar_config_municipio, geocodificar_calle

MUNICIPIO_DEFAULT = 1
FUENTE_CLAVE = "google_news"
VENTANA_HORAS = 24

NEG = re.compile(r"asalt|robo|balacera|disparo|muert|asesin|viol|secuestr|extorsi|incend|inundaci|derrumb|explos|fuga|herido|baleado|lesion|cadaver|sin agua|bache", re.IGNORECASE)
def sentimiento(texto):
    return (-0.4, "negativo") if NEG.search(texto) else (0.0, "neutro")

# ---------- Config de búsqueda leída de la BASE ----------
def cargar_config_busqueda(cur, municipio_id):
    """Lee anclas del municipio + grupos/términos dirigidos por pilar activo.

    Devuelve (anclas, grupos_dirigidos) donde grupos_dirigidos es una lista de
    listas de términos: cada sublista arma UNA búsqueda. Si un pilar define
    props.grupos, se usan esos grupos; si no, su terminos_dirigidos plano
    forma un solo grupo.
    """
    cur.execute("SELECT anclas_busqueda FROM core.municipio_monitoreo WHERE municipio_id=%s", (municipio_id,))
    row = cur.fetchone()
    anclas = (row["anclas_busqueda"] if row else None) or ["Gustavo A. Madero"]

    cur.execute("""SELECT pm.terminos_dirigidos, pm.props
                   FROM core.pilar_monitoreo pm JOIN core.pilares p ON p.id=pm.pilar_id
                   WHERE pm.activo = true AND COALESCE(p.estado,'') <> 'inactivo'
                   ORDER BY p.orden""")
    grupos_dirigidos = []
    for r in cur.fetchall():
        props = r["props"] or {}
        grupos = props.get("grupos") if isinstance(props, dict) else None
        if grupos:
            for g in grupos:
                terms = g.get("terminos") if isinstance(g, dict) else None
                if terms:
                    grupos_dirigidos.append(terms)
        elif r["terminos_dirigidos"]:
            grupos_dirigidos.append(r["terminos_dirigidos"])
    return anclas, grupos_dirigidos

def construir_queries(anclas, grupos_dirigidos, dias_when):
    """Capa amplia (anclas) + capa dirigida (ancla principal + cada grupo temático)."""
    queries = []
    # AMPLIA: una por ancla → cobertura de TODOS los pilares
    for a in anclas:
        queries.append(f'"{a}" when:{dias_when}d')
    # DIRIGIDA: ancla principal + cada grupo de términos (una búsqueda por grupo)
    principal = anclas[0]
    for terminos in grupos_dirigidos:
        grupo = " OR ".join(terminos)
        queries.append(f'"{principal}" {grupo} when:{dias_when}d')
    return queries

# ---------- Fetch Google News ----------
def buscar_gnews(q):
    params = {"q": q, "hl": "es-419", "gl": "MX", "ceid": "MX:es-419"}
    url = "https://news.google.com/rss/search?" + urllib.parse.urlencode(params)
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (GAM-Inteligencia/1.0)"})
    try:
        with urllib.request.urlopen(req, timeout=25) as r:
            return r.read().decode()
    except Exception as e:
        print(f"   ! error '{q[:45]}...': {e}", file=sys.stderr)
        return None

def limpiar_titulo(t):
    t = limpiar_cdata(t)
    return re.sub(r'\s+-\s+[^-]+$', '', t).strip()

def parse_fecha(s):
    try: return parsedate_to_datetime(s)
    except Exception: return None

def reciente(dt, horas):
    if dt is None: return False
    if dt.tzinfo is None: dt = dt.replace(tzinfo=timezone.utc)
    return (datetime.now(timezone.utc) - dt) <= timedelta(hours=horas)

def id_externo(link, titulo):
    m = re.search(r'/articles/([^?]+)', link or '')
    return m.group(1)[:80] if m else titulo[:80]

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--municipio", type=int, default=MUNICIPIO_DEFAULT, help="municipio_id (default 1 = GAM)")
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--ventana", type=int, default=VENTANA_HORAS)
    args = ap.parse_args()

    dburl = os.environ.get("DATABASE_URL")
    if not dburl:
        print("ERROR: define DATABASE_URL (Session pooler de Supabase).", file=sys.stderr); sys.exit(1)

    conn = psycopg2.connect(dburl); conn.autocommit = False
    cur = conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor)

    # Config de geo por municipio (anclas, colonias, bbox, ancla Nominatim) — escalable
    cfg = cargar_config_municipio(conn, args.municipio)

    print("=" * 68)
    print(f"INGESTA GOOGLE NEWS (genérico multi-pilar) — {args.ventana}h — {'DRY-RUN' if args.dry_run else 'ESCRITURA'}")
    print(f"Municipio: {cfg['nombre']} (#{cfg['municipio_id']})  |  ancla Nominatim: {cfg['nominatim_ancla']}")
    print("=" * 68)

    dias_when = max(1, (args.ventana // 24) + 1)
    anclas, grupos_dirigidos = cargar_config_busqueda(cur, args.municipio)
    queries = construir_queries(anclas, grupos_dirigidos, dias_when)
    print(f"Config: {len(anclas)} anclas + {len(grupos_dirigidos)} grupos dirigidos = {len(queries)} búsquedas\n")

    # FETCH + dedup en memoria (por id de artículo)
    vistos, candidatos = set(), []
    for q in queries:
        xml = buscar_gnews(q)
        if not xml: continue
        try:
            root = ET.fromstring(xml)
        except Exception: continue
        for it in root.findall(".//item"):
            link = it.findtext("link", "")
            idext = id_externo(link, it.findtext("title",""))
            if idext in vistos: continue
            vistos.add(idext)
            titulo = limpiar_titulo(it.findtext("title",""))
            fdt = parse_fecha(it.findtext("pubDate",""))
            if not titulo or not reciente(fdt, args.ventana): continue
            fuente_el = it.find("{*}source")
            candidatos.append({
                "id_externo": idext, "texto": titulo, "fecha": fdt.isoformat(),
                "url": link, "props": {"medio": fuente_el.text if fuente_el is not None else ""},
            })
        time.sleep(0.4)

    print(f"Notas recientes únicas recolectadas: {len(candidatos)}")
    if not candidatos:
        print("Nada en esta ventana."); cur.close(); conn.close(); return

    if args.dry_run:
        # En dry-run, clasificamos vía la base para mostrar a qué pilar irían (sin escribir)
        print("\n(DRY-RUN) clasificando contra la base para previsualizar...\n")
        prev = {"seguridad":0,"proteccion_civil":0,"servicios_urbanos":0,"descartado":0}
        for c in candidatos:
            cur.execute("SELECT pilar_clave FROM core.clasificar_subcategoria(%s)", (c["texto"],))
            r = cur.fetchone()
            k = r["pilar_clave"] if r else "descartado"
            prev[k] = prev.get(k,0)+1
        for k,v in prev.items():
            print(f"  {k:18s}: {v}")
        print(f"\nTotal: {len(candidatos)} notas. (No se escribió nada, no se geocodificó.)")
        conn.rollback(); cur.close(); conn.close(); return

    # ESCRITURA: geo a calle (si la hay) + la base clasifica y decide todo
    stats = {"insertado":0,"duplicado":0,"descartado":0,"error":0}
    por_pilar = {}
    geo_calle_n = 0
    for c in candidatos:
        senti, slabel = sentimiento(c["texto"])
        # Geo a calle (Google News solo trae título → rara vez habrá calle; si no, cae a colonia)
        lat = lng = None
        try:
            latlng = geocodificar_calle(conn, c["texto"], cfg)
            if latlng:
                lat, lng = latlng
        except Exception:
            lat = lng = None
        try:
            cur.execute(
                """SELECT accion, veredicto, pilar, subcategoria, nivel_geo
                   FROM core.ingerir_mencion(%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)""",
                (args.municipio, FUENTE_CLAVE, c["id_externo"], c["texto"],
                 c["texto"][:120], c["url"], c["fecha"], senti, slabel, "medios",
                 json.dumps(c["props"]), lat, lng, None),
            )
            r = cur.fetchone()
            stats[r["accion"]] = stats.get(r["accion"],0)+1
            if r["accion"] == "insertado" and r["pilar"]:
                por_pilar[r["pilar"]] = por_pilar.get(r["pilar"],0)+1
            if r.get("nivel_geo") == "calle":
                geo_calle_n += 1
        except Exception as e:
            print(f"   ! error: {e}", file=sys.stderr); conn.rollback(); stats["error"]+=1; continue
    conn.commit()

    print("\n" + "-"*68)
    print(f"Insertados: {stats['insertado']}   Duplicados: {stats['duplicado']}   "
          f"Descartados: {stats['descartado']}   Errores: {stats['error']}")
    if por_pilar:
        print("Por pilar:", "  ".join(f"{k}={v}" for k,v in sorted(por_pilar.items())))
    print(f"Geo a calle: {geo_calle_n}  (el resto cae a colonia/municipio)")
    print("=" * 68)
    cur.close(); conn.close()

if __name__ == "__main__":
    main()
