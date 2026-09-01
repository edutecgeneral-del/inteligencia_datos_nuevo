#!/usr/bin/env python3
"""
orquestador.py — Punto de entrada de la ingesta de monitoreo digital.

Es lo que el CRON llama (el "latido"). No decide él cuándo corre cada campaña:
pregunta a la base (core.ingesta_pendientes) qué campañas tienen su próxima corrida vencida
según SU frecuencia configurada. Para cada una:
    1. socialvault.buscar_y_encolar(campana)  → trae posts y los mete a staging
    2. clasificador.clasificar_lote(campana)  → clasifica candidato/sentimiento/tema
    3. core.ingesta_marcar_corrida(campana)   → registra la corrida y calcula la próxima

Así la FRECUENCIA es un dato configurable por campaña (core.ingesta_config.frecuencia_min),
no algo quemado en el cron. El cron solo corre seguido (ej. cada 5 min) y este script respeta
la frecuencia de cada campaña.

Cron sugerido (cada 5 min):
    */5 * * * * cd ~/Inteligencia_de_datos/ingesta/monitoreo && ./venv/bin/python orquestador.py >> ingesta.log 2>&1

Uso manual:
    python orquestador.py            # corre las campañas que toquen
    python orquestador.py --forzar 1 # fuerza la campaña 1 aunque no le toque (para pruebas)
"""
import os
import argparse
import psycopg2
import psycopg2.extras

import clasificador  # reusa la conexión y la lógica de clasificación
import socialvault    # cliente de Social Vault (trae posts a staging)

SCHEMA = clasificador.SCHEMA


def campanas_a_correr(forzar=None):
    """Devuelve la lista de campañas que deben correr ahora (o la forzada)."""
    conn = clasificador.conectar()
    cur = conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor)
    if forzar:
        cur.execute(f"""
            SELECT campana_id, plataformas, max_posts_corrida AS max_posts
            FROM {SCHEMA}.ingesta_config WHERE campana_id = %s
        """, (forzar,))
    else:
        cur.execute(f"SELECT * FROM {SCHEMA}.ingesta_pendientes()")
    filas = cur.fetchall()
    cur.close(); conn.close()
    return filas


def marcar_corrida(campana_id, ok, mensaje):
    conn = clasificador.conectar()
    cur = conn.cursor()
    cur.execute(f"SELECT {SCHEMA}.ingesta_marcar_corrida(%s, %s, %s)", (campana_id, ok, mensaje))
    conn.commit()
    cur.close(); conn.close()


def correr(forzar=None):
    pendientes = campanas_a_correr(forzar)
    if not pendientes:
        print("[i] Ninguna campaña por correr en este ciclo.")
        return

    for c in pendientes:
        campana = c["campana_id"]
        print(f"── Campaña {campana} ──")
        try:
            # 1) BUSCAR en Social Vault y encolar en staging.
            n_traidos = socialvault.buscar_y_encolar(
                campana,
                c.get("plataformas") or ["x", "facebook", "instagram", "tiktok", "youtube"],
                c.get("max_posts", 100),
                c.get("ventana_horas", 24),
            )
            print(f"   Social Vault: {n_traidos} posts encolados.")

            # 2) CLASIFICAR lo que haya en staging.
            clasificador.clasificar_lote(campana, lote=c.get("max_posts", 200))

            marcar_corrida(campana, True, f"OK · {n_traidos} traídos")
        except Exception as e:
            print(f"   [✗] Error en campaña {campana}: {e}")
            marcar_corrida(campana, False, str(e)[:500])


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description="Orquestador de ingesta de monitoreo digital.")
    ap.add_argument("--forzar", type=int, help="Forzar una campaña aunque no le toque (pruebas).")
    args = ap.parse_args()
    correr(args.forzar)
