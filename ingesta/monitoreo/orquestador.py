#!/usr/bin/env python3
"""
orquestador.py — Punto de entrada de la ingesta de monitoreo digital.

Es lo que el CRON llama (el "latido"). No decide él cuándo corre cada campaña:
pregunta a la base (core.ingesta_pendientes) qué campañas tienen su próxima corrida vencida
según SU frecuencia configurada. Para cada una:
    1. socialvault.buscar_y_encolar(campana)  → trae posts y los mete a staging
    2. clasificador.clasificar_lote(campana)  → clasifica candidato/sentimiento/tema
    3. core.ingesta_marcar_corrida(campana)   → registra la corrida y calcula la próxima
Además, ciclos aparte con su propia frecuencia: Meta, Onclusive (core.onclusive_pendientes) y temas.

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
import socialvault    # cliente de Social Vault (X, TikTok, YouTube por menciones)
import meta           # cliente de Meta (Facebook, Instagram por cuentas)
import onclusive      # cliente de Onclusive Social (todas las redes; X llega sin texto)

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
        print("[i] Ninguna campaña de menciones por correr en este ciclo.")
    else:
        for c in pendientes:
            campana = c["campana_id"]
            print(f"── Campaña {campana} ──")
            try:
                n_traidos = socialvault.buscar_y_encolar(
                    campana,
                    c.get("plataformas") or ["x", "tiktok", "youtube"],
                    c.get("max_posts", 100),
                    c.get("ventana_horas", 24),
                )
                print(f"   Social Vault: {n_traidos} posts encolados.")
                clasificador.clasificar_lote(campana, lote=c.get("max_posts", 200))
                marcar_corrida(campana, True, f"OK · {n_traidos} traídos")
            except Exception as e:
                print(f"   [✗] Error en campaña {campana}: {e}")
                marcar_corrida(campana, False, str(e)[:500])

    # ── META (Facebook/Instagram) — ciclo aparte, con su propia frecuencia ──
    correr_meta(forzar)
    # ── ONCLUSIVE — ciclo aparte, con la frecuencia de su conexión (core.onclusive_config) ──
    correr_onclusive(forzar)
    # ── BANDEJA — lo que quedó pendiente (p. ej. reclasificar al cambiar criterios) ──
    correr_bandeja(forzar)
    # ── CONVERSACIÓN GENERAL — taxonomía y temas que surgen solos, una vez al día por campaña ──
    correr_conversacion(forzar)
    correr_temas(forzar)


def meta_pendientes(forzar=None):
    conn = clasificador.conectar()
    cur = conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor)
    if forzar:
        cur.execute(f"SELECT campana_id, ventana_horas FROM {SCHEMA}.ingesta_config WHERE campana_id=%s AND meta_activo", (forzar,))
    else:
        cur.execute(f"SELECT * FROM {SCHEMA}.ingesta_meta_pendientes()")
    filas = cur.fetchall(); cur.close(); conn.close()
    return filas


def correr_meta(forzar=None):
    pendientes = meta_pendientes(forzar)
    if not pendientes:
        return
    for c in pendientes:
        campana = c["campana_id"]
        print(f"── Meta · Campaña {campana} ──")
        try:
            n = meta.buscar_y_encolar(campana, c.get("ventana_horas", 24))
            print(f"   Meta: {n} posts encolados.")
            clasificador.clasificar_lote(campana, lote=500)
            # Comentarios: voz del público sobre los posts propios de la campaña (filtrados en memoria)
            import comentarios
            comentarios.traer_comentarios(campana)
            clasificador.clasificar_comentarios(campana)
            conn = clasificador.conectar(); cur = conn.cursor()
            cur.execute(f"SELECT {SCHEMA}.ingesta_meta_marcar(%s, %s, %s)", (campana, True, f"OK · {n}"))
            conn.commit(); cur.close(); conn.close()
        except Exception as e:
            print(f"   [✗] Error Meta campaña {campana}: {e}")
            conn = clasificador.conectar(); cur = conn.cursor()
            cur.execute(f"SELECT {SCHEMA}.ingesta_meta_marcar(%s, %s, %s)", (campana, False, str(e)[:300]))
            conn.commit(); cur.close(); conn.close()


def onclusive_pendientes(forzar=None):
    conn = clasificador.conectar(); cur = conn.cursor()
    if forzar:
        cur.execute(f"SELECT campana_id FROM {SCHEMA}.onclusive_config WHERE campana_id=%s AND activo AND topic_id IS NOT NULL", (forzar,))
    else:
        cur.execute(f"SELECT campana_id FROM {SCHEMA}.onclusive_pendientes()")
    filas = [r[0] for r in cur.fetchall()]; cur.close(); conn.close()
    return filas


def correr_onclusive(forzar=None):
    """Trae de Onclusive a la bandeja y clasifica con los criterios de cada candidato."""
    for campana in onclusive_pendientes(forzar):
        print(f"── Onclusive · Campaña {campana} ──")
        try:
            n, dup, omit, ultima, nx, desde = onclusive.buscar_y_encolar(campana)
            # Clasificar todo lo pendiente (en lotes; tope para no quedarse en un ciclo eterno).
            for _ in range(200):
                if not clasificador.clasificar_lote(campana, lote=500):
                    break
            # Subcampañas (tracker): X por el filtro de Onclusive y asignación de lo nuevo.
            try:
                onclusive.subcampanas(campana, desde=desde)
            except Exception as e:
                print(f"   [!] Subcampañas campaña {campana}: {e}")
            onclusive.marcar(campana, True, f"OK · {n} nuevas · {dup} ya estaban · {nx} de X", ultima)
        except Exception as e:
            print(f"   [✗] Error Onclusive campaña {campana}: {e}")
            try:
                onclusive.marcar(campana, False, str(e)[:300])
            except Exception as e2:
                print(f"   [✗] No se pudo registrar el error: {e2}")


def correr_bandeja(forzar=None):
    """Clasifica lo pendiente en la bandeja de cada campaña (por su id), venga de donde venga.
    Al guardar criterios, lo descartado de la campaña vuelve a 'pendiente' y aquí se revisa otra vez."""
    conn = clasificador.conectar(); cur = conn.cursor()
    if forzar:
        cur.execute(f"SELECT DISTINCT campana_id FROM {SCHEMA}.mencion_cruda WHERE estado='pendiente' AND campana_id=%s", (forzar,))
    else:
        cur.execute(f"SELECT DISTINCT campana_id FROM {SCHEMA}.mencion_cruda WHERE estado='pendiente'")
    campanas = [r[0] for r in cur.fetchall()]; cur.close(); conn.close()
    for campana in campanas:
        print(f"── Bandeja · Campaña {campana} ──")
        try:
            hubo = 0
            for _ in range(200):   # en lotes; tope para no quedarse en un ciclo eterno
                n = clasificador.clasificar_lote(campana, lote=500)
                if not n:
                    break
                hubo += n
            if hubo:   # lo reclasificado puede entrar o salir de subcampañas (por texto)
                conn = clasificador.conectar(); cur = conn.cursor()
                cur.execute(f"SELECT {clasificador.SCHEMA}.subcampana_asignar(%s)", (campana,))
                conn.commit(); cur.close(); conn.close()
        except Exception as e:
            print(f"   [✗] Error clasificando la bandeja de la campaña {campana}: {e}")


def correr_conversacion(forzar=None):
    """Lanza conversacion_temas.py (BERTopic, pesado) como subproceso, solo si alguna campaña lo necesita."""
    import subprocess, os
    conn = clasificador.conectar(); cur = conn.cursor()
    cur.execute(f"""SELECT DISTINCT c.campana_id FROM {SCHEMA}.conversacion c
                    LEFT JOIN {SCHEMA}.conversacion_corrida r ON r.campana_id = c.campana_id
                    WHERE (r.ultima IS NULL OR r.ultima < now() - interval '23 hours')
                      AND (%s::int IS NULL OR c.campana_id = %s::int)""", (forzar, forzar))
    pendientes = [r[0] for r in cur.fetchall()]; cur.close(); conn.close()
    if not pendientes:
        return
    aqui = os.path.dirname(os.path.abspath(__file__))
    py = os.path.join(aqui, "venv", "bin", "python")
    if not os.path.exists(py): py = "python3"
    for campana in pendientes:
        try:
            subprocess.run([py, os.path.join(aqui, "conversacion_temas.py"), "--campana", str(campana)], check=False, timeout=1800)
        except Exception as e:
            print(f"   [✗] Error conversación general campaña {campana}: {e}")


def correr_temas(forzar=None):
    """Topic modeling (BERTopic) — cadencia diaria decidida por la base.
    Se corre como SUBPROCESO con --cron para no cargar el orquestador con ML pesado
    (BERTopic/Model2Vec) en cada ciclo de 5 min."""
    import subprocess, os
    # ¿alguna campaña pendiente de temas? (consulta ligera antes de lanzar el subproceso)
    conn = clasificador.conectar(); cur = conn.cursor()
    if forzar:
        cur.execute(f"SELECT campana_id FROM {SCHEMA}.ingesta_config WHERE campana_id=%s AND temas_activo", (forzar,))
    else:
        cur.execute(f"SELECT campana_id FROM {SCHEMA}.ingesta_temas_pendientes()")
    pendientes = cur.fetchall(); cur.close(); conn.close()
    if not pendientes:
        return
    print(f"── Topic modeling · {len(pendientes)} campaña(s) pendiente(s) ──")
    ruta = os.path.join(os.path.dirname(os.path.abspath(__file__)), "clasificador_temas.py")
    py = os.path.join(os.path.dirname(os.path.abspath(__file__)), "venv", "bin", "python")
    if not os.path.exists(py): py = "python3"
    try:
        # --cron corre todas las pendientes y marca cada corrida
        subprocess.run([py, ruta, "--cron"], check=False, timeout=1800)
    except Exception as e:
        print(f"   [✗] Error topic modeling: {e}")


def candado():
    """Una sola corrida a la vez: el cron lanza una cada 5 min y una corrida larga (p. ej. la primera
    carga de Onclusive, miles de menciones por clasificar) no debe encimarse con la siguiente."""
    import fcntl
    f = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "orquestador.lock"), "w")
    try:
        fcntl.flock(f, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except BlockingIOError:
        print("[i] Otra corrida del orquestador sigue en curso; esta se salta.")
        raise SystemExit(0)
    return f   # mantener abierto mientras dura la corrida


if __name__ == "__main__":
    _lock = candado()
    ap = argparse.ArgumentParser(description="Orquestador de ingesta de monitoreo digital.")
    ap.add_argument("--forzar", type=int, help="Forzar una campaña aunque no le toque (pruebas).")
    args = ap.parse_args()
    correr(args.forzar)
