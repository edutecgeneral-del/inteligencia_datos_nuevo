#!/usr/bin/env python3
"""
cargar_ut_iecm.py
Carga el shapefile de Unidades Territoriales del IECM (CDMX) a la tabla
genérica geo.unidad_territorial.

Diseño alineado con el modelo multi-ámbito:
  - entidad/municipio como smallint (igual que geo.secciones) para JOINs directos
  - cve  = CVEUT  (clave natural de la fuente, "10-002")
  - nombre = UT
  - tipo = 'unidad_territorial' (figura local de CDMX/IECM)
  - props = jsonb con lo específico de la fuente:
        {distrito_l, distrito_l2, poblacion,
         secc_completas: [...], secc_parciales: [...]}
    (El vínculo a secciones se GUARDA en props por ahora para no perder el dato;
     el PUENTE definitivo geo.puente_seccion_ut se construye en el paso siguiente
     a partir de estos campos + validación geométrica.)
  - geom forzado a MultiPolygon 4326 con ST_Multi

Mapeo de campos del shapefile (verificado por inspector):
    ENTIDAD    -> entidad (smallint)      '9'  -> 9
    CDT        -> municipio (smallint)    '10' -> 10   (clave de demarcación)
    DEMARCACIO -> props.demarcacion_nombre
    CVEUT      -> cve                     "10-002"
    UT         -> nombre
    DISTRITOLO -> props.distrito_l
    DISTRITOL2 -> props.distrito_l2
    SECCCOMPL  -> props.secc_completas    "3508, 3507" -> [3508, 3507]
    SECCPARC   -> props.secc_parciales    "3168, 3169" -> [3168, 3169]
    POBL       -> props.poblacion

Uso:
    python cargar_ut_iecm.py --shp data/raw/colonias_iecm/2022/<archivo>.shp
    python cargar_ut_iecm.py --shp <...>.zip           # lee zip directo
    python cargar_ut_iecm.py --shp <...> --dry-run     # NO escribe, solo reporta
    python cargar_ut_iecm.py --shp <...> --tipo colonia --entidad-nombre "Jalisco"  # otro ámbito futuro

Requiere: geopandas, psycopg2-binary, python-dotenv
Conexión: usa DATABASE_URL del .env (pooler aws-1-us-west-2:5432).
"""
import argparse
import json
import os
import re
import sys
import zipfile
from pathlib import Path

try:
    import geopandas as gpd
    import psycopg2
    from psycopg2.extras import execute_values
    from dotenv import load_dotenv
    from shapely.geometry import MultiPolygon
except ImportError as e:
    print(f"Falta dependencia: {e}. Instala:\n"
          "  pip install geopandas psycopg2-binary python-dotenv --break-system-packages",
          file=sys.stderr)
    sys.exit(1)


def a_int_lista(valor):
    """'3508, 3507' -> [3508, 3507]; nan/None/'' -> []."""
    if valor is None:
        return []
    s = str(valor).strip()
    if not s or s.lower() == "nan":
        return []
    nums = re.findall(r"\d+", s)
    return [int(n) for n in nums]


def a_smallint(valor):
    """'9' -> 9 ; nan -> None."""
    if valor is None:
        return None
    s = str(valor).strip()
    if not s or s.lower() == "nan":
        return None
    m = re.search(r"\d+", s)
    return int(m.group()) if m else None


def fuente_shp(ruta: Path) -> str:
    if ruta.suffix.lower() == ".zip":
        with zipfile.ZipFile(ruta) as z:
            shps = [n for n in z.namelist() if n.lower().endswith(".shp")]
            if not shps:
                raise FileNotFoundError(f"{ruta} no contiene .shp")
            return f"zip://{ruta}!{shps[0]}"
    return str(ruta)


