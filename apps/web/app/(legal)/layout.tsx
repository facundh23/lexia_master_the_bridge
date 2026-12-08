import type { ReactNode } from 'react';
import Link from 'next/link';
import { LegalFooter } from '@/components/LegalLinks';

export default function LegalLayout({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-screen flex flex-col">
      <header className="border-b border-gray-200 bg-white px-4 py-3">
        <Link href="/" className="font-semibold text-lg">
          Lexia
        </Link>
      </header>
      <main className="flex-1">{children}</main>
      <LegalFooter />
    </div>
  );
}
