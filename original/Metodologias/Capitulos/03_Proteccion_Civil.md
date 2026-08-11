# Capítulo: Protección Civil

> Instancia la gramática común. Hereda de [`0_Metodologia_General_Maestra.md`](../0_Metodologia_General_Maestra.md).
> Fuente: `2.0 Propuesta_Metodológica_Protección_Civil_26may26.docx.pdf` (v2.0).

## 1. Hereda de la maestra
- **Gramática (§1):** Resultado / Proceso-Capacidad / Percepción, semáforo R/A/V, peso.
- **Llave territorial (§2):** colonia ("territorialización a nivel colonia del sistema base"). Overlay propio = **cuadrante** (segmentación de altavoces C5).
- **Identidad/semáforo (§7):** explícitamente "el mismo código visual que los delitos de alto impacto".

## 2. Estructura interna
8 subcategorías de emergencia (*Resultado*) + capacidad institucional (*Proceso*) + la capa transversal **Clima**. Cadena de mando propia (COSEGYPC / SGIRPC-CDMX, Bomberos, Cruz Roja, SEDENA).

## 3. Variables propias (peso A·Impacto / B·Sensibilidad → Total)

| Variable | Tipo | Unidad → colonia | Fuente (oficial) | Frescura | Peso |
|---|---|---|---|---|---|
| Sismos (magnitud con percepción en GAM) | Resultado | colonia | SSN | inmediata | 10 |
| Explosiones confirmadas | Resultado | colonia | C5 / Bomberos / SGIRPC | inmediata | 10 |
| Inundaciones (puntos activos, georref.) | Resultado | colonia | C5 / Red Alerta Temprana / SEGIAGUA | tiempo real | 10 |
| Incendios activos por tipo | Resultado | colonia | Bomberos / C5 | inmediata | 10 |
| Fugas de gas confirmadas | Resultado | colonia | C5 (911) / Bomberos | inmediata | 10 |
| Deslaves confirmados | Resultado | colonia | C5 / SGIRPC / GAM | inmediata | 9 |
| Refugios (% ocupación) | Capacidad | colonia | SGIRPC / COSEGYPC | en emergencia | 6 |
| Simulacros (% participación) | Proceso | colonia | SGIRPC / COSEGYPC | por evento | 5 |
| Cobertura altavoces C5 (alertados / en riesgo) | Capacidad | **cuadrante** | C5 / radar | tiempo real | — |
| "Detector que Salva" (detectores / viviendas) | Capacidad | colonia/unidad | SGIRPC + Vivienda CDMX / INEGI | mensual | — |
| Actividad volcánica (fase, ceniza en GAM) | Resultado | alcaldía | CENAPRED | diaria | — |
| **Clima** (precipitación, viento, granizo, temp., alerta cromática Verde–Púrpura) | *capa transversal* | colonia / alcaldía | SMN-CONAGUA / radar C5 | cada 15 min | — |

> **Decisión documentada:** **NO** se usa el Atlas de Riesgos (cobertura insuficiente, >10 años, estático) → ejemplifica el principio **"dato vivo > modelo estático"** (§1.6). Lo hidrometeorológico lo absorbe la capa Clima.

## 4. Patrón de agregación
- **Tabla de umbrales / decisión** — NO índice compuesto: *"la magnitud de un sismo no se combina con refugios ocupados"*. Cada variable se evalúa contra sus propios umbrales (p. ej. sismo ≥6.0 con percepción en GAM → Rojo; >10 puntos de inundación o afectación en vialidad primaria → Rojo).

## 5. Capas transversales que consume
- **Clima** → inundaciones y deslaves (y la misma capa alimenta a Servicios Urbanos para drenaje).
- **Percepción digital** → clasificación de credibilidad de fuentes; difusión de alertas.

## 6. Cruces en los que participa (invoca la Matriz §5)
- **Servicios Urbanos × Protección Civil** — drenaje/encharcamientos (SU = causa/infraestructura, PC = emergencia); Clima compartido.
- **Protección Civil × Seguridad** — semáforo en código visual común; **altavoces C5** y **"Detector que Salva"** se registran como variables de *capacidad* dentro del módulo de seguridad; refugios y simulacros son indicadores de proceso con esa misma lógica.
- **Protección Civil × Comunicación/Percepción** — caída de ceniza → notificación automática + sugerencia de difusión en altavoces C5.

## 7. Visualizaciones propias y excepciones de acceso
- Semáforo por subcategoría + **valor crudo** en su unidad (ej. "Magnitud 5.2", "12 puntos de inundación activos", "45% de ocupación de refugios").
- **Mapa de calor por alcaldía** (coherente con la territorialización a colonia).
- **Panel de Clima permanente** (cada 15 min) que, al llegar a Naranja/Rojo/Púrpura, **se expande y gana prioridad visual** ocupando la franja superior, sin anular el resto (regla adaptativa generalizable, §7).
- Alerta volcánica con notificación + sugerencia de difusión.
- **Acceso:** operadores del C2 + gabinete de seguridad (lectores del semáforo). Estándar de la maestra; sin perfiles diferenciados propios en el documento.
