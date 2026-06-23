# Backlog — Revisión de prototipos (12 jun 2026)

> Fuente: `_Comentarios Tablero _ Revisión 12 junio.pdf` (11 págs). Comentarios del cliente sobre los
> prototipos del panel de Monitoreo Estratégico GAM. Traducidos a tareas y mapeados a capítulos.

## Principios transversales (se elevan a la maestra)

- **P-1 · Lenguaje del panel ≠ lenguaje metodológico.** El sustento metodológico va *backstage* con
  visualización discreta; la UI habla el lenguaje del tomador de decisiones. Quitar de la UI: `V_fuente`,
  "Score Lantia", pesos A-B-C, "Directorio curado", nº de subcategorías.
- **P-2 · Gobernanza de IA.** El panel **no sugiere decisiones**: se retira "¿Qué decido hoy?" (B6); el
  Resumen Ejecutivo no contiene decisiones sugeridas; **todo contenido generado por IA se etiqueta** como tal.
- **P-3 · Indicadores ≠ percepción.** Distinguir en la UI los indicadores (datos duros) de la conversación
  pública; no confundir "temas" con "indicadores"; separar encuestas vs. percepción mediática.

---

## Panel General / Resumen del día
- [ ] **Mantener** "Generar informe", "Exportar datos" y el **panel de Clima** en el primer panel (confirmados útiles).
- [ ] "Top temas del día" → renombrar **"Top Indicadores"**; mostrar los **3 indicadores más relevantes + los 3 de peor desempeño**. *(P-3)*
- [ ] **Quitar "¿Qué decido hoy?" (B6)**; Resumen Ejecutivo sin decisiones sugeridas; etiquetar contenido IA. *(P-2)*
- [ ] **B5:** reemplazar los títulos-pregunta por **subtítulos de categoría** (Estado del Territorio, Monitoreo de Medios…); enriquecer con KPIs clave (seguridad, comunicación, programas sociales) en el comparativo temporal; personalizable por gestión.

## Alertas e incidentes
- [ ] Diferenciar "Alertas activas" vs. "señales activas en el período".
- [ ] Evaluar si el indicador de alertas **genera sensación de riesgo sobredimensionada** (¿mantener / reformular?).
- [ ] Incidentes: añadir **"Ordenar por" Estado** (Normal / Preventivo / Riesgo) y **Fuente** (no solo orden temporal).
- [ ] Mapa de casos: añadir filtro **"Nivel de Alerta"**.

## Seguridad — temporalidad y encuestas *(cap. 01)*
- [ ] Añadir criterio **Trimestral** (Día/Semana/Mes/Trimestre), alineado a **ENSU** (mar/jun/sep/dic).
- [ ] Considerar **ENVIPE** (anual).
- [ ] **B2:** separar claramente **Encuestas** (NO incluir ENSU en ese cálculo) vs. **Percepción mediática**. *(P-3)*
- [ ] "Top 5 colonias": **especificar la variable monitoreada** (ej. robo de vehículo, delitos de alto impacto).

## Comunicación / Percepción — medios *(cap. 04)*
- [ ] "Eventos en Medios" → **"Menciones en Medios"**.
- [ ] **Quitar "Directorio curado" de la UI** (mantener como referente backstage). *(P-1)*
- [ ] "V_fuente_promedio" → **"Valoración de la fuente"** / "Valoración/Relevancia". *(P-1)*
- [ ] "Score Lantia" → **"Score mediático"**; mostrar componentes con nombre de indicador (no técnico); conservar la fórmula con **visualización discreta** (es sustento de ponderación, no se omite). *(P-1)*
- [ ] Reordenar menciones por **sentimiento** (Positivo/Negativo/Neutro); jerarquizar por score mediático; **nunca omitir el Tema**. Orden predominante: **Tema → Sentimiento → Score mediático → Nº menciones**.
- [ ] "Resumen mediático": añadir **"Score Mediático"** junto a Publicaciones, Alertas, Volumen de menciones.

## Servicios Urbanos *(cap. 02)*
- [ ] **Omitir el nº de subcategorías** en el título.
- [ ] **Omitir la columna de pesos (A-B-C)** en la visualización (mantener backstage). *(P-1)*
