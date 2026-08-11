#!/usr/bin/env python3
"""
cargar_ine.py — ETL de resultados FEDERALES del INE (cómputos por casilla) → modelo core.

Script HERMANO de cargar_iecm.py: mismo modelo destino (partido→proceso→eleccion→
candidatura→casilla→resultado_casilla + coaliciones desde catálogo), con la capa de
LECTURA propia del formato INE.

ROBUSTO POR PERFILES DE AÑO: el formato del INE cambia entre elecciones.
  - 2024 (grande): ID_ENTIDAD envuelto ="09", coaliciones con "_", 6 líneas cabecera.
  - 2021 (intermedia, SOLO diputaciones): ID_ESTADO='9' sin envoltorio, coaliciones
    con "-", 5 líneas cabecera, partidos PES/RSP/FXM, LISTA_NOMINAL_CASILLA.
  - 2018 (grande): mismo perfil que 2024 (se ajusta si el archivo difiere).

Ciclo federal mexicano: 2018 y 2024 = Presidencia+Senadurías+Diputaciones (cada 6 años);
2021 = SOLO Diputaciones Federales (intermedia, renueva la Cámara a mitad del sexenio).

Uso:
  python cargar_ine.py --csv PRES_2024.csv    --anio 2024 --tipo presidencia        --entidad 9
  python cargar_ine.py --csv DIP_FED_2021.csv --anio 2021 --tipo diputacion_federal --entidad 9

  --entidad      = clave INE de entidad (CDMX=9). Filtra el CSV nacional.
  --municipio-geo= opcional; enlaza casillas solo a secciones de ese municipio (GAM=5).
                   Omitido: enlaza por (entidad, seccion) a toda la entidad.

Requisitos: pip install pandas psycopg2-binary python-dotenv
Conexión: DATABASE_URL en entorno o .env (pooler Supabase, aws-1 puerto 5432).
"""
import argparse, os, sys, re, hashlib
import pandas as pd

# ════════════════════════════════════════════════════════════════════
# PERFILES POR AÑO — absorben las diferencias de formato del INE.
# ════════════════════════════════════════════════════════════════════
PERFILES = {
    2024: dict(skiprows=6, col_entidad='ID_ENTIDAD', envuelto=True,  sep_coal='_',
               col_lista_nom='LISTA_NOMINAL',         entidad_fmt='02d'),
    2021: dict(skiprows=5, col_entidad='ID_ESTADO',  envuelto=False, sep_coal='-',
               col_lista_nom='LISTA_NOMINAL_CASILLA', entidad_fmt='d'),
    2018: dict(skiprows=5, col_entidad='ID_ESTADO',  envuelto=False, sep_coal='_',
               col_lista_nom='LISTA_NOMINAL_CASILLA', entidad_fmt='d'),
}

META_INE = {
    'CLAVE_CASILLA','CLAVE_ACTA','ID_ENTIDAD','ENTIDAD','ID_ESTADO','NOMBRE_ESTADO',
    'ID_DISTRITO_FEDERAL','DISTRITO_FEDERAL','ID_DISTRITO','NOMBRE_DISTRITO',
    'SECCION','ID_CASILLA','TIPO_CASILLA','EXT_CONTIGUA','CASILLA','NUM_ACTA_IMPRESO',
    'TIPO_ACTA','TOTAL_VOTOS_CALCULADOS','LISTA_NOMINAL','LISTA_NOMINAL_CASILLA',
    'OBSERVACIONES','MECANISMOS_TRASLADO','FECHA_HORA','TOTAL_VOTOS',
    'NUM_VOTOS_VALIDOS','NUM_VOTOS_CAN_NREG','NUM_VOTOS_NULOS',
}

ALIAS_COL_INE = {
    'CANDIDATO/A NO REGISTRADO/A': 'CNR',
    'VOTOS NULOS': 'VN',
    'CANDIDATO/A INDEPENDIENTE': 'CI',
    # 2018 trae nombres largos de partido en vez de siglas
    'MOVIMIENTO CIUDADANO': 'MC',
    'NUEVA ALIANZA': 'NA',
    'ENCUENTRO SOCIAL': 'PES',
    # 2018 trae dos independientes numerados
    'CAND_IND_01': 'CI1',
    'CAND_IND_02': 'CI2',
}

