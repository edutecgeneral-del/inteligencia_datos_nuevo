#!/usr/bin/env python3
# carga_dia_completo.py — Barre un DÍA COMPLETO en X, del primer al último segundo,
# partiéndolo en ventanas horarias y paginando cada una hasta agotar. Así se cubre
# el día entero aunque haya alto volumen (la paginación por-día sola no alcanza).
#
# Usa los operadores de X con TIMESTAMP: since:AAAA-MM-DD_HH:MM:SS_UTC until:...
# Uso: ./venv/bin/python carga_dia_completo.py 2026-08-31 [horas_por_ventana]
#
# OJO ZONA HORARIA: X interpreta los timestamps en UTC. Para cubrir el 31 en hora
# de México (UTC-6), el día va de 2026-08-31 06:00 UTC a 2026-09-01 06:00 UTC.
import sys, json, time
from datetime import datetime, timedelta, timezone
import clasificador, socialvault

def barrer_dia(campana_id, dia_str, horas_ventana=2):
    conn = clasificador.conectar(); cur = conn.cursor()
    cur.execute(f"""SELECT props->>'endpoint' FROM {socialvault.SCHEMA}.fuentes
                    WHERE clave='twitter' AND props->>'proveedor'='sociavault'""")
    endpoint = cur.fetchone()[0]
    cur.execute(f"""SELECT cr.nombres FROM {socialvault.SCHEMA}.candidato_criterio cr
                    JOIN {socialvault.SCHEMA}.candidato c ON c.id=cr.candidato_id
                    WHERE c.campana_id=%s AND c.activo AND cr.activo LIMIT 1""", (campana_id,))
    nombres = [n.lstrip("@") for n in cur.fetchone()[0][:5]]

    # El día en hora de México = UTC-6. Inicio: 06:00 UTC de ese día; fin: 06:00 UTC del siguiente.
    d = datetime.strptime(dia_str, "%Y-%m-%d").replace(tzinfo=timezone.utc)
    inicio_utc = d + timedelta(hours=6)          # 00:00 México
    fin_utc = inicio_utc + timedelta(hours=24)   # 24:00 México

    # Construir ventanas
    ventanas = []
    t = inicio_utc
    while t < fin_utc:
        t2 = min(t + timedelta(hours=horas_ventana), fin_utc)
        ventanas.append((t, t2)); t = t2

    print(f"Barriendo {dia_str} (hora México) en {len(ventanas)} ventanas de {horas_ventana}h")
    print(f"Términos: {nombres}")
    print("="*60)

    encolados_total = 0; creditos_total = 0; vistos = set()
    fmt = "%Y-%m-%d_%H:%M:%S_UTC"

    for (ini, fin) in ventanas:
        # Unix timestamp en segundos — formato since_time/until_time (más compatible que since: con hora)
        s = int(ini.timestamp()); u = int(fin.timestamp())
        enc_ventana = 0
        for nombre in nombres:
            q = f'{nombre} since_time:{s} until_time:{u}'
            cursor = None; pagina = 0; sin_nuevos = 0
            while pagina < 200:
                params = {"query": q, "type": "Latest"}
                if cursor: params["cursor"] = cursor
                resp = socialvault.http_sociavault(endpoint, params)
                pagina += 1
                if resp is None: creditos_total += 1; break
                creditos_total += resp.get("credits_used", 1)
                posts = socialvault.parse_twitter(resp)
                if not posts: break
                nuevos = 0
                for post in posts:
                    if post["id_externo"] in vistos: continue
                    vistos.add(post["id_externo"])
                    if not post["texto"]: continue
                    cur.execute(f"SELECT {socialvault.SCHEMA}.mencion_ingerir(%s,%s::jsonb)",
                                (campana_id, json.dumps(post)))
                    r = cur.fetchone()[0]
                    if r and r.get("insertado"): encolados_total += 1; enc_ventana += 1; nuevos += 1
                conn.commit()
                sin_nuevos = sin_nuevos + 1 if nuevos == 0 else 0
                cursor = socialvault._extraer_cursor("twitter", resp)
                if not cursor or sin_nuevos >= 5: break
                time.sleep(0.8)
        hora_mx = (ini - timedelta(hours=6)).strftime("%H:%M")
        print(f"  Ventana {hora_mx} (MX): +{enc_ventana} nuevas")

    print("="*60)
    print(f"TOTAL encolados: {encolados_total} · créditos: {creditos_total}")
    cur.close(); conn.close()

if __name__ == "__main__":
    import argparse
    ap = argparse.ArgumentParser(description="Barre un día completo para una campaña (por su id).")
    ap.add_argument("--campana", type=int, required=True, help="id de la campaña")
    ap.add_argument("dia", help="AAAA-MM-DD")
    ap.add_argument("horas", nargs="?", type=int, default=2)
    a = ap.parse_args()
    barrer_dia(a.campana, a.dia, a.horas)
