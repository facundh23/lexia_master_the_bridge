import Link from 'next/link';

const LINKS = [
  { href: '/privacidad', label: 'Privacidad' },
  { href: '/terminos', label: 'Términos' },
  { href: '/aviso-legal', label: 'Aviso legal' },
];

export function LegalLinks({ className = '' }: { className?: string }) {
  return (
    <nav aria-label="Textos legales" className={`flex gap-4 text-xs text-gray-500 ${className}`}>
      {LINKS.map((l) => (
        <Link key={l.href} href={l.href} className="hover:text-gray-800 hover:underline">
          {l.label}
        </Link>
      ))}
    </nav>
  );
}

/** Pie de las páginas públicas (portada, acceso, textos legales). */
export function LegalFooter() {
  return (
    <footer className="border-t border-gray-200 bg-white px-4 py-3 flex flex-col items-center gap-1 sm:flex-row sm:justify-between">
      <span className="text-xs text-gray-500">
        Lexia es un asistente informativo de inteligencia artificial.
      </span>
      <LegalLinks />
    </footer>
  );
}
