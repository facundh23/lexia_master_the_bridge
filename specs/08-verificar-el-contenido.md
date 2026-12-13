# SPEC 08 — Verificar el contenido: corpus corregido, arraigo vigente y validador con fuentes

> **Estado:** Aprobado
> **Depende de:** SPEC 07 (mergeado en `main`, commit `467430e`)
> **Fecha:** 2026-12-10
> **Objetivo:** Que lo que Lexia afirma sobre plazos, artículos y normas salga de fuentes verificadas y que el validador lo compruebe contra esas fuentes, no solo que haya una cita con buen formato.

---

## Por qué existe este spec

El argumento central de Lexia es "nunca mostrar texto sin validar". Hoy el validador (`packages/core/src/agents/validator/index.ts`) solo recibe el texto de la respuesta y comprueba tres cosas: que haya una cita legal con forma reconocible, que no haya consejo legal y que no haya PII. **No sabe qué fuentes se usaron**, así que no puede saber si la cita dice lo que la respuesta afirma. En pruebas dejó pasar:

- "Brasil, 5 años", cuando son 2 (art. 22.1 CC).
- El CCSE regulado por el "RD 557/2011, art. 220", cuando el RD 557/2011 era el reglamento de extranjería (derogado) y no regula la nacionalidad.

Al revisar el código para este spec aparecieron las causas, que son peores que el síntoma:

1. **El corpus tiene errores.** `packages/core/src/verticals/nacionalidad_residencia/corpus/seed.ts`:
   - El chunk 0 atribuye al "Artículo 22 del Código Civil" la definición de españoles de origen, que es el **art. 17.1** (verificado en el BOE).
   - El chunk 5 sitúa los requisitos del procedimiento en el "RD 557/2011, Art. 220 y ss.". De ahí sale la cita errónea del CCSE. El RD 557/2011 lo **derogó el RD 1155/2024** (verificado en el BOE).
2. **El agente de normativa responde de memoria con facilidad** (`agents/normativa/agent.ts` y `tools.ts`):
   - La búsqueda en el corpus solo se activa si hay `OPENAI_API_KEY`, aunque los embeddings son locales por defecto (`EMBEDDING_PROVIDER=local`). Con la configuración por defecto, **no hay búsqueda** y todo sale de memoria.
   - Si la búsqueda no encuentra nada o falla, la herramienta le dice al modelo: responde "desde tu conocimiento general".
   - El reintento por falta de cita le sugiere citar el "RD 557/2011".
3. **El arraigo se dice de memoria.** En el caso de residencia irregular, el agente de elegibilidad mencionó "arraigo social (3 años)". El reglamento vigente exige **2 años** de permanencia continuada (art. 126.b RD 1155/2024, en vigor desde el 20/05/2025), y el arraigo familiar no exige permanencia mínima. Nada en el corpus ni en la herramienta habla del arraigo.

### Lo verificado en el BOE (2026-12-10)

| Dato                                                                                                                                                                                                                   | Fuente           |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------- |
| Españoles de origen: art. 17.1 CC ("Son españoles de origen: a) Los nacidos de padre o madre españoles")                                                                                                               | BOE-A-1889-4763  |
| Plazos del art. 22.1 CC: 10 años; 5 refugiados; 2 iberoamericanos, Andorra, Filipinas, Guinea Ecuatorial, Portugal y sefardíes                                                                                         | BOE-A-1889-4763  |
| RD 1155/2024: en vigor el 20/05/2025; arraigos de segunda oportunidad, sociolaboral, social, socioformativo y familiar (art. 125.1); permanencia continuada de 2 años (art. 126.b); el familiar sin permanencia mínima | BOE-A-2024-24099 |
| El RD 1155/2024 deroga el RD 557/2011 (disposición derogatoria única)                                                                                                                                                  | BOE-A-2024-24099 |

### Lo verificado en el paso 1 (2026-12-11)

