#!/usr/bin/env python3
# reagregar.py — Fuerza la reagregación completa del panel (monitoreo_agregar sin rango).
# Útil tras cargas dirigidas o cambios de zona horaria. Uso: ./venv/bin/python reagregar.py <campana_id>
import sys, clasificador
if len(sys.argv) < 2 or not sys.argv[1].isdigit():
    sys.exit("Uso: ./venv/bin/python reagregar.py <id de la campaña>")
campana = int(sys.argv[1])
conn = clasificador.conectar(); cur = conn.cursor()
cur.execute(f"SELECT {clasificador.SCHEMA}.monitoreo_agregar(%s)", (campana,))
print("Reagregado:", cur.fetchone()[0])
conn.commit(); cur.close(); conn.close()
