import type { SQLiteDatabase } from 'expo-sqlite';
import { getComplex, listComplexExercises, listComplexSessions } from './complexes';
import { localDateString } from './workouts';

const LIVE_KEY = 'artivity_active_workout_v1';

export type LiveSet = { weight: string; reps: string; done: boolean };
export type LiveExercise = { workoutId: number; name: string; sets: LiveSet[] };
export type LiveWorkout = {
  version: 1;
  complexId: number;
  complexName: string;
  date: string;
  startedAt: string;
  exercises: LiveExercise[];
};

function parseStored(raw: string): LiveWorkout {
  const unknownData: unknown = JSON.parse(raw);
  if (!unknownData || typeof unknownData !== 'object') throw new Error('Повреждён черновик тренировки');
  const data = unknownData as Partial<LiveWorkout>;
  if (data.version !== 1 || typeof data.complexId !== 'number' ||
      !Number.isSafeInteger(data.complexId) || data.complexId <= 0 ||
      typeof data.complexName !== 'string' || typeof data.date !== 'string' ||
      typeof data.startedAt !== 'string' || !Array.isArray(data.exercises)) {
    throw new Error('Несовместимый черновик тренировки');
  }
  for (const e of data.exercises) {
    if (!Number.isSafeInteger(e.workoutId) || typeof e.name !== 'string' || !Array.isArray(e.sets)) {
      throw new Error('Повреждены упражнения в черновике');
    }
    for (const s of e.sets) {
      if (typeof s.weight !== 'string' || typeof s.reps !== 'string' || typeof s.done !== 'boolean') {
        throw new Error('Повреждены подходы в черновике');
      }
    }
  }
  return data as LiveWorkout;
}

export async function getLiveWorkout(db: SQLiteDatabase): Promise<LiveWorkout | null> {
  const row = await db.getFirstAsync<{ value: string }>(
    'SELECT value FROM app_settings WHERE key = ?', LIVE_KEY
  );
  return row ? parseStored(row.value) : null;
}

export async function startLiveWorkout(db: SQLiteDatabase, complexId: number): Promise<LiveWorkout> {
  const existing = await getLiveWorkout(db);
  if (existing) return existing; // Don't replace an unfinished workout.
  const [complex, exercises, sessions] = await Promise.all([
    getComplex(db, complexId), listComplexExercises(db, complexId), listComplexSessions(db, complexId),
  ]);
  if (!complex) throw new Error('Комплекс не найден');
  // A complex with saved history but no template items can still be repeated.
  const template = exercises.length
    ? exercises
    : (sessions[0]?.exercises ?? []).map((e, i) => ({
        id: e.workoutId, name: e.name, category: complex.category, sort_order: i + 1,
      }));
  if (!template.length) throw new Error('Сначала добавь упражнения в комплекс');
  const workout: LiveWorkout = {
    version: 1,
    complexId,
    complexName: complex.name,
    date: localDateString(),
    startedAt: new Date().toISOString(),
    exercises: template.map(e => {
      const previous = sessions.find(s => s.exercises.some(x => x.workoutId === e.id))
        ?.exercises.find(x => x.workoutId === e.id)?.sets;
      return {
        workoutId: e.id,
        name: e.name,
        sets: previous?.length
          ? previous.map(s => ({
              weight: s.weight_kg === null ? '' : String(s.weight_kg),
              reps: s.reps === null ? '' : String(s.reps),
              done: false,
            }))
          : Array.from({ length: 3 }, () => ({ weight: '', reps: '', done: false })),
      };
    }),
  };
  await db.runAsync(
    'INSERT OR IGNORE INTO app_settings (key, value) VALUES (?, ?)', LIVE_KEY, JSON.stringify(workout)
  );
  return (await getLiveWorkout(db)) ?? workout;
}

export async function saveLiveWorkout(db: SQLiteDatabase, workout: LiveWorkout): Promise<void> {
  const result = await db.runAsync(
    'UPDATE app_settings SET value = ? WHERE key = ?', JSON.stringify(workout), LIVE_KEY
  );
  if (result.changes === 0) throw new Error('Черновик уже завершён или удалён');
}

