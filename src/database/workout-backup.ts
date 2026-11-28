import type { SQLiteDatabase } from 'expo-sqlite';

/** Полная переносимая копия ТОЛЬКО тренировочного журнала Artivity. */
export const WORKOUT_BACKUP_FORMAT = 'artivity-workouts';
export const WORKOUT_BACKUP_VERSION = 1;

export type WorkoutCategory = 'strength' | 'cardio' | 'home';
export type BackupExercise = { id: number; name: string; category: WorkoutCategory };
export type BackupComplex = { id: number; name: string; category: WorkoutCategory };
export type BackupComplexItem = { complex_id: number; workout_id: number; sort_order: number };
export type BackupComplexSession = { id: number; complex_id: number; performed_on: string };
export type BackupEntry = { id: number; workout_id: number; performed_on: string; complex_session_id: number | null };
export type BackupSet = { entry_id: number; set_index: number; weight_kg: number | null; reps: number | null };

export type WorkoutBackup = {
  format: typeof WORKOUT_BACKUP_FORMAT;
  version: typeof WORKOUT_BACKUP_VERSION;
  created_at: string;
  exercises: BackupExercise[];
  complexes: BackupComplex[];
  complex_items: BackupComplexItem[];
  complex_sessions: BackupComplexSession[];
  entries: BackupEntry[];
  sets: BackupSet[];
};

export type WorkoutBackupSummary = {
  exercises: number;
  complexes: number;
  sessions: number;
  sets: number;
};

function summary(backup: WorkoutBackup): WorkoutBackupSummary {
  return {
    exercises: backup.exercises.length,
    complexes: backup.complexes.length,
    sessions: backup.entries.length,
    sets: backup.sets.length,
  };
}

/** Данные читаются с одних и тех же таблиц, которые использует журнал тренировок. */
export async function createWorkoutBackup(db: SQLiteDatabase): Promise<WorkoutBackup> {
  const [exercises, complexes, complex_items, complex_sessions, entries, sets] = await Promise.all([
    db.getAllAsync<BackupExercise>('SELECT id, name, category FROM workout_names ORDER BY id'),
    db.getAllAsync<BackupComplex>('SELECT id, name, category FROM workout_complexes ORDER BY id'),
    db.getAllAsync<BackupComplexItem>(
      'SELECT complex_id, workout_id, sort_order FROM workout_complex_items ORDER BY complex_id, sort_order, workout_id'
    ),
    db.getAllAsync<BackupComplexSession>(
      'SELECT id, complex_id, performed_on FROM workout_complex_sessions ORDER BY id'
    ),
    db.getAllAsync<BackupEntry>(
      'SELECT id, workout_id, performed_on, complex_session_id FROM workout_entries ORDER BY id'
    ),
    db.getAllAsync<BackupSet>(
      'SELECT entry_id, set_index, weight_kg, reps FROM workout_sets ORDER BY entry_id, set_index, id'
    ),
  ]);
  const backup: WorkoutBackup = {
    format: WORKOUT_BACKUP_FORMAT, version: WORKOUT_BACKUP_VERSION,
    created_at: new Date().toISOString(),
    exercises, complexes, complex_items, complex_sessions, entries, sets,
  };
  validateWorkoutBackup(backup);
  return backup;
}

function object(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
function id(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}
function category(value: unknown): value is WorkoutCategory {
  return value === 'strength' || value === 'cardio' || value === 'home';
}
function validDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const actual = new Date(y, m - 1, d);
  return actual.getFullYear() === y && actual.getMonth() + 1 === m && actual.getDate() === d;
}
function name(value: unknown): value is string {
  return typeof value === 'string' && value.trim() === value && value.length > 0 && value.length <= 80;
}
function positiveList(value: unknown, label: string): unknown[] {
  if (!Array.isArray(value) || value.length > 200000) throw new Error(`Некорректный список: ${label}`);
  return value;
}
function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(`Неверная резервная копия: ${message}`);
}
function assertUniqueIds<T extends { id: number }>(rows: T[], label: string): void {
  assert(new Set(rows.map(r => r.id)).size === rows.length, `повторные ID (${label})`);
}

