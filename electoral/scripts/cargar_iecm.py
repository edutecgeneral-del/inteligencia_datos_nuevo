#!/usr/bin/env python3
"""
cargar_iecm.py — ETL de resultados electorales del IECM (CDMX) → modelo normalizado.

Carga un .xls del IECM (Sistema de Estadística de Resultados, hoja ResultadosCasillas)
al modelo core: partido → proceso_electoral → eleccion → candidatura → casilla →
resultado_casilla, registrando la fuente en core.fuente_dato.

Diseñado para el formato del IECM 2021 (alcaldías, nivel casilla), parametrizable por
demarcación. Multi-municipio: enlaza cada casilla a geo.secciones por (entidad, sección).

Uso:
  python cargar_iecm.py --xls bd2021alccas.xls --anio 2021 \
      --entidad 9 --clave-dem 5 --municipio-geo 5 [--dry-run]

  --clave-dem     = CLAVE_DEM del IECM a cargar (GAM=5). Omitir para TODA la CDMX.
  --municipio-geo = clave de municipio en geo.secciones (GAM=5). Si se omite, usa --clave-dem.

Requisitos: pip install pandas xlrd psycopg2-binary python-dotenv
Conexión: DATABASE_URL en entorno o .env (pooler Supabase).
"""
import argparse, os, sys, re, hashlib
import pandas as pd

# ════════════════════════════════════════════════════════════════════
# PERFILES POR AÑO — el formato del .xls del IECM cambia entre elecciones.
# Cada perfil define los NOMBRES de columna meta de ese año (que difieren)
# y las columnas a EXCLUIR (subtotales que no son votos de candidatura).
# La hoja por defecto también cambia; se puede sobreescribir con --hoja.
# ════════════════════════════════════════════════════════════════════
PERFILES = {
    2018: {
        'hoja': 'bd2018alccas',
        'col_clave_dem': 'CLAVE_DEM',
        'col_seccion':   'SECCIÓN',
        'col_casilla':   'CAS',          # tipo+num de casilla (B1,C1,S1...)
        'col_tipo_cas':  'CAS',          # 2018 no trae TIPO separado; se deriva de CAS
        'col_lista_nom': 'LN',
        # meta = NO son votos de candidatura (se excluyen del conteo)
        'meta': ['CLAVE_DEM','DEM','DTTO_LOC','CIRCUNSCRIPCION','SECCIÓN','CAS','VT','LN',
                 'VOTACION_TOTAL_PT_MOR_PES','VOTACION_TOTAL_PAN_PRD_MC'],
    },
    2021: {
        'hoja': 'ResultadosCasillas',
        'col_clave_dem': 'CLAVE_DEM',
        'col_seccion':   'SECCIÓN',
        'col_casilla':   'CASILLA',
        'col_tipo_cas':  'TIPO_CASILLA',
        'col_lista_nom': 'LISTA NOMINAL',
        'meta': ['DISTRITO_LOCAL','CLAVE_DEM','DEMARCACIÓN TERRITORIAL','SECCIÓN','TIPO_CASILLA',
                 'ID_CASILLA','EXT_CONTIGUA','CASILLA','VOTACIÓN TOTAL','LISTA NOMINAL'],
    },
    2024: {
        'hoja': 'Casilla electoral',
        'header': 8,                     # los encabezados reales están en la fila 8 (0-based)
        'col_clave_dem': 'Clave demarcación territorial',
        'col_seccion':   'Sección electoral',
        'col_casilla':   'Casilla electoral',   # trae la clave completa: B, C01, C02...
        'col_tipo_cas':  'Casilla electoral',   # tipo = 1ª letra (B/C/S/V)
        'col_lista_nom': 'Lista nominal',
        # Renombra columnas especiales de nombre largo a las siglas canónicas
        # antes de clasificar (así CNR/VN se detectan igual que en 2018/2021).
        'alias_col': {'Votos candidatos no registrados': 'CNR', 'Votos nulos': 'VN'},
        # meta = NO son votos de candidatura. 2024 NO trae columnas VOTACION_TOTAL_* de coalición.
        'meta': ['Distrito electoral local','Clave demarcación territorial','Demarcación territorial',
                 'Sección electoral','Casilla electoral','Votos totales','Lista nominal'],
    },
}

