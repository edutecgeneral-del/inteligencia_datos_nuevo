# Capítulo: Electoral (propuesto)

> Instancia la gramática común. Hereda de [`0_Metodologia_General_Maestra.md`](../0_Metodologia_General_Maestra.md).
> Fuente: `Ficha_Propuesta_Metodologica_Electoral_Data.pdf`. **Estado: propuesto — sin módulo implementado.**

## 1. Hereda de la maestra
- **Gramática (§1):** tipo de variable predominante = **Resultado** (voto/participación).
- **Llave territorial (§2):** **sección electoral** → colonia (homologación vía SIGE/INE en el crosswalk). Es el caso que más exige el crosswalk.
- **Identidad/semáforo (§7).**

## 2. Variables propias (Resultado)

| Variable | Definición | Unidad → colonia | Fuente | Frescura |
|---|---|---|---|---|
| Lista nominal | ciudadanos en el padrón | sección → colonia | INE (consulta permanente) | corte diario |
| Participación electoral | % votantes / lista nominal | sección, por tipo de elección | INE / IECM | por proceso |
| Voto por partido o coalición | nº y % por fuerza política | sección | INE (SICEE) / IECM | por proceso |
| Margen de victoria | diferencia 1º–2º lugar | sección | INE / IECM | por proceso |
| Voto diferenciado | municipal vs. estatal vs. federal | sección | elecciones concurrentes | por proceso |

Georreferenciación: **SIGE del INE** (shapefiles de secciones) homologadas a colonias/cuadrantes.

## 3. Patrón de agregación
- **Capa de visualización** (mapas + series), no índice compuesto. Se carga una vez procesados los resultados de cada elección (la lista nominal puede ser diaria).

## 4. Cruces en los que participa (invoca la Matriz §5)
- **Electoral × Servicios Urbanos** — margen estrecho (<3%) + alta queja (baches/alumbrado) → focalizar obra preelectoral.
- **Electoral × Seguridad** — mayor temor (ENSU) + caída de apoyo → comunicación segmentada / prevención.
- **Electoral × Protección Civil** — casillas/colonias en zona de riesgo → logística electoral.

## 5. Visualizaciones propias y excepciones de acceso
- **Mapa electoral por sección** (colorimetría del partido ganador), tooltip con participación / margen / votación del gobernante.
- **Series temporales** de participación y voto de los 3 principales partidos (últimas 4 elecciones).
- Cruces como capas combinables o tablas configurables.
- **Acceso restringido (excepción al estándar):** panel completo solo para el alcalde y equipo de confianza (planeación, jefe de gabinete); otras áreas ven los mapas **sin** la capa de tendencias ni los cruces avanzados.

> Encuadre: "instrumento de gobernanza inteligente", no herramienta partidista (multiplicador del valor de los datos que la alcaldía ya recolecta).