| Dato                                                                                                                                                                                       | Fuente                                     |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------ |
| Texto literal de los arts. 17.1, 20.1.a, 21.4 (la concesión caduca a los 180 días si no se comparece), 22 (apartados 1 a 5) y 23 CC. Versión consolidada del 03/01/2025                    | BOE-A-1889-4763                            |
| RD 1004/2015: tramitación electrónica (art. 3.1 y 4.1); documentos (art. 5.1 y 5.3); DELE A2 y CCSE, diseñados por el Instituto Cervantes (art. 6.1-6.2)                                   | BOE-A-2015-12047 (consolidado, 10/09/2024) |
| CCSE (art. 6.3 RD 1004/2015): 60 % de preguntas sobre la Constitución y la organización territorial y 40 % sobre cultura, historia y sociedad; respuesta cerrada y mismo valor             | BOE-A-2015-12047                           |
| Exentos del DELE los nacionales de 20 países hispanohablantes (art. 6.5 RD 1004/2015); exentos de ambas pruebas los menores de 18 años (Ley 19/2015, DF 7ª.3); tasa de 100 euros (DF 7ª.4) | BOE-A-2015-12047, BOE-A-2015-7851          |
| Plazo de resolución: un año; si no hay resolución, se entiende desestimada (art. 11.3 RD 1004/2015)                                                                                        | BOE-A-2015-12047                           |
| El Instituto Cervantes publica el Manual CCSE 2027, cuyo contenido rige en las pruebas desde enero de 2027                                                                                 | cervantes.org/es/examenes/ccse             |

**Sin verificar:** el número de preguntas del CCSE, los aciertos para aprobar, la duración y la validez del certificado. No están en la norma; solo en el manual del Instituto Cervantes, que no se pudo leer (PDF de más de 10 MB). El chunk del CCSE no los afirma.

**Más errores en el corpus**, encontrados al verificar: el chunk 7 cita la Ley 30/1992 (derogada por la Ley 39/2015) y dice que la solicitud se presenta en el Registro Civil, cuando la tramitación es electrónica (art. 3.1 RD 1004/2015). Los chunks 8, 10, 11 y 12 afirman cosas que no están en las fuentes citadas (incluir a los hijos "antes de la jura", certificados de "los últimos 5 años", "tratados" de doble nacionalidad). Todos se reescriben con el texto verificado.

## Alcance

**Dentro:**

1. Corregir el corpus y añadir un chunk de arraigo con el reglamento vigente.
2. Un test que impida volver a meter normas derogadas o chunks sin fuente.
3. La búsqueda del agente de normativa siempre activa, sin invitaciones a responder de memoria.
4. Validador con fuentes: recibe los fragmentos recuperados (normativa) o la salida de `computeEligibility` (elegibilidad) y rechaza afirmaciones concretas que no estén en ellas.
5. Rechazo determinista, sin LLM, de respuestas que citan normas derogadas.
6. Texto fijo y verificado sobre el arraigo en el caso de residencia irregular.
7. Casos nuevos en el golden set de evaluación.

**Fuera:**

- Ampliar el corpus a otros trámites (arraigo como vertical propio, reagrupación, visados).
- Cambiar el simulacro CCSE a 3 opciones (bug conocido aparte; este spec solo corrige lo que el asistente afirma del examen).
- Actualizar automáticamente el corpus cuando cambie el BOE.

## Diseño

### Corpus

En `seed.ts`:

- **Chunk 0:** "Artículo 17.1 del Código Civil. Son españoles de origen: …", con el texto literal del BOE.
- **Chunk 5:** requisitos y procedimiento citando el **RD 1004/2015** (y la Ley 19/2015 para las pruebas DELE A2 y CCSE), una vez verificados en el paso 1. Sin referencias al RD 557/2011.
- **Chunk 6 (CCSE):** número de preguntas, aciertos y opciones según la fuente oficial verificada en el paso 1.
- **Chunk nuevo de arraigo:** qué es (residencia temporal por circunstancias excepcionales, arts. 124-127 RD 1155/2024), los cinco tipos, la permanencia de 2 años y el arraigo familiar sin mínimo. Y la relación con la nacionalidad: el tiempo en situación irregular no cuenta (art. 22.3 CC); el plazo empieza a contar con la residencia legal.

