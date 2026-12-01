#!/usr/bin/env python3
"""
conversacion_temas.py — Temas que surgen solos en la conversación general (Onclusive · O3).

Para cada campaña (por su id) con conversación general:
  1. Vuelve a aplicar la TAXONOMÍA de la campaña a la conversación reciente (por si cambiaron sus temas
     o términos): conversacion.tema_id = core.clasificar_tema(campaña, texto).
  2. Descubre los temas que SURGEN SOLOS, sin categorías previas (BERTopic + Model2Vec, el mismo motor
     ligero de clasificador_temas.py), sobre la conversación de los últimos N días, y los guarda en
     core.conversacion_tema. Cada corrida reemplaza la anterior de la campaña: no se curan, para no sesgar.

Lo lanza el orquestador una vez al día por campaña (core.conversacion_corrida). Manual:
  ./venv/bin/python conversacion_temas.py --campana 2 [--dias 30] [--min-cluster 10]
"""
import argparse, os, re, sys
try:   # el .env junto a este archivo (DATABASE_URL), antes de importar el motor de temas
    from dotenv import load_dotenv
    load_dotenv(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".env"))
except Exception:
    pass
from datetime import datetime, timezone
import psycopg2, psycopg2.extras

import clasificador_temas as ct   # reusa limpieza de texto, conexión y el motor de temas

SCHEMA = ct.SCHEMA
log = ct.log
STOP_NOMBRE = {"gam", "cdmx", "gustavo", "madero", "alcaldía", "alcaldia", "méxico", "mexico", "ciudad"}


def nombre_tema(topic_model, cid):
    """Nombre legible: los 3 términos más representativos, sin los del lugar."""
    terms = [w for w, _ in (topic_model.get_topic(cid) or [])]
    buenos = [w for w in terms if w.lower() not in STOP_NOMBRE][:3] or terms[:3]
    return " · ".join(buenos), terms[:10]


def reaplicar_taxonomia(conn, campana, dias):
    with conn.cursor() as cur:
        cur.execute(f"""
            UPDATE {SCHEMA}.conversacion c
               SET tema_id = {SCHEMA}.clasificar_tema(c.campana_id, coalesce(c.titulo, '') || ' ' || coalesce(c.texto, ''))
             WHERE c.campana_id = %s AND NOT c.sin_texto AND c.fecha >= now() - make_interval(days => %s)""", (campana, dias))
        n = cur.rowcount
    conn.commit()
    return n


def correr(campana, dias=30, min_cluster=10):
    conn = ct.conectar()
    try:
        n_tax = reaplicar_taxonomia(conn, campana, dias)
        log(f"   taxonomía reaplicada a {n_tax} menciones")
        with conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor) as cur:
            cur.execute(f"""
                SELECT id, coalesce(titulo, '') || ' ' || coalesce(texto, '') AS texto
                  FROM {SCHEMA}.conversacion
                 WHERE campana_id = %s AND NOT sin_texto AND fecha >= now() - make_interval(days => %s)
                 ORDER BY id""", (campana, dias))
            filas = [f for f in cur.fetchall() if len(ct.limpiar_para_temas(f["texto"])) >= 20]
        if len(filas) < max(min_cluster * 3, 30):
            return f"pocas menciones para descubrir temas ({len(filas)})"
        textos = [ct.limpiar_para_temas(f["texto"]) for f in filas]
        log(f"   descubriendo temas en {len(textos)} menciones…")
        modelo, topics = ct.descubrir_temas(textos, min_cluster)
        ahora = datetime.now(timezone.utc)
        with conn.cursor() as cur:
            # Reemplaza la corrida anterior (las menciones quedan sin tema y se reasignan abajo).
            cur.execute(f"DELETE FROM {SCHEMA}.conversacion_tema WHERE campana_id = %s", (campana,))
            ids = {}
            for cid in sorted(set(topics)):
                if cid == -1:
                    continue   # ruido: sin tema
                nombre, terminos = nombre_tema(modelo, cid)
                n = sum(1 for t in topics if t == cid)
                cur.execute(f"""INSERT INTO {SCHEMA}.conversacion_tema (campana_id, corrida, nombre, terminos, n)
                                VALUES (%s, %s, %s, %s, %s) RETURNING id""", (campana, ahora, nombre, terminos, n))
                ids[cid] = cur.fetchone()[0]
            pares = [(ids[t], f["id"]) for f, t in zip(filas, topics) if t in ids]
            psycopg2.extras.execute_batch(cur, f"UPDATE {SCHEMA}.conversacion SET tema_auto_id = %s WHERE id = %s", pares, page_size=500)
        conn.commit()
        return f"{len(ids)} temas en {len(textos)} menciones"
    finally:
        conn.close()


def marcar(campana, ok, mensaje):
    conn = ct.conectar()
    with conn.cursor() as cur:
        cur.execute(f"""INSERT INTO {SCHEMA}.conversacion_corrida (campana_id, ultima, ok, mensaje) VALUES (%s, now(), %s, %s)
                        ON CONFLICT (campana_id) DO UPDATE SET ultima = now(), ok = EXCLUDED.ok, mensaje = EXCLUDED.mensaje""",
                    (campana, ok, mensaje[:300]))
    conn.commit(); conn.close()


def pendientes():
    """Campañas con conversación cuya última corrida tiene más de un día (o nunca)."""
    conn = ct.conectar()
    with conn.cursor() as cur:
        cur.execute(f"""SELECT DISTINCT c.campana_id FROM {SCHEMA}.conversacion c
                        LEFT JOIN {SCHEMA}.conversacion_corrida r ON r.campana_id = c.campana_id
                        WHERE r.ultima IS NULL OR r.ultima < now() - interval '23 hours'""")
        filas = [r[0] for r in cur.fetchall()]
    conn.close()
    return filas


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description="Temas que surgen solos en la conversación general.")
    ap.add_argument("--campana", type=int, help="id de la campaña (sin él: las que toquen, modo cron)")
    ap.add_argument("--dias", type=int, default=30)
    ap.add_argument("--min-cluster", type=int, default=10)
    a = ap.parse_args()
    campanas = [a.campana] if a.campana else pendientes()
    for camp in campanas:
        log(f"── Conversación general · campaña {camp} ──")
        try:
            msg = correr(camp, a.dias, a.min_cluster)
            log(f"   {msg}"); marcar(camp, True, msg)
        except Exception as e:
            log(f"   [✗] {e}"); marcar(camp, False, str(e))
    sys.exit(0)
