#!/usr/bin/env python3
"""
clasificador.py — Proceso de clasificación de menciones (monitoreo digital).

Toma menciones CRUDAS del staging (core.mencion_cruda, estado 'pendiente'), y por cada una:
  1. CANDIDATO  — reglas por bloques (SQL: core.criterio_cumple) contra cada candidato registrado.
  2. SENTIMIENTO — pysentimiento (español, local): POS/NEG/NEU.
  3. TEMA        — reglas por palabras clave (SQL: core.clasificar_tema).
Las menciones que cumplen algún criterio de candidato → se insertan en core.mencion_candidato
(clasificadas) y la cruda se marca 'procesado'. Las que no cumplen ninguna → 'descartado'.
Al final corre core.monitoreo_agregar() para refrescar las tablas que el panel lee.

Arquitectura: ver arquitectura-ingesta-monitoreo.md. Este es el ÚNICO componente Python del pipeline.

Uso:
    python clasificador.py --campana 1 [--lote 200]

Requiere:
    pip install pysentimiento psycopg2-binary
    (pysentimiento descarga un modelo BETO ~400MB la primera vez)
"""
import os
import sys
import argparse
import json
import psycopg2
import psycopg2.extras

# Carga automática del .env (sin depender de 'source .env'). Busca el .env junto a este archivo.
try:
    from dotenv import load_dotenv
    load_dotenv(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".env"))
except ImportError:
    pass  # si no está python-dotenv, se usan las variables ya exportadas en el entorno

# ─── Conexión ───
# Usa DATABASE_URL (la misma cadena que el backend). Si no está, cae a variables sueltas.
DATABASE_URL = os.getenv("DATABASE_URL")
DB = None if DATABASE_URL else {
    "host": os.getenv("PGHOST", "localhost"),
    "port": os.getenv("PGPORT", "5432"),
    "dbname": os.getenv("PGDATABASE", "postgres"),
    "user": os.getenv("PGUSER", "postgres"),
    "password": os.getenv("PGPASSWORD", ""),
}
SCHEMA = os.getenv("DB_SCHEMA", "core")

def conectar():
    """Abre una conexión usando DATABASE_URL o las variables sueltas."""
    if DATABASE_URL:
        return psycopg2.connect(DATABASE_URL)
    return psycopg2.connect(**DB)

# ─── Sentimiento: pysentimiento (carga perezosa, una sola vez) ───
_analizador = None
def analizador_sentimiento():
    """Carga el modelo de sentimiento en español una sola vez (es pesado)."""
    global _analizador
    if _analizador is None:
        from pysentimiento import create_analyzer
        _analizador = create_analyzer(task="sentiment", lang="es")
    return _analizador

# pysentimiento devuelve POS/NEG/NEU → los valores que usa mencion_candidato
MAPA_SENT = {"POS": "positivo", "NEG": "negativo", "NEU": "neutral"}
def clasificar_sentimiento(texto):
    """Devuelve (label, score) donde label ∈ {positivo, negativo, neutral}."""
    if not texto or not texto.strip():
        return ("neutral", 0.0)
    r = analizador_sentimiento().predict(texto)
    label = MAPA_SENT.get(r.output, "neutral")
    # score numérico: prob del label ganador, con signo (pos=+, neg=-)
    prob = r.probas.get(r.output, 0.0)
    score = prob if r.output == "POS" else (-prob if r.output == "NEG" else 0.0)
    return (label, round(float(score), 3))


