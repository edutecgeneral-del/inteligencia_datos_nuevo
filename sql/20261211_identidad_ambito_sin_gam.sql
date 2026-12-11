-- 20261211_identidad_ambito_sin_gam.sql — Las identidades de ÁMBITO dejan de usar la marca de GAM.
--
-- Se aplica con:  ./migrar.sh sql/20261211_identidad_ambito_sin_gam.sql   (ensayo)  → luego con --aplicar
--
-- Cuando un cliente no tiene identidad propia, su enlace (p. ej. /dl30-8, Roberto Castillo) usa la del
-- ámbito. La del Distrito Local 30 traía como relleno el logo y la textura de GAM, y por eso el login
-- de Roberto salía azul con el logo de la Alcaldía. Aquí se quitan esas imágenes de GAM de todo ámbito
-- que NO sea GAM; se conservan su nombre y sus colores. Con la app nueva, un login sin logo ni textura
-- se ve neutro: el nombre en texto y una franja lisa con su color.
-- No toca: la identidad del ámbito GAM (id 1), ni ninguna identidad de cliente.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM core.ambito WHERE id = 1 AND nombre ILIKE '%madero%') THEN
    RAISE EXCEPTION 'El ámbito 1 no es Gustavo A. Madero: reviso antes de seguir';
  END IF;
END $$;

UPDATE core.municipio_identidad SET
  logo_url       = CASE WHEN logo_url       LIKE 'marca/gam-%' THEN NULL ELSE logo_url END,
  logo_login_url = CASE WHEN logo_login_url LIKE 'marca/gam-%' THEN NULL ELSE logo_login_url END,
  textura_url    = CASE WHEN textura_url = 'marca/login-textura-guinda.png' OR textura_url LIKE 'marca/gam-%'
                        THEN NULL ELSE textura_url END,
  actualizado_en = now()
WHERE municipio_id <> 1
  AND (logo_url LIKE 'marca/gam-%' OR logo_login_url LIKE 'marca/gam-%'
       OR textura_url = 'marca/login-textura-guinda.png' OR textura_url LIKE 'marca/gam-%');

DO $$
DECLARE n int;
BEGIN
  SELECT count(*) INTO n FROM core.municipio_identidad
   WHERE municipio_id <> 1
     AND (logo_url LIKE 'marca/gam-%' OR logo_login_url LIKE 'marca/gam-%'
          OR textura_url = 'marca/login-textura-guinda.png' OR textura_url LIKE 'marca/gam-%');
  IF n > 0 THEN RAISE EXCEPTION 'Quedaron % identidades de ámbito con la marca de GAM', n; END IF;
  IF NOT EXISTS (SELECT 1 FROM core.municipio_identidad WHERE municipio_id = 1 AND logo_login_url IS NOT NULL) THEN
    RAISE EXCEPTION 'La identidad del ámbito GAM se quedó sin logo';
  END IF;
  RAISE NOTICE 'Identidades de ámbito sin marca de GAM: listo';
END $$;