def main():
    ap = argparse.ArgumentParser(description="Carga UT del IECM a geo.unidad_territorial.")
    ap.add_argument("--shp", required=True, help="Ruta al .shp o .zip.")
    ap.add_argument("--tipo", default="unidad_territorial",
                    help="Figura territorial (default: unidad_territorial).")
    ap.add_argument("--dry-run", action="store_true", help="No escribe; solo reporta.")
    ap.add_argument("--limpiar-entidad", type=int, default=None,
                    help="Antes de cargar, BORRA las filas de esta entidad (recarga idempotente).")
    args = ap.parse_args()

    load_dotenv()
    dsn = os.getenv("DATABASE_URL")
    if not dsn and not args.dry_run:
        print("✗ Falta DATABASE_URL en el .env", file=sys.stderr)
        sys.exit(1)

    fuente = fuente_shp(Path(args.shp))
    print(f"→ Leyendo {fuente}")
    gdf = gpd.read_file(fuente)
    print(f"  {len(gdf):,} polígonos, CRS {gdf.crs}")

    if gdf.crs is None or gdf.crs.to_epsg() != 4326:
        print(f"  Reproyectando de {gdf.crs} a EPSG:4326…")
        gdf = gdf.to_crs(4326)

    filas = []
    for _, r in gdf.iterrows():
        entidad = a_smallint(r.get("ENTIDAD"))
        municipio = a_smallint(r.get("CDT"))
        cve = str(r.get("CVEUT")).strip()
        nombre = (str(r.get("UT")).strip() if r.get("UT") is not None else None)
        props = {
            "demarcacion_nombre": (str(r.get("DEMARCACIO")).strip()
                                   if r.get("DEMARCACIO") is not None else None),
            "distrito_l":  a_smallint(r.get("DISTRITOLO")),
            "distrito_l2": a_smallint(r.get("DISTRITOL2")),
            "poblacion":   a_smallint(r.get("POBL")),
            "secc_completas": a_int_lista(r.get("SECCCOMPL")),
            "secc_parciales": a_int_lista(r.get("SECCPARC")),
        }
        geom = r.geometry
        if geom is not None and geom.geom_type == "Polygon":
            geom = MultiPolygon([geom])           # forzar MultiPolygon uniforme
        filas.append((entidad, municipio, cve, nombre, args.tipo,
                      json.dumps(props, ensure_ascii=False),
                      geom.wkt if geom is not None else None))

    # Reporte
    n_comp = sum(1 for f in filas if json.loads(f[5])["secc_completas"])
    n_parc = sum(1 for f in filas if json.loads(f[5])["secc_parciales"])
    entidades = sorted({f[0] for f in filas})
    print(f"  Entidades: {entidades}")
    print(f"  Con secciones completas declaradas: {n_comp}")
    print(f"  Con secciones parciales declaradas: {n_parc}")

    if args.dry_run:
        print("  [dry-run] No se escribió nada. Muestra de 2 filas:")
        for f in filas[:2]:
            print(f"    cve={f[2]} nombre={f[3]!r} props={f[5]}")
        return

    conn = psycopg2.connect(dsn)
    conn.autocommit = False
    try:
        with conn.cursor() as cur:
            if args.limpiar_entidad is not None:
                cur.execute("DELETE FROM geo.unidad_territorial WHERE entidad = %s",
                            (args.limpiar_entidad,))
                print(f"  Borradas {cur.rowcount} filas previas de entidad {args.limpiar_entidad}")

            sql = """
                INSERT INTO geo.unidad_territorial
                    (entidad, municipio, cve, nombre, tipo, props, geom)
                VALUES %s
                ON CONFLICT (entidad, cve) DO UPDATE SET
                    municipio = EXCLUDED.municipio,
                    nombre    = EXCLUDED.nombre,
                    tipo      = EXCLUDED.tipo,
                    props     = EXCLUDED.props,
                    geom      = EXCLUDED.geom
            """
            template = "(%s,%s,%s,%s,%s,%s::jsonb, ST_Multi(ST_GeomFromText(%s,4326)))"
            execute_values(cur, sql, filas, template=template, page_size=200)
        conn.commit()
        print(f"✓ Cargadas {len(filas):,} unidades territoriales en geo.unidad_territorial")
    except Exception as e:
        conn.rollback()
        print(f"✗ Error, rollback: {e}", file=sys.stderr)
        sys.exit(1)
    finally:
        conn.close()


if __name__ == "__main__":
    main()
