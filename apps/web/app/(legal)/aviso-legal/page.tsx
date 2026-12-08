import type { Metadata } from 'next';
import { LegalPage } from '../LegalPage';
import { LEGAL_DOCS } from '@/lib/legalDocs';

export const dynamic = 'force-static';
export const metadata: Metadata = { title: `${LEGAL_DOCS['aviso-legal'].title} — Lexia` };

export default function AvisoLegalPage() {
  return <LegalPage slug="aviso-legal" />;
}
