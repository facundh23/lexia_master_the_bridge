# SPEC 03 — Simulacro CCSE dentro del chat

> **Estado:** Implementado
> **Depende de:** SPEC 01 (pipeline de `runOrchestrator` con `onStatus`)
> **Fecha:** 2026-11-07
> **Objetivo:** Que el usuario pueda hacer un simulacro del examen CCSE conversando con Lexia, como una ruta más del orquestador, sin perder el intento si cambia de tema y sin que el LLM decida qué respuesta es correcta.

---

## Por qué existe este spec

El simulacro CCSE solo existe en la página `/quiz`, a través de `/api/ccse/*`. El orquestador (`packages/core/src/agents/orchestrator/graph.ts`) no lo conoce: el triage solo enruta a `normativa`, `eligibility` u `out_of_scope`. Las tools de `agents/ccse/tools.ts` existen, pero ningún agente las usa. En la demo, el "sistema multi-agente" son en realidad dos agentes con LLM y un endpoint aparte.

El diseño de alto nivel está en `docs/superpowers/specs/2026-09-26-ccse-chat-and-human-review-design.md` (parte 1). Este spec lo concreta sobre el código actual, que cambió con SPEC 01. La parte 2 de ese diseño (revisión humana automática en eligibility) va en un spec propio.

Al releer el código aparecen estos problemas, que el spec resuelve:

1. **Un intento sin terminar no guarda sus preguntas.** `generateCcseQuiz` inserta en `ccse_attempts`, pero las filas de `ccse_attempt_questions` se escriben recién en `evaluateCcseAnswers`. La base sabe que hay un intento abierto, pero no qué preguntas tiene, así que no se puede retomar.
2. **El puntaje se puede inflar.** `evaluateCcseAnswers` calcula `maxScore = answers.length` y no comprueba que las preguntas pertenezcan al intento. Mandar 25 veces la misma pregunta con la respuesta correcta da 25/25 "APROBADO", y un intento se puede volver a enviar después de cerrado.
3. **El validator tiene un default implícito.** `runValidatorAgent` elige el prompt con `route === 'eligibility' ? ELIGIBILITY : NORMATIVA`, así que cualquier ruta nueva cae en el prompt de normativa, que exige una cita legal y rechazaría toda respuesta del CCSE.
4. **Un "b" a mitad del examen iría a `out_of_scope`.** El triage solo ve el mensaje y los 2 últimos del historial.
5. **Ya existen intentos abiertos sin preguntas guardadas** (los creados por `/quiz` y nunca enviados). Sin un filtro, el chat los vería como "intento en curso" con 0 preguntas.

---

## Alcance

**Dentro:**

- Columna `position` en `ccse_attempt_questions`, con migración.
- `generateCcseQuiz` guarda las preguntas del intento al generarlo, en la misma transacción que el intento.
- `evaluateCcseAnswers` pasa a actualizar esas filas, valida que las preguntas sean del intento y no estén repetidas, toma `maxScore` del intento y rechaza un intento ya cerrado.
- Funciones de estado nuevas en `agents/ccse/agent.ts`: `getActiveCcseAttempt`, `startCcseAttempt`, `answerCcseQuestion` y `abandonCcseAttempt`.
- Un agente conversacional `runCcseAgent` (`agents/ccse/chatAgent.ts`) con cuatro tools atadas al `userId` del request. Reemplaza a `createGenerateCcseQuizTool` y `createEvaluateCcseAnswerTool`, que no tienen otros usos.
- Ruta `ccse` en el triage, con el flag `hasActiveCcseAttempt` como contexto.
- `case 'ccse'` en `runOrchestrator`, sin validator, y una etapa `practicing` en `onStatus`, con su texto en la web.
- El validator elige el prompt con un `switch` exhaustivo: `ccse` y `out_of_scope` se saltan y una ruta desconocida lanza un error.
- Ajustes en `/api/ccse/attempts/:id/submit` para devolver 400 o 409 ante las nuevas validaciones.

