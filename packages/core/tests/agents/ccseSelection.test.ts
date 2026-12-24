import { describe, expect, it } from 'vitest';
import { pickExamQuestions } from '../../src/agents/ccse/selection.js';

const bank = (perTask: Record<number, number>) =>
  Object.entries(perTask).flatMap(([task, count]) =>
    Array.from({ length: count }, (_, i) => ({ id: `${task}-${i}`, examTask: Number(task) })),
  );
const countByTask = (questions: Array<{ examTask: number | null }>) =>
  questions.reduce<Record<number, number>>((acc, q) => {
    acc[q.examTask!] = (acc[q.examTask!] ?? 0) + 1;
    return acc;
  }, {});

describe('pickExamQuestions (SPEC 21)', () => {
  it('reparte 25 preguntas como el examen real y en el orden de las tareas', () => {
    const picked = pickExamQuestions(bank({ 5: 42, 4: 18, 3: 12, 2: 18, 1: 60 }), 25);
    expect(countByTask(picked)).toEqual({ 1: 10, 2: 3, 3: 2, 4: 3, 5: 7 });
    const tasks = picked.map((q) => q.examTask!);
    expect(tasks).toEqual([...tasks].sort((a, b) => a - b));
    expect(new Set(picked.map((q) => q.id)).size).toBe(25);
  });

  it('si una tarea no tiene suficientes, completa con las demás', () => {
    const picked = pickExamQuestions(bank({ 1: 30, 2: 1, 5: 10 }), 25);
    expect(picked).toHaveLength(25);
    expect(countByTask(picked)[2]).toBe(1);
  });

  it('no devuelve un simulacro incompleto', () => {
    expect(pickExamQuestions(bank({ 1: 24 }), 25)).toEqual([]);
  });
});
