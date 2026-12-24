/** Preguntas de cada tarea en el examen real, de 25 (especificaciones del Instituto Cervantes). */
const EXAM_TASK_QUOTAS: ReadonlyArray<readonly [task: number, count: number]> = [
  [1, 10],
  [2, 3],
  [3, 2],
  [4, 3],
  [5, 7],
];
const EXAM_SIZE = 25;

/**
 * Elige `size` preguntas con el reparto del examen y las devuelve en el orden de las tareas.
 * `questions` ya viene en orden aleatorio. Si a una tarea le faltan, se completa con las demás.
 * Si en total no alcanzan, devuelve [] en lugar de un simulacro incompleto.
 */
export function pickExamQuestions<T extends { examTask: number | null }>(
  questions: T[],
  size: number,
): T[] {
  if (questions.length < size) return [];

  const picked = new Set<T>();
  for (const [task, count] of EXAM_TASK_QUOTAS) {
    const quota = Math.floor((count * size) / EXAM_SIZE);
    for (const q of questions.filter((q) => q.examTask === task).slice(0, quota)) picked.add(q);
  }
  for (const q of questions) {
    if (picked.size >= size) break;
    picked.add(q);
  }
  return [...picked].sort((a, b) => (a.examTask ?? 0) - (b.examTask ?? 0));
}
