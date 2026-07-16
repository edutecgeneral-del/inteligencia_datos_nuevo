#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
ingesta_clima.py — Motor de ingesta de clima (Open-Meteo) para GAM Centro de Inteligencia.

Filosofía (idéntica al resto del sistema): toda la inteligencia vive en la base.
Este adaptador obtiene el centroide de cada municipio desde la base
(core.municipio_centroide), consulta Open-Meteo para esa ubicación, normaliza y
entrega la lectura a core.ingerir_clima(), que la guarda y deriva el nivel de alerta
cromático. MULTI-TENANT: no hay coordenadas hardcodeadas; cada municipio con colonias
georreferenciadas se consulta automáticamente.

Fuente: Open-Meteo Forecast API (JSON, sin API key, uso no comercial CC BY 4.0).
    https://api.open-meteo.com/v1/forecast

Cada corrida inserta UNA lectura por municipio (serie temporal). Correr cada ~15 min
por cron acumula el histórico; el panel lee la más reciente.

Uso:
    export DATABASE_URL="postgresql://postgres.<proj>:<pass>@aws-1-...pooler.supabase.com:5432/postgres"
    python3 ingesta_clima.py                 # todos los municipios con centroide
    python3 ingesta_clima.py --dry-run       # no escribe; muestra qué haría
    python3 ingesta_clima.py --municipio 1   # solo GAM

