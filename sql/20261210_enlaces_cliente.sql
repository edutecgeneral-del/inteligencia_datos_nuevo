-- 20261210_enlaces_cliente.sql — Enlaces de entrada por cliente: /inteli_datos/<ámbito>-<id cliente>
--
-- Se aplica con:  ./migrar.sh sql/20261210_enlaces_cliente.sql   (ensayo)   → luego con --aplicar
-- (migrar.sh pone la transacción: este archivo no lleva BEGIN/COMMIT). Se puede correr dos veces.
--
--   1) core.ambito.slug — clave corta y legible del ámbito en el enlace (gam, dl30, …): minúsculas y
--      dígitos, única. Los existentes se fijan aquí; los ámbitos nuevos la reciben sola (trigger):
--      dl<n> (distrito local), df<n> (distrito federal), m<ent><mun> (municipio).
--   2) core.identidad_enlace('dl30-8') — identidad del enlace: la del cliente si tiene marca propia
--      (Administración → Identidad gráfica) y, si no, la del ámbito del enlace. Devuelve NULL si el
--      enlace no existe: ámbito desconocido, o el cliente no tiene campañas visibles en ese ámbito.
--      Pública a propósito (la usa el login antes de autenticar): solo devuelve identidad visual.

-- 1) slug del ámbito ─────────────────────────────────────────────────────────────────────
ALTER TABLE core.ambito ADD COLUMN IF NOT EXISTS slug text;

CREATE OR REPLACE FUNCTION core.ambito_slug_auto() RETURNS trigger
LANGUAGE plpgsql SET search_path TO 'core', 'public' AS $$
BEGIN
  IF NEW.slug IS NULL OR btrim(NEW.slug) = '' THEN
    NEW.slug := CASE
      WHEN NEW.nivel = 'distrito_local'   AND NEW.distrito_l_cve IS NOT NULL THEN 'dl' || NEW.distrito_l_cve
      WHEN NEW.nivel = 'distrito_federal' AND NEW.distrito_f_cve IS NOT NULL THEN 'df' || NEW.distrito_f_cve
      WHEN NEW.nivel = 'municipio' AND NEW.cve_ent IS NOT NULL AND NEW.cve_mun IS NOT NULL THEN 'm' || NEW.cve_ent || NEW.cve_mun
      ELSE 'a' || coalesce(NEW.id::text, '')
    END;
    -- mismo número de distrito en otra entidad: se agrega la entidad
    IF EXISTS (SELECT 1 FROM core.ambito a WHERE a.slug = NEW.slug AND a.id IS DISTINCT FROM NEW.id) THEN
      NEW.slug := NEW.slug || 'e' || coalesce(NEW.entidad_cve::text, NEW.cve_ent, '');
    END IF;
  END IF;
  NEW.slug := lower(btrim(NEW.slug));
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS ambito_slug_auto ON core.ambito;
CREATE TRIGGER ambito_slug_auto BEFORE INSERT OR UPDATE OF slug ON core.ambito
  FOR EACH ROW EXECUTE FUNCTION core.ambito_slug_auto();

UPDATE core.ambito SET slug = 'gam'  WHERE id = 1 AND slug IS NULL AND nombre ILIKE '%madero%';
UPDATE core.ambito SET slug = 'dl30' WHERE id = 2 AND slug IS NULL AND distrito_l_cve = 30;
UPDATE core.ambito SET slug = NULL   WHERE slug IS NULL;   -- el resto (si hubiera) la recibe del trigger

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM core.ambito WHERE slug IS NULL) THEN
    RAISE EXCEPTION 'Quedaron ámbitos sin slug';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ambito_slug_formato') THEN
    ALTER TABLE core.ambito ADD CONSTRAINT ambito_slug_formato CHECK (slug ~ '^[a-z0-9]{1,30}$');
  END IF;
END $$;
ALTER TABLE core.ambito ALTER COLUMN slug SET NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS ambito_slug_key ON core.ambito (slug);

COMMENT ON COLUMN core.ambito.slug IS
  'Clave corta del ámbito en el enlace de entrada por cliente: /inteli_datos/<slug>-<id cliente>';

-- 2) identidad del enlace ─────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION core.identidad_enlace(p_enlace text) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path TO 'core', 'public', 'extensions' AS $$
DECLARE v_slug text; v_cliente integer; v_ambito integer; v_ci record; v_mi record;
BEGIN
  IF p_enlace IS NULL OR lower(p_enlace) !~ '^[a-z0-9]{1,30}-[0-9]{1,9}$' THEN RETURN NULL; END IF;
  v_slug := split_part(lower(p_enlace), '-', 1);
  v_cliente := split_part(p_enlace, '-', 2)::integer;

  -- El cliente debe tener al menos una campaña visible (no archivada como «oculta») en ese ámbito.
  SELECT a.id INTO v_ambito
    FROM core.ambito a
    JOIN core.campana c ON c.ambito_id = a.id AND c.cliente_id = v_cliente
   WHERE a.slug = v_slug
     AND NOT (c.estado = 'archivada' AND c.archivado_modo = 'oculta')
   LIMIT 1;
  IF v_ambito IS NULL THEN RETURN NULL; END IF;

  SELECT * INTO v_ci FROM core.cliente_identidad   WHERE cliente_id = v_cliente  AND activo;
  SELECT * INTO v_mi FROM core.municipio_identidad WHERE municipio_id = v_ambito AND activo;
  RETURN jsonb_build_object(
    'enlace', v_slug || '-' || v_cliente,
    'cliente_id', v_cliente,
    'ambito_id', v_ambito,
    'origen', CASE WHEN v_ci.cliente_id IS NOT NULL THEN 'cliente' ELSE 'ambito' END,
    'nombre_display', coalesce(v_ci.nombre_display, v_mi.nombre_display),
    'color_primario', coalesce(v_ci.color_primario, v_mi.color_primario),
    'color_secundario', v_ci.color_secundario,
    'color_acento', coalesce(v_ci.color_acento, v_mi.color_acento),
    'color_login', coalesce(v_ci.color_login, v_mi.color_login),
    'logo_url', coalesce(v_ci.logo_url, v_mi.logo_url),
    'logo_login_url', coalesce(v_ci.logo_login_url, v_mi.logo_login_url),
    'textura_url', coalesce(v_ci.textura_url, v_mi.textura_url),
    'tipografia', v_ci.tipografia,
    'tipografia_url', v_ci.tipografia_url
  );
END $$;

COMMENT ON FUNCTION core.identidad_enlace(text) IS
  'Identidad gráfica del enlace de entrada <slug ámbito>-<id cliente> (cliente con respaldo del ámbito); NULL si no existe.';

-- 3) comprobación: cada cliente con campañas visibles tiene su enlace y resuelve ────────────
DO $$
DECLARE r record; n int := 0;
BEGIN
  FOR r IN SELECT DISTINCT a.slug || '-' || c.cliente_id AS enlace
             FROM core.campana c JOIN core.ambito a ON a.id = c.ambito_id
            WHERE c.cliente_id IS NOT NULL AND NOT (c.estado = 'archivada' AND c.archivado_modo = 'oculta')
  LOOP
    IF core.identidad_enlace(r.enlace) IS NULL THEN RAISE EXCEPTION 'El enlace % no resuelve', r.enlace; END IF;
    n := n + 1;
  END LOOP;
  IF core.identidad_enlace('noexiste-1') IS NOT NULL OR core.identidad_enlace('x') IS NOT NULL THEN
    RAISE EXCEPTION 'identidad_enlace acepta enlaces inválidos';
  END IF;
  RAISE NOTICE 'Enlaces verificados: %', n;
END $$;
