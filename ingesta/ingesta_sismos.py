#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
ingesta_sismos.py — Motor de ingesta de sismos (USGS) para GAM Centro de Inteligencia.

Filosofía (idéntica al resto del sistema): toda la inteligencia vive en la base.
Este adaptador solo baja el feed GeoJSON del USGS, normaliza cada sismo y lo entrega
a core.ingerir_sismo(), que hace el UPSERT y deja el hecho geográfico crudo. El sismo
NO se ata a un municipio: la distancia a cada municipio se calcula al LEER (en
core.proteccion_civil_config), lo que lo hace multi-tenant y escalable.

Fuente: USGS Earthquake Hazards Program — FDSN Event Service (GeoJSON, sin API key).
    https://earthquake.usgs.gov/fdsnws/event/1/query

El bounding box (región a monitorear) se puede pasar por CLI o dejar el default
(México central, que cubre CDMX/GAM y el Cinturón Volcánico). Escalable: para otro
municipio, se ajusta el box o se usa --pais MX para todo México.

Uso:
    export DATABASE_URL="postgresql://postgres.<proj>:<pass>@aws-1-...pooler.supabase.com:5432/postgres"
    python3 ingesta_sismos.py                      # última 24 h, México central
    python3 ingesta_sismos.py --dry-run            # no escribe; muestra qué haría
    python3 ingesta_sismos.py --ventana 168        # última semana
    python3 ingesta_sismos.py --min-mag 2.5        # solo M>=2.5
    python3 ingesta_sismos.py --pais MX            # todo México (box amplio)