Requisitos: psycopg2-binary  (pip install psycopg2-binary)
Solo librería estándar para bajar/parsear (urllib + json).
"""
import os, sys, json, argparse, urllib.request, urllib.parse, socket
from datetime import datetime, timezone

try:
    import psycopg2
    import psycopg2.extras
except ImportError:
    sys.exit("Falta psycopg2. Instala:  pip install psycopg2-binary")

socket.setdefaulttimeout(30)
UA = "Mozilla/5.0 (GAM-Inteligencia/1.0; +https://gob.mx) Clima-monitor"

OPENMETEO_URL = "https://api.open-meteo.com/v1/forecast"

# Mapeo de weather_code WMO → (estado, etiqueta legible)
# https://open-meteo.com/en/docs (WMO Weather interpretation codes)
WMO = {
    0:  ("despejado", "Despejado"),
    1:  ("mayormente_despejado", "Mayormente despejado"),
    2:  ("parcialmente_nublado", "Parcialmente nublado"),
    3:  ("nublado", "Nublado"),
    45: ("niebla", "Niebla"),
    48: ("niebla", "Niebla con escarcha"),
    51: ("llovizna", "Llovizna ligera"),
    53: ("llovizna", "Llovizna moderada"),
    55: ("llovizna", "Llovizna intensa"),
    61: ("lluvia_ligera", "Lluvia ligera"),
    63: ("lluvia_moderada", "Lluvia moderada"),
    65: ("lluvia_fuerte", "Lluvia fuerte"),
    66: ("lluvia_helada", "Lluvia helada ligera"),
    67: ("lluvia_helada", "Lluvia helada fuerte"),
    71: ("nieve", "Nieve ligera"),
    73: ("nieve", "Nieve moderada"),
    75: ("nieve", "Nieve intensa"),
    80: ("chubascos", "Chubascos ligeros"),
    81: ("chubascos", "Chubascos moderados"),
    82: ("chubascos", "Chubascos violentos"),
    95: ("tormenta", "Tormenta eléctrica"),
    96: ("tormenta_granizo", "Tormenta con granizo ligero"),
    99: ("tormenta_granizo", "Tormenta con granizo fuerte"),
}

# ---------------------------------------------------------------------------

def log(msg): print(msg, flush=True)

def conectar():
    dsn = os.environ.get("DATABASE_URL")
    if not dsn:
        sys.exit("Define DATABASE_URL (cadena del pooler de Supabase).")
    return psycopg2.connect(dsn)

def municipios_con_centroide(conn, filtro_id=None):
    """Devuelve [(municipio_id, nombre, lat, lng)] para municipios con centroide."""
    q = """
        SELECT m.id, m.nombre, c.lat, c.lng
        FROM core.municipios m
        CROSS JOIN LATERAL core.municipio_centroide(m.id) c
        WHERE c.lat IS NOT NULL AND c.lng IS NOT NULL
    """
    with conn.cursor() as cur:
        cur.execute(q)
        filas = cur.fetchall()
    if filtro_id:
        filas = [f for f in filas if f[0] == filtro_id]
    return filas

def consultar_clima(lat, lng):
    """Consulta Open-Meteo para una ubicación. Devuelve el bloque 'current'."""
    params = {
        "latitude": lat, "longitude": lng,
        "current": "temperature_2m,relative_humidity_2m,precipitation,rain,"
                   "weather_code,wind_speed_10m",
        "timezone": "America/Mexico_City",
    }
    url = OPENMETEO_URL + "?" + urllib.parse.urlencode(params)
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req) as resp:
        data = json.loads(resp.read())
    return data.get("current", {})

def normalizar(cur):
    """Convierte el bloque 'current' de Open-Meteo al contrato de core.ingerir_clima()."""
    code = cur.get("weather_code")
    estado, label = WMO.get(code, ("desconocido", "Desconocido"))
    t = cur.get("time")
    try:
        # Open-Meteo devuelve hora local sin tz (por timezone param). La marcamos MX.
        fecha = datetime.fromisoformat(t) if t else datetime.now(timezone.utc)
    except Exception:
        fecha = datetime.now(timezone.utc)
    return {
        "temp_c": cur.get("temperature_2m"),
        "precipitacion_mm": cur.get("precipitation"),
        "viento_kmh": cur.get("wind_speed_10m"),
        "humedad_pct": cur.get("relative_humidity_2m"),
        "estado": estado,
        "estado_label": label,
        "fecha_lectura": fecha,
        "weather_code": code,
    }

def ingerir(conn, municipio_id, c, dry_run):
    if dry_run:
        return (None, None)
    with conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor) as cur:
        cur.execute("""
            SELECT * FROM core.ingerir_clima(
                %s, %s, %s, %s, %s, %s, %s, %s,
                NULL,           -- p_nivel_alerta (la base lo deriva por umbral)
                NULL,           -- p_granizo_mm
                'open-meteo',
                %s::jsonb
            )
        """, (
            municipio_id, c["temp_c"], c["precipitacion_mm"], c["viento_kmh"],
            c["humedad_pct"], c["estado"], c["estado_label"], c["fecha_lectura"],
            json.dumps({"weather_code": c["weather_code"]}),
        ))
        r = cur.fetchone()
    conn.commit()
    return (r.get("clima_id"), r.get("nivel_alerta_calc"))

def main():
    ap = argparse.ArgumentParser(description="Ingesta de clima Open-Meteo → core.ingerir_clima")
    ap.add_argument("--dry-run", action="store_true", help="no escribe; muestra qué haría")
    ap.add_argument("--municipio", type=int, default=None, help="solo un municipio_id")
    args = ap.parse_args()

    conn = conectar()
    munis = municipios_con_centroide(conn, args.municipio)
    if not munis:
        log("No hay municipios con centroide (colonias georreferenciadas)."); conn.close(); return

    log(f"Municipios a consultar: {len(munis)}  |  dry_run={args.dry_run}")
    stats = {"ok": 0, "error": 0}

    for mid, nombre, lat, lng in munis:
        try:
            current = consultar_clima(float(lat), float(lng))
            if not current:
                log(f"   ✗ {nombre}: respuesta sin 'current'"); stats["error"] += 1; continue
            c = normalizar(current)
        except Exception as e:
            log(f"   ✗ {nombre}: {type(e).__name__} {str(e)[:70]}"); stats["error"] += 1; continue

        if args.dry_run:
            log(f"   [DRY] {nombre}: {c['temp_c']}°C, {c['estado_label']}, "
                f"lluvia {c['precipitacion_mm']}mm, viento {c['viento_kmh']}km/h")
            continue

        try:
            cid, nivel = ingerir(conn, mid, c, args.dry_run)
            log(f"   ✓ {nombre}: {c['temp_c']}°C {c['estado_label']} · alerta={nivel}")
            stats["ok"] += 1
        except Exception as e:
            conn.rollback()
            log(f"   ! error ingiriendo {nombre}: {type(e).__name__}: {str(e)[:70]}")
            stats["error"] += 1

    log("\n" + "═" * 60)
    log(f" TOTAL: lecturas={stats['ok']}  errores={stats['error']}")
    log("═" * 60)
    conn.close()

if __name__ == "__main__":
    main()
