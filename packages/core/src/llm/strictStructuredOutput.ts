import type { BaseLanguageModelInput } from '@langchain/core/language_models/base';
import { toJsonSchema } from '@langchain/core/utils/json_schema';
import type { z } from 'zod';

/**
 * Salida estructurada con `strict: true` (SPEC 11).
 *
 * `withStructuredOutput` de `@langchain/anthropic` 0.3 obliga al modelo a llamar a una
 * herramienta, pero no a cumplir su esquema: Haiku 4.5 llegó a omitir `checks` y el validador
 * descartó una respuesta buena. Con `strict: true`, la API restringe la generación al esquema.
 * La salida se sigue validando con zod: una negativa del modelo o el límite de tokens pueden
 * romper el formato igualmente, y strict no admite restricciones como `minimum`.
 */

/** Palabras clave que strict no admite: se quitan del esquema y pasan a la descripción. */
const UNSUPPORTED_CONSTRAINTS = [
  'minimum',
  'maximum',
  'exclusiveMinimum',
  'exclusiveMaximum',
  'multipleOf',
  'minLength',
  'maxLength',
] as const;

type JsonSchema = Record<string, unknown>;

function adapt(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(adapt);
  if (value === null || typeof value !== 'object') return value;

  const node: JsonSchema = {};
  const removed: string[] = [];
  for (const [key, child] of Object.entries(value as JsonSchema)) {
    if (key === '$schema') continue;
    if ((UNSUPPORTED_CONSTRAINTS as readonly string[]).includes(key)) {
      removed.push(`${key}: ${JSON.stringify(child)}`);
      continue;
    }
    node[key] = key === 'properties' ? adaptProperties(child as JsonSchema) : adapt(child);
  }
  if (removed.length > 0) {
    const note = `{${removed.join(', ')}}`;
    node.description = node.description ? `${String(node.description)} ${note}` : note;
  }
  if (node.type === 'object') {
    node.additionalProperties = false;
    node.required = Object.keys((node.properties as JsonSchema | undefined) ?? {});
  }
  return node;
}

function adaptProperties(properties: JsonSchema): JsonSchema {
  return Object.fromEntries(Object.entries(properties).map(([key, child]) => [key, adapt(child)]));
}

/** Esquema JSON que acepta strict, generado desde el esquema zod (una sola definición). */
export function toStrictJsonSchema(schema: z.ZodTypeAny): JsonSchema {
  return adapt(toJsonSchema(schema)) as JsonSchema;
}

interface StructuredOutputModel {
  withStructuredOutput(tool: never): { invoke(input: BaseLanguageModelInput): Promise<unknown> };
}

export interface StrictStructuredOutput<T> {
  invoke(input: BaseLanguageModelInput): Promise<T>;
}

/**
 * Llama al modelo con una herramienta strict y valida la salida con zod. Si no cumple el
 * esquema, lanza: cada llamada aplica su comportamiento de error (fail-secure) como antes.
 */
export function strictStructuredOutput<S extends z.ZodTypeAny>(
  model: StructuredOutputModel,
  schema: S,
  name: string,
): StrictStructuredOutput<z.infer<S>> {
  const tool = {
    name,
    description: schema.description ?? `Devuelve el resultado (${name}).`,
    strict: true,
    input_schema: toStrictJsonSchema(schema),
  };
  const runnable = model.withStructuredOutput(tool as never);
  return {
    async invoke(input) {
      return schema.parse(await runnable.invoke(input)) as z.infer<S>;
    },
  };
}