**Fuera de alcance:**

- Revisión humana automática en eligibility (parte 2 del diseño, spec propio).
- Botones de respuesta rápida en la web: el chat funciona con texto, porque el canal MCP no tiene interfaz.
- Exponer el simulacro como tool del servidor MCP.
- Expiración automática de intentos abiertos.
- Cambios en la página `/quiz`, salvo que siga funcionando.
- Unificar los `getCoreDb()` duplicados del core.

---

## Modelo de datos

```ts
// packages/db/src/schema/ccse.ts — ccse_attempt_questions
position: integer('position').notNull().default(0), // orden de presentación, 0-based
```

La migración se genera con `pnpm --filter @lexia/db db:generate`. Las filas existentes (de intentos ya evaluados) quedan con `position = 0`, que no se usa para nada porque esos intentos están cerrados.

Estados de un intento, sin columnas nuevas:

| Estado     | `completedAt` | `score` |
| ---------- | ------------- | ------- |
| Abierto    | `NULL`        | `NULL`  |
| Terminado  | fecha         | número  |
| Abandonado | fecha         | `NULL`  |

**Intento activo** de un usuario: el más reciente con `completedAt IS NULL` y al menos una pregunta sin responder en `ccse_attempt_questions`. Los intentos abiertos antiguos, sin preguntas guardadas, no cuentan como activos.

Tipos nuevos en el core:

```ts
// packages/core/src/agents/ccse/agent.ts
export interface ActiveCcseAttempt {
  attemptId: string;
  total: number;
  answered: number;
  correct: number;
  nextQuestion: {
    questionId: string;
    position: number;
    questionText: string;
    options: string[];
  } | null;
}

export type StartCcseResult =
  | { ok: true; attempt: ActiveCcseAttempt }
  | { ok: false; error: 'ACTIVE_ATTEMPT_EXISTS'; active: ActiveCcseAttempt }
  | { ok: false; error: 'NO_QUESTIONS' };

export interface AnswerCcseResult {
  isCorrect: boolean;
  selectedOption: number;
  correctOption: number;
  correctOptionText: string;
  source: string | null; // ccse_questions.source
  progress: { answered: number; total: number; correct: number };
  nextQuestion: ActiveCcseAttempt['nextQuestion'];
  finished: { score: number; maxScore: number; passed: boolean } | null;
}

// packages/core/src/agents/orchestrator/state.ts
export type Route = 'normativa' | 'eligibility' | 'ccse' | 'out_of_scope';
export type StreamStatus /* las de SPEC 01 */ = 'practicing';
export interface OrchestratorInput {
  /* … */
  hasActiveCcseAttempt?: boolean;
}
```

Las cuatro funciones de estado reciben el `userId` y solo operan sobre intentos de ese usuario.

---

## Comportamiento en el chat

- **Una pregunta por mensaje**, con las opciones como `a)`, `b)`, `c)` y `d)`. El usuario responde con la letra, con el texto de la opción o con frases como "la segunda".
- **La corrección la decide la tool**, con `correctOption` de la base. El prompt prohíbe al agente juzgar una respuesta por su cuenta. La respuesta muestra la opción que se registró, si fue correcta, cuál era la correcta y la fuente (`ccse_questions.source`). Si `source` es `NULL`, no se añade ninguna explicación libre.
- **Si ya hay un intento abierto y el usuario pide uno nuevo**, `start_ccse_quiz` devuelve `ACTIVE_ATTEMPT_EXISTS` con el progreso, y el agente pregunta si quiere retomarlo o abandonarlo. Nunca se descarta un intento sin preguntar.
- **El usuario puede cambiar de tema a mitad del examen.** El triage sigue enviando las preguntas legales a `normativa` o `eligibility`, y el intento queda guardado para retomarlo después.
- **Al terminar**, el agente muestra el resultado (aciertos, porcentaje y si aprueba con el 60%).
- **El texto del agente no puede activar el detector de consejo legal.** El prompt evita frases como "te recomiendo que", porque `legalAdviceDetector` reemplazaría toda la respuesta.

