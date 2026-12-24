import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const compose = readFileSync(resolve(__dirname, '../../../docker-compose.prod.yml'), 'utf-8');
const apiService = /\n {2}api:\n([\s\S]*?)(?=\n {2}\w+:\n)/.exec(compose)?.[1] ?? '';

describe('docker-compose.prod.yml — variables de la API (SPEC 16)', () => {
  it.each([
    // Sin ellas la API no arranca en producción.
    'DATABASE_URL',
    'BETTER_AUTH_SECRET',
    'PII_ENCRYPTION_KEY',
    'FIELD_ENCRYPTION_SALT',
    'ADMIN_EMAILS',
    // Con otro nombre, Langfuse no recibe trazas y no avisa.
    'LANGFUSE_BASEURL',
    // Sin ella, borrar una cuenta no borra sus trazas (SPEC 07).
    'LANGFUSE_DATABASE_URL',
  ])('pasa %s', (name) => {
    expect(apiService).toMatch(new RegExp(`^ {6}${name}: \\S`, 'm'));
  });
});