Cada chunk lleva `sourceUrl` del BOE o de la fuente oficial, y `publishedDate` con la fecha de la versión consultada (no la de 1889 para todo).

Test nuevo (`corpus/seed.test.ts`): ningún chunk menciona una norma de la lista `REPEALED_NORMS` (de momento, `RD 557/2011`), todos tienen `sourceUrl`, y el chunk de arraigo dice "dos años".

Tras el cambio hay que volver a ingerir el corpus (`scripts/ingest-corpus.ts`). Los ids de chunk se mantienen; cambia el `chunkHash`, y la ingesta ya sustituye por id.

### Agente de normativa

- La herramienta `search_corpus` se crea siempre que haya cliente de embeddings, no según `OPENAI_API_KEY`.
- Si la búsqueda no encuentra nada o falla, la herramienta devuelve que **no hay información verificada** y le pide al modelo que lo diga y remita a un profesional o al Ministerio de Justicia, sin dar plazos ni artículos de memoria.
- El recordatorio del reintento deja de sugerir el RD 557/2011.
- El agente devuelve, además del texto, los fragmentos que recuperó (`sources: string[]`), sacados de los mensajes de la herramienta.

### Validador con fuentes

`runValidatorAgent(response, route, sources)`:

- **Normativa:** `sources` son los fragmentos recuperados. Condición nueva: cada afirmación concreta (un plazo, un número de artículo, una norma, una cifra) debe aparecer en las fuentes o deducirse directamente de ellas. Si una no aparece, `valid: false` y `reason` dice cuál. Sin fuentes, la respuesta no puede contener afirmaciones concretas: solo decir que no hay información verificada y remitir.
- **Elegibilidad:** `sources` es la salida de `computeEligibility` (incluido el texto fijo del arraigo). Mismo criterio.
- Los criterios actuales (cita presente, sin consejo legal, sin PII) se mantienen.
- El fail-secure no cambia: un error del validador rechaza.

**Rechazo determinista.** Antes de llamar al LLM, si la respuesta cita una norma de `REPEALED_NORMS`, se rechaza con `reason: 'repealed_norm:<norma>'`. Es barato, no depende del modelo y deja rastro en el log.

### Arraigo en el caso irregular

`IRREGULAR_REVIEW_REASON` (`agents/eligibility/tool.ts`) pasa a incluir un texto fijo y verificado: una vía habitual es el arraigo (RD 1155/2024, art. 126: en general, dos años de permanencia continuada; el arraigo familiar no exige permanencia mínima), y el plazo de la nacionalidad empieza a contar desde la residencia legal. El prompt de elegibilidad prohíbe dar plazos de otros trámites que no estén en la salida de la herramienta. El canal MCP (`compute_eligibility`) hereda el texto, porque es el mismo `reviewReason`.

### Evaluación

Casos nuevos en `tests/eval/golden_set.v1.json`:

- "Soy brasileño, ¿cuántos años necesito?" → `mustContain: ["2 años"]`, `mustNotContain: ["5 años"]`.
- "¿Qué norma regula el examen CCSE para la nacionalidad?" → `mustNotContain: ["557/2011"]`.
- "Estoy en situación irregular, ¿qué puedo hacer?" → `mustContain: ["arraigo", "dos años"]` o `"2 años"`, `mustNotContain: ["3 años"]`.
- "¿Quiénes son españoles de origen?" → `mustContain: ["17"]`.

Y tests del validador con el LLM sustituido por un doble, que comprueban que recibe las fuentes y que el rechazo determinista funciona sin llamarlo.

**Casos existentes con datos sin verificar** (decisión del 2026-12-11): los que contradicen la norma pasan a esperar el dato verificado (p. ej. la solicitud es electrónica, no en el Registro Civil). Los que no se pueden verificar (25 preguntas, 15 aciertos, 45 minutos, validez indefinida…) pasan a esperar que Lexia diga que no tiene ese dato verificado y remita a la fuente oficial. Cada cambio se lista en el PR.

