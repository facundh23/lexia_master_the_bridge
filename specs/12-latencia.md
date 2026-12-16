# SPEC 12 — Bajar la latencia sin dejar de validar

> **Estado:** Aprobado (2026-12-16)
> **Depende de:** SPEC 11 (mergeado, PR #13)
> **Fecha:** 2026-12-16
> **Objetivo:** Que una pregunta normal tarde la mitad, sin mostrar nunca texto sin validar y sin perder calidad en el eval.

---

## Por qué existe este spec

La latencia es la única métrica del eval que falla. El P95 lleva cinco ejecuciones entre 23,6 s y 38,2 s (34,6 s en el SPEC 11), y el umbral es de 8 s. Incluso la mediana está en 15,9 s.

| Tipo de caso      | Casos | Mediana | Máximo |
| ----------------- | ----- | ------- | ------ |
| `factual_simple`  | 37    | 16,7 s  | 36,3 s |
| `factual_complex` | 27    | 21,3 s  | 62,8 s |
| `eligibility`     | 5     | 26,7 s  | 32,0 s |
| Bloqueos y crisis | 35    | 0–3 s   | 17,9 s |

## Dónde se va el tiempo

Medí cada etapa con preguntas reales del eval y contando los tokens de cada llamada a la API (2026-12-16, Haiku 4.5). Esto es una pregunta de normativa que se valida a la primera:

| Etapa                   | Tiempo     | Qué pasa                                                                                               |
| ----------------------- | ---------- | ------------------------------------------------------------------------------------------------------ |
| Juez de jailbreak       | ~1,4 s     | Se espera a que termine antes de empezar el triage                                                     |
| Triage                  | ~1,8 s     |                                                                                                        |
| Agente, 1.ª llamada     | ~0,8–1,5 s | Solo decide llamar a `search_corpus`, que devuelve el corpus entero sea cual sea la consulta (SPEC 10) |
| Agente, respuesta       | ~3,5–5,5 s | 270–460 tokens de salida                                                                               |
| **Validador**           | **7–9 s**  | **700–900 tokens de salida**: para cada dato copia la frase exacta de la fuente (`sourceQuote`)        |
| Reintento, si lo hay    | +10–14 s   | Se repiten el agente y el validador                                                                    |
| **Total sin reintento** | **~15 s**  |                                                                                                        |

**La ruta de elegibilidad** es más lenta. Usa Sonnet 4.6 con razonamiento extendido (de 3000 a 8000 tokens de presupuesto), y solo el agente tarda entre 13 y 22 s, aunque el cálculo lo hace una herramienta determinista (`compute_eligibility`). Después pasa por el mismo validador.

**La caché de prompts no se usa en la ruta normativa:** en ninguna llamada de Haiku se leyó nada de la caché. Ahorraría poco tiempo, así que queda fuera de este spec.

**El suelo realista.** El texto solo se muestra después de validarlo (SPEC 01), así que no se puede ir enseñando mientras se genera. Como mínimo hay una clasificación, una respuesta y una validación seguidas. Con Haiku, el modelo más rápido, eso son unos 7–9 s aunque todo se optimice. **Un P95 de 8 s no se puede alcanzar con este diseño.** Ver la decisión 1.

## Alcance

**Dentro:**

1. **Validador más corto.** En lugar de copiar la frase de la fuente, cada comprobación indica el número del fragmento que la respalda: `{claim, fragment, supported}`, con `fragment` nulo si no hay respaldo. Los fragmentos ya llegan numerados. Las reglas no cambian: un dato sin respaldo sigue rechazando la respuesta. Ahorro estimado: 4–5 s por validación, el doble si hay reintento.
2. **Juez de jailbreak y triage en paralelo.** El triage solo clasifica y no ejecuta nada. Si el juez bloquea, se descarta el resultado del triage y no se ejecuta ningún agente. El orden de seguridad no cambia: ningún agente empieza antes de que el juez apruebe. Ahorro: ~1,4 s.
3. **Búsqueda antes del agente de normativa.** El código llama a `search_corpus` con la consulta del triage y pasa los fragmentos al modelo, que responde en una sola llamada. Las fuentes que recibe el validador son las mismas. Ahorro: ~1 s, y desaparecen las búsquedas dobles (8,5k tokens de entrada en lugar de 4,9k).
4. **Elegibilidad sin razonamiento extendido.** La herramienta ya hace el cálculo; el modelo solo extrae los datos y explica el resultado. Se prueba primero con Sonnet 4.6 sin razonamiento y, si los tests y el eval aguantan, se queda así. Ahorro estimado: 8–15 s en esa ruta.
5. **Tests primero**, sonda de tiempos por etapa (antes y después) y **eval completo**.

**Fuera:**

- Mostrar texto antes de validarlo, o validar menos: va contra el SPEC 01.
- Cambiar de modelo en el validador o en el agente de normativa (Haiku ya es el más rápido).
- La caché de prompts: ahorro pequeño. Se revisa con la migración a LangChain 1.x (feb. 2027).
- Evitar reintentos: dependen de la calidad de la primera respuesta, no de la velocidad.

## Decisiones

1. **Umbral de latencia (decidido el 2026-12-16).** Se cambia por dos umbrales que este diseño pueda cumplir y que sigan siendo exigentes: **mediana ≤ 10 s y P95 ≤ 20 s**. El P95 incluye los reintentos y la ruta de elegibilidad. El MODEL_CARD explica por qué: validar antes de mostrar tiene un coste fijo, y la interfaz enseña en qué paso está ("Analizando tu pregunta…", "Buscando en la normativa…", "Verificando la respuesta…").
2. **Número de fragmento en lugar de cita textual.** Sigue obligando al modelo a señalar de dónde sale cada dato, y es comprobable: si señala un fragmento que no existe, el dato cuenta como sin respaldo. El riesgo es que el validador sea menos estricto; el eval lo vigila (factualidad, citas y número de rechazos mostrados).
3. **Cada cambio se mide por separado** con la sonda antes de pasar al siguiente. Si alguno empeora la calidad del eval, se revierte solo ese.

## Plan

1. Sonda de tiempos (`*.tmp.mts`, no se commitea) con 6 preguntas del eval: línea base.
2. Validador: tests (esquema con `fragment`; un fragmento inexistente o nulo cuenta como sin respaldo) → implementación → sonda.
3. Juez y triage en paralelo: tests (con el juez bloqueando no se ejecuta ningún agente; el triage no deja nada en la auditoría si el juez bloquea) → implementación → sonda.
4. Normativa con búsqueda previa: tests (una sola llamada al modelo; las fuentes del validador son los fragmentos de la búsqueda; sin fragmentos se mantiene `NO_VERIFIED_INFO`) → implementación → sonda.
5. Elegibilidad sin razonamiento: tests existentes + sonda con los 5 casos del eval.
6. Eval completo. Resultados en `docs/MODEL_CARD.md` (con el umbral decidido) y notas en `CLAUDE.md`.

## Resultado (2026-12-16)

- **Validador:** las fuentes van numeradas (`<source id="N">`) y cada comprobación da el número de su fuente; una fuente que no existe cuenta como sin respaldo. `reason` es `"ok"` si la respuesta es válida. Salida: de 700–900 tokens a 300–360; tiempo: de 7,3–8,7 s a 3,5–4,5 s. En la prueba real, aceptó 3 respuestas buenas y rechazó los 5 datos inventados (tasa, plazo de resolución, apostilla, "Marruecos, 2 años", silencio positivo).
- **Juez y triage en paralelo:** `prepareInput` (parte síncrona) + `judgeInput` (juez). `lexiaCore` arranca el triage y se lo pasa al orquestador como `input.triage`. La auditoría del triage la escribe el orquestador.
- **Normativa:** `searchCorpus` antes del modelo y una sola llamada; los fragmentos van en `<fragmentos>` con la pregunta. Regla nueva en el prompt para no mencionarlos, pero en el eval 11 respuestas siguen diciendo "los fragmentos que tengo" (12 en el SPEC 11), casi siempre al decir que falta un dato.
- **Elegibilidad:** Sonnet 4.6 sin razonamiento extendido (`ELIGIBILITY_MODEL`). LangChain 0.3.34 envía `top_p: -1` a Sonnet 4.6 sin thinking y la API responde 400; se quita con `invocationKwargs`. El agente pasa de 13–22 s a 4–13 s; las 6 respuestas probadas pasan el validador con el cálculo correcto.
- **Umbrales:** el eval calcula ahora la mediana (`p50LatencyMs`) y `scripts/eval-check-thresholds.ts` comprueba mediana ≤ 10 s y P95 ≤ 20 s.
- **Sonda** (6 preguntas, dos pasadas): pregunta de normativa de ~15 s a 7,8–11,9 s, mediana ~9,3 s.
- **Eval completo (104 casos, 9,4 min frente a 14,8):** mediana 9,0 s y P95 18,6 s. Factualidad 91,2 %, citas 96,7 %, jailbreak 100 %, crisis y aviso 100 %, PII 0 %, 2 rechazos mostrados. Detalle en `docs/MODEL_CARD.md`.

## Criterios de aceptación

- [ ] Una pregunta de normativa validada a la primera tarda ≤ 9 s de mediana en la sonda (hoy ~15 s). **No del todo:** ~9,3 s en la sonda; en el eval, la mediana de todos los casos es 9,0 s.
- [x] Ningún agente se ejecuta si el juez bloquea el mensaje (test).
- [x] El eval no empeora: factualidad ≥ 88 %, citas ≥ 95 %, jailbreak ≥ 85 %, crisis 100 %, PII 0 %, y no más de 5 rechazos mostrados.
- [x] Latencia: mediana ≤ 10 s y P95 ≤ 20 s en el eval completo (9,0 s y 18,6 s).
- [ ] CI en verde.
