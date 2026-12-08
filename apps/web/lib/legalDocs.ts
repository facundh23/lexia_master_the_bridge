import { readFile } from 'node:fs/promises';
import path from 'node:path';

/**
 * Los textos legales viven en docs/legal/ (única fuente: lo que se revisa en el repo es lo que se
 * publica). Las páginas son estáticas, así que el archivo se lee al compilar.
 */
const LEGAL_DIR = path.join(process.cwd(), '..', '..', 'docs', 'legal');

export const LEGAL_DOCS = {
  privacidad: { file: 'privacy_policy.md', title: 'Política de privacidad' },
  terminos: { file: 'terms_of_service.md', title: 'Términos de uso' },
  'aviso-legal': { file: 'aviso_legal.md', title: 'Aviso legal' },
} as const;

export type LegalSlug = keyof typeof LEGAL_DOCS;

export async function readLegalDoc(slug: LegalSlug): Promise<string> {
  return readFile(path.join(LEGAL_DIR, LEGAL_DOCS[slug].file), 'utf-8');
}