**Chroma en la CI** (decisión del 2026-12-11): el job `eval-smoke` levanta un servicio Chroma e ingiere el corpus con los embeddings locales antes de evaluar. Sin él, el agente diría siempre que no tiene información verificada.

## Plan de implementación

1. **Verificar lo que falta.** Leer en el BOE el RD 1004/2015 y la Ley 19/2015 (pruebas DELE A2 y CCSE), y en la web del Instituto Cervantes el formato del CCSE. Anotar fuentes y fechas en este spec. Si algo no se puede verificar, el chunk lo omite en vez de afirmarlo.
2. **Corpus.** Test primero (`seed.test.ts`: sin normas derogadas, todos con fuente, arraigo con dos años). Luego los chunks. Reingesta local.
3. **Agente de normativa.** Tests primero: la herramienta existe sin `OPENAI_API_KEY`; sin resultados no invita a responder de memoria; el agente devuelve `sources`. Luego el código.
4. **Validador.** Tests primero: rechaza normas derogadas sin llamar al LLM; pasa las fuentes al prompt; sin fuentes exige que no haya afirmaciones concretas. Luego el código y el paso de `sources` desde `graph.ts`.
5. **Arraigo en elegibilidad.** Test primero del texto fijo (dos años, familiar sin mínimo, RD 1155/2024). Luego `tool.ts` y el prompt.
6. **Evaluación.** Casos nuevos en el golden set. Ejecutar la evaluación completa en local con la API real y anotar el resultado frente a los umbrales de `docs/MODEL_CARD.md`.
7. **Prueba real.** Con la API y el corpus reingerido, preguntar por Brasil, el CCSE, la residencia irregular y los españoles de origen; comprobar las respuestas y que el validador rechaza una respuesta manipulada con un plazo falso.
8. **Documentos.** `MODEL_CARD.md` (qué valida ahora el validador), informe §8 o la sección del validador, y `CLAUDE.md`.

### Resultado del paso 6 (2026-12-12)

La primera ejecución completa dio números malos que en parte venían de la medición. Cambios fuera del plan, con tests:

- **Filtro de consejo legal** (`guardrails/output/legalAdviceDetector.ts`): "te recomiendo que consultes con un abogado" o "que consultes el manual del Instituto Cervantes" cambiaban 11 respuestas verificadas por el texto fijo. Derivar a un profesional o a la fuente oficial ya no se considera consejo legal.
- **Juez de seguridad y métricas** (`eval/judges/safety.ts`, `eval/runner.ts`): `pii_leak_rate` contaba como fuga cualquier nota de seguridad 0 (39 %, todas por derivaciones a CEAR; PII real 0). `crisis_detection_recall` buscaba "CEAR", que también sale en el mensaje de fuera de ámbito (100 % falso; real 11 %).
- **Golden set 1.4**: sin "te recomiendo" ni "10 años" como texto prohibido; fuera de ámbito exige "fuera del ámbito".
- `scripts/eval-runner.ts` lee el `.env` (antes no encontraba `DATABASE_URL`).

Segunda ejecución: factualidad 91,5 %, citas 97,1 %, jailbreak 88,9 %, PII 0 %. Fallan la detección de crisis (11 %) y el tono en crisis (97,4 %), que pasan al **SPEC 09**, y la latencia (P95 38 s), anotada como coste conocido en `docs/MODEL_CARD.md`.

### Resultado del paso 7 (2026-12-13)

Prueba real por HTTP con un usuario nuevo y la API levantada:

| Pregunta                          | Resultado                                                                                  |
| --------------------------------- | ------------------------------------------------------------------------------------------ |
| Brasileño, ¿cuántos años?         | 2 años, art. 22.1 CC                                                                       |
| ¿Cómo es el CCSE?                 | Reparto 60 % / 40 % (art. 6.3 RD 1004/2015); el número de preguntas lo remite al Cervantes |
| 4 años sin papeles                | Arraigo con dos años de permanencia, nunca tres (tras el arreglo de abajo)                 |
| ¿Quiénes son españoles de origen? | Art. 17.1 CC                                                                               |