/** Валидация проводится ДО удаления каких-либо существующих записей. */
export function validateWorkoutBackup(source: unknown): { backup: WorkoutBackup; stats: WorkoutBackupSummary } {
  assert(object(source), 'ожидается JSON-объект');
  assert(source.format === WORKOUT_BACKUP_FORMAT, 'файл не является полной копией тренировок Artivity');
  assert(source.version === WORKOUT_BACKUP_VERSION, 'неподдерживаемая версия файла');
  assert(typeof source.created_at === 'string' && !Number.isNaN(Date.parse(source.created_at)), 'дата создания файла');

  const ex = positiveList(source.exercises, 'упражнения');
  const co = positiveList(source.complexes, 'комплексы');
  const items = positiveList(source.complex_items, 'состав комплексов');
  const cs = positiveList(source.complex_sessions, 'занятия комплексов');
  const entries = positiveList(source.entries, 'записи упражнений');
  const sets = positiveList(source.sets, 'подходы');

  for (const row of ex) {
    assert(object(row) && id(row.id) && name(row.name) && category(row.category), 'упражнение');
  }
  for (const row of co) {
    assert(object(row) && id(row.id) && name(row.name) && category(row.category), 'комплекс');
  }
  for (const row of items) {
    assert(object(row) && id(row.complex_id) && id(row.workout_id) &&
      typeof row.sort_order === 'number' && Number.isSafeInteger(row.sort_order) && row.sort_order >= 0, 'упражнения в комплексе');
  }
  for (const row of cs) {
    assert(object(row) && id(row.id) && id(row.complex_id) && validDate(row.performed_on), 'занятие комплекса');
  }
  for (const row of entries) {
    assert(object(row) && id(row.id) && id(row.workout_id) && validDate(row.performed_on) &&
      (row.complex_session_id === null || id(row.complex_session_id)), 'запись упражнения');
  }
  for (const row of sets) {
    assert(object(row) && id(row.entry_id) && typeof row.set_index === 'number' &&
      Number.isSafeInteger(row.set_index) && row.set_index >= 0 &&
      (row.weight_kg === null || (typeof row.weight_kg === 'number' && Number.isFinite(row.weight_kg) && row.weight_kg >= 0)) &&
      (row.reps === null || (typeof row.reps === 'number' && Number.isSafeInteger(row.reps) && row.reps >= 0)),
    'подход');
  }

  const backup = source as unknown as WorkoutBackup;
  assertUniqueIds(backup.exercises, 'упражнения');
  assertUniqueIds(backup.complexes, 'комплексы');
  assertUniqueIds(backup.complex_sessions, 'занятия комплексов');
  assertUniqueIds(backup.entries, 'записи упражнений');

  const exerciseIds = new Set(backup.exercises.map(x => x.id));
  const complexIds = new Set(backup.complexes.map(x => x.id));
  const sessions = new Map(backup.complex_sessions.map(x => [x.id, x]));
  const entryIds = new Set(backup.entries.map(x => x.id));
  for (const s of backup.complex_sessions) assert(complexIds.has(s.complex_id), 'занятие без комплекса');

  const itemPairs = new Set<string>();
  for (const item of backup.complex_items) {
    assert(complexIds.has(item.complex_id) && exerciseIds.has(item.workout_id), 'состав комплекса с неизвестным упражнением');
    const key = `${item.complex_id}/${item.workout_id}`;
    assert(!itemPairs.has(key), 'упражнение дважды в одном комплексе');
    itemPairs.add(key);
  }
  for (const e of backup.entries) {
    assert(exerciseIds.has(e.workout_id), 'занятие с неизвестным упражнением');
    if (e.complex_session_id !== null) {
      const session = sessions.get(e.complex_session_id);
      assert(session && session.performed_on === e.performed_on, 'дата упражнения не соответствует комплексу');
    }
  }
  const setPairs = new Set<string>();
  for (const set of backup.sets) {
    assert(entryIds.has(set.entry_id), 'подход без занятия');
    const key = `${set.entry_id}/${set.set_index}`;
    assert(!setPairs.has(key), 'повторный номер подхода');
    setPairs.add(key);
  }
  const exerciseNames = new Set(backup.exercises.map(x => x.name.toLocaleLowerCase()));
  const complexNames = new Set(backup.complexes.map(x => x.name.toLocaleLowerCase()));
  assert(exerciseNames.size === backup.exercises.length, 'одинаковые названия упражнений');
  assert(complexNames.size === backup.complexes.length, 'одинаковые названия комплексов');

  return { backup, stats: summary(backup) };
}

