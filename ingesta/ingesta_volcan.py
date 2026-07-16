#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
ingesta_volcan.py — Estado de los volcanes activos de Mexico para GAM Centro de Inteligencia.

Filosofia (identica al resto del sistema): toda la inteligencia vive en la base.
MULTI-VOLCAN: lee el catalogo core.volcanes (los que tienen vnum_smithsonian) y para
cada uno baja su reporte del Smithsonian Global Volcanism Program (GVP), que REPUBLICA
el semaforo oficial del observatorio correspondiente. Extrae el nivel por regex y lo
entrega a core.ingerir_volcan(), que resuelve el volcan del catalogo y hace UPSERT.

Igual que el ETL de clima recorre municipios, este recorre volcanes: agregar un volcan
= una fila en core.volcanes con su vnum, NO codigo.

Por que Smithsonian y no las fuentes nacionales directas? CENAPRED (y varios observatorios)
protegen sus dominios con escudos anti-bot que requieren JavaScript. El GVP del Smithsonian
cita textualmente el semaforo oficial y su pagina SI es accesible. Se actualiza a
diario/semanal, mas que suficiente para un semaforo que cambia lento.

Degradacion elegante: si un volcan falla (no baja o no parsea), se salta ese y sigue con
los demas; NO rompe ni borra. Sale con codigo 0 (no alarma al cron).

Fuente: Smithsonian GVP — perfil por volcan (vnum del catalogo).
    https://volcano.si.edu/volcano.cfm?vn=<vnum>

Uso:
    export DATABASE_URL="postgresql://postgres.<proj>:<pass>@aws-1-...pooler.supabase.com:5432/postgres"
    python3 ingesta_volcan.py                 # todos los volcanes con vnum
    python3 ingesta_volcan.py --dry-run       # no escribe; muestra que extrajo
    python3 ingesta_volcan.py --volcan popocatepetl   # solo uno (por clave)