export async function discardLiveWorkout(db: SQLiteDatabase): Promise<void> {
  await db.runAsync('DELETE FROM app_settings WHERE key = ?', LIVE_KEY);
}

function parsedSet(s: LiveSet): { weight_kg: number | null; reps: number } {
  const reps = Number(s.reps.trim());
  const weight = s.weight.trim() === '' ? null : Number(s.weight.trim().replace(',', '.'));
  if (!Number.isSafeInteger(reps) || reps <= 0 || reps > 10000) {
    throw new Error('У выполненных подходов укажи количество повторений');
  }
  if (weight !== null && (!Number.isFinite(weight) || weight < 0 || weight > 10000)) {
    throw new Error('Некорректный вес в выполненном подходе');
  }
  return { weight_kg: weight, reps };
}

/** Save completed sets and clear draft in one SQLite transaction. */
export async function finishLiveWorkout(
  db: SQLiteDatabase
): Promise<{ sets: number; exercises: number; tonnageKg: number }> {
  // Expo SQLite requires the transaction callback to return void.
  // Collect the result separately, while all database writes stay atomic.
  const summary = { sets: 0, exercises: 0, tonnageKg: 0 };
  await db.withExclusiveTransactionAsync(async tx => {
    const row = await tx.getFirstAsync<{ value: string }>(
      'SELECT value FROM app_settings WHERE key = ?', LIVE_KEY
    );
    if (!row) throw new Error('Незавершённая тренировка не найдена');
    const draft = parseStored(row.value);
    const today = localDateString();
    if (draft.date > today) throw new Error('Дата тренировки в будущем');

    // Keep the existing Artivity rule: one gym visit per date.
    const occupied = await tx.getFirstAsync<{ id: number }>(
      'SELECT id FROM workout_complex_sessions WHERE performed_on = ? LIMIT 1', draft.date
    );
    if (occupied) throw new Error('За эту дату уже записан поход в зал. Исправь старое занятие или удали его.');

    const ids = draft.exercises.map(e => e.workoutId);
    if (ids.length !== new Set(ids).size) throw new Error('Повторяющиеся упражнения в тренировке');
    const finished = draft.exercises.map(e => ({
      workoutId: e.workoutId,
      sets: e.sets.filter(s => s.done).map(parsedSet),
    })).filter(e => e.sets.length > 0);
    if (!finished.length) throw new Error('Отметь хотя бы один выполненный подход');
    const complex = await tx.getFirstAsync<{ id: number }>(
      'SELECT id FROM workout_complexes WHERE id = ?', draft.complexId
    );
    if (!complex) throw new Error('Комплекс больше не существует');

    const created = await tx.runAsync(
      'INSERT INTO workout_complex_sessions (complex_id, performed_on) VALUES (?, ?)',
      draft.complexId, draft.date
    );
    let setCount = 0;
    let tonnageKg = 0;
    for (const exercise of finished) {
      const entry = await tx.runAsync(
        'INSERT INTO workout_entries (workout_id, performed_on, complex_session_id) VALUES (?, ?, ?)',
        exercise.workoutId, draft.date, created.lastInsertRowId
      );
      for (let i = 0; i < exercise.sets.length; i++) {
        const s = exercise.sets[i];
        await tx.runAsync(
          'INSERT INTO workout_sets (entry_id, set_index, weight_kg, reps) VALUES (?, ?, ?, ?)',
          entry.lastInsertRowId, i + 1, s.weight_kg, s.reps
        );
        setCount++;
        tonnageKg += (s.weight_kg ?? 0) * s.reps;
      }
    }
    // Update template for the next visit, preserving all historical visits.
    await tx.runAsync('DELETE FROM workout_complex_items WHERE complex_id = ?', draft.complexId);
    for (let i = 0; i < draft.exercises.length; i++) {
      await tx.runAsync(
        'INSERT INTO workout_complex_items (complex_id, workout_id, sort_order) VALUES (?, ?, ?)',
        draft.complexId, draft.exercises[i].workoutId, i + 1
      );
    }
    await tx.runAsync('DELETE FROM app_settings WHERE key = ?', LIVE_KEY);
    summary.sets = setCount;
    summary.exercises = finished.length;
    summary.tonnageKg = tonnageKg;
  });
  return summary;
}
