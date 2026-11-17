#!/usr/bin/env python3
"""
cargar_x_agregado.py — Carga el VOLUMEN AGREGADO de X (Twitter) en core.mencion_candidato.

Por qué: Brandwatch entrega X solo como metadata hueca (sin texto/fecha/engagement por
mención), así que no se puede ingerir mención por mención. Pero su API SÍ da los números
agregados de X (volumen por mes y sentimiento). Este script expande esos conteos a filas
sintéticas (fecha a nivel mes, sin texto) para que el panel cuente X en totales, mezcla por
plataforma, tendencia mensual y sentimiento.

Las filas quedan marcadas con props->>'tipo' = 'agregado_x' para poder filtrarlas o borrarlas.
Es idempotente: primero borra las agregado_x previas del mismo candidato/campaña.

Los conteos vienen de Brandwatch (query de Janecarlo 2004148429), enero–octubre 2026.

Uso (fase 2: la campaña es obligatoria; el ámbito sale de la campaña):
  ./venv/bin/python cargar_x_agregado.py --campana 2 --candidato 5
"""
import os, sys, argparse

try:
    from dotenv import load_dotenv
    load_dotenv(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".env"))
except Exception:
    pass
import psycopg2

SCHEMA = os.getenv("DB_SCHEMA", "core")

# Conteos de X por mes y sentimiento (Brandwatch, ene–oct 2026). pos, neu, neg
CONTEOS = {
    "2026-01": (3, 135, 13),
    "2026-02": (1, 161, 46),
    "2026-03": (1, 284, 4),
    "2026-04": (0, 230, 20),
    "2026-05": (6, 405, 18),
    "2026-06": (3, 723, 2629),
    "2026-07": (5, 810, 26),
    "2026-08": (3, 519, 281),
    "2026-09": (1, 379, 399),
    "2026-10": (0, 1216, 8),
}
SENT = [("positivo", 1), ("neutral", 0), ("negativo", -1)]  # orden: pos, neu, neg

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--campana", type=int, required=True, help="campaña dueña de las menciones")
    ap.add_argument("--candidato", type=int, required=True, help="candidato de esa campaña")
    a = ap.parse_args()

    dburl = os.getenv("DATABASE_URL")
    if not dburl:
        sys.exit("Falta DATABASE_URL en el entorno (.env).")
    conn = psycopg2.connect(dburl); conn.autocommit = False
    cur = conn.cursor()

    # El ámbito sale de la campaña, y el candidato debe pertenecer a esa campaña.
    cur.execute(f"SELECT ambito_id FROM {SCHEMA}.campana WHERE id = %s", (a.campana,))
    fila = cur.fetchone()
    if not fila:
        sys.exit(f"La campaña {a.campana} no existe.")
    a.ambito = fila[0]
    cur.execute(f"SELECT 1 FROM {SCHEMA}.candidato WHERE id = %s AND campana_id = %s", (a.candidato, a.campana))
    if not cur.fetchone():
        sys.exit(f"El candidato {a.candidato} no pertenece a la campaña {a.campana}.")

    cur.execute(
        f"DELETE FROM {SCHEMA}.mencion_candidato "
        "WHERE candidato_id=%s AND campana_id=%s AND props->>'tipo'='agregado_x'",
        (a.candidato, a.campana))
    borradas = cur.rowcount

    ins = (f"INSERT INTO {SCHEMA}.mencion_candidato "
           "(ambito_id,candidato_id,campana_id,capa,tipo_mencion,es_semilla,fecha_mencion,"
           "plataforma,sentimiento,sentimiento_label,id_externo,props) "
           "SELECT %s,%s,%s,'redes','post',false,%s::timestamptz,'X',%s,%s,"
           "%s||g, '{\"fuente_dato\":\"brandwatch\",\"tipo\":\"agregado_x\"}'::jsonb "
           "FROM generate_series(1,%s) g")

    total = 0
    for mes, trio in CONTEOS.items():
        fecha = f"{mes}-01T12:00:00+00:00"
        for (slab, snum), c in zip(SENT, trio):
            if not c:
                continue
            pref = f"bw-xagg-{mes}-{slab}-"
            cur.execute(ins, (a.ambito, a.candidato, a.campana, fecha, snum, slab, pref, c))
            total += c

    conn.commit()
    # verificación
    cur.execute(f"SELECT sentimiento_label, count(*) FROM {SCHEMA}.mencion_candidato "
                "WHERE candidato_id=%s AND campana_id=%s AND props->>'tipo'='agregado_x' "
                "GROUP BY 1 ORDER BY 1", (a.candidato, a.campana))
    print(f"borradas previas: {borradas}")
    print(f"insertadas X agregado: {total}")
    for lab, n in cur.fetchall():
        print(f"   {lab}: {n}")
    cur.close(); conn.close()

if __name__ == "__main__":
    main()
