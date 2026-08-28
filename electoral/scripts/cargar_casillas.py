#!/usr/bin/env python3
"""
cargar_casillas.py — Carga el CSV nacional de casillas (INE enriquecido con coordenadas)
a geo.casilla_ubicacion en Supabase.

La geometría (geom) se construye sola por trigger desde longitud/latitud.
Para las casillas sin cruce geográfico (SIN_GEOJSON), las columnas GEO_* vienen vacías;
en ese caso se usan como respaldo las claves originales del INE.

Uso:
    export $(grep -v '^#' .env | xargs)
    python3 cargar_casillas.py --csv casillas_ine_enriquecidas.csv --dsn "$DATABASE_URL" --truncar
"""
import argparse, csv
import psycopg2
from psycopg2.extras import execute_values

# columna_tabla -> columnas del CSV en orden de preferencia (la primera no vacía gana)
COLS = [
    ("proceso",           ["META_PROCESO_ELECTORAL"]),
    ("casilla_uid",       ["CASILLA_UID"]),
    ("casilla_clave",     ["LLAVE_CASILLA"]),
    ("entidad",           ["GEO_ENTIDAD_ID", "CLAVE_ENTIDAD", "ID_ESTADO"]),
    ("seccion",           ["GEO_SECCION_ID", "CLAVE_SECCION", "Sección"]),
    ("distrito_federal",  ["GEO_DISTRITO_FEDERAL_ID", "INE_DISTRITO_FEDERAL_ID"]),
    ("distrito_local",    ["GEO_DISTRITO_LOCAL_ID"]),
    ("municipio",         ["GEO_MUNICIPIO_ID"]),
    ("municipio_nombre",  ["GEO_MUNICIPIO_NOMBRE"]),
    ("casilla_tipo",      ["TIPO_CASILLA_NORMALIZADO"]),
    ("tipo_alias",        ["GEO_TIPO_CASILLA_ALIAS"]),
    ("padron",            ["INE_PADRON_ELECTORAL", "Padrón Electoral"]),
    ("lista_nominal",     ["INE_LISTADO_NOMINAL", "Listado Nominal"]),
    ("domicilio",         ["GEO_DOMICILIO", "INE_DOMICILIO", "Domicilio"]),
    ("ubicacion",         ["GEO_UBICACION", "INE_UBICACION", "Ubicación"]),
    ("referencia",        ["GEO_REFERENCIA", "INE_REFERENCIA", "Referencia"]),
    ("tipo_domicilio",    ["INE_TIPO_DOMICILIO", "Tipo Domicilio"]),
    ("urna_electronica",  ["INE_URNA_ELECTRONICA", "Casilla con urna electrónica"]),
    ("longitud",          ["GEO_LONGITUD"]),
    ("latitud",           ["GEO_LATITUD"]),
    ("coordenada_valida", ["GEO_COORDENADA_VALIDA"]),
    ("confianza",         ["CONFIANZA_COORDENADA"]),
    ("estado_cruce",      ["ESTADO_CRUCE"]),
    ("fuente_coordenada", ["FUENTE_COORDENADA"]),
]
TABLA_COLS = [c[0] for c in COLS]
INT_COLS   = {"entidad", "seccion", "distrito_federal", "distrito_local", "municipio", "padron", "lista_nominal"}
FLOAT_COLS = {"longitud", "latitud"}
BOOL_SI    = {"urna_electronica"}
BOOL_TRUE  = {"coordenada_valida"}

def primero(row, fuentes):
    for src in fuentes:
        v = row.get(src)
        if v is not None and v.strip() != "":
            return v.strip()
    return None

def to_int(v):
    if v is None: return None
    try: return int(float(v))
    except ValueError: return None

def to_float(v):
    if v is None: return None
    try: return float(v)
    except ValueError: return None

def fila(row):
    out = []
    for col, fuentes in COLS:
        v = primero(row, fuentes)
        if col in BOOL_SI:      out.append(None if v is None else (v.upper() == "SI"))
        elif col in BOOL_TRUE:  out.append(None if v is None else (v == "True"))
        elif col in INT_COLS:   out.append(to_int(v))
        elif col in FLOAT_COLS: out.append(to_float(v))
        else:                   out.append(v)
    return out

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--csv", required=True)
    ap.add_argument("--dsn", required=True)
    ap.add_argument("--entidad", type=int, default=None)
    ap.add_argument("--truncar", action="store_true")
    ap.add_argument("--lote", type=int, default=5000)
    args = ap.parse_args()

    conn = psycopg2.connect(args.dsn); conn.autocommit = False
    cur = conn.cursor()
    if args.truncar:
        cur.execute("TRUNCATE geo.casilla_ubicacion RESTART IDENTITY;")
        print("· tabla truncada")

    insert_sql = ("INSERT INTO geo.casilla_ubicacion (" + ", ".join(TABLA_COLS) +
                  ") VALUES %s ON CONFLICT (casilla_uid) DO NOTHING")
    total = 0; lote = []; omitidas = 0
    filtro = str(args.entidad) if args.entidad is not None else None
    i_ent = TABLA_COLS.index("entidad"); i_sec = TABLA_COLS.index("seccion")
    with open(args.csv, encoding="utf-8-sig") as f:
        r = csv.DictReader(f)
        for row in r:
            f_ent = primero(row, ["GEO_ENTIDAD_ID", "CLAVE_ENTIDAD", "ID_ESTADO"])
            if filtro is not None and f_ent != filtro:
                continue
            datos = fila(row)
            if datos[i_ent] is None or datos[i_sec] is None:
                omitidas += 1; continue
            lote.append(datos)
            if len(lote) >= args.lote:
                execute_values(cur, insert_sql, lote, page_size=args.lote)
                total += len(lote); lote = []
                print(f"  {total:,} filas…", end="\r")
        if lote:
            execute_values(cur, insert_sql, lote, page_size=len(lote))
            total += len(lote)

    conn.commit()
    cur.execute("SELECT count(*), count(geom) FROM geo.casilla_ubicacion;")
    n, g = cur.fetchone()
    print(f"\n✓ Cargadas {total:,} filas ({omitidas} omitidas sin entidad/sección). "
          f"En tabla: {n:,} casillas, {g:,} con geometría.")
    cur.close(); conn.close()

if __name__ == "__main__":
    main()
