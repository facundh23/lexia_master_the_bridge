import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { RETENTION } from '../src/privacy/retention.js';

// La política, la DPIA y el registro de actividades deben dar los plazos que aplica el código.
const read = (path: string) =>
  readFileSync(fileURLToPath(new URL(`../../../${path}`, import.meta.url)), 'utf-8');

const DOCS = [
  'docs/legal/privacy_policy.md',
  'docs/compliance/dpia.md',
  'docs/compliance/records_of_processing.md',
];

const auditLogText = RETENTION.auditLogDays === 365 ? '1 año' : `${RETENTION.auditLogDays} días`;

describe('Plazos de retención: código y documentos coinciden (SPEC 07)', () => {
  it.each(DOCS)('%s cita los plazos de RETENTION', (path) => {
    const doc = read(path);
    expect(doc).toContain(`${RETENTION.traceDays} días`);
    expect(doc).toContain(auditLogText);
  });

  it.each(DOCS)('%s ya no describe la retención sin plazo', (path) => {
    const doc = read(path);
    expect(doc).not.toMatch(/Sin plazo todavía|todavía no tiene borrado|limitación conocida/);
  });
});
