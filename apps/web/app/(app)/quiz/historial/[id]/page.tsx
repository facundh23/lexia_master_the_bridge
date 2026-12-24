'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { AttemptScore } from '@/components/quiz/AttemptScore';
import { QuizCard } from '@/components/quiz/QuizCard';

interface AttemptDetail {
  kind: 'exam' | 'practice';
  score: number;
  maxScore: number;
  passed: boolean;
  questions: Array<{
    id: string;
    questionText: string;
    options: string[];
    category: string;
    source: string | null;
    correctOption: number;
    selectedOption: number | null;
    isCorrect: boolean;
  }>;
}

export default function AttemptPage() {
  const { id } = useParams<{ id: string }>();
  const [attempt, setAttempt] = useState<AttemptDetail | null>(null);
  const [error, setError] = useState('');
  const [onlyMistakes, setOnlyMistakes] = useState(false);

  useEffect(() => {
    fetch(`/api/ccse/attempts/${id}`)
      .then(async (r) => {
        if (r.status === 404) setError('No encontramos este simulacro.');
        else if (!r.ok) throw new Error(String(r.status));
        else setAttempt((await r.json()) as AttemptDetail);
      })
      .catch(() => setError('No pudimos cargar este simulacro. Probá de nuevo más tarde.'));
  }, [id]);

  const mistakes = attempt ? attempt.questions.filter((q) => !q.isCorrect).length : 0;

  return (
    <div className="mx-auto max-w-2xl space-y-6 px-4 py-8">
      <Link href="/quiz/historial" className="text-sm text-gray-600 underline">
        Volver a mis simulacros
      </Link>

      {error && (
        <p role="alert" className="text-red-700">
          {error}
        </p>
      )}
      {!error && !attempt && <p className="text-gray-500">Cargando...</p>}

      {attempt && (
        <>
          <AttemptScore {...attempt} />
          {mistakes > 0 && (
            <label className="flex items-center gap-2 text-sm text-gray-700">
              <input
                type="checkbox"
                checked={onlyMistakes}
                onChange={(e) => setOnlyMistakes(e.target.checked)}
              />
              Ver solo mis errores ({mistakes})
            </label>
          )}
          {attempt.questions.map(
            (q, index) =>
              (!onlyMistakes || !q.isCorrect) && (
                <div key={q.id}>
                  <QuizCard
                    question={q}
                    questionNumber={index + 1}
                    totalQuestions={attempt.questions.length}
                    selectedOption={q.selectedOption}
                    onSelect={() => {}}
                    showResult
                    correctOption={q.correctOption}
                  />
                  <p className="mt-1 px-2 text-xs text-gray-500">
                    {q.selectedOption === null && 'Sin responder. '}
                    {q.source && `Fuente: ${q.source}`}
                  </p>
                </div>
              ),
          )}
        </>
      )}
    </div>
  );
}
