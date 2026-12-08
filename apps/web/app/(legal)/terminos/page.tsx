import type { Metadata } from 'next';
import { LegalPage } from '../LegalPage';
import { LEGAL_DOCS } from '@/lib/legalDocs';

export const dynamic = 'force-static';
export const metadata: Metadata = { title: `${LEGAL_DOCS['terminos'].title} — Lexia` };

export default function TerminosPage() {
  return <LegalPage slug="terminos" />;
}