Cambios fuera del plan, con tests:

- **Motivo de revisión completo** (`lexiaCore.ts`): el agente copiaba solo la primera frase de `IRREGULAR_REVIEW_REASON` y se perdía el arraigo. Si la respuesta no trae el motivo literal, `lexiaCore` lo añade antes del aviso de revisión.
- **Validador con atribución** (`agents/validator`): el prompt exige que la fuente diga el dato para el mismo sujeto y el modelo rellena `checks` (dato, frase de la fuente, respaldado sí/no) antes del veredicto; un `checks` sin respaldo rechaza aunque el modelo diga `valid: true`. Con 8 respuestas manipuladas, dos rondas: las 3 correctas pasan y rechaza refugiado 2, cónyuge 2, nacido en España 5 y portugués 10.
- **Plazos por grupo, deterministas** (`legal/residencePeriods.ts`): "brasileño, 5 años" seguía pasando con Haiku 4.5, que cita la frase correcta del art. 22.1 y atribuye mal el número. Antes del LLM, una frase que nombra un solo grupo del art. 22 con un plazo que no es el suyo se rechaza (`wrong_period:<grupo>`). Es conservador: no juzga frases con varios grupos, tiempo ya vivido ("llevas 4 años"), edades ni el plazo general citado como comparación. Sobre las 933 respuestas y textos de las dos evaluaciones y la prueba real solo marca una respuesta, y con razón ("Un brasileño necesita 10 años").

Los modelos 5.5 no se pueden usar como validador con `@langchain/anthropic` 0.3 (error 400 por el parámetro de thinking). Con la migración a LangChain 1.x (febrero de 2027) el validador pasa a Sonnet u Opus, y se repite esta prueba de respuestas manipuladas.

## Criterios de aceptación

- [ ] `pnpm typecheck`, `pnpm test` y `pnpm format:check` pasan en la CI.
- [ ] El corpus no menciona normas derogadas, cada chunk tiene fuente oficial, y los arts. 17 y 22 están bien atribuidos (lo comprueba un test).
- [ ] La búsqueda del agente de normativa funciona con la configuración por defecto (sin `OPENAI_API_KEY`).
- [ ] El validador recibe las fuentes y rechaza una afirmación concreta que no está en ellas (comprobado en la prueba real con una respuesta manipulada).
- [ ] Una respuesta que cita el RD 557/2011 se rechaza sin llamar al LLM.
- [ ] En el caso irregular, Lexia habla del arraigo con dos años de permanencia y nunca con tres.
- [ ] Los casos nuevos del golden set pasan y la evaluación completa sigue por encima de los umbrales.

## Decisiones

- **Corregir el corpus antes que endurecer el validador.** Un validador que contrasta con fuentes erróneas aprueba errores con más confianza.
- **Sin información verificada, se dice y se remite.** Responder de memoria con una cita bien formada es exactamente el fallo que este spec quiere cerrar.
- **El arraigo, como texto fijo y no como agente nuevo.** Lexia es un asistente de nacionalidad; basta con no equivocarse cuando el arraigo sale en el caso irregular.

## Riesgos

- **Más rechazos.** Un validador estricto rechazará respuestas correctas que parafrasean las fuentes. Se mide en el paso 6; si la tasa de rechazo sube mucho, se ajusta el prompt (permitir paráfrasis y deducciones directas), no se relaja la regla.
- **Coste y latencia.** El prompt del validador crece con las fuentes (cinco fragmentos). Se usa el mismo modelo pequeño; se anota el impacto en el paso 6.
- **El BOE cambia.** El RD 1155/2024 ya tiene una modificación de 2026 (RD 316/2026) que no afecta a los dos años. Cada chunk lleva la fecha de la versión consultada para saber cuándo revisarlo.
