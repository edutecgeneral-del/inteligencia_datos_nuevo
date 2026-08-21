#!/usr/bin/env python3
"""
cargar_censo.py — Carga el Censo 2020 a escala geoelectoral a Supabase (3 escalas).

Carga (idempotente, UPSERT):
  1) geo.censo_indicador       <- catálogo (descriptor de sección; los 220 indicadores
                                   son idénticos en las 3 escalas, así que sirve para todas)
  2) geo.censo_seccion         <- datos por SECCIÓN     (INE_SECCION_2020.csv)
  3) geo.censo_entidad         <- datos por ENTIDAD     (INE_ENTIDAD_2020.CSV)
  4) geo.censo_distrito_federal<- datos por DISTRITO F. (INE_DISTRITO_2020.CSV)

La sección es la escala OPERATIVA del tablero; entidad y distrito federal son de
REFERENCIA/VALIDACIÓN (el "distrito" del censo es FEDERAL, no el local del tablero).

Uso típico (todo CDMX):
  python cargar_censo.py \
    --seccion  data/raw/censo_geoelectoral_2020/09/INE_SECCION_2020.csv \
    --entidad-csv  data/raw/censo_geoelectoral_2020/09/INE_ENTIDAD_2020.CSV \
    --distrito-csv data/raw/censo_geoelectoral_2020/09/INE_DISTRITO_2020.CSV \
    --descriptor data/raw/censo_geoelectoral_2020/09/Descriptor_indicadores_ECEG_Seccion_2020_csv.csv \
    --entidad 9

  # todo el país:  agrega --todo   (entidad/distrito cargan completos; sección filtra por --entidad salvo --todo)
  # recargar:      agrega --recargar
  # omitir catálogo: --sin-catalogo

Requiere: psycopg2  (pip install psycopg2-binary --break-system-packages)
Conexión: DATABASE_URL en el entorno, o el DSN de abajo (pooler aws-1:5432, NO aws-0/6543).
"""
import argparse, csv, os, sys

try:
    import psycopg2
    from psycopg2.extras import execute_values
except ImportError:
    sys.exit("Falta psycopg2. pip install psycopg2-binary --break-system-packages")

DSN = os.environ.get(
    "DATABASE_URL",
    "postgresql://postgres.hknjzhtxyheboyvipmzj:yersrO3w9GuXrJAn"
    "@aws-1-us-west-2.pooler.supabase.com:5432/postgres"
)

CLAVES = {"ID", "ENTIDAD", "DISTRITO", "MUNICIPIO", "SECCION", "TIPO"}
DECIMALES = {"REL_H_M", "PROM_HNV", "GRAPROES", "GRAPROES_F", "GRAPROES_M",
             "PROM_OCUP", "PRO_OCUP_C"}

# Renombres CSV -> columna de tabla (todo lo demás = lower(strip))
RENOMBRES = {
    "ENT": "entidad", "ENTIDAD": "entidad", "NOM_ENT": "nom_ent",
    "DISTRITO": "distrito", "MUNICIPIO": "municipio", "SECCION": "seccion",
    "TIPO": "tipo_seccion", "INDIGENA": "indigena", "COMPLEJIDA": "complejidad",
}
OMITIR = {"ID"}  # el consecutivo interno del INEGI no se guarda


def col_destino(csv_col):
    c = csv_col.strip()
    return RENOMBRES.get(c, c.lower())


def cargar_catalogo(cur, ruta_desc):
    with open(ruta_desc, encoding="latin-1") as f:
        desc = list(csv.reader(f))[1:]
    filas = []
    for orden, r in enumerate(desc):
        mnem = r[3].strip()
        es_ind = mnem not in CLAVES
        columna = mnem.lower() if es_ind else None
        tipo = ("numeric" if mnem in DECIMALES else "integer") if es_ind else "clave"
        pobref = r[8].strip() if len(r) > 8 else ""
        filas.append((mnem, columna, r[0].strip(), r[1].strip(),
                      r[2].strip(), r[4].strip(), pobref, orden, es_ind, tipo))
    execute_values(cur, """
        INSERT INTO geo.censo_indicador
          (mnemonico, columna, tema, nombre, definicion, unidad, pob_ref, orden, es_indicador, tipo_dato)
        VALUES %s
        ON CONFLICT (mnemonico) DO UPDATE SET
          columna=EXCLUDED.columna, tema=EXCLUDED.tema, nombre=EXCLUDED.nombre,
          definicion=EXCLUDED.definicion, unidad=EXCLUDED.unidad, pob_ref=EXCLUDED.pob_ref,
          orden=EXCLUDED.orden, es_indicador=EXCLUDED.es_indicador, tipo_dato=EXCLUDED.tipo_dato
    """, filas)
    print(f"  catálogo: {len(filas)} renglones (upsert)")


