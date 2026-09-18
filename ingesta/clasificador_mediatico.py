#!/usr/bin/env python3
# clasificador_mediatico.py — Pone sentimiento a las notas mediáticas sin clasificar.
# Usa pysentimiento (español), igual que el clasificador del Digital. Corre en el VPS.
# Uso: ./venv/bin/python clasificador_mediatico.py --campana 1
import os, sys, argparse
import psycopg2, psycopg2.extras

DB_URL = os.getenv("DATABASE_URL"); SCHEMA = os.getenv("DB_SCHEMA", "core")
def conectar(): return psycopg2.connect(DB_URL)

_analizador = None
def analizador():
    global _analizador
    if _analizador is None:
        from pysentimiento import create_analyzer
        _analizador = create_analyzer(task="sentiment", lang="es")
    return _analizador

def clasificar(campana_id, lote=500):
    conn = conectar(); conn.autocommit = False
    cur = conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor)
    cur.execute(f"""
        SELECT id, coalesce(titulo,'') || ' ' || coalesce(resumen,'') AS texto
        FROM {SCHEMA}.nota_mediatica
        WHERE campana_id=%s AND sentimiento_label IS NULL
        ORDER BY id LIMIT %s
    """, (campana_id, lote))
    filas = cur.fetchall()
    if not filas:
        print("Sin notas por clasificar."); cur.close(); conn.close(); return 0
    an = analizador(); n = 0
    MAP = {"POS": ("positivo", 1.0), "NEG": ("negativo", -1.0), "NEU": ("neutral", 0.0)}
    for f in filas:
        try:
            out = an.predict((f["texto"] or "")[:500])
            label, score = MAP.get(out.output, ("neutral", 0.0))
        except Exception:
            label, score = ("neutral", 0.0)
        cur.execute(f"UPDATE {SCHEMA}.nota_mediatica SET sentimiento=%s, sentimiento_label=%s WHERE id=%s",
                    (score, label, f["id"]))
        n += 1
    conn.commit()
    print(f"[✓] {n} notas mediáticas clasificadas (sentimiento).")
    cur.close(); conn.close(); return n

if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--campana", type=int, required=True)
    ap.add_argument("--lote", type=int, default=500)
    a = ap.parse_args()
    clasificar(a.campana, a.lote)
