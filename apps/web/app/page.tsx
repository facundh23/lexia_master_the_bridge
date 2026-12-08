import Link from 'next/link';
import { AiNotice } from '@/components/AiNotice';
import { LegalFooter } from '@/components/LegalLinks';

export default function Home() {
  return (
    <div className="min-h-screen flex flex-col">
      <main className="flex-1 flex flex-col items-center justify-center p-8 gap-4">
        <h1 className="text-4xl font-bold">Lexia</h1>
        <p className="text-lg text-gray-600">
          Información sobre la nacionalidad española por residencia
        </p>
        <div className="max-w-md">
          <AiNotice />
        </div>
        <Link
          href="/login"
          className="rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700"
        >
          Entrar o crear cuenta
        </Link>
      </main>
      <LegalFooter />
    </div>
  );
}