Tools del agente, todas atadas al `userId` del request (el LLM nunca propone un `userId` ni un `attemptId` de otro usuario):

| Tool                      | Qué hace                                                                                  |
| ------------------------- | ----------------------------------------------------------------------------------------- |
| `get_active_ccse_attempt` | Devuelve el intento activo (progreso y siguiente pregunta) o que no hay ninguno.          |
| `start_ccse_quiz`         | Crea un intento de 25 preguntas. Falla con `ACTIVE_ATTEMPT_EXISTS` si ya hay uno abierto. |
| `answer_ccse_question`    | Registra la respuesta a la pregunta pendiente y devuelve la corrección y la siguiente.    |
| `abandon_ccse_attempt`    | Cierra el intento activo sin puntaje.                                                     |

`answer_ccse_question` solo acepta la pregunta pendiente actual (la de menor `position` sin responder). Así no se puede responder fuera de orden ni dos veces la misma.

---

## Plan de implementación

Rama: `spec-03-ccse-en-el-chat`. Cada paso es un commit que deja typecheck y tests en verde, y empieza por el test.

1. **Guardar las preguntas del intento.** Añadir `position` al esquema y generar la migración. `generateCcseQuiz` inserta el intento y sus preguntas en una transacción. `evaluateCcseAnswers` actualiza esas filas, rechaza preguntas ajenas o repetidas y un intento cerrado, y toma `maxScore` del intento. La ruta `submit` devuelve 400 o 409 según el caso. Tests de integración con Postgres en `apps/api/tests/ccse.test.ts`, incluido el caso de inflar el puntaje.
2. **Funciones de estado.** `getActiveCcseAttempt`, `startCcseAttempt`, `answerCcseQuestion` y `abandonCcseAttempt`, con registro en el audit log NHI (`read:ccse_bank` y `write:ccse_attempts`). Tests de integración con Postgres: retomar un intento sin `attemptId` en el historial, `ACTIVE_ATTEMPT_EXISTS`, respuesta fuera de orden, cierre con puntaje al responder la última, abandono sin puntaje, propiedad por `userId` e intentos antiguos sin preguntas ignorados.
3. **Validator sin default implícito.** `switch` exhaustivo sobre `Route`, situado antes del `try/catch`, para que una ruta sin configurar no se disfrace de rechazo fail-secure. Tests en `packages/core/tests/agents/validator.test.ts`.
4. **Agente CCSE para el chat.** `chatAgent.ts` con `createReactAgent`, el modelo de `CCSE_MODEL` (por defecto Haiku) y las cuatro tools. Reescribir `ccse/prompt.ts` para el formato conversacional. Eliminar `ccse/tools.ts`. Tests de las tools con las funciones de estado mockeadas: el `userId` sale del cierre y no del LLM, y el texto de la corrección sale de la tool.
5. **Triage.** Añadir `ccse` al enum, con ejemplos del límite (`"¿qué es el CCSE?"` sigue siendo `normativa`) y el flag `hasActiveCcseAttempt` en el prompt. Tests con el LLM mockeado: el flag llega al prompt y `ccse` es una ruta válida.
6. **Orquestador, `lexiaCore` y web.** `case 'ccse'` en `runOrchestrator`, con `onStatus('practicing')` y sin validator. `lexiaCore` consulta `getActiveCcseAttempt` antes del orquestador y pasa el flag. La web añade el texto de la etapa `practicing`. Tests en `orchestrator.test.ts` y `lexiaCore.test.ts`.
7. **Verificación manual.** Smoke en local (ver criterios).

---

## Criterios de aceptación

