import { describe, it, expect, vi } from 'vitest';
import { z } from 'zod';
import {
  strictStructuredOutput,
  toStrictJsonSchema,
} from '../../src/llm/strictStructuredOutput.js';

const Schema = z.object({
  checks: z.array(z.object({ claim: z.string(), supported: z.boolean() })),
  confidence: z.number().min(0).max(1).describe('Confianza'),
  label: z.string().min(1),
  type: z.enum(['a', 'none']),
});

const UNSUPPORTED = [
  '$schema',
  'minimum',
  'maximum',
  'exclusiveMinimum',
  'exclusiveMaximum',
  'multipleOf',
  'minLength',
  'maxLength',
];

/** Recorre el esquema y devuelve cada objeto anidado. */
function nodes(value: unknown): Record<string, unknown>[] {
  if (Array.isArray(value)) return value.flatMap(nodes);
  if (value === null || typeof value !== 'object') return [];
  const node = value as Record<string, unknown>;
  return [node, ...Object.values(node).flatMap(nodes)];
}

function fakeModel(output: unknown) {
  const invoke = vi.fn().mockResolvedValue(output);
  const withStructuredOutput = vi.fn().mockReturnValue({ invoke });
  return { model: { withStructuredOutput } as never, withStructuredOutput, invoke };
}

describe('toStrictJsonSchema (SPEC 11)', () => {
  const schema = toStrictJsonSchema(Schema);

  it('no lleva palabras clave que strict rechaza', () => {
    for (const node of nodes(schema)) {
      for (const key of UNSUPPORTED) expect(node, key).not.toHaveProperty(key);
    }
  });

  it('todos los objetos tienen additionalProperties: false y todos sus campos obligatorios', () => {
    const objects = nodes(schema).filter((node) => node.type === 'object');
    expect(objects.length).toBe(2);
    for (const node of objects) {
      expect(node.additionalProperties).toBe(false);
      expect(node.required).toEqual(Object.keys(node.properties as object));
    }
  });

  it('las restricciones quitadas pasan a la descripción', () => {
    const properties = schema.properties as Record<string, { description?: string }>;
    expect(properties.confidence!.description).toMatch(/Confianza/);
    expect(properties.confidence!.description).toMatch(/minimum: 0/);
    expect(properties.confidence!.description).toMatch(/maximum: 1/);
    expect(properties.label!.description).toMatch(/minLength: 1/);
  });
});

describe('strictStructuredOutput (SPEC 11)', () => {
  const valid = { checks: [], confidence: 0.9, label: 'x', type: 'a' };

  it('envía una herramienta con strict: true y el esquema adaptado', async () => {
    const { model, withStructuredOutput } = fakeModel(valid);
    await strictStructuredOutput(model, Schema, 'resultado').invoke([]);
    const [tool] = withStructuredOutput.mock.calls[0]!;
    expect(tool).toMatchObject({ name: 'resultado', strict: true });
    expect(tool.input_schema).toEqual(toStrictJsonSchema(Schema));
  });

  it('devuelve la salida validada por zod', async () => {
    const { model } = fakeModel(valid);
    await expect(strictStructuredOutput(model, Schema, 'resultado').invoke([])).resolves.toEqual(
      valid,
    );
  });

  it.each([
    ['falta un campo', { confidence: 0.9, label: 'x', type: 'a' }],
    ['restricción quitada del esquema', { ...valid, confidence: 7 }],
    ['valor fuera del enum', { ...valid, type: 'otro' }],
  ])('lanza un error si la salida no cumple zod: %s', async (_case, output) => {
    const { model } = fakeModel(output);
    await expect(strictStructuredOutput(model, Schema, 'resultado').invoke([])).rejects.toThrow();
  });
});
