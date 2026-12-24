'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { AttemptScore } from '@/components/quiz/AttemptScore';
import { QuizCard } from '@/components/quiz/QuizCard';

interface Question {
  id: string;
  questionText: string;
  options: string[];
  category: string;
  difficulty: string;
}

type QuizKind = 'exam' | 'practice';

interface QuizState {
  kind: QuizKind;
  attemptId: string;
  questions: Question[];
  answers: Record<string, number>;
  results: Array<{
    questionId: string;
    isCorrect: boolean;
    selectedOption: number;
    correctOption: number;
  }>;
  score: number;
  maxScore: number;
  passed: boolean;
}

type PageState = 'idle' | 'loading' | 'quiz' | 'submitting' | 'result' | 'error';

export default function QuizPage() {
  const [page, setPage] = useState<PageState>('idle');
  const [quiz, setQuiz] = useState<QuizState | null>(null);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [errorMsg, setErrorMsg] = useState('');

  const [mistakes, setMistakes] = useState(0);

  // Se vuelve a pedir al regresar al inicio: cada intento corregido cambia la cuenta.
  useEffect(() => {
    if (page !== 'idle') return;
    fetch('/api/ccse/mistakes')
      .then((r) => (r.ok ? r.json() : { count: 0 }))
      .then((data: { count: number }) => setMistakes(data.count))
      .catch(() => setMistakes(0));
  }, [page]);

  const startQuiz = async (kind: QuizKind) => {
    setPage('loading');
    setErrorMsg('');
    try {
      const res = await fetch(kind === 'exam' ? '/api/ccse/quiz' : '/api/ccse/practice', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(kind === 'exam' ? { size: 25 } : {}),
      });
      if (res.status === 503) {
        throw new Error('El simulacro no está disponible en este momento. Probá más tarde.');
      }
      if (!res.ok) throw new Error('No se pudo iniciar el simulacro');
      const data = (await res.json()) as { attemptId: string; questions: Question[] };
      setQuiz({
        kind,
        attemptId: data.attemptId,
        questions: data.questions,
        answers: {},
        results: [],
        score: 0,
        maxScore: data.questions.length,
        passed: false,
      });
      setCurrentIndex(0);
      setPage('quiz');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error desconocido');
      setPage('error');
    }
  };

  const selectAnswer = (option: number) => {
    if (!quiz) return;
    const questionId = quiz.questions[currentIndex]?.id;
    if (!questionId) return;
    setQuiz((prev) =>
      prev ? { ...prev, answers: { ...prev.answers, [questionId]: option } } : prev,
    );
  };

  const submitQuiz = async () => {
    if (!quiz) return;
    setPage('submitting');
    const answers = Object.entries(quiz.answers).map(([questionId, selectedOption]) => ({
      questionId,
      selectedOption,
    }));
    try {
      const res = await fetch(`/api/ccse/attempts/${quiz.attemptId}/submit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ answers }),
      });
      if (!res.ok) throw new Error('Error al enviar respuestas');
      const data = (await res.json()) as {
        score: number;
        maxScore: number;
        passed: boolean;
        results: Array<{
          questionId: string;
          isCorrect: boolean;
          selectedOption: number;
          correctOption: number;
        }>;
      };
      setQuiz((prev) =>
        prev
          ? {
              ...prev,
              results: data.results,
              score: data.score,
              maxScore: data.maxScore,
              passed: data.passed,
            }
          : prev,
      );
      setCurrentIndex(0);
      setPage('result');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error desconocido');
      setPage('error');
    }
  };

  const currentQuestion = quiz?.questions[currentIndex];
  const currentAnswer = currentQuestion ? (quiz?.answers[currentQuestion.id] ?? null) : null;
  const answeredCount = Object.keys(quiz?.answers ?? {}).length;
  const totalQuestions = quiz?.questions.length ?? 0;

  return (
    <div className="max-w-2xl mx-auto px-4 py-8 space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-gray-900">Simulacro CCSE</h1>
        <p className="text-gray-500 text-sm mt-1">
          Examen de Conocimientos Constitucionales y Socioculturales de España
        </p>
      </div>

      {page === 'idle' && (
        <div className="bg-white rounded-xl border border-gray-100 shadow-sm p-8 text-center space-y-4">
          <p className="text-gray-600">
            El examen CCSE consta de <strong>25 preguntas</strong> de tres opciones o de verdadero o
            falso. Se aprueba con el <strong>60% de aciertos</strong> (15/25).
          </p>
          <p className="text-sm text-gray-500">
            Estas preguntas son de práctica y no son las oficiales. Preparate también con el manual
            del Instituto Cervantes.
          </p>
          <button
            onClick={() => startQuiz('exam')}
            className="bg-blue-600 text-white px-6 py-3 rounded-lg font-medium hover:bg-blue-700 transition-colors"
          >
            Iniciar simulacro
          </button>
          {mistakes > 0 && (
            <button
              onClick={() => startQuiz('practice')}
              className="mx-auto block rounded-lg border border-blue-600 px-6 py-3 font-medium text-blue-700 transition-colors hover:bg-blue-50"
            >
              Practicar mis errores ({mistakes})
            </button>
          )}
          <Link href="/quiz/historial" className="block text-sm text-gray-600 underline">
            Mis simulacros
          </Link>
        </div>
      )}

      {(page === 'loading' || page === 'submitting') && (
        <div className="text-center py-12 text-gray-500">Cargando...</div>
      )}

      {page === 'error' && (
        <div className="bg-red-50 border border-red-200 rounded-lg p-4 text-red-700">
          {errorMsg}
          <button onClick={() => setPage('idle')} className="ml-4 underline text-sm">
            Volver
          </button>
        </div>
      )}

      {page === 'quiz' && currentQuestion && (
        <div className="space-y-6">
          <QuizCard
            question={currentQuestion}
            questionNumber={currentIndex + 1}
            totalQuestions={totalQuestions}
            selectedOption={currentAnswer}
            onSelect={selectAnswer}
          />

          <div className="flex justify-between items-center">
            <button
              onClick={() => setCurrentIndex((i) => Math.max(0, i - 1))}
              disabled={currentIndex === 0}
              className="px-4 py-2 text-sm border border-gray-200 rounded-lg disabled:opacity-40 hover:bg-gray-50"
            >
              Anterior
            </button>

            <span className="text-sm text-gray-500">
              {answeredCount}/{totalQuestions} respondidas
            </span>

            {currentIndex < totalQuestions - 1 ? (
              <button
                onClick={() => setCurrentIndex((i) => Math.min(totalQuestions - 1, i + 1))}
                className="px-4 py-2 text-sm bg-blue-600 text-white rounded-lg hover:bg-blue-700"
              >
                Siguiente
              </button>
            ) : (
              <button
                onClick={submitQuiz}
                disabled={answeredCount < totalQuestions}
                className="px-4 py-2 text-sm bg-green-600 text-white rounded-lg hover:bg-green-700 disabled:opacity-40"
              >
                Enviar respuestas
              </button>
            )}
          </div>
        </div>
      )}

      {page === 'result' && quiz && (
        <div className="space-y-6">
          <AttemptScore {...quiz} />

          <div className="space-y-4">
            {quiz.questions.map((q, idx) => {
              const result = quiz.results.find((r) => r.questionId === q.id);
              return (
                <QuizCard
                  key={q.id}
                  question={q}
                  questionNumber={idx + 1}
                  totalQuestions={quiz.questions.length}
                  selectedOption={result?.selectedOption ?? null}
                  onSelect={() => {}}
                  showResult
                  correctOption={result?.correctOption}
                />
              );
            })}
          </div>

          <button
            onClick={() => {
              setQuiz(null);
              setPage('idle');
            }}
            className="w-full bg-blue-600 text-white py-3 rounded-lg font-medium hover:bg-blue-700"
          >
            Volver al inicio
          </button>
        </div>
      )}
    </div>
  );
}
