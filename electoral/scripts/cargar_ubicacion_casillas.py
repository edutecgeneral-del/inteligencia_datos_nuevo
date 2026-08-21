#!/usr/bin/env python3
"""
ETL: Carga el encarte del INE (ubicación de casillas) al catálogo geo.casilla_ubicacion.

Fuente: CSV de datos abiertos DEOE del INE (formato DEOE_<anio>_PEC_Ubicacion_casillas.csv).
Diseño: catálogo ÚNICO multi-proceso. La columna 'proceso' etiqueta cada corte, así que este
mismo script se re-ejecuta para cada publicación futura del INE (basta cambiar --csv y --proceso).

Es IDEMPOTENTE: UPSERT por (proceso, entidad, seccion, casilla_clave). Re-correrlo no duplica;
actualiza los campos si el INE republica.

Uso:
  python3 cargar_ubicacion_casillas.py --csv DEOE_2024_PEC_Ubicacion_casillas.csv --proceso 2024
  python3 cargar_ubicacion_casillas.py --csv <archivo> --proceso 2024 --entidad 9   # solo CDMX
  python3 cargar_ubicacion_casillas.py --csv <archivo> --proceso 2021               # otro corte

Requiere: pip install psycopg2-binary
"""
import argparse, csv, os, re, sys

DSN_DEFAULT = os.environ.get(
    "SUPABASE_DSN",
    "postgresql://postgres.hknjzhtxyheboyvipmzj:yersrO3w9GuXrJAn"
    "@aws-1-us-west-2.pooler.supabase.com:5432/postgres",
)

# --- Parsers de los campos del encarte -------------------------------------------------
RE_TIPO = re.compile(r'^([BCES])(\d+)')
RE_DIST = re.compile(r'^\s*(\d+)\.\s*(.*)$')

def parse_tipo(tc):
    """'B1'->('B',1,'B1');  'E1 C1'->('E',1,'E1C1');  'C10'->('C',10,'C10')."""
    tc = (tc or '').strip().upper()
    clave = tc.replace(' ', '')
    m = RE_TIPO.match(tc)
    if m:
        return m.group(1), int(m.group(2)), clave
    return (tc[:1] if tc else '?'), None, clave

def parse_distrito(df):
    m = RE_DIST.match((df or '').strip())
    return (int(m.group(1)), m.group(2).strip()) if m else (None, (df or '').strip() or None)

def to_int(s):
    s = (s or '').strip()
    return int(s) if s.isdigit() else None

def clean(s):
    s = (s or '').strip()
    return s if s else None

def parse_bool_urna(s):
    return (s or '').strip().upper() in ('SÍ', 'SI', 'S', 'TRUE', '1')

# --- Carga -----------------------------------------------------------------------------
COLS = ("proceso, fuente, entidad, distrito_federal, distrito_fed_nom, seccion, tipo_seccion, "
        "casilla_tipo, casilla_numero, casilla_clave, padron, lista_nominal, domicilio, "
        "localidad_manzana, ubicacion_nombre, referencia, tipo_domicilio, urna_electronica")

UPSERT = f"""
INSERT INTO geo.casilla_ubicacion ({COLS}) VALUES %s
ON CONFLICT (proceso, entidad, seccion, casilla_clave) DO UPDATE SET
  fuente=EXCLUDED.fuente, distrito_federal=EXCLUDED.distrito_federal,
  distrito_fed_nom=EXCLUDED.distrito_fed_nom, tipo_seccion=EXCLUDED.tipo_seccion,
  casilla_tipo=EXCLUDED.casilla_tipo, casilla_numero=EXCLUDED.casilla_numero,
  padron=EXCLUDED.padron, lista_nominal=EXCLUDED.lista_nominal, domicilio=EXCLUDED.domicilio,
  localidad_manzana=EXCLUDED.localidad_manzana, ubicacion_nombre=EXCLUDED.ubicacion_nombre,
  referencia=EXCLUDED.referencia, tipo_domicilio=EXCLUDED.tipo_domicilio,
  urna_electronica=EXCLUDED.urna_electronica, cargado_en=now();
"""

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--csv", required=True, help="CSV del encarte INE (latin-1)")
    ap.add_argument("--proceso", required=True, help="Etiqueta del corte, p.ej. 2024")
    ap.add_argument("--fuente", default="DEOE_encarte_INE")
    ap.add_argument("--entidad", type=int, default=None, help="Filtrar una entidad (ID_ESTADO)")
    ap.add_argument("--dsn", default=DSN_DEFAULT)
    ap.add_argument("--batch", type=int, default=2000)
    ap.add_argument("--encoding", default="latin-1")
    args = ap.parse_args()

    try:
        import psycopg2
        from psycopg2.extras import execute_values
    except ImportError:
        sys.exit("Falta psycopg2. Instala:  pip install psycopg2-binary")

    conn = psycopg2.connect(args.dsn)
    conn.autocommit = False
    cur = conn.cursor()

    total, cargadas, batch = 0, 0, []
    with open(args.csv, encoding=args.encoding, newline='') as f:
        for row in csv.DictReader(f):
            total += 1
            ent = to_int(row.get('ID_ESTADO'))
            if ent is None:
                continue
            if args.entidad is not None and ent != args.entidad:
                continue
            sec = to_int(row.get('Sección'))
            if sec is None:
                continue
            t, num, clave = parse_tipo(row.get('Tipo Casilla'))
            dfnum, dfnom = parse_distrito(row.get('Distrito Federal'))
            batch.append((
                args.proceso, args.fuente, ent, dfnum, dfnom, sec, clean(row.get('Tipo Sección')),
                t, num, clave, to_int(row.get('Padrón Electoral')), to_int(row.get('Listado Nominal')),
                clean(row.get('Domicilio')), clean(row.get('Localidad y Manzana')),
                clean(row.get('Ubicación')), clean(row.get('Referencia')),
                clean(row.get('Tipo Domicilio')), parse_bool_urna(row.get('Casilla con urna electrónica')),
            ))
            if len(batch) >= args.batch:
                execute_values(cur, UPSERT, batch); conn.commit()
                cargadas += len(batch); batch = []
                print(f"  ...{cargadas:,} cargadas", end='\r')
    if batch:
        execute_values(cur, UPSERT, batch); conn.commit(); cargadas += len(batch)

    print(f"\nOK. Filas leídas: {total:,} | cargadas/actualizadas: {cargadas:,} "
          f"| proceso={args.proceso}" + (f" | entidad={args.entidad}" if args.entidad else ""))
    cur.close(); conn.close()

if __name__ == "__main__":
    main()