# ════════════════════════════════════════════════════════════════════
# PERFILES DE DIPUTACIÓN LOCAL (MR) — el archivo dmrcas del IECM.
# Estructura casi idéntica a alcaldía pero: (a) trae columna de DISTRITO LOCAL
# que hay que excluir del conteo, (b) coaliciones distintas (algunas específicas
# de un distrito, ej. PRD_MC_DTTO5 en 2018), (c) candidatos independientes con
# siglas idiosincráticas (iniciales del nombre) que clasificar() detecta solo.
# La clave: el enlace a geo es por SECCIÓN (como en federales), no por demarcación.
# ════════════════════════════════════════════════════════════════════
PERFILES_DIP = {
    2018: {
        'hoja': 'bd2018dmrcas',
        'col_clave_dem': 'CLAVE_DEM',
        'col_seccion':   'SECCIÓN',
        'col_casilla':   'CAS',
        'col_tipo_cas':  'CAS',
        'col_lista_nom': 'LN',
        # meta: claves territoriales + subtotales de coalición (VOTACION_TOTAL_*) + totales
        'meta': ['CLAVE_DEM','DEM','DTTO_LOC','SECCIÓN','CAS','VT','LN',
                 'VOTACION_TOTAL_PT_MOR_PES','VOTACION_TOTAL_PRD_MC_DTTO5','VOTACION_TOTAL_PAN_PRD_MC'],
    },
    2021: {
        'hoja': 'ResultadosCasillas',
        'col_clave_dem': 'CLAVE_DEM',
        'col_seccion':   'SECCIÓN',
        'col_casilla':   'CASILLA',
        'col_tipo_cas':  'TIPO_CASILLA',
        'col_lista_nom': 'LISTA NOMINAL',
        'meta': ['DISTRITO_LOCAL','CLAVE_DEM','DEMARCACIÓN TERRITORIAL','SECCIÓN','TIPO_CASILLA',
                 'ID_CASILLA','EXT_CONTIGUA','CASILLA','VOTACIÓN TOTAL','LISTA NOMINAL'],
    },
    2024: {
        'hoja': 'Casilla electoral',
        'header': 8,
        'col_clave_dem': 'Clave demarcación territorial',
        'col_seccion':   'Sección electoral',
        'col_casilla':   'Casilla',
        'col_tipo_cas':  'Casilla',
        'col_lista_nom': 'Lista nominal',
        'alias_col': {'Votos candidatos no registrados': 'CNR', 'Votos nulos': 'VN',
                      'CAND_IND1': 'CI1'},
        'meta': ['Distrito electoral local','Clave demarcación territorial','Demarcación territorial',
                 'Sección electoral','Casilla','Votos totales','Lista nominal'],
    },
}

# NOTA: el catálogo de coaliciones ya NO vive aquí — está en la tabla
# core.coalicion_catalogo, indexado por (entidad, anio) para soportar
# multi-estado. El ETL lo LEE de la base al cargar. Agregar la coalición
# de un estado/año nuevo = INSERT en esa tabla, sin tocar este script.

PARTIDOS = {'PAN','PRI','PRD','PVEM','PT','MC','MORENA','ELIGE','PES','RSP','FXM',
            'NA','PH','PANAL','PSD','PES2018'}  # históricos de 2018 incluidos
ESPECIALES = {'CNR':'no_registrado', 'VN':'nulo'}
NOMBRE_PARTIDO = {
    'PAN':'Partido Acción Nacional','PRI':'Partido Revolucionario Institucional',
    'PRD':'Partido de la Revolución Democrática','PVEM':'Partido Verde Ecologista de México',
    'PT':'Partido del Trabajo','MC':'Movimiento Ciudadano','MORENA':'Movimiento Regeneración Nacional',
    'ELIGE':'Partido Equidad, Libertad y Género','PES':'Partido Encuentro Solidario',
    'RSP':'Redes Sociales Progresistas','FXM':'Fuerza por México',
    'NA':'Nueva Alianza','PH':'Partido Humanista','PANAL':'Nueva Alianza',
}

