#!/usr/bin/env python3
"""
cargar_zonas.py — Carga las zonas territoriales (GeoJSON) a geo.zona_territorial.
Aplana a 2D y normaliza a MultiPolygon. Idempotente por (entidad, municipio, cve_zona).

Uso:
    export $(grep -v '^#' .env | xargs)
    python3 cargar_zonas.py --geojson Territoriales_GAM.geojson --dsn "$DATABASE_URL"
"""
import argparse, json
import psycopg2

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--geojson", required=True)
    ap.add_argument("--dsn", required=True)
    args = ap.parse_args()

    with open(args.geojson, encoding="utf-8") as f:
        gj = json.load(f)

    conn = psycopg2.connect(args.dsn); conn.autocommit = False
    cur = conn.cursor()
    n = 0
    for feat in gj["features"]:
        p = feat["properties"]
        geom = json.dumps(feat["geometry"])
        cur.execute(
            """INSERT INTO geo.zona_territorial (entidad, municipio, cve_zona, geom)
               VALUES (%s, %s, %s,
                 ST_Multi(ST_Force2D(ST_SetSRID(ST_GeomFromGeoJSON(%s), 4326))))
               ON CONFLICT (entidad, municipio, cve_zona) DO UPDATE
                 SET geom = EXCLUDED.geom""",
            [int(p["CVE_ENT"]), int(p["CVE_MUN"]), p["ZN_TERR"], geom])
        n += 1
    conn.commit()
    cur.execute("SELECT count(*), count(geom) FROM geo.zona_territorial;")
    tot, cg = cur.fetchone()
    print(f"✓ {n} zonas procesadas. En tabla: {tot} zonas, {cg} con geometría.")
    cur.close(); conn.close()

if __name__ == "__main__":
    main()