- [x] `pnpm typecheck`, `pnpm test` y `pnpm format:check` pasan en la CI.
- [x] Generar un simulacro guarda una fila por pregunta en `ccse_attempt_questions`, con `position` de 0 a N-1.
- [x] `submit` con preguntas repetidas o ajenas al intento devuelve 400, y sobre un intento cerrado devuelve 409.
- [x] El puntaje se calcula sobre `ccse_attempts.maxScore`, no sobre el número de respuestas enviadas.
- [x] La página `/quiz` sigue generando y corrigiendo simulacros.
- [x] `runValidatorAgent` con una ruta desconocida lanza un error en vez de devolver `validator_error_fail_secure`.
- [x] Smoke en el chat: "quiero hacer un simulacro del CCSE" inicia un intento y muestra la primera pregunta con opciones a) a d).
- [x] Smoke en el chat: responder "b" registra la opción 1 y muestra si es correcta, la opción correcta y la fuente.
- [x] Smoke en el chat: una pregunta legal a mitad del examen se responde por `normativa`, con cita, y después "c" vuelve al simulacro en la pregunta siguiente.
- [x] Smoke en el chat: pedir otro simulacro con uno abierto hace que Lexia pregunte si retomar o abandonar, y no se crea un intento nuevo hasta que el usuario elige.
- [x] Smoke en el chat: al responder la última pregunta se muestra el resultado y el intento queda cerrado con puntaje en `/api/ccse/history`.
- [x] Smoke en el chat: "¿qué es el CCSE?" sin intento abierto se responde por `normativa`.

Verificación del 2026-12-07: los criterios de datos y del validator los cubren los tests de integración de `apps/api` y del core. El de `/quiz` y los dos primeros smokes los hizo el usuario en la web. Los otros cuatro smokes se corrieron contra la API local en una conversación nueva: con un intento abierto en la pregunta 5, "quiero empezar otro" ofreció retomar o abandonar sin crear un intento (2 antes, 2 después); una pregunta legal fue a `normativa` con cita y la "c" siguiente registró la pregunta 5; se respondieron las 25 preguntas y el intento quedó cerrado con 6/25 en `/api/ccse/history`; "¿qué es el CCSE?" fue a `normativa`. En el audit log: 21 respuestas por el atajo de la letra, 2 por el LLM y ningún `ccse_response_rejected`. La CI del PR #5 pasó entera. Para dejarla en verde hizo falta formatear el documento de diseño de este spec y añadir un override de `cross-spawn` (cambio 9). En local, `format:check` sigue fallando en unos 40 archivos por los finales de línea CRLF de Windows, ya antes de este spec.

---

## Decisiones

- **Sí:** guardar las preguntas al generar el intento. Es lo que permite retomarlo desde la base sin depender del historial del chat.
- **No:** guardar el `attemptId` en el historial de la conversación. El historial lo comparten todos los agentes y solo admite `{role, content}`.
- **Sí:** consultar el intento activo antes del triage y pasarlo como flag. Que haya un intento abierto es un dato de la base, no algo que deba inferir un LLM.
- **No:** saltarse el triage cuando hay un intento abierto. Las preguntas legales a mitad del examen irían a un agente sin RAG ni validator.
- **Sí:** una pregunta por mensaje. Con 25 preguntas en un mensaje habría que interpretar respuestas como "1a 2c 3b", con errores silenciosos.
- **Sí:** `answer_ccse_question` solo acepta la pregunta pendiente actual. Elimina las respuestas fuera de orden o duplicadas sin lógica adicional.
- **No:** validar las respuestas del CCSE con el validator. No son asesoramiento legal, y el dato factual (qué opción es correcta y su fuente) sale de la base. El output pipeline (PII, disclaimer, detector de consejo legal) sí se aplica.
- **Sí:** que una ruta desconocida en el validator lance un error fuera del `try/catch`. Un bug de configuración debe verse como error, no como un rechazo normal.
- **Sí:** Haiku para el agente CCSE. Solo formatea preguntas y llama tools; no necesita razonamiento extendido.
- **Sí:** `/api/ccse/quiz` (página `/quiz`) no aplica la regla de un solo intento abierto. El usuario pulsa explícitamente "nuevo simulacro" en una interfaz. Si deja uno abierto, el chat lo verá como intento activo y ofrecerá retomarlo.
- **Sí:** los intentos abiertos sin preguntas guardadas no cuentan como activos. Evita migrar datos y cubre los intentos antiguos.
- **Sí:** tests de integración con Postgres en `apps/api` para la lógica de intentos. Los tests del core mockean la base cadena a cadena, y esta lógica (transacciones y consultas con varias tablas) se prueba mejor contra una base real.

