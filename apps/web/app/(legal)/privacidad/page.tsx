import type { Metadata } from 'next';
import { LegalPage } from '../LegalPage';
import { LEGAL_DOCS } from '@/lib/legalDocs';

export const dynamic = 'force-static';
export const metadata: Metadata = { title: `${LEGAL_DOCS['privacidad'].title} — Lexia` };

export default function PrivacidadPage() {
  return <LegalPage slug="privacidad" />;
}
