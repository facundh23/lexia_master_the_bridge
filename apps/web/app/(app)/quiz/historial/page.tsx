'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';

interface Attempt {
  id: string;
  kind: 'exam' | 'practice';
  score: number;
  maxScore: number;
  passed: boolean;
  completedAt: string;
}

const formatDate = (iso: string) =>
  new Date(iso).toLocaleString('es-ES', { dateStyle: 'medium', timeStyle: 'short' });

export default function HistoryPage() {
  const [attempts, setAttempts] = useState<Attempt[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    fetch('/api/ccse/history')
      .then((r) => {
        if (!r.ok) throw new Error(String(r.status));
        return r.json();
      })
      .then((data: { attempts: Attempt[] }) => setAttempts(data.attempts))
      .catch(() => setFailed(true));
  }, []);

  return (
    <div className="mx-auto max-w-2xl space-y-6 px-4 py-8">
      <div>
        <Link href="/quiz" className="text-sm text-gray-600 underline">
          Volver al simulacro
        </Link>
        <h1 className="mt-2 text-2xl font-bold text-gray-900">Mis simulacros</h1>
      </div>

      {failed && (
        <p role="alert" className="text-red-700">
          No pudimos cargar tus simulacros. Probá de nuevo más tarde.
        </p>
      )}
      {!failed && !attempts && <p className="text-gray-500">Cargando...</p>}
      {attempts?.length === 0 && (
        <p className="text-gray-600">Todavía no terminaste ningún simulacro.</p>
      )}

      {attempts && attempts.length > 0 && (
        <ul className="space-y-3">
          {attempts.map((a) => (
            <li key={a.id}>
              <Link
                href={`/quiz/historial/${a.id}`}
                className="flex items-center justify-between gap-4 rounded-xl border border-gray-200 bg-white p-4 hover:border-blue-400"
              >
                <span>
                  <span className="block font-medium text-gray-900">
                    {a.kind === 'exam' ? 'Simulacro' : 'Práctica de errores'}
                  </span>
                  <span className="text-sm text-gray-500">{formatDate(a.completedAt)}</span>
                </span>
                <span className="text-right">
                  <span className="block font-semibold text-gray-900">
                    {a.score} / {a.maxScore}
                  </span>
                  {a.kind === 'exam' && (
                    <span className={`text-sm ${a.passed ? 'text-green-700' : 'text-red-700'}`}>
                      {a.passed ? 'Aprobado' : 'Suspenso'}
                    </span>
                  )}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