---

## Cambios durante la implementación

1. **Cadena de snapshots de drizzle reparada (paso 1).** `db:generate` no funcionaba: drizzle-kit 0.28 no resuelve los imports `.js` del esquema ESM, por eso las migraciones 0004 a 0006 se escribieron a mano. Además, el snapshot 0004 tenía índices con un formato inválido y los snapshots 0005 y 0006 estaban vacíos, así que cualquier `generate` habría intentado recrear todas las tablas. Se corrige así: el script `db:generate` ejecuta drizzle-kit con el loader de `tsx` (añadido como devDependency de `@lexia/db`), el snapshot 0006 se regenera a partir del esquema actual (verificado columna por columna contra la base: 157 columnas, sin diferencias, y `generate` sin cambios responde "No schema changes") y los índices del 0004 pasan al formato correcto. Solo con eso la migración 0007 sale con una única sentencia `ALTER TABLE`.
2. **`ccse/tools.ts` se elimina en el paso 1, no en el 4.** El cambio de firma de `evaluateCcseAnswers` (ahora recibe el `userId`) rompía `createEvaluateCcseAnswerTool`, que no tenía usos.
3. **`evaluateCcseAnswers` comprueba la propiedad del intento y lanza un error si no hay base.** Antes, la ruta comprobaba la propiedad y la función devolvía un puntaje 0 en silencio ante cualquier error. Ahora devuelve `{ ok: false, error }` (`NOT_FOUND`, `ALREADY_COMPLETED` o `INVALID_ANSWERS`), y un fallo de base llega al error handler global como 500.
4. **`answerCcseQuestion` recibe el `questionId` y devuelve errores tipados (paso 2).** Además de la opción, recibe la pregunta a la que responde. Si no coincide con la pendiente actual devuelve `NOT_CURRENT_QUESTION`: así una respuesta pensada para una pregunta anterior no se registra en la siguiente. Los errores van envueltos en `{ ok: false, error }` (`NO_ACTIVE_ATTEMPT`, `NOT_CURRENT_QUESTION` e `INVALID_OPTION`), igual que en `startCcseAttempt`. El `UPDATE` exige `selected_option IS NULL`, de modo que dos mensajes simultáneos no registran dos veces la misma pregunta.
5. **`getActiveCcseAttempt` no escribe en el audit log.** `lexiaCore` la llamará en cada mensaje del chat para el flag del triage, y registrar cada lectura llenaría el log. Sí se registran `generate_quiz`, `answer_question`, `abandon_quiz` y `evaluate_quiz`, todas con el scope `write:ccse_attempts`.
6. **Un test dependía del default implícito del validator (paso 3).** `tests/guardrails/failsecure.test.ts` comprobaba el rechazo fail-secure ante un timeout llamando al validator con una ruta inexistente (`'tramites'`), que caía en silencio en el prompt de normativa. Con el `switch` exhaustivo ese test lanza el error de configuración; se cambia la ruta a `'normativa'`, que es lo que el test quería probar. El typecheck no lo detectó porque el `tsconfig.json` del core solo incluye `src/`, así que los tests no se comprueban con `tsc` (queda fuera de alcance). También se añade `ccse` al tipo `Route` en este paso, porque el `switch` lo necesita.
7. **Guard determinista sobre la respuesta del agente CCSE (paso 4).** Que el prompt prohíba inventar la corrección no basta, porque el agente no pasa por el validator. `agents/ccse/responseGuard.ts` comprueba que la corrección (✅/❌, "Tu respuesta", "Respuesta correcta"), la "Fuente", cada pregunta, el progreso y el resultado final salgan copiados literalmente de una tool llamada en ese turno o del estado leído de la base. Si no, `runCcseAgent` descarta el texto, responde con uno construido en código a partir de las mismas tools (`buildCcseFallback`) y registra `ccse_response_rejected` en el audit log. Para que el resultado final se pueda comprobar igual que el progreso, `answer_ccse_question` devuelve `finished.resultText` y el prompt pide copiarlo tal cual.
8. **Atajo determinista para una letra suelta (smoke del paso 7).** En el smoke, ante una "c", el agente escribió la corrección sin llamar a `answer_ccse_question` (imitaba la corrección anterior del historial). El guard la rechazó, pero el respaldo solo decía "Seguimos con el simulacro" y el usuario tuvo que repetir la respuesta sin saber por qué. Dos cambios: (a) con un intento abierto, un mensaje que es solo una letra (`parseOptionLetter`: "c", "C", "c)", "la c", "opción b") se registra en código, con la misma función que usa la tool (`answerPendingQuestion`), y la respuesta se arma sin LLM; las respuestas libres ("la segunda", "El Teide") siguen yendo al agente con el guard. Esto también elimina para las letras el riesgo de que el LLM traduzca mal la letra a índice. (b) Si el guard rechaza una corrección por `correction_without_tool`, el respaldo dice "No llegué a registrar tu respuesta. ¿Me la repites?".
9. **Override de `cross-spawn` (CI del PR).** `pnpm audit` y Trivy fallaban por tres avisos nuevos sobre `cross-spawn` 7.0.6 (CVE-2026-137197, 137198 y 137199), que llega como dependencia transitiva de eslint y del SDK de MCP. No es parte del alcance, pero bloqueaba la CI. Se añadió `"cross-spawn@<7.1.1": "7.1.1"` a `pnpm.overrides`, con la versión exacta porque toda la serie corregida se publicó hace menos de dos semanas.

