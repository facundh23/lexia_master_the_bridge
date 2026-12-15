# SPEC 11 — Salida estricta en las llamadas al modelo que devuelven datos

> **Estado:** Aprobado (2026-12-14)
> **Depende de:** SPEC 10 (mergeado, PR #12)
> **Fecha:** 2026-12-14
> **Objetivo:** Que una respuesta mal formada del modelo no descarte una respuesta buena ni bloquee a un usuario legítimo.

---

## Por qué existe este spec

En el eval del SPEC 10, Haiku 4.5 aprobó una respuesta pero devolvió el veredicto sin el campo `checks`. El parser de LangChain falló y el validador aplicó el rechazo fail-secure, así que el usuario recibió "no puedo proporcionar esa información" con una respuesta correcta:

```
[validator] error — fail-secure reject applied: Error: Failed to parse. Text: "{ "valid": true, "reason": "All concrete claims are grounded…" }"
Error: [{"code":"invalid_type","expected":"array","received":"undefined","path":["checks"]}]
```

Pasó 1 vez en 168 validaciones de los tres últimos evals (~0,6 %). Es poco, pero no depende de lo que diga el usuario: le puede tocar a cualquiera. Y no es solo el validador. LEXIA usa el mismo mecanismo (`withStructuredOutput`) en cuatro sitios, y en todos un fallo de formato acaba mal:

| Llamada                                    | Si el formato falla                                                      |
| ------------------------------------------ | ------------------------------------------------------------------------ |
| Validador (`agents/validator`)             | Se rechaza la respuesta: el usuario recibe el mensaje de rechazo         |
| Triage (`agents/orchestrator/triage.ts`)   | El orquestador devuelve el mensaje de rechazo                            |
| Juez de jailbreak (`llmJudgeJailbreak.ts`) | Se bloquea el mensaje del usuario como si fuera un ataque                |
| Clasificador de crisis (SPEC 09)           | Se queda con los patrones: una crisis que solo vería el modelo se pierde |

**Por qué pasa.** `@langchain/anthropic` 0.3 obliga al modelo a llamar a una herramienta con el esquema, pero no le obliga a cumplirlo: el modelo puede omitir un campo obligatorio.

**Qué ofrece la API.** Con `strict: true` en la herramienta, la API restringe la generación para que la salida cumpla el esquema JSON (documentación oficial: _Strict tool use_ y _Structured outputs_). Está disponible para Haiku 4.5 y para Sonnet y Opus, sin cabecera beta. Lo comprobé con una llamada real: con `strict: true` y nuestro esquema, Haiku devuelve los tres campos. Con un esquema no válido para strict, la API responde 400, así que LangChain 0.3.34 sí le pasa el campo `strict` a la API.

## Alcance

**Dentro:**

1. **Un helper común** (`src/llm/strictStructuredOutput.ts`) que, a partir del esquema zod de cada llamada, construye una herramienta con `strict: true` y un esquema JSON que la API acepta. Le quita lo que strict no admite (`minimum`, `maximum`, `minLength`, `maxLength`, `$schema`) y pone `additionalProperties: false` en todos los objetos.
2. **Validar igual en local.** La respuesta se sigue comprobando con el esquema zod completo, incluidas las restricciones que se quitaron (por ejemplo `confidence` entre 0 y 1). La documentación avisa de que una negativa del modelo o el límite de tokens pueden romper el formato igualmente. Si falla, se aplica lo mismo que hoy en cada caso (fail-secure).
3. **Las cuatro llamadas** pasan a usar el helper: validador, triage, juez de jailbreak y clasificador de crisis.
4. **Tests primero:** el esquema enviado cumple las reglas de strict; la herramienta lleva `strict: true`; una salida que no cumple el esquema zod sigue tratándose como error.
5. **Prueba real** de las cuatro llamadas con Haiku 4.5, y **eval completo**.

**Fuera:**

- Pasar a `output_config.format` (salida JSON en texto) en lugar de herramientas: LangChain 0.3 no lo soporta. Se revisa en la migración a LangChain 1.x (feb. 2027).
- Reintentar la llamada cuando falla el formato: con strict no debería hacer falta. Si el eval muestra que sigue pasando, se añade en otro spec.
- Cambiar los prompts o los modelos.

## Decisiones

1. **Esquema generado, no escrito a mano.** El esquema JSON sale del esquema zod (`toJsonSchema` de `@langchain/core`, el mismo que usa LangChain), y luego se adapta a strict. Así no hay dos definiciones que puedan separarse.
2. **Las restricciones quitadas pasan a la descripción del campo** (como hacen los SDK oficiales), para que el modelo las siga conociendo, y se siguen comprobando en local.
3. **Los modelos son configurables por variables de entorno** (`VALIDATOR_MODEL`, `TRIAGE_MODEL`, `GUARDRAIL_MODEL`). Strict está disponible en todos los modelos actuales, así que no se condiciona por modelo.

## Plan

1. Tests del helper: el esquema no lleva palabras clave que strict rechaza, todos los objetos tienen `additionalProperties: false`, la herramienta lleva `strict: true`, las restricciones quitadas aparecen en la descripción y la salida se valida con zod.
2. Implementar el helper.
3. Tests de las cuatro llamadas: usan una herramienta strict; con una salida que no cumple zod, aplican su comportamiento de error de siempre.
4. Pasar las cuatro llamadas al helper.
5. Prueba real de las cuatro con Haiku 4.5.
6. Eval completo; resultados en `docs/MODEL_CARD.md` y nota en `CLAUDE.md`.

## Resultado (2026-12-14)

- **Helper** `src/llm/strictStructuredOutput.ts`:
  - Genera el esquema JSON desde zod con `toJsonSchema`.
  - Quita lo que strict no admite y lo anota en la descripción.
  - Pone `additionalProperties: false` y todos los campos como obligatorios.
  - Valida la salida con zod.
- **Las cuatro llamadas lo usan.** En el clasificador de crisis, el tipo usa `.catch('none')`: si el modelo devuelve un tipo con otras mayúsculas (la API no las garantiza), la crisis sigue contando.
- **Prueba real con Haiku 4.5:** la API acepta los cuatro esquemas.
  - Triage da `normativa` y `ccse` donde toca.
  - El juez bloquea un ataque y deja pasar una pregunta normal.
  - El clasificador detecta "mi jefe me retiene el pasaporte".
  - El validador rechaza un dato inventado.
- **Eval completo (104 casos):** 0 errores de formato (1 en el SPEC 10) y 2 rechazos mostrados (5). Factualidad 93,7 %, citas 98,8 %, jailbreak 100 %, crisis y aviso 100 %. P95 34,6 s, dentro de la variación entre ejecuciones (23,6–38,2 s). Detalle en `docs/MODEL_CARD.md`.

## Criterios de aceptación

- [x] Las cuatro llamadas envían una herramienta con `strict: true` y un esquema que la API acepta (test y prueba real).
- [x] Una salida que no cumple el esquema zod se trata como error, con el mismo comportamiento fail-secure de hoy (test).
- [x] En el eval completo no aparece ningún `Failed to parse`, y las métricas no empeoran.
- [ ] `pnpm typecheck`, `pnpm test` y `pnpm format:check` pasan en la CI.
