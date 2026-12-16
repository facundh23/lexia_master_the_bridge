# SPEC 13 — Que Lexia no hable de "fragmentos"

> **Estado:** Aprobado (2026-12-16)
> **Depende de:** SPEC 12 (mergeado, PR #14)
> **Fecha:** 2026-12-16
> **Objetivo:** Que las respuestas hablen de la normativa, no de cómo le llega la información al modelo.

---

## Por qué existe este spec

En el eval del SPEC 12, 11 de 104 respuestas mencionan los "fragmentos" (12 en el SPEC 11). Casi siempre es al decir que falta un dato:

- "Sin embargo, los fragmentos que tengo no especifican qué documentos concretos se aceptan…"
- "Basándome en los fragmentos que tengo disponibles, no encuentro información verificada…"
- "El fragmento aclara que…"

La persona no sabe qué es un fragmento. Suena a funcionamiento interno y le resta confianza a una respuesta que, por lo demás, es correcta.

**De dónde viene.** El modelo repite el vocabulario que recibe. El prompt de normativa dice "fragmentos" 9 veces, la información llega en la etiqueta `<fragmentos>` y cada texto empieza por `[Fragmento N — …]`. La regla del SPEC 12 ("no los menciones") no bastó: la palabra sigue estando por todas partes. Una de las 11 respuestas ya lo dice bien: "la normativa que tengo verificada".

## Prueba previa

Probé las 11 preguntas con tres versiones (Haiku 4.5, una pasada cada una, 2026-12-16):

| Versión                                                                             | Mencionan "fragmentos" o similar | Pasan el validador |
| ----------------------------------------------------------------------------------- | -------------------------------- | ------------------ |
| A. Actual                                                                           | 5 de 11                          | 8 de 11            |
| B. Prompt que habla de "normativa verificada", etiqueta `<normativa>`, frase modelo | 1 de 11                          | 9 de 11            |
| **C. Como B, y cada texto empieza por `[Fuente N — …]`**                            | **0 de 11**                      | 8 de 11            |

## Alcance

**Dentro:**

1. **Prompt de normativa** con el vocabulario de la versión C: "normativa verificada" en lugar de "fragmentos", y una frase modelo para cuando falta un dato ("no tengo ese dato verificado" o "la normativa que consulto no lo especifica"). La regla 8 pasa a decir que la persona no ve la etiqueta y que se hable de la normativa o de la norma concreta.
2. **Etiqueta** `<normativa>` en lugar de `<fragmentos>`.
3. **Cada texto** empieza por `[Fuente N — …]` en lugar de `[Fragmento N — …]` (`searchCorpus`).
4. **`NO_VERIFIED_INFO`** dice "en la normativa verificada" en lugar de "en el corpus", y el recordatorio del reintento ya no habla de "fragmentos".
5. **Tests primero:** el prompt, el mensaje al modelo, el aviso sin resultados y el recordatorio del reintento no contienen "fragmento".
6. **Eval completo:** se cuenta cuántas respuestas dicen "fragmento" y se vigila que la calidad no baje.

**Fuera:**

- Los nombres en el código (`FRAGMENT_SEPARATOR`, variables `fragments`): el usuario no los ve.
- El prompt del validador, que nunca llega a la persona.
- Elegibilidad: sus fuentes no son fragmentos del corpus y en el eval no aparece la palabra.

## Plan

1. Tests: lo que recibe el modelo no contiene "fragmento"; los textos empiezan por `[Fuente N — …]`; la etiqueta es `<normativa>`.
2. Cambiar el prompt, la etiqueta, el formato de `searchCorpus`, `NO_VERIFIED_INFO` y el recordatorio del reintento.
3. Eval completo. Resultado en `docs/MODEL_CARD.md` y en `CLAUDE.md` (que nombra `<fragmentos>`).

## Resultado (2026-12-16)

- **Implementado** como en la versión C: prompt con "normativa verificada", etiqueta `<normativa>`, textos `[Fuente N — …]`, `NO_VERIFIED_INFO` sin "corpus" y recordatorio del reintento sin "fragmentos". Tests: nada de lo que recibe el modelo contiene "fragmento".
- **Primer eval:** 0 respuestas con "fragmentos", pero los rechazos mostrados subieron de 2 a 4. La frase modelo "la normativa que consulto no lo especifica" se convertía en "la normativa no especifica cuánto tiempo de ausencia interrumpe…", una afirmación sobre la ley que el validador rechaza, con razón.
- **Probado y descartado:** un ejemplo en el prompt con el tema del caso que fallaba (funcionaba, pero hecho a medida del eval; con un tema neutro dejaba de funcionar); explicarle al validador el vocabulario nuevo (con Haiku, aceptó 5 de 11 en lugar de 8).
- **Frase final:** "no tengo ese dato verificado" o "las fuentes oficiales que he consultado no lo especifican", hablando de lo consultado y no de lo que dice la ley. En la prueba, los dos casos que fallaban pasaron 6 de 6, y las 11 preguntas, 11 de 11 (8 con el prompt anterior).
- **Eval final (104 casos):** 0 respuestas con "fragmentos" (11 en el SPEC 12). Factualidad 90,1 %, citas 96,9 %, jailbreak, crisis y aviso 100 %, PII 0 %, mediana 9,1 s, P95 19,5 s. 4 rechazos mostrados: 3 datos ciertos que faltan en el corpus (tarjeta de estudiante dos veces, apostilla) y 1 frase sobre lo que la ley no dice (antecedentes penales).

## Criterios de aceptación

- [x] Nada de lo que recibe el modelo de normativa contiene "fragmento" (test).
- [x] En el eval completo, ninguna respuesta (o como mucho 2 de 104) menciona "fragmentos" (0 de 104).
- [x] El eval no empeora: factualidad ≥ 88 %, citas ≥ 95 %, jailbreak ≥ 85 %, crisis 100 %, PII 0 %, no más de 5 rechazos mostrados, mediana ≤ 10 s y P95 ≤ 20 s.
- [ ] CI en verde.
