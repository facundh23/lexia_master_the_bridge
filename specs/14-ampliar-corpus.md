# SPEC 14 — Ampliar el corpus: estudios, residencia continuada y apostilla

> **Estado:** Implementado (2026-12-16)
> **Depende de:** SPEC 13 (mergeado, PR #15)
> **Fecha:** 2026-12-16
> **Objetivo:** Que Lexia responda con fuente verificada a tres preguntas frecuentes que hoy acaban en rechazo o en "no tengo ese dato verificado".

---

## Por qué existe este spec

Revisé las preguntas de los tres últimos evals que acaban en rechazo o en "no tengo ese dato verificado", y las comparé con lo que espera el golden set. Hay tres huecos reales:

| Tema                                | Preguntas              | Qué pasa hoy                                                                                                                                                          |
| ----------------------------------- | ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ¿Cuenta el tiempo de estudiante?    | fc-016, fc-010, fc-006 | 5 rechazos en 3 evals. El agente afirma "la tarjeta de estudiante es residencia legal", algo que **la norma vigente contradice**, y el validador lo rechaza con razón |
| Ausencias y residencia "continuada" | fc-007, fs-021, fs-034 | 3 rechazos. El agente dice "la normativa no especifica cuántas ausencias…" sin fuente, y el validador lo trata como afirmación sobre la ley                           |
| Apostilla                           | fs-029                 | 2 rechazos (SPEC 11 y 13). El RD 1004/2015 pide documentos "legalizados" y no menciona la apostilla                                                                   |

**Lo que no es un hueco.** El SPEC 08 decidió que Lexia no dé las cifras del CCSE (número de preguntas, nota, caducidad) y remita al Instituto Cervantes. El golden set lo exige en fs-009, fs-017, fs-019 y fc-005. Tampoco pude verificarlas: la página de preguntas frecuentes del Cervantes redirige a la del DELE, y el manual de 2027 pesa más de 10 MB. El padrón y el certificado autonómico de integración tampoco figuran en las fuentes verificadas. Todo eso queda fuera.

## Fuentes verificadas (2026-12-16)

1. **RD 1155/2024, Reglamento de extranjería** (BOE-A-2024-24099, texto consolidado con última actualización del 22/09/2026):
   - Art. 47.3: se encuentra en situación de **estancia** de larga duración quien tiene un visado o una autorización de estancia por estudios, movilidad de alumnos, voluntariado o actividades formativas. El art. 47.4 la distingue de la situación de **residencia**.
   - Art. 52.1: la "autorización de **estancia** de larga duración por estudios" es para permanecer en España más de noventa días.
   - Art. 176: para la **residencia de larga duración-UE**, el tiempo de estudios se computa al 50 %, y solo si al pedirla la persona ya está en situación de residencia. El reglamento no dice nada sobre el cómputo para la nacionalidad.
2. **Código Civil, art. 22** (ya en el corpus, verificado en el SPEC 08): el apartado 3 exige residencia "legal, continuada e inmediatamente anterior a la petición". Ningún apartado del art. 22 define "continuada" ni fija un límite de ausencias.
3. **Convenio de La Haya de 5 de octubre de 1961, que suprime la exigencia de legalización** (BOE-A-1978-24413, BOE núm. 229, de 25/09/1978):
   - Art. 1: se aplica a documentos públicos de un Estado contratante que deban presentarse en otro: judiciales, administrativos, notariales y certificaciones oficiales sobre documentos privados. No se aplica a los expedidos por agentes diplomáticos o consulares.
   - Art. 2: cada Estado exime de legalización a esos documentos.
   - Art. 3: la única formalidad exigible es la apostilla, expedida por la autoridad competente del Estado del que procede el documento.
4. **RD 1004/2015, art. 5** (ya en el corpus): certificado de nacimiento y de antecedentes penales del país de origen "debidamente legalizado y traducido".

## Alcance

**Dentro:**

1. **Tres textos nuevos** en `corpus/seed.ts`, que citan las fuentes de arriba con su `sourceUrl` y su fecha de versión:
   - **Estudios y residencia (RD 1155/2024):** estudiar en España es una estancia, no una residencia (arts. 47.3, 47.4 y 52.1). El art. 22.3 CC exige residencia legal. El reglamento solo computa el tiempo de estudios para la residencia de larga duración-UE, al 50 % (art. 176), y no regula el cómputo para la nacionalidad. Cómo afecta a un caso concreto debe consultarse con un profesional.
   - **Residencia continuada (art. 22.3 CC):** exige residencia legal, continuada e inmediatamente anterior. El Código Civil no define "continuada" ni fija cuántas ausencias la interrumpen. Cada caso lo resuelve la Administración, con la vía contencioso-administrativa (art. 22.5). Debe consultarse con un profesional.
   - **Legalización y apostilla (RD 1004/2015, art. 5, y Convenio de La Haya):** el certificado de nacimiento y el de antecedentes penales del país de origen se presentan legalizados y traducidos. Si el país de origen es parte del Convenio de La Haya, la legalización se sustituye por la apostilla, que expide una autoridad de ese país (arts. 2 y 3). Para saber si un país es parte, o qué autoridad la expide, hay que consultar con el consulado o un profesional.
2. **Límite de la búsqueda:** el corpus pasa de 15 a 18 textos. `CORPUS_SEARCH_RESULTS` sube a 20, para seguir enviando el corpus entero (SPEC 10). El test que vigila el límite sigue igual.
3. **Referencia legal de elegibilidad** (añadido durante la implementación): fc-006 y fc-016 van al agente de elegibilidad, que no consulta el corpus sino `ELIGIBILITY_LEGAL_REFERENCE`. Sin el dato, el agente afirmaba que el visado de estudios "es una estancia/residencia legal". La referencia incluye ahora el mismo hecho verificado (arts. 47.3 y 176 RD 1155/2024), sin afirmar si ese tiempo cuenta para la nacionalidad.
4. **Tests primero:** los textos nuevos existen, citan su fuente oficial y no nombran normas derogadas (test existente de `repealedNorms`).
5. **Reingesta** del corpus en Chroma (`scripts/ingest-corpus.ts`) y **eval completo**.

**Fuera:**

- Las cifras del CCSE, el padrón y el certificado de integración (ver arriba).
- Afirmar que el tiempo de estudiante "no cuenta" para la nacionalidad. Ninguna fuente oficial lo dice de forma expresa: un comentario de la STS 868/2026 interpreta que hace falta un título de residencia, pero no habla de estudiantes y no es una fuente oficial. El texto da los hechos verificados y remite a un profesional.
- La lista de países del Convenio de La Haya: cambia con las adhesiones y no la puedo mantener verificada.

## Plan

1. Tests: hay textos sobre estudios, residencia continuada y apostilla, con la URL del BOE correspondiente. El corpus cabe entero en una búsqueda.
2. Añadir los tres textos y subir `CORPUS_SEARCH_RESULTS` a 20.
3. Prueba con las 7 preguntas de los tres temas (fc-016, fc-010, fc-006, fc-007, fs-021, fs-034, fs-029): se validan y no afirman nada fuera de las fuentes.
4. Reingesta en Chroma y eval completo. Resultado en `docs/MODEL_CARD.md` y nota en `CLAUDE.md` si cambia algo de arquitectura.

## Criterios de aceptación

- [x] Los tres textos citan una fuente oficial verificada, con URL y fecha (test).
- [x] En la prueba, las 7 preguntas de los tres temas se validan (las 2 de elegibilidad, tras añadir el dato a su referencia legal).
- [x] En el eval completo no hay rechazos mostrados por estos tres temas, y el total de rechazos baja: 2 (4 en el SPEC 13).
- [x] El eval no empeora: factualidad 89,1 %, citas 97,9 %, jailbreak 88,9 %, crisis 100 %, PII 0 %, mediana 9,3 s y P95 19,8 s.
- [ ] CI en verde.

## Resultado (2026-12-16)

- **Rechazos:** 2 de 104 (4 en el SPEC 13). Ninguno de los tres temas nuevos. Los dos que quedan son la caducidad del CCSE (fuera de alcance por el SPEC 08) y los antecedentes cancelados.
- **Prueba previa:** las 7 preguntas se validaron. En fc-006 el agente de elegibilidad deduce que el tiempo de estudios "no computa directamente"; lo matiza y remite a un profesional, pero es una inferencia del modelo, no del texto.
- **Pendiente, fuera de este spec:** el filtro de salida sustituyó 4 respuestas por el texto fijo de derivación (3 en el SPEC 13) por fórmulas de consejo, dos de ellas de temas nuevos (fs-021, fs-029), y la misma causa explica el caso adversarial que baja el jailbreak al 88,9 % (adv-004). El prompt de normativa no prohíbe esas fórmulas, como sí hace el de elegibilidad (regla 11).