def cargar_tabla(cur, ruta_csv, tabla, pk_cols, entidad, todo, recargar,
                 filtra_por_entidad):
    """Cargador genérico de tabla ancha. Mapea columnas CSV->tabla, omite ID,
       '' y '*' -> NULL, UPSERT por pk_cols."""
    with open(ruta_csv, encoding="latin-1") as f:
        rd = csv.reader(f)
        header = [h.strip() for h in next(rd)]
        idx_usar, cols_tabla = [], []
        for i, h in enumerate(header):
            if h in OMITIR:
                continue
            idx_usar.append(i)
            cols_tabla.append(col_destino(h))

        ent_idx = header.index("ENTIDAD") if "ENTIDAD" in header else (
                  header.index("ENT") if "ENT" in header else None)
        filas, total = [], 0
        for row in rd:
            if filtra_por_entidad and not todo and ent_idx is not None \
               and row[ent_idx].strip() != str(entidad):
                continue
            vals = [None if row[i].strip() in ("", "*") else row[i].strip()
                    for i in idx_usar]
            filas.append(tuple(vals))
            total += 1

    if not filas:
        print(f"  {tabla}: sin filas para el filtro"); return

    if recargar:
        if filtra_por_entidad and not todo:
            cur.execute(f"DELETE FROM {tabla} WHERE entidad=%s", (entidad,))
        else:
            cur.execute(f"TRUNCATE {tabla}")

    collist = ", ".join(cols_tabla)
    updates = ", ".join(f"{c}=EXCLUDED.{c}" for c in cols_tabla if c not in pk_cols)
    conflict = ", ".join(pk_cols)
    sql = (f"INSERT INTO {tabla} ({collist}) VALUES %s "
           f"ON CONFLICT ({conflict}) DO UPDATE SET {updates}")
    execute_values(cur, sql, filas, page_size=1000)
    print(f"  {tabla}: {total} filas (upsert)")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--seccion", help="INE_SECCION_2020.csv")
    ap.add_argument("--entidad-csv", dest="entidad_csv", help="INE_ENTIDAD_2020.CSV")
    ap.add_argument("--distrito-csv", dest="distrito_csv", help="INE_DISTRITO_2020.CSV")
    ap.add_argument("--descriptor", help="Descriptor_...Seccion...csv (para el catálogo)")
    ap.add_argument("--entidad", type=int, default=9, help="clave de entidad (9=CDMX)")
    ap.add_argument("--todo", action="store_true", help="todo el país (no filtra sección por entidad)")
    ap.add_argument("--sin-catalogo", action="store_true")
    ap.add_argument("--recargar", action="store_true")
    args = ap.parse_args()

    conn = psycopg2.connect(DSN); conn.autocommit = False
    try:
        with conn.cursor() as cur:
            if not args.sin_catalogo and args.descriptor:
                print("Catálogo:"); cargar_catalogo(cur, args.descriptor)

            # ENTIDAD y DISTRITO se cargan COMPLETOS (32 / 300 filas, nacional; no se filtran)
            if args.entidad_csv:
                print("Entidad:")
                cargar_tabla(cur, args.entidad_csv, "geo.censo_entidad",
                             ["entidad"], args.entidad, True, args.recargar,
                             filtra_por_entidad=False)
            if args.distrito_csv:
                print("Distrito federal:")
                cargar_tabla(cur, args.distrito_csv, "geo.censo_distrito_federal",
                             ["entidad", "distrito"], args.entidad, True, args.recargar,
                             filtra_por_entidad=False)
            # SECCIÓN: filtra por --entidad salvo --todo
            if args.seccion:
                print("Sección:" + ("  (TODO EL PAÍS)" if args.todo else f"  (entidad {args.entidad})"))
                cargar_tabla(cur, args.seccion, "geo.censo_seccion",
                             ["entidad", "seccion"], args.entidad, args.todo,
                             args.recargar, filtra_por_entidad=True)
        conn.commit(); print("OK — commit.")
    except Exception as e:
        conn.rollback(); print("ERROR, rollback:", e, file=sys.stderr); raise
    finally:
        conn.close()


if __name__ == "__main__":
    main()