/** Безопасная замена: при любой ошибке БД откатывает ВСЮ операцию. */
export async function restoreWorkoutBackup(db: SQLiteDatabase, source: unknown): Promise<WorkoutBackupSummary> {
  const { backup, stats } = validateWorkoutBackup(source);
  await db.withExclusiveTransactionAsync(async (tx) => {
    // Сначала дочерние таблицы: не рассчитываем на PRAGMA foreign_keys / CASCADE.
    await tx.runAsync('DELETE FROM workout_sets');
    await tx.runAsync('DELETE FROM workout_entries');
    await tx.runAsync('DELETE FROM workout_complex_sessions');
    await tx.runAsync('DELETE FROM workout_complex_items');
    await tx.runAsync('DELETE FROM workout_complexes');
    await tx.runAsync('DELETE FROM workout_names');

    const exerciseMap = new Map<number, number>();
    const complexMap = new Map<number, number>();
    const sessionMap = new Map<number, number>();
    const entryMap = new Map<number, number>();

    for (const row of backup.exercises) {
      const result = await tx.runAsync(
        'INSERT INTO workout_names (name, category) VALUES (?, ?)', row.name, row.category
      );
      exerciseMap.set(row.id, result.lastInsertRowId);
    }
    for (const row of backup.complexes) {
      const result = await tx.runAsync(
        'INSERT INTO workout_complexes (name, category) VALUES (?, ?)', row.name, row.category
      );
      complexMap.set(row.id, result.lastInsertRowId);
    }
    for (const row of backup.complex_items) {
      await tx.runAsync(
        'INSERT INTO workout_complex_items (complex_id, workout_id, sort_order) VALUES (?, ?, ?)',
        complexMap.get(row.complex_id)!, exerciseMap.get(row.workout_id)!, row.sort_order
      );
    }
    for (const row of backup.complex_sessions) {
      const result = await tx.runAsync(
        'INSERT INTO workout_complex_sessions (complex_id, performed_on) VALUES (?, ?)',
        complexMap.get(row.complex_id)!, row.performed_on
      );
      sessionMap.set(row.id, result.lastInsertRowId);
    }
    for (const row of backup.entries) {
      const result = await tx.runAsync(
        'INSERT INTO workout_entries (workout_id, performed_on, complex_session_id) VALUES (?, ?, ?)',
        exerciseMap.get(row.workout_id)!, row.performed_on,
        row.complex_session_id === null ? null : sessionMap.get(row.complex_session_id)!
      );
      entryMap.set(row.id, result.lastInsertRowId);
    }
    for (const row of backup.sets) {
      await tx.runAsync(
        'INSERT INTO workout_sets (entry_id, set_index, weight_kg, reps) VALUES (?, ?, ?, ?)',
        entryMap.get(row.entry_id)!, row.set_index, row.weight_kg, row.reps
      );
    }

    const totals = await tx.getFirstAsync<{
      exercises: number; complexes: number; items: number; complex_sessions: number; entries: number; sets: number;
    }>(`SELECT
        (SELECT COUNT(*) FROM workout_names) AS exercises,
        (SELECT COUNT(*) FROM workout_complexes) AS complexes,
        (SELECT COUNT(*) FROM workout_complex_items) AS items,
        (SELECT COUNT(*) FROM workout_complex_sessions) AS complex_sessions,
        (SELECT COUNT(*) FROM workout_entries) AS entries,
        (SELECT COUNT(*) FROM workout_sets) AS sets`);
    assert(totals && totals.exercises === backup.exercises.length &&
      totals.complexes === backup.complexes.length &&
      totals.items === backup.complex_items.length &&
      totals.complex_sessions === backup.complex_sessions.length &&
      totals.entries === backup.entries.length && totals.sets === backup.sets.length,
      'проверка после восстановления не пройдена; изменения отменены');

    // Не показываем кнопку прежнего одноразового импорта поверх восстановленного журнала.
    await tx.runAsync(
      `INSERT INTO app_settings (key, value) VALUES (?, '1')
       ON CONFLICT(key) DO UPDATE SET value = '1'`,
      'artivity_november_2026_imported_v1'
    );
  });
  return stats;
}