def sha256_file(path):
    h = hashlib.sha256()
    with open(path,'rb') as f:
        for blk in iter(lambda: f.read(1<<20), b''):
            h.update(blk)
    return h.hexdigest()

# Alias de siglas que aparecen abreviadas en coaliciones (varían por año)
ALIAS_SIGLA = {'MOR':'MORENA'}

def clasificar(col):
    """Devuelve (tipo, partido_principal) para una columna de voto.
    El principal se normaliza vía ALIAS_SIGLA (ej. MOR→MORENA en coaliciones 2018)."""
    if col in PARTIDOS:      return ('partido', col)
    if col in ESPECIALES:    return (ESPECIALES[col], None)
    if '_' in col:                                       # coalición
        primero = col.split('_')[0]
        return ('coalicion', ALIAS_SIGLA.get(primero, primero))  # principal = primero (normalizado)
    return ('independiente', None)  # candidatos sin partido (iniciales: GGA, ROP...)

def siglas_de(etiqueta):
    """Descompone la etiqueta de una candidatura en el conjunto de siglas que la forman,
    normalizando alias (MOR→MORENA). 'PVEM_PT_MORENA' → {PVEM,PT,MORENA}; 'MORENA' → {MORENA}."""
    return {ALIAS_SIGLA.get(s, s) for s in etiqueta.split('_')}