def clasificar_lote(campana_id, lote=200):
    conn = conectar()
    conn.autocommit = False
    cur = conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor)

    # Candidatos registrados de la campaña (con su criterio en bloques).
    cur.execute(f"""
        SELECT c.id AS candidato_id, cr.*
        FROM {SCHEMA}.candidato c
        JOIN {SCHEMA}.candidato_criterio cr ON cr.candidato_id = c.id
        WHERE c.campana_id = %s AND c.activo AND cr.activo
    """, (campana_id,))
    criterios = cur.fetchall()
    if not criterios:
        # Sin criterios no se asigna nada a candidatos: solo avanza la conversación general;
        # lo demás espera en la bandeja hasta que haya criterios.
        print(f"[!] La campaña {campana_id} no tiene candidatos con criterio: solo se procesa la conversación general.")

    # Lote de crudas pendientes.
    cur.execute(f"""
        SELECT id, texto, titulo, autor, url, plataforma, fuente_id, ambito_id,
               fecha_post, followers, likes, retweets, replies, quotes, bookmarks, views, id_externo, props
        FROM {SCHEMA}.mencion_cruda
        WHERE campana_id = %s AND estado = 'pendiente'
          AND (%s OR props->>'conversacion' = 'true')
        ORDER BY id
        LIMIT %s
    """, (campana_id, bool(criterios), lote))
    crudas = cur.fetchall()
    if not crudas:
        print("[i] No hay menciones pendientes.")
        return 0

    n_procesadas = n_validas = n_descartadas = 0
    fechas_tocadas = set()

    for cruda in crudas:
        texto_full = " ".join(filter(None, [cruda["titulo"], cruda["texto"]]))

        # 1) CANDIDATO: si el post ya trae candidato_id (viene de Meta, por cuenta), usarlo directo.
        #    Si no, aplicar el criterio de texto/handle (posts de X/TikTok/YouTube).
        candidato_id = None
        props = cruda.get("props") or {}
        if isinstance(props, str):
            try: props = json.loads(props)
            except Exception: props = {}
        if props.get("candidato_id"):
            candidato_id = props["candidato_id"]  # definido por la cuenta de Meta
        else:
            for crit in criterios:
                cur.execute(
                    f"SELECT (core.post_es_del_candidato(%s, %s, %s)->>'cumple')::boolean AS cumple",
                    (crit["candidato_id"], texto_full, cruda.get("autor")),
                )
                row = cur.fetchone()
                if row and row["cumple"]:
                    candidato_id = crit["candidato_id"]
                    break

        # Conversación general (Onclusive): TODA mención del espacio se analiza, sea o no de un candidato.
        es_conversacion = bool(props.get("conversacion"))

        if candidato_id is None and not es_conversacion:
            # No es de ningún candidato monitoreado → descartar.
            cur.execute(f"""
                UPDATE {SCHEMA}.mencion_cruda
                SET estado='descartado', clasificado_en=now()
                WHERE id=%s
            """, (cruda["id"],))
            n_descartadas += 1
            n_procesadas += 1
            continue

        # 2) SENTIMIENTO (Python, pysentimiento)
        sent_label, sent_score = clasificar_sentimiento(texto_full)

        # 3) TEMA (SQL, palabras clave)
        cur.execute(f"SELECT {SCHEMA}.clasificar_tema(%s, %s) AS tema_id", (campana_id, texto_full))
        tema_id = cur.fetchone()["tema_id"]

        if es_conversacion:
            # A la conversación general, con su candidato si lo menciona (al reclasificar se actualiza).
            cur.execute(f"""
                INSERT INTO {SCHEMA}.conversacion
                  (campana_id, ambito_id, cruda_id, fuente_id, id_externo, plataforma, capa, fecha, autor,
                   titulo, texto, url, followers, alcance, interacciones,
                   sentimiento, sentimiento_label, sentimiento_fuente_label, tema_id, candidato_id,
                   etiquetas, cluster)
                VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s, %s,%s,%s,%s,%s,%s, %s,%s,%s,%s,%s, %s,%s)
                ON CONFLICT (cruda_id) DO UPDATE SET candidato_id = EXCLUDED.candidato_id,
                  sentimiento = EXCLUDED.sentimiento, sentimiento_label = EXCLUDED.sentimiento_label,
                  tema_id = EXCLUDED.tema_id, etiquetas = EXCLUDED.etiquetas, cluster = EXCLUDED.cluster
            """, (
                campana_id, cruda["ambito_id"], cruda["id"], cruda["fuente_id"], cruda["id_externo"],
                cruda["plataforma"], props.get("capa") if props.get("capa") in ("redes", "medios") else "redes",
                cruda["fecha_post"], cruda["autor"], cruda["titulo"], cruda["texto"], cruda["url"], cruda["followers"],
                props.get("reach"), props.get("interacciones"),
                sent_score, sent_label,
                props.get("sentimiento_fuente") if props.get("sentimiento_fuente") in ("positivo", "negativo", "neutral") else None,
                tema_id, candidato_id,
                [str(e) for e in (props.get("etiquetas") or []) if e] or None, props.get("cluster"),
            ))

        if candidato_id is None:
            # Es conversación general pero no de un candidato: no va a sus gráficas.
            cur.execute(f"""
                UPDATE {SCHEMA}.mencion_cruda
                SET estado='descartado', clasificado_en=now()
                WHERE id=%s
            """, (cruda["id"],))
            n_descartadas += 1
            n_procesadas += 1
            continue

        # 4) Insertar en la tabla final (dedup por ambito/fuente/id_externo).
        #    La capa y el sentimiento de la fuente vienen en props (Onclusive: noticias → 'medios';
        #    su tono va aparte del recalculado). Lo demás de props se conserva en la mención.
        capa = props.get("capa") if props.get("capa") in ("redes", "medios") else "redes"
        sent_fuente = props.get("sentimiento_fuente") if props.get("sentimiento_fuente") in ("positivo", "negativo", "neutral") else None
        props_final = {k: v for k, v in props.items() if k not in ("candidato_id", "capa", "sentimiento_fuente", "conversacion")}
        cur.execute(f"""
            INSERT INTO {SCHEMA}.mencion_candidato
              (ambito_id, campana_id, fuente_id, id_externo, plataforma, capa,
               fecha_mencion, texto, titulo, url, autor, followers, likes, retweets, replies,
               quotes, bookmarks, views,
               candidato_id, sentimiento, sentimiento_label, tema_id,
               sentimiento_fuente_label, props,
               es_semilla, created_at)
            VALUES
              (%s,%s,%s,%s,%s,%s,
               %s,%s,%s,%s,%s,%s,%s,%s,%s,
               %s,%s,%s,
               %s,%s,%s,%s,
               %s,%s::jsonb,
               false, now())
            ON CONFLICT (campana_id, fuente_id, id_externo) DO NOTHING
            RETURNING id
        """, (
            cruda["ambito_id"], campana_id, cruda["fuente_id"], cruda["id_externo"],
            cruda["plataforma"], capa, cruda["fecha_post"], cruda["texto"], cruda["titulo"],
            cruda["url"], cruda["autor"], cruda["followers"], cruda["likes"],
            cruda["retweets"], cruda["replies"],
            cruda["quotes"], cruda["bookmarks"], cruda["views"],
            candidato_id, sent_score, sent_label, tema_id,
            sent_fuente, json.dumps(props_final, ensure_ascii=False),
        ))
        ins = cur.fetchone()
        mencion_id = ins["id"] if ins else None

        # 5) Marcar la cruda como procesada.
        cur.execute(f"""
            UPDATE {SCHEMA}.mencion_cruda
            SET estado='procesado', clasificado_en=now(), mencion_id=%s
            WHERE id=%s
        """, (mencion_id, cruda["id"]))

        if cruda["fecha_post"]:
            fechas_tocadas.add(cruda["fecha_post"].date())
        n_validas += 1
        n_procesadas += 1

    conn.commit()

    # 6) Reagregar las tablas diarias del rango tocado (lo que el panel lee).
    if fechas_tocadas:
        cur.execute(f"SELECT {SCHEMA}.monitoreo_agregar(%s, %s, %s)",
                    (campana_id, min(fechas_tocadas), max(fechas_tocadas)))
        conn.commit()

    cur.close()
    conn.close()
    print(f"[✓] Campaña {campana_id}: {n_procesadas} procesadas "
          f"({n_validas} válidas, {n_descartadas} descartadas).")
    return n_procesadas