PARTIDOS = {'PAN','PRI','PRD','PVEM','PT','MC','MORENA','FXM','RSP','NA','PES'}
ESPECIALES = {'CNR':'no_registrado', 'VN':'nulo'}
NOMBRE_PARTIDO = {
    'PAN':'Partido Acción Nacional','PRI':'Partido Revolucionario Institucional',
    'PRD':'Partido de la Revolución Democrática','PVEM':'Partido Verde Ecologista de México',
    'PT':'Partido del Trabajo','MC':'Movimiento Ciudadano','MORENA':'Movimiento Regeneración Nacional',
    'FXM':'Fuerza por México','RSP':'Redes Sociales Progresistas','NA':'Nueva Alianza',
    'PES':'Partido Encuentro Solidario',
}
ALIAS_SIGLA = {'MOR':'MORENA'}
CARGO = {
    'presidencia':        'Presidencia de la República',
    'senaduria':          'Senaduría',
    'diputacion_federal': 'Diputación Federal',
}

def sha256_file(path):
    h = hashlib.sha256()
    with open(path,'rb') as f:
        for blk in iter(lambda: f.read(1<<20), b''): h.update(blk)
    return h.hexdigest()

def desenvuelve(s):
    if pd.isna(s): return s
    m = re.match(r'^="?(.*?)"?$', str(s).strip())
    return m.group(1) if m else str(s).strip()

def siglas_de(etiqueta, sep):
    parts = re.split(r'[_-]', etiqueta)
    return {ALIAS_SIGLA.get(s, s) for s in parts}

def pertenece_a_coalicion(etiqueta, partidos_coalicion, sep):
    s = siglas_de(etiqueta, sep)
    return len(s) >= 1 and s.issubset(set(partidos_coalicion))

def clasificar(col, sep):
    if col in PARTIDOS:            return ('partido', col)
    if col in ESPECIALES:         return (ESPECIALES[col], None)
    if col in ('CI','CI1','CI2'): return ('independiente', None)
    if sep in col:
        first = re.split(r'[_-]', col)[0]
        return ('coalicion', ALIAS_SIGLA.get(first, first))
    return ('independiente', None)