Requisitos: psycopg2-binary  (pip install psycopg2-binary)
Solo libreria estandar para bajar/parsear (urllib + re).
"""
import os, sys, re, json, argparse, urllib.request, socket, time
from datetime import datetime, timezone

try:
    import psycopg2
    import psycopg2.extras
except ImportError:
    sys.exit("Falta psycopg2. Instala:  pip install psycopg2-binary")

socket.setdefaulttimeout(45)   # las paginas del GVP son grandes (~1.6 MB)
UA = "Mozilla/5.0 (GAM-Inteligencia/1.0; +https://gob.mx) Volcan-monitor"

GVP_URL = "https://volcano.si.edu/volcano.cfm?vn={vnum}"

FASE_NUM = {"one": "1", "two": "2", "three": "3", "i": "1", "ii": "2", "iii": "3"}

def mapear_semaforo(color_txt, fase_txt):
    color_map = {"green": ("verde", "Verde"), "yellow": ("amarillo", "Amarillo"),
                 "red": ("rojo", "Rojo")}
    ckey, clabel = color_map.get(color_txt.lower(), ("desconocido", color_txt.title()))
    fase = FASE_NUM.get(fase_txt.lower().strip(), fase_txt.strip())
    return f"{ckey}_f{fase}", f"{clabel} Fase {fase}"

# ---------------------------------------------------------------------------

def log(msg): print(msg, flush=True)

def conectar():
    dsn = os.environ.get("DATABASE_URL")
    if not dsn:
        sys.exit("Define DATABASE_URL (cadena del pooler de Supabase).")
    return psycopg2.connect(dsn)

def volcanes_a_consultar(conn, filtro_clave=None):
    """Lee del catalogo los volcanes activos que tienen vnum_smithsonian."""
    q = """
        SELECT clave, nombre, vnum_smithsonian
        FROM core.volcanes
        WHERE activo AND vnum_smithsonian IS NOT NULL
        ORDER BY CASE monitoreo WHEN 'confiable' THEN 1 WHEN 'incompleto' THEN 2 ELSE 3 END
    """
    with conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor) as cur:
        cur.execute(q)
        filas = cur.fetchall()
    if filtro_clave:
        filas = [f for f in filas if f["clave"] == filtro_clave]
    return filas

def bajar(vnum):
    url = GVP_URL.format(vnum=vnum)
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req) as resp:
        return resp.read().decode("utf-8", errors="replace")

def parsear(html):
    """Extrae el semaforo del reporte del GVP. Devuelve dict o None si no lo encuentra."""
    texto = re.sub(r"<[^>]+>", " ", html)
    texto = re.sub(r"&[a-zA-Z#0-9]+;", " ", texto)
    texto = re.sub(r"\s+", " ", texto)

    d = {"semaforo": None, "semaforo_label": None, "exhalaciones_24h": None,
         "ceniza_direccion": None, "sismos_vt_24h": None, "fecha_reporte": None}

    m = re.search(r"Alert Level\s+(?:remained at|was raised to|was lowered to|is|at)\s+"
                  r"(Green|Yellow|Red)[,\s]+Phase\s+(One|Two|Three|I|II|III)", texto, re.I)
    if not m:
        m = re.search(r"(Green|Yellow|Red)[,\s]+Phase\s+(One|Two|Three|I|II|III)", texto, re.I)
    if m:
        d["semaforo"], d["semaforo_label"] = mapear_semaforo(m.group(1), m.group(2))

    m = re.search(r"drift(?:ed|ing)?\s+((?:[NSEW]{1,3}[,\s]*(?:and\s+)?){1,4})", texto)
    if m:
        d["ceniza_direccion"] = m.group(1).strip().rstrip(",").upper()[:40]

    m = re.search(r"(\d+)-(\d+)\s+long-period events per day", texto, re.I)
    if m:
        d["exhalaciones_24h"] = int(m.group(2))

    vts = re.findall(r"volcano-tectonic\s+earthquake", texto, re.I)
    if vts:
        d["sismos_vt_24h"] = len(vts)

    d["fecha_reporte"] = datetime.now(timezone.utc).replace(minute=0, second=0, microsecond=0)
    return d if d["semaforo"] else None

def procesar(conn, volcan, dry_run):
    clave, nombre, vnum = volcan["clave"], volcan["nombre"], volcan["vnum_smithsonian"]
    log(f"\n-- {nombre} [{clave}] vnum={vnum}")
    try:
        html = bajar(vnum)
    except Exception as e:
        log(f"   x no se pudo bajar: {type(e).__name__} {getattr(e,'code','')} -> se salta")
        return "error_bajar"

    d = parsear(html)
    if not d:
        log(f"   x sin semaforo en el reporte (cambio de formato?) -> se salta")
        return "error_parsear"

    log(f"   semaforo={d['semaforo_label']} ({d['semaforo']})  "
        f"ceniza->{d['ceniza_direccion']}  actividad={d['exhalaciones_24h']}  "
        f"sismos_vt={d['sismos_vt_24h']}")

    if dry_run:
        log("   [DRY] no se escribe.")
        return "dry"

    try:
        with conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor) as cur:
            cur.execute("""
                SELECT * FROM core.ingerir_volcan(
                    %s, %s, %s, %s, %s, %s, %s, 'Smithsonian GVP', %s::jsonb
                )
            """, (
                d["semaforo"], d["semaforo_label"], d["exhalaciones_24h"],
                d["fecha_reporte"], d["ceniza_direccion"], d["sismos_vt_24h"],
                clave,  # se pasa la clave; la funcion resuelve el volcan_id
                json.dumps({"fuente_original": "observatorio oficial", "via": "Smithsonian GVP"}),
            ))
            r = cur.fetchone()
        conn.commit()
        log(f"   OK {r['accion']} (estado_id={r['volcan_estado_id']}, volcan_id={r['volcan_id']})")
        return "ok"
    except Exception as e:
        conn.rollback()
        log(f"   ! error ingiriendo: {type(e).__name__}: {str(e)[:80]}")
        return "error_ingerir"

def main():
    ap = argparse.ArgumentParser(description="Estado multi-volcan (Smithsonian GVP) -> core.ingerir_volcan")
    ap.add_argument("--dry-run", action="store_true", help="no escribe; muestra que extrajo")
    ap.add_argument("--volcan", help="solo un volcan por su clave (ej. popocatepetl)")
    args = ap.parse_args()

    conn = conectar()
    volcanes = volcanes_a_consultar(conn, args.volcan)
    if not volcanes:
        log("No hay volcanes con vnum en core.volcanes."); conn.close(); return

    log(f"Volcanes a consultar: {len(volcanes)}  |  dry_run={args.dry_run}")
    stats = {}
    for i, v in enumerate(volcanes):
        r = procesar(conn, v, args.dry_run)
        stats[r] = stats.get(r, 0) + 1
        if i < len(volcanes) - 1:
            time.sleep(2)  # cortesia con el servidor del Smithsonian

    log("\n" + "=" * 60)
    log(f" TOTAL: " + "  ".join(f"{k}={v}" for k, v in stats.items()))
    log("=" * 60)
    conn.close()

if __name__ == "__main__":
    main()
