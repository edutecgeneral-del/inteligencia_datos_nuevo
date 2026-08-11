# Capítulo: Servicios Urbanos

> Instancia la gramática común. Hereda de [`0_Metodologia_General_Maestra.md`](../0_Metodologia_General_Maestra.md).
> Fuente: `Propuesta_Metodologica_Servicios_Urbanos.docx.pdf`.

## 1. Hereda de la maestra
- **Gramática (§1):** toda variable clasificada como Resultado / Proceso / Percepción, rinde a semáforo R/A/V, lleva peso.
- **Llave territorial (§2):** colonia. Overlay propio = **polígono de cuadrilla** (32 cuadrillas) → se homologa a colonia por el crosswalk.
- **Identidad/semáforo (§7).** No redefine nada de lo anterior.

## 2. Estructura interna (doble capa + panel)
- **Capa A — Demanda ciudadana** (variables de *Resultado*): el reporte como dato de demanda.
- **Capa B — Proceso interno** (variables de *Proceso/Capacidad*): ciclo de atención de las cuadrillas.
- **Panel estratégico:** vista agregada semanal para alcalde/gabinete.
- 8 subcategorías de servicio (incluye Drenaje e inundaciones) · 4 programas emblemáticos: Bachetón, Enchulando GAM, Gobierno de Noche, Podatón.

## 3. Variables propias (clasificadas por la gramática)

| Variable | Tipo | Unidad → colonia | Fuente | Frescura | Peso / umbral |
|---|---|---|---|---|---|
| Volumen de reportes por subcategoría | Resultado | colonia | SUAC / CESAC | diaria | dinámico (percepción) |
| Tasa de reportes por colonia (×1,000 hab) | Resultado | colonia (INEGI) | SUAC + INEGI | semanal | — |
| Índice de recurrencia (mismo punto, 90 d) | Resultado | ubicación → colonia | SUAC georref. | mensual | — |
| Tiempo promedio de respuesta | Proceso | polígono → colonia | sistema interno | semanal | — |
| Tasa de resolución (cerrados / recibidos) | Proceso | colonia | SUAC | semanal | >90🟢 / 70–90🟡 / <70🔴 |
| Volumen por canal de ingreso | Resultado | — | SUAC/CESAC/LOCATEL | mensual | — |
| t_scouting · t_intervencion · t_verificacion · **t_ciclo** | Proceso | polígono | bitácoras de cuadrilla | diaria | >72h🟡 / >120h🔴 |
| Productividad diaria por cuadrilla | Proceso/Capacidad | polígono | bitácora jefe de cuadrilla | diaria | — |
| Tasa de reincidencia (reabiertos 30 d) | Resultado/Proceso | colonia | sistema | semanal | — |
| Cobertura de polígonos (≥1 intervención) | Capacidad | polígono → colonia | sistema | semanal | <80%🔴 |
| Reportes sin asignar | Proceso | — | sistema | diaria | >10🔴 |
| **t_turnado** (a SACMEX/SEGIAGUA) | Proceso | — | sistema | — | mide intermediación municipal |

## 4. Patrón de agregación
- Por subcategoría: **tabla de umbrales / semáforo** (ratio de cierre vs. media histórica del municipio). **No** índice compuesto.
- El **peso** de cada subcategoría es **dinámico**: lo fija el engagement en la capa de Percepción digital (una fuga viral sube sola, sin puntuación estática).

## 5. Capas transversales que consume
- **Percepción digital** → peso/prominencia dinámica por subcategoría.
- **Clima** → insumo para Drenaje e inundaciones (encharcamientos).
- **Eje financiero** → la dimensión presupuestal (contratos, materiales, gasto) se separa aquí, no se mezcla con la lógica operativa.

## 6. Cruces en los que participa (invoca la Matriz §5)
- **Servicios Urbanos × Protección Civil** — drenaje/encharcamientos: aquí se monitorea **la causa (infraestructura)**; PC atiende **la emergencia**. Clima alimenta a ambos.
- **Servicios Urbanos × Percepción digital** — peso dinámico por engagement.
- **Eje financiero × (todos)** — consulta transversal del alcalde/administración.

## 7. Visualizaciones propias y excepciones de acceso
- Semáforo de ratio de cierre por subcategoría · abiertos vs. cerrados · **mapa de calor** (colonia hotspot de la semana) · numeralia (total + variación vs. semana previa; ratio de resolución) · tarjetas por programa (3 KPI) · semáforo general por acumulación y tendencia.
- **Distinción de competencia:** municipal (cuadrillas GAM, `t_ciclo`) vs. turnado a entidad externa (SACMEX/SEGIAGUA, `t_turnado`).
- **Acceso:** alcalde/gabinete → panel estratégico; administración → eje financiero; **excepción operativa:** jefe de cuadrilla / verificador cierra reportes (Capa B); coordinación de cada programa define sus KPI.