Requisitos: psycopg2-binary  (pip install psycopg2-binary)
Solo librería estándar para bajar/parsear (urllib + json).
"""
import os, sys, json, argparse, urllib.request, urllib.parse, socket
from datetime import datetime, timezone, timedelta

try:
    import psycopg2
    import psycopg2.extras
except ImportError:
    sys.exit("Falta psycopg2. Instala:  pip install psycopg2-binary")

socket.setdefaulttimeout(30)
UA = "Mozilla/5.0 (GAM-Inteligencia/1.0; +https://gob.mx) Sismo-monitor"

USGS_URL = "https://earthquake.usgs.gov/fdsnws/event/1/query"

# Bounding boxes predefinidos (minlat, maxlat, minlng, maxlng)
BOXES = {
    # Zona sísmica que afecta al Valle de México: incluye CDMX/GAM Y la costa
    # del Pacífico sur (Guerrero, Oaxaca, Michoacán), de donde vienen los sismos
    # que se sienten en la capital. Por eso baja hasta 15°N.
    "central": (15.0, 21.0, -102.5, -95.0),
    # Todo México (aprox)
    "MX": (14.0, 33.0, -118.5, -86.0),
}
BOX_DEFAULT = "central"

# ---------------------------------------------------------------------------

def log(msg): print(msg, flush=True)

def conectar():
    dsn = os.environ.get("DATABASE_URL")
    if not dsn:
        sys.exit("Define DATABASE_URL (cadena del pooler de Supabase).")
    return psycopg2.connect(dsn)

def construir_url(box, desde, min_mag):
    """Arma la URL del FDSN Event Service con los parámetros de consulta."""
    minlat, maxlat, minlng, maxlng = box
    params = {
        "format": "geojson",
        "starttime": desde.strftime("%Y-%m-%dT%H:%M:%S"),
        "minlatitude": minlat, "maxlatitude": maxlat,
        "minlongitude": minlng, "maxlongitude": maxlng,
        "orderby": "time",
    }
    if min_mag is not None:
        params["minmagnitude"] = min_mag
    return USGS_URL + "?" + urllib.parse.urlencode(params)

def bajar_feed(url):
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req) as resp:
        return json.loads(resp.read())

def normalizar(feature):
    """Convierte un Feature GeoJSON del USGS al contrato de core.ingerir_sismo()."""
    props = feature.get("properties", {}) or {}
    geom = feature.get("geometry", {}) or {}
    coords = geom.get("coordinates") or [None, None, None]
    lng, lat, prof = (coords + [None, None, None])[:3]
    t = props.get("time")  # epoch ms
    fecha = datetime.fromtimestamp(t / 1000, tz=timezone.utc) if t else datetime.now(timezone.utc)
    return {
        "evento_externo_id": feature.get("id"),
        "magnitud": props.get("mag"),
        "mag_tipo": props.get("magType"),
        "lugar": props.get("place"),
        "profundidad_km": prof,
        "lat": lat, "lng": lng,
        "fecha_sismo": fecha,
        "alerta": props.get("alert"),          # green/yellow/orange/red (PAGER) o None
        "tsunami": bool(props.get("tsunami")),
        "significancia": props.get("sig"),
        "url": props.get("url"),
    }

def ingerir(conn, s, dry_run):
    if dry_run:
        return ("DRY", None)
    with conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor) as cur:
        cur.execute("""
            SELECT * FROM core.ingerir_sismo(
                %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s::jsonb
            )
        """, (
            s["evento_externo_id"], s["magnitud"], s["mag_tipo"], s["lugar"],
            s["profundidad_km"], s["lat"], s["lng"], s["fecha_sismo"],
            s["alerta"], s["tsunami"], s["significancia"], "USGS",
            json.dumps({"url": s.get("url")}),
        ))
        r = cur.fetchone()
    conn.commit()
    return (r.get("accion"), r.get("sismo_id"))

def main():
    ap = argparse.ArgumentParser(description="Ingesta de sismos USGS → core.ingerir_sismo")
    ap.add_argument("--dry-run", action="store_true", help="no escribe; muestra qué haría")
    ap.add_argument("--ventana", type=int, default=24, help="horas hacia atrás (default 24)")
    ap.add_argument("--min-mag", type=float, default=None, help="magnitud mínima (default: todas)")
    ap.add_argument("--pais", choices=["central", "MX"], default=BOX_DEFAULT,
                    help="región a monitorear (default: central = México central)")
    args = ap.parse_args()

    box = BOXES[args.pais]
    desde = datetime.now(timezone.utc) - timedelta(hours=args.ventana)
    url = construir_url(box, desde, args.min_mag)

    log(f"USGS · región={args.pais} {box}  ventana={args.ventana}h  min_mag={args.min_mag}")
    log(f"dry_run={args.dry_run}")

    try:
        data = bajar_feed(url)
    except Exception as e:
        sys.exit(f"✗ no se pudo bajar el feed USGS: {type(e).__name__} {getattr(e,'code','')}")

    features = data.get("features", [])
    log(f"feed: {len(features)} sismos en la región/ventana")

    conn = None if args.dry_run else conectar()
    stats = {"creado": 0, "actualizado": 0, "error": 0, "sin_id": 0}

    for feat in features:
        s = normalizar(feat)
        if not s["evento_externo_id"]:
            stats["sin_id"] += 1
            continue
        try:
            accion, sid = ingerir(conn, s, args.dry_run)
        except Exception as e:
            conn.rollback()
            stats["error"] += 1
            log(f"   ! error: {type(e).__name__}: {str(e)[:80]}")
            continue
        if args.dry_run:
            mag = s["magnitud"]
            log(f"   [DRY] M{mag} · {s['lugar']}")
            continue
        if accion in ("creado", "actualizado"):
            stats[accion] += 1
            if accion == "creado":
                log(f"   ✓ NUEVO M{s['magnitud']} · {s['lugar']}")

    log("\n" + "═" * 60)
    log(f" TOTAL: creados={stats['creado']} actualizados={stats['actualizado']} "
        f"errores={stats['error']} sin_id={stats['sin_id']}")
    log("═" * 60)
    if conn:
        conn.close()

if __name__ == "__main__":
    main()