def clasificar_comentarios(campana_id, lote=500):
    """Pone sentimiento y tema a los COMENTARIOS de mencion_candidato que estén sin clasificar.
    Los comentarios entran directo (heredan el candidato del post padre); solo les falta el análisis."""
    conn = conectar()
    conn.autocommit = False
    cur = conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor)
    cur.execute(f"""
        SELECT id, texto FROM {SCHEMA}.mencion_candidato
        WHERE campana_id=%s AND tipo_mencion='comentario' AND sentimiento_label IS NULL
        ORDER BY id LIMIT %s
    """, (campana_id, lote))
    filas = cur.fetchall()
    if not filas:
        cur.close(); conn.close(); return 0
    n = 0
    fechas = set()
    for f in filas:
        label, score = clasificar_sentimiento(f["texto"])
        cur.execute(f"SELECT {SCHEMA}.clasificar_tema(%s, %s) AS t", (campana_id, f["texto"]))
        tema_id = cur.fetchone()["t"]
        cur.execute(f"""
            UPDATE {SCHEMA}.mencion_candidato
            SET sentimiento=%s, sentimiento_label=%s, tema_id=%s
            WHERE id=%s
        """, (score, label, tema_id, f["id"]))
        n += 1
    conn.commit()
    cur.close(); conn.close()
    print(f"   Comentarios clasificados (sentimiento/tema): {n}")
    return n


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description="Clasificador de menciones del monitoreo digital.")
    ap.add_argument("--campana", type=int, required=True, help="ID de la campaña.")
    ap.add_argument("--lote", type=int, default=200, help="Cuántas menciones procesar por corrida.")
    args = ap.parse_args()
    clasificar_lote(args.campana, args.lote)