def canon_etiqueta(col, sep):
    if sep in col and col not in PARTIDOS and col not in ESPECIALES and col not in ('CI','CI1','CI2'):
        return '_'.join(re.split(r'[_-]', col))
    return col

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--csv", required=True)
    ap.add_argument("--anio", type=int, required=True)
    ap.add_argument("--tipo", required=True,
                    choices=['presidencia','senaduria','diputacion_federal'])
    ap.add_argument("--entidad", type=int, required=True)
    ap.add_argument("--municipio-geo", type=int, default=None)
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args()

    if not os.path.exists(args.csv):
        sys.exit(f"✗ No existe: {args.csv}")
    if args.anio not in PERFILES:
        sys.exit(f"✗ No hay perfil para {args.anio}. Perfiles: {list(PERFILES)}")
    P = PERFILES[args.anio]

    print(f"▸ Leyendo {args.csv} · INE · {args.tipo} {args.anio} (perfil {args.anio})")
    df = pd.read_csv(args.csv, sep='|', skiprows=P['skiprows'], encoding='latin-1',
                     dtype=str, low_memory=False)
    df.columns = [str(c).strip() for c in df.columns]

    ent_col = P['col_entidad']
    if ent_col not in df.columns:
        sys.exit(f"✗ No se encontró columna de entidad {ent_col!r}. Cols: {list(df.columns)[:8]}...")

    for c in [ent_col, 'SECCION', 'ID_CASILLA', 'CLAVE_CASILLA']:
        if c in df.columns:
            df[c] = df[c].apply(desenvuelve) if P['envuelto'] else df[c].astype(str).str.strip()

    print(f"  {len(df)} casillas totales (nacional)")

    ent = format(args.entidad, P['entidad_fmt'])
    df = df[df[ent_col] == ent].copy()
    print(f"  Filtrado {ent_col}={ent}: {len(df)} casillas")
    if len(df) == 0:
        sys.exit(f"✗ Sin filas para entidad {ent}")

    df = df.rename(columns=ALIAS_COL_INE)
    sep = P['sep_coal']
    # descartar columnas basura (Unnamed de pandas por '||' al final del encabezado INE, vacías o sin nombre)
    voto_cols = [c for c in df.columns
                 if c not in META_INE and c and not str(c).startswith('Unnamed')]
    print(f"  {len(voto_cols)} columnas de candidatura: {voto_cols}")

    ln_col = P['col_lista_nom']
    df['SECCION'] = pd.to_numeric(df['SECCION'], errors='coerce').astype('Int64')
    for c in voto_cols + ([ln_col] if ln_col in df.columns else []):
        df[c] = (df[c].astype(str).str.replace(',', '', regex=False)
                 .pipe(pd.to_numeric, errors='coerce').fillna(0).astype(int))

    df['_es_especial'] = df['TIPO_CASILLA'].astype(str).str.upper().str.startswith('S')

    if args.dry_run:
        print("\n▸ DRY-RUN")
        print(f"  Secciones: {df['SECCION'].nunique()}  Casillas (filas): {len(df)}")
        print(f"  Casillas especiales: {int(df['_es_especial'].sum())}")
        tot = {c: int(df[c].sum()) for c in voto_cols}
        print("  Top:", sorted(tot.items(), key=lambda x:-x[1])[:8])
        try:
            from dotenv import load_dotenv; load_dotenv()
            import psycopg2
            dsn = os.environ.get("DATABASE_URL")
            if dsn:
                cn = psycopg2.connect(dsn); cu = cn.cursor()
                cu.execute("""SELECT nombre,partidos FROM core.coalicion_catalogo
                              WHERE entidad=%s AND anio=%s AND ambito='federal'""",(args.entidad,args.anio))
                for nombre,partidos in cu.fetchall():
                    comps=[c for c in voto_cols if pertenece_a_coalicion(c,partidos,sep)]
                    st=sum(int(df[c].sum()) for c in comps)
                    print(f"  Coalición {nombre}: subtotal {st:,} · comps {comps}")
                cu.close(); cn.close()
        except Exception as ex:
            print(f"  (sin preview coaliciones: {ex})")
        print("\n✓ Sin cargar (dry-run).")
        return

    import psycopg2
    from psycopg2.extras import execute_values
    from dotenv import load_dotenv
    load_dotenv()
    dsn = os.environ.get("DATABASE_URL")
    if not dsn: sys.exit("✗ Falta DATABASE_URL")
    conn = psycopg2.connect(dsn); conn.autocommit = False
    cur = conn.cursor()
    try:
        cur.execute("""INSERT INTO core.fuente_dato (organismo,sistema,archivo,nivel,sha256,tamano_bytes,fecha_descarga)
                       VALUES ('INE',%s,%s,'casilla',%s,%s,now()) RETURNING id""",
                    (f"computos{args.anio}", os.path.basename(args.csv),
                     sha256_file(args.csv), os.path.getsize(args.csv)))
        fuente_id = cur.fetchone()[0]

        cur.execute("""INSERT INTO core.proceso_electoral (nombre,anio,ambito,entidad,organismo)
                       VALUES (%s,%s,'federal',NULL,'INE')
                       ON CONFLICT (anio,ambito,coalesce(entidad,0)) DO UPDATE SET nombre=EXCLUDED.nombre
                       RETURNING id""",
                    (f"Proceso Electoral Federal {args.anio}", args.anio))
        proceso_id = cur.fetchone()[0]

        cur.execute("""INSERT INTO core.eleccion (proceso_id,tipo,cargo,entidad)
                       VALUES (%s,%s,%s,%s)
                       ON CONFLICT (proceso_id,tipo,coalesce(entidad,0),coalesce(municipio,0),coalesce(distrito,0))
                       DO UPDATE SET cargo=EXCLUDED.cargo RETURNING id""",
                    (proceso_id, args.tipo, CARGO[args.tipo], args.entidad))
        eleccion_id = cur.fetchone()[0]

        partido_id = {}
        for sig in PARTIDOS:
            if sig in voto_cols:
                cur.execute("""INSERT INTO core.partido (siglas,nombre,ambito)
                               VALUES (%s,%s,'nacional')
                               ON CONFLICT (siglas,coalesce(entidad,0)) DO UPDATE SET nombre=EXCLUDED.nombre
                               RETURNING id""", (sig, NOMBRE_PARTIDO.get(sig)))
                partido_id[sig] = cur.fetchone()[0]

        cand_id = {}
        for c in voto_cols:
            tipo, principal = clasificar(c, sep)
            etq = canon_etiqueta(c, sep)
            pid = partido_id.get(principal) if principal else None
            coal = etq if tipo == 'coalicion' else None
            cur.execute("""INSERT INTO core.candidatura (eleccion_id,etiqueta,tipo,partido_id,coalicion)
                           VALUES (%s,%s,%s,%s,%s)
                           ON CONFLICT (eleccion_id,etiqueta) DO UPDATE SET tipo=EXCLUDED.tipo
                           RETURNING id""", (eleccion_id, etq, tipo, pid, coal))
            cand_id[c] = cur.fetchone()[0]

        cur.execute("""SELECT nombre, siglas, partidos FROM core.coalicion_catalogo
                       WHERE entidad=%s AND anio=%s AND ambito='federal' ORDER BY nombre""",
                    (args.entidad, args.anio))
        n_coal, n_comp = 0, 0
        for nombre, siglas, partidos in cur.fetchall():
            comps = [c for c in voto_cols if pertenece_a_coalicion(c, partidos, sep)]
            if not comps: continue
            cur.execute("""INSERT INTO core.coalicion (eleccion_id,nombre,siglas,partidos)
                           VALUES (%s,%s,%s,%s)
                           ON CONFLICT (eleccion_id,nombre)
                           DO UPDATE SET siglas=EXCLUDED.siglas, partidos=EXCLUDED.partidos
                           RETURNING id""", (eleccion_id, nombre, siglas, partidos))
            coalicion_id = cur.fetchone()[0]; n_coal += 1
            cur.execute("DELETE FROM core.coalicion_componente WHERE coalicion_id=%s", (coalicion_id,))
            for c in comps:
                cur.execute("""INSERT INTO core.coalicion_componente (coalicion_id,candidatura_id)
                               VALUES (%s,%s) ON CONFLICT (candidatura_id) DO NOTHING""",
                            (coalicion_id, cand_id[c]))
                n_comp += 1

        if args.municipio_geo is not None:
            cur.execute("SELECT seccion, id FROM geo.secciones WHERE entidad=%s AND municipio=%s",
                        (args.entidad, args.municipio_geo))
        else:
            cur.execute("SELECT seccion, id FROM geo.secciones WHERE entidad=%s", (args.entidad,))
        secc_map = {int(s): i for s, i in cur.fetchall()}
        print(f"  {len(secc_map)} secciones en geo para enlazar")

        cur.execute("DELETE FROM core.casilla WHERE eleccion_id=%s", (eleccion_id,))
        df['_clave'] = df['CLAVE_CASILLA'].apply(desenvuelve) if P['envuelto'] else df['CLAVE_CASILLA'].astype(str)
        agg = {c: 'sum' for c in voto_cols}
        agg[ln_col] = 'max'
        agg['TIPO_CASILLA'] = 'first'
        agg['_es_especial'] = 'first'
        grp = df.groupby(['SECCION','_clave'], dropna=False).agg(agg).reset_index()

        n_cas, n_res, sin_geo = 0, 0, 0
        for _, row in grp.iterrows():
            secc = int(row['SECCION']) if pd.notna(row['SECCION']) else None
            sid = secc_map.get(secc)
            if sid is None: sin_geo += 1
            tc = str(row['TIPO_CASILLA'])
            tipo_cas = tc[0] if tc and tc[0].isalpha() else tc
            cur.execute("""INSERT INTO core.casilla
                           (eleccion_id,seccion_id,seccion_num,tipo_casilla,clave_casilla,lista_nominal,es_especial)
                           VALUES (%s,%s,%s,%s,%s,%s,%s)
                           ON CONFLICT (eleccion_id,seccion_num,clave_casilla)
                           DO UPDATE SET lista_nominal=EXCLUDED.lista_nominal
                           RETURNING id""",
                        (eleccion_id, sid, secc, tipo_cas, str(row['_clave']),
                         int(row[ln_col]), bool(row['_es_especial'])))
            casilla_id = cur.fetchone()[0]; n_cas += 1
            filas = [(casilla_id, cand_id[c], int(row[c]), fuente_id)
                     for c in voto_cols if int(row[c]) > 0]
            if filas:
                execute_values(cur, """INSERT INTO core.resultado_casilla (casilla_id,candidatura_id,votos,fuente_id)
                                       VALUES %s ON CONFLICT (casilla_id,candidatura_id) DO UPDATE SET votos=EXCLUDED.votos""", filas)
                n_res += len(filas)

        conn.commit()
        print(f"✓ Cargado: proceso={proceso_id} eleccion={eleccion_id} ({args.tipo} {args.anio})")
        print(f"  {n_cas} casillas ({sin_geo} sin enlace geo), {n_res} resultados, {len(cand_id)} candidaturas")
        print(f"  {n_coal} coaliciones sembradas, {n_comp} componentes asociados")
    except Exception as e:
        conn.rollback(); sys.exit(f"✗ Error, rollback: {e}")
    finally:
        cur.close(); conn.close()

if __name__ == "__main__":
    main()
