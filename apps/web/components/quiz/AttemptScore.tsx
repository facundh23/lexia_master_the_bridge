interface AttemptScoreProps {
  kind: 'exam' | 'practice';
  score: number;
  maxScore: number;
  passed: boolean;
}

/** Resultado de un intento. La práctica de errores no se aprueba ni se suspende. */
export function AttemptScore({ kind, score, maxScore, passed }: AttemptScoreProps) {
  if (kind === 'practice') {
    return (
      <div className="rounded-xl border border-blue-200 bg-blue-50 p-6 text-center">
        <p className="mb-1 text-2xl font-bold">Práctica de errores</p>
        <p className="text-xl font-semibold">
          {score} / {maxScore} correctas
        </p>
        <p className="mt-1 text-sm text-gray-600">
          Una pregunta deja de aparecer cuando la acertás dos veces seguidas.
        </p>
      </div>
    );
  }
  return (
    <div
      className={`rounded-xl border p-6 text-center ${passed ? 'bg-green-50 border-green-200' : 'bg-red-50 border-red-200'}`}
    >
      <p className="mb-1 text-3xl font-bold">{passed ? '✅ APROBADO' : '❌ SUSPENSO'}</p>
      <p className="text-xl font-semibold">
        {score} / {maxScore} correctas
      </p>
      <p className="mt-1 text-sm text-gray-500">
        ({Math.round((score / Math.max(maxScore, 1)) * 100)}% — mínimo 60%)
      </p>
    </div>
  );
}