def pertenece_a_coalicion(etiqueta, partidos_coalicion):
    """True si la candidatura pertenece a la coalición: es un partido o combinación cuyas
    siglas están TODAS dentro del conjunto de la coalición, y al menos una sigla coincide.
    Excluye especiales (CNR/VN) e independientes (que no descomponen en siglas de partido)."""
    s = siglas_de(etiqueta)
    pc = set(partidos_coalicion)
    return len(s) >= 1 and s.issubset(pc)

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--xls", required=True)
    ap.add_argument("--anio", type=int, required=True)
    ap.add_argument("--tipo", default="alcaldia",
                    choices=["alcaldia","diputacion_local"],
                    help="tipo de elección local (default: alcaldia)")
    ap.add_argument("--entidad", type=int, default=9)
    ap.add_argument("--clave-dem", type=int, help="CLAVE_DEM IECM a cargar (GAM=5). Omitir=toda CDMX")
    ap.add_argument("--municipio-geo", type=int, help="clave municipio en geo.secciones (default=clave-dem). Para diputación local, omitir: enlaza por sección en toda la entidad")
    ap.add_argument("--hoja", default=None, help="sobreescribe la hoja del perfil del año")
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args()

    if not os.path.exists(args.xls):
        sys.exit(f"✗ No existe: {args.xls}")

    # Elegir el conjunto de perfiles según el tipo de elección
    perfiles = PERFILES_DIP if args.tipo == 'diputacion_local' else PERFILES
    if args.anio not in perfiles:
        sys.exit(f"✗ Sin perfil {args.tipo} para el año {args.anio}. "
                 f"Años: {sorted(perfiles)}. Revisa el formato del .xls.")

    P = perfiles[args.anio]
    hoja = args.hoja or P['hoja']
    # Para diputación local el enlace es por sección en toda la entidad (no por municipio);
    # muni_geo queda None y el paso 6 usa la entidad completa.
    muni_geo = args.municipio_geo if args.municipio_geo is not None else args.clave_dem

    print(f"▸ Leyendo {args.xls} · hoja {hoja} · perfil {args.anio}")
    df = pd.read_excel(args.xls, sheet_name=hoja, header=P.get('header', 0))
    df.columns = [str(c).strip() for c in df.columns]
    # Renombrar columnas especiales de nombre largo a siglas canónicas (si el perfil lo define)
    if P.get('alias_col'):
        df = df.rename(columns=P['alias_col'])
    # Descartar filas sin clave de demarcación (encabezados/pies/vacías del formato)
    df = df[df[P['col_clave_dem']].notna()].copy()
    print(f"  {len(df)} casillas totales")

    # Validar que las columnas del perfil existen (detecta formato inesperado a tiempo)
    faltan = [P[k] for k in ('col_clave_dem','col_seccion','col_casilla','col_lista_nom')
              if P[k] not in df.columns]
    if faltan:
        sys.exit(f"✗ El .xls no tiene las columnas esperadas del perfil {args.anio}: {faltan}\n"
                 f"  Columnas presentes: {list(df.columns)}")

    if args.clave_dem is not None:
        col = pd.to_numeric(df[P['col_clave_dem']], errors='coerce')
        df = df[col == args.clave_dem].copy()
        print(f"  Filtrado {P['col_clave_dem']}={args.clave_dem}: {len(df)} casillas")

    voto_cols = [c for c in df.columns if c not in P['meta']]
    print(f"  {len(voto_cols)} columnas de candidatura")

    # Normaliza numéricos
    df[P['col_seccion']] = pd.to_numeric(df[P['col_seccion']], errors='coerce').astype('Int64')
    for c in voto_cols + [P['col_lista_nom']]:
        df[c] = pd.to_numeric(df[c], errors='coerce').fillna(0).astype(int)

    if args.dry_run:
        print("\n▸ DRY-RUN")
        print(f"  Secciones: {df[P['col_seccion']].nunique()}  Casillas: {len(df)}")
        tot = {c: int(df[c].sum()) for c in voto_cols}
        top = sorted(tot.items(), key=lambda x:-x[1])[:6]
        print("  Top candidaturas por voto:", top)
        print("  Clasificación de columnas:")
        for c in voto_cols:
            t,p = clasificar(c)
            print(f"    {c:16s} → {t:14s} principal={p}")
        # Preview de coaliciones (lee el catálogo de la base si hay conexión)
        try:
            import psycopg2
            from dotenv import load_dotenv
            load_dotenv()
            dsn = os.environ.get("DATABASE_URL")
            if dsn:
                cn = psycopg2.connect(dsn); cu = cn.cursor()
                cu.execute("""SELECT nombre, partidos FROM core.coalicion_catalogo
                              WHERE entidad=%s AND anio=%s ORDER BY nombre""",
                           (args.entidad, args.anio))
                catalogo = cu.fetchall(); cu.close(); cn.close()
                if catalogo:
                    print("  Coaliciones del catálogo (subtotal AMPLIO = VOTACION_TOTAL del acta):")
                    for nombre, partidos in catalogo:
                        comps = [c for c in voto_cols if pertenece_a_coalicion(c, partidos)]
                        subtotal = sum(int(df[c].sum()) for c in comps)
                        print(f"    {nombre:26s} [{'+'.join(partidos)}]  subtotal: {subtotal:,}")
                        print(f"      componentes: {comps}")
                else:
                    print(f"  (sin coaliciones en catálogo para entidad={args.entidad} anio={args.anio})")
            else:
                print("  (dry-run sin DATABASE_URL: no se muestra preview de coaliciones)")
        except Exception as e:
            print(f"  (no se pudo leer catálogo de coaliciones: {e})")
        print("\n✓ Sin cargar (dry-run).")
        return

    # --- Carga ---
    import psycopg2
    from psycopg2.extras import execute_values
    from dotenv import load_dotenv
    load_dotenv()
    dsn = os.environ.get("DATABASE_URL")
    if not dsn: sys.exit("✗ Falta DATABASE_URL")
    conn = psycopg2.connect(dsn); conn.autocommit = False
    cur = conn.cursor()
    try:
        # 1) fuente_dato
        cur.execute("""INSERT INTO core.fuente_dato (organismo,sistema,archivo,nivel,sha256,tamano_bytes,fecha_descarga)
                       VALUES ('IECM',%s,%s,'casilla',%s,%s,now()) RETURNING id""",
                    (f"estadisticaresultadospelo{args.anio}", os.path.basename(args.xls),
                     sha256_file(args.xls), os.path.getsize(args.xls)))
        fuente_id = cur.fetchone()[0]

        # 2) proceso_electoral (local, entidad)
        cur.execute("""INSERT INTO core.proceso_electoral (nombre,anio,ambito,entidad,organismo)
                       VALUES (%s,%s,'local',%s,'IECM')
                       ON CONFLICT (anio,ambito,coalesce(entidad,0)) DO UPDATE SET nombre=EXCLUDED.nombre
                       RETURNING id""",
                    (f"Proceso Electoral Local {args.anio} CDMX", args.anio, args.entidad))
        proceso_id = cur.fetchone()[0]

        # 3) eleccion — parametrizada por tipo.
        #    Alcaldía: por municipio (demarcación). Diputación local: por entidad
        #    (se agrega por distrito local, que sale de geo.secciones al analizar; el
        #    dato de casilla es de toda la CDMX, una sola elección diputacion_local/año).
        if args.tipo == 'diputacion_local':
            cur.execute("""INSERT INTO core.eleccion (proceso_id,tipo,cargo,entidad,municipio)
                           VALUES (%s,'diputacion_local','Diputación Local',%s,NULL)
                           ON CONFLICT (proceso_id,tipo,coalesce(entidad,0),coalesce(municipio,0),coalesce(distrito,0))
                           DO UPDATE SET cargo=EXCLUDED.cargo RETURNING id""",
                        (proceso_id, args.entidad))
        else:
            cur.execute("""INSERT INTO core.eleccion (proceso_id,tipo,cargo,entidad,municipio)
                           VALUES (%s,'alcaldia','Alcaldía',%s,%s)
                           ON CONFLICT (proceso_id,tipo,coalesce(entidad,0),coalesce(municipio,0),coalesce(distrito,0))
                           DO UPDATE SET cargo=EXCLUDED.cargo RETURNING id""",
                        (proceso_id, args.entidad, muni_geo))
        eleccion_id = cur.fetchone()[0]

        # 4) partidos (upsert por sigla nacional)
        partido_id = {}
        for sig in PARTIDOS:
            if sig in voto_cols:
                cur.execute("""INSERT INTO core.partido (siglas,nombre,ambito)
                               VALUES (%s,%s,'nacional')
                               ON CONFLICT (siglas,coalesce(entidad,0)) DO UPDATE SET nombre=EXCLUDED.nombre
                               RETURNING id""", (sig, NOMBRE_PARTIDO.get(sig)))
                partido_id[sig] = cur.fetchone()[0]

        # 5) candidaturas (una por columna de voto)
        cand_id = {}
        for c in voto_cols:
            tipo, principal = clasificar(c)
            pid = partido_id.get(principal) if principal else None
            coal = c if tipo == 'coalicion' else None
            cur.execute("""INSERT INTO core.candidatura (eleccion_id,etiqueta,tipo,partido_id,coalicion)
                           VALUES (%s,%s,%s,%s,%s)
                           ON CONFLICT (eleccion_id,etiqueta) DO UPDATE SET tipo=EXCLUDED.tipo
                           RETURNING id""", (eleccion_id, c, tipo, pid, coal))
            cand_id[c] = cur.fetchone()[0]

        # 5b) coaliciones (catálogo declarativo en core.coalicion_catalogo) — automático.
        #     Se LEE de la base por (entidad, anio). Detección: una candidatura
        #     pertenece a la coalición si todas sus siglas ⊆ partidos. Idempotente.
        cur.execute("""SELECT nombre, siglas, partidos FROM core.coalicion_catalogo
                       WHERE entidad=%s AND anio=%s ORDER BY nombre""",
                    (args.entidad, args.anio))
        catalogo = cur.fetchall()
        n_coal, n_comp = 0, 0
        for nombre, siglas, partidos in catalogo:
            comps = [c for c in voto_cols if pertenece_a_coalicion(c, partidos)]
            if not comps:
                continue
            cur.execute("""INSERT INTO core.coalicion (eleccion_id,nombre,siglas,partidos)
                           VALUES (%s,%s,%s,%s)
                           ON CONFLICT (eleccion_id,nombre)
                           DO UPDATE SET siglas=EXCLUDED.siglas, partidos=EXCLUDED.partidos
                           RETURNING id""",
                        (eleccion_id, nombre, siglas, partidos))
            coalicion_id = cur.fetchone()[0]; n_coal += 1
            cur.execute("DELETE FROM core.coalicion_componente WHERE coalicion_id=%s", (coalicion_id,))
            for c in comps:
                cur.execute("""INSERT INTO core.coalicion_componente (coalicion_id,candidatura_id)
                               VALUES (%s,%s) ON CONFLICT (candidatura_id) DO NOTHING""",
                            (coalicion_id, cand_id[c]))
                n_comp += 1

        # 6) mapa sección→seccion_id (geo).
        #    Diputación local (o alcaldía sin muni_geo) → toda la entidad; el distrito
        #    local sale de geo.secciones.distrito_l al analizar. Alcaldía con muni_geo → ese municipio.
        if args.tipo == 'diputacion_local' or muni_geo is None:
            cur.execute("SELECT seccion, id FROM geo.secciones WHERE entidad=%s", (args.entidad,))
        else:
            cur.execute("SELECT seccion, id FROM geo.secciones WHERE entidad=%s AND municipio=%s",
                        (args.entidad, muni_geo))
        secc_map = {int(s): i for s, i in cur.fetchall()}
        print(f"  {len(secc_map)} secciones en geo para enlazar")

        # 7) casillas + resultados
        cur.execute("DELETE FROM core.casilla WHERE eleccion_id=%s", (eleccion_id,))  # recarga idempotente
        n_cas, n_res, sin_geo = 0, 0, 0
        for _, row in df.iterrows():
            secc = int(row[P['col_seccion']]) if pd.notna(row[P['col_seccion']]) else None
            sid = secc_map.get(secc)
            if sid is None: sin_geo += 1
            clave_cas = str(row[P['col_casilla']])
            # tipo_casilla: la letra inicial de la clave (B1→B, C05→C, S1→S, E1→E)
            tipo_cas = str(row[P['col_tipo_cas']])
            tipo_cas = (tipo_cas[0] if tipo_cas and tipo_cas[0].isalpha() else tipo_cas)
            cur.execute("""INSERT INTO core.casilla (eleccion_id,seccion_id,seccion_num,tipo_casilla,clave_casilla,lista_nominal)
                           VALUES (%s,%s,%s,%s,%s,%s)
                           ON CONFLICT (eleccion_id,seccion_num,clave_casilla) DO UPDATE SET lista_nominal=EXCLUDED.lista_nominal
                           RETURNING id""",
                        (eleccion_id, sid, secc, tipo_cas, clave_cas, int(row[P['col_lista_nom']])))
            casilla_id = cur.fetchone()[0]; n_cas += 1
            filas = [(casilla_id, cand_id[c], int(row[c]), fuente_id) for c in voto_cols if int(row[c]) > 0]
            if filas:
                execute_values(cur, """INSERT INTO core.resultado_casilla (casilla_id,candidatura_id,votos,fuente_id)
                                       VALUES %s ON CONFLICT (casilla_id,candidatura_id) DO UPDATE SET votos=EXCLUDED.votos""", filas)
                n_res += len(filas)

        conn.commit()
        print(f"✓ Cargado: proceso={proceso_id} eleccion={eleccion_id}")
        print(f"  {n_cas} casillas ({sin_geo} sin enlace geo), {n_res} resultados, {len(cand_id)} candidaturas")
        print(f"  {n_coal} coaliciones sembradas, {n_comp} componentes asociados")
    except Exception as e:
        conn.rollback(); sys.exit(f"✗ Error, rollback: {e}")
    finally:
        cur.close(); conn.close()

if __name__ == "__main__":
    main()
