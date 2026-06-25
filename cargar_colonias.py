#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
================================================================================
ETL · Carga de colonias a core.colonias (GAM Centro de Inteligencia)
================================================================================
Lee un GeoJSON de colonias en EPSG:32614 (UTM 14N), REPROYECTA a EPSG:4326
(WGS84) e inserta en core.colonias, asignando el municipio por (cve_ent, cve_mun).

- Campos comunes -> columnas (nombre, cve_col, cvegeo, geom)
- Campos de origen / no homologados -> props (JSONB): clasif, cve_ent, entidad,
  cve_alc, alc, fid
- Idempotente: ON CONFLICT (municipio_id, cve_col) actualiza en vez de duplicar.

Conexión: toma las credenciales de variables de entorno (no se escriben en código):
    DATABASE_URL   = postgresql://user:pass@host:5432/dbname
  (o, alternativamente, PGHOST/PGPORT/PGUSER/PGPASSWORD/PGDATABASE)

Uso:
    python3 cargar_colonias.py /ruta/colonias.geojson
    python3 cargar_colonias.py /ruta/colonias.geojson --dry-run    # no inserta, solo valida

Mapeo de municipio: usa cve_ent + cve_alc del GeoJSON para encontrar el
municipio en core.municipios (cve_mun = cve_alc en CDMX). Si no existe, aborta
con un mensaje claro (debe sembrarse el municipio primero).
================================================================================
"""

import os
import sys
import json
import argparse
from collections import Counter

import psycopg2
from psycopg2.extras import execute_values
from pyproj import Transformer
from shapely.geometry import shape, MultiPolygon
from shapely.ops import transform as shapely_transform

# ------------------------------------------------------------------ config

SRC_EPSG = 32614   # UTM 14N (metros) — CRS del GeoJSON de origen
DST_EPSG = 4326    # WGS84 (lat/lng)  — lo que usa PostGIS/Leaflet

# Campos que van a columnas propias; el resto del properties cae a props.
CAMPOS_A_PROPS = ["clasif", "cve_ent", "entidad", "cve_alc", "alc", "fid"]


# ------------------------------------------------------------------ helpers

def get_conn():
    """Conexión desde entorno. DATABASE_URL tiene prioridad."""
    dsn = os.environ.get("DATABASE_URL")
    if dsn:
        return psycopg2.connect(dsn)
    return psycopg2.connect(
        host=os.environ.get("PGHOST", "localhost"),
        port=os.environ.get("PGPORT", "5432"),
        user=os.environ.get("PGUSER", "postgres"),
        password=os.environ.get("PGPASSWORD", ""),
        dbname=os.environ.get("PGDATABASE", "postgres"),
    )


def construir_reproyector():
    """Transformer 32614 -> 4326. always_xy=True => (x,y)=(lng,lat)."""
    t = Transformer.from_crs(f"EPSG:{SRC_EPSG}", f"EPSG:{DST_EPSG}", always_xy=True)
    return lambda x, y, z=None: t.transform(x, y)


def cargar_geojson(ruta):
    with open(ruta, encoding="utf-8") as f:
        gj = json.load(f)
    if gj.get("type") != "FeatureCollection":
        raise ValueError("El archivo no es un FeatureCollection.")
    # Validar CRS declarado (informativo; reproyectamos de SRC_EPSG de todos modos)
    crs = gj.get("crs", {}).get("properties", {}).get("name", "")
    if str(SRC_EPSG) not in crs:
        print(f"  ⚠️  CRS declarado: '{crs}'. Se asume EPSG:{SRC_EPSG}. Verifica si difiere.")
    return gj["features"]


def normalizar_feature(feat, reproyectar):
    """Devuelve (registro_dict) listo para insertar, o lanza ValueError si inválido."""
    props = dict(feat.get("properties", {}))
    geom_raw = feat.get("geometry")
    if geom_raw is None:
        raise ValueError("feature sin geometría")

    # 1. Geometría: shapely -> reproyectar -> forzar MultiPolygon -> WKT
    g = shape(geom_raw)
    g = shapely_transform(reproyectar, g)
    if g.geom_type == "Polygon":
        g = MultiPolygon([g])
    elif g.geom_type != "MultiPolygon":
        raise ValueError(f"geometría no poligonal: {g.geom_type}")
    wkt = g.wkt

    # 2. Campos comunes
    nombre = props.get("colonia")
    cve_col = props.get("cve_col")
    cvegeo = props.get("CVEGEO")
    if not nombre or not cve_col:
        raise ValueError(f"faltan campos clave (colonia/cve_col): {props.get('cve_col')}")

    # 3. props = subconjunto de origen + cualquier campo extra no mapeado
    props_json = {k: props.get(k) for k in CAMPOS_A_PROPS if k in props}
    # cualquier otro campo no contemplado, también a props (robustez multi-municipio)
    mapeados = set(CAMPOS_A_PROPS) | {"colonia", "cve_col", "CVEGEO"}
    for k, v in props.items():
        if k not in mapeados:
            props_json[k] = v

    return {
        "cve_ent": props.get("cve_ent"),
        "cve_mun": props.get("cve_alc"),   # en CDMX, cve_mun == cve_alc
        "cve_col": cve_col,
        "nombre": nombre,
        "cvegeo": cvegeo,
        "wkt": wkt,
        "props": json.dumps(props_json, ensure_ascii=False),
    }


# ------------------------------------------------------------------ main

def main():
    ap = argparse.ArgumentParser(description="Carga colonias (32614->4326) a core.colonias")
    ap.add_argument("geojson", help="Ruta al archivo colonias.geojson")
    ap.add_argument("--dry-run", action="store_true", help="Valida y reproyecta sin insertar")
    ap.add_argument("--schema", default="core", help="Schema destino (default: core)")
    args = ap.parse_args()

    print(f"→ Leyendo {args.geojson}")
    feats = cargar_geojson(args.geojson)
    print(f"  {len(feats)} features")

    reproyectar = construir_reproyector()

    # Normalizar todas, recolectando errores sin abortar
    registros, errores = [], []
    for i, f in enumerate(feats):
        try:
            registros.append(normalizar_feature(f, reproyectar))
        except Exception as e:
            errores.append((i, str(e)))

    print(f"  {len(registros)} normalizadas + reproyectadas  ·  {len(errores)} con error")
    for i, e in errores[:10]:
        print(f"    ✗ feature {i}: {e}")

    # Validación: cve_col únicas dentro del lote
    dups = [k for k, n in Counter(r["cve_col"] for r in registros).items() if n > 1]
    if dups:
        print(f"  ⚠️  cve_col duplicadas en el archivo: {dups[:10]}")

    # Muestra de reproyección (sanity check de coordenadas)
    if registros:
        muestra = registros[0]["wkt"][:70]
        print(f"  muestra geom (4326): {muestra}...")

    if args.dry_run:
        print("\n✓ DRY-RUN: nada se insertó. Validación completa.")
        return

    # Insertar
    conn = get_conn()
    conn.autocommit = False
    sch = args.schema
    try:
        with conn.cursor() as cur:
            # Resolver municipio_id por (cve_ent, cve_mun) — todos deben existir
            cur.execute(f"SELECT cve_ent, cve_mun, id FROM {sch}.municipios;")
            muni = {(e, m): i for e, m, i in cur.fetchall()}

            faltantes = sorted({(r["cve_ent"], r["cve_mun"]) for r in registros
                                if (r["cve_ent"], r["cve_mun"]) not in muni})
            if faltantes:
                print(f"\n✗ ABORTA: faltan municipios en {sch}.municipios: {faltantes}")
                print("  Siembra el municipio antes de cargar sus colonias.")
                conn.rollback()
                sys.exit(1)

            filas = [(
                muni[(r["cve_ent"], r["cve_mun"])],
                r["cve_col"], r["nombre"], r["cvegeo"], r["wkt"], r["props"],
            ) for r in registros]

            # ST_Multi(ST_GeomFromText(wkt,4326)) garantiza MultiPolygon en 4326
            sql = f"""
                INSERT INTO {sch}.colonias
                    (municipio_id, cve_col, nombre, cvegeo, geom, props)
                VALUES %s
                ON CONFLICT (municipio_id, cve_col) DO UPDATE SET
                    nombre = EXCLUDED.nombre,
                    cvegeo = EXCLUDED.cvegeo,
                    geom   = EXCLUDED.geom,
                    props  = EXCLUDED.props;
            """
            template = "(%s,%s,%s,%s, ST_Multi(ST_GeomFromText(%s,4326)), %s::jsonb)"
            execute_values(cur, sql, filas, template=template, page_size=100)

        conn.commit()
        print(f"\n✓ Insertadas/actualizadas {len(filas)} colonias en {sch}.colonias")

        # Verificación post-carga
        with conn.cursor() as cur:
            cur.execute(f"SELECT COUNT(*), COUNT(geom), ST_SRID(geom) FROM {sch}.colonias GROUP BY ST_SRID(geom);")
            for total, congeom, srid in cur.fetchall():
                print(f"  total={total}  con_geom={congeom}  SRID={srid}")
            cur.execute(f"""SELECT nombre, ST_AsText(ST_Centroid(geom)) FROM {sch}.colonias LIMIT 1;""")
            n, c = cur.fetchone()
            print(f"  ejemplo centroide 4326: {n} -> {c}")
    except Exception as e:
        conn.rollback()
        print(f"\n✗ Error, rollback: {e}")
        raise
    finally:
        conn.close()


if __name__ == "__main__":
    main()