---

## Riesgos

| Riesgo                                                                                                    | Mitigación                                                                                                                                   |
| --------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| El triage manda un "b" a `out_of_scope` o una pregunta legal a `ccse`                                     | Flag `hasActiveCcseAttempt` y ejemplos del límite en el prompt. Smokes de ambos casos.                                                       |
| El LLM traduce mal la letra a índice (por ejemplo "b" → 2)                                                | La respuesta del agente muestra la opción registrada con su texto, así el usuario ve el error. Smoke específico.                             |
| El agente afirma que una respuesta es correcta sin llamar a la tool                                       | El prompt lo prohíbe y la corrección solo se muestra a partir del resultado de `answer_ccse_question`. Test de que el texto sale de la tool. |
| `legalAdviceDetector` reemplaza toda la respuesta del CCSE por una frase como "te recomiendo que repases" | El prompt evita esas formulaciones. Si aparece en el smoke, se ajusta el prompt.                                                             |
| La página `/quiz` deja de funcionar por el cambio de `INSERT` a `UPDATE`                                  | Tests de integración de la ruta `submit` y smoke de `/quiz`.                                                                                 |
| Un intento creado por `/quiz` aparece en el chat como "intento en curso"                                  | Comportamiento aceptado (ver Decisiones): el chat ofrece retomarlo o abandonarlo.                                                            |

---

## Qué **no** entra en este spec

- Revisión humana automática en eligibility.
- Botones de respuesta rápida en la web.
- Simulacro CCSE en el servidor MCP.
- Expiración automática de intentos abiertos.
- Unificar los `getCoreDb()` del core.

Cada uno de estos puntos, si se hace, va en su propio spec.
