import type { SQLiteDatabase } from 'expo-sqlite';
import { NOVEMBER_2026_BACKUP } from '@/data/november-2026-backup';

const IMPORT_MARKER = 'artivity_november_2026_imported_v1';

export type NovemberImportResult = {
  days: number;
  exercises: number;
  sets: number;
};

function validate(): NovemberImportResult {
  const dates = new Set<string>();
  const pairs = new Set<string>();
  let count = 0;
  const today = new Date();
  const localToday = [today.getFullYear(), String(today.getMonth() + 1).padStart(2, '0'), String(today.getDate()).padStart(2, '0')].join('-');
  for (const item of NOVEMBER_2026_BACKUP) {
    const d = /^\d{4}-\d{2}-\d{2}$/.test(item.date) ? new Date(`${item.date}T12:00:00`) : null;
    if (!d || Number.isNaN(d.getTime()) || item.date > localToday) throw new Error('Некорректная дата резервной записи');
    if (!item.exercise.trim() || item.exercise.length > 80 || !item.sets.length) throw new Error('Некорректное упражнение');
    const pair = `${item.date}/${item.exercise}`;
    if (pairs.has(pair)) throw new Error('Упражнение в один день повторяется в копии');
    pairs.add(pair);
    dates.add(item.date);
    for (const set of item.sets) {
      if (set.reps !== null && (!Number.isInteger(set.reps) || set.reps < 0)) throw new Error('Некорректные повторения');
      if (set.weight_kg !== null && (!Number.isFinite(set.weight_kg) || set.weight_kg < 0)) throw new Error('Некорректный вес');
      count++;
    }
  }
  if (dates.size !== 3 || NOVEMBER_2026_BACKUP.length !== 16 || count !== 42) throw new Error('Резервная копия неполная');
  return { days: dates.size, exercises: NOVEMBER_2026_BACKUP.length, sets: count };
}

export async function hasImportedNovemberBackup(db: SQLiteDatabase): Promise<boolean> {
  const row = await db.getFirstAsync<{ value: string }>(
    'SELECT value FROM app_settings WHERE key = ?', IMPORT_MARKER
  );
  return row?.value === '1';
}

/**
 * Explicit, destructive and atomic replacement of workout-related tables only.
 * Personal calendar check-ins, weight, steps, pool, and food records are untouched.
 * It is safe to repeat after confirmation: old imported records are replaced, not duplicated.
 */
export async function replaceWorkoutsWithNovemberBackup(db: SQLiteDatabase): Promise<NovemberImportResult> {
  const result = validate(); // Always validate BEFORE the destructive transaction.
  await db.withExclusiveTransactionAsync(async tx => {
    // Explicitly clear old sets first: relying on ON DELETE CASCADE alone
    // can leave orphaned sets on devices where PRAGMA foreign_keys was OFF.
    // This is still one atomic transaction: any later failure rolls it back.
    await tx.runAsync('DELETE FROM workout_sets');
    await tx.runAsync('DELETE FROM workout_entries');
    await tx.runAsync('DELETE FROM workout_complex_sessions');
    await tx.runAsync('DELETE FROM workout_complex_items');
    await tx.runAsync('DELETE FROM workout_complexes');
    await tx.runAsync('DELETE FROM workout_names');

    // A day becomes a complex with all its exercises. The exercise journal
    // receives the same workout_entries, so tonnage is not counted twice.
    const rows = [...NOVEMBER_2026_BACKUP].sort((a, b) => a.date.localeCompare(b.date));
    const workoutIds = new Map<string, number>();
    const dates = [...new Set(rows.map(r => r.date))];
    for (const row of rows) {
      if (!workoutIds.has(row.exercise)) {
        const added = await tx.runAsync(
          'INSERT INTO workout_names (name, category) VALUES (?, ?)', row.exercise, 'strength'
        );
        workoutIds.set(row.exercise, added.lastInsertRowId);
      }
    }
    // Remove stale manual training flags from other dates, without touching checked-in
    // status, streak, alcohol or food answers. Journal entries restore the three days.
    await tx.runAsync('UPDATE daily_entries SET trained = 0 WHERE trained = 1');
    for (const date of dates) {
      await tx.runAsync('UPDATE daily_entries SET trained = 1 WHERE date = ?', date);
      const formatted = `${date.slice(8, 10)}.${date.slice(5, 7)}.${date.slice(0, 4)}`;
      const complex = await tx.runAsync(
        'INSERT INTO workout_complexes (name, category) VALUES (?, ?)',
        `Тренировка ${formatted}`, 'strength'
      );
      const groupId = complex.lastInsertRowId;
      const session = await tx.runAsync(
        'INSERT INTO workout_complex_sessions (complex_id, performed_on) VALUES (?, ?)', groupId, date
      );
      let order = 0;
      for (const row of rows.filter(r => r.date === date)) {
        const exerciseId = workoutIds.get(row.exercise);
        if (exerciseId === undefined) throw new Error('Упражнение не найдено при импорте');
        await tx.runAsync(
          'INSERT INTO workout_complex_items (complex_id, workout_id, sort_order) VALUES (?, ?, ?)',
          groupId, exerciseId, ++order
        );
        const entry = await tx.runAsync(
          'INSERT INTO workout_entries (workout_id, performed_on, complex_session_id) VALUES (?, ?, ?)',
          exerciseId, date, session.lastInsertRowId
        );
        for (let i = 0; i < row.sets.length; i++) {
          const set = row.sets[i];
          // User confirmed French press 1 kg is an incorrect placeholder.
          // Save weight as unknown until they correct it, to avoid fake tonnage.
          const weight = row.exercise === 'Французский жим' ? null : set.weight_kg;
          await tx.runAsync(
            'INSERT INTO workout_sets (entry_id, set_index, weight_kg, reps) VALUES (?, ?, ?, ?)',
            entry.lastInsertRowId, i + 1, weight, set.reps
          );
        }
      }
    }
    // Verify the resulting exercise journal, complexes and sets.
    // The exact numbers are included in the error for easier diagnosis.
    const counts = await tx.getFirstAsync<{ entries: number; sets: number; complexes: number }>(`
      SELECT
        (SELECT COUNT(*) FROM workout_entries) AS entries,
        (SELECT COUNT(*) FROM workout_sets) AS sets,
        (SELECT COUNT(*) FROM workout_complex_sessions) AS complexes
    `);
    if (counts?.entries !== result.exercises || counts?.sets !== result.sets || counts?.complexes !== result.days) {
      throw new Error(
        `Импорт не завершён: упражнений ${counts?.entries ?? '?'}/${result.exercises}, ` +
        `подходов ${counts?.sets ?? '?'}/${result.sets}, ` +
        `занятий ${counts?.complexes ?? '?'}/${result.days}. Изменения отменены.`
      );
    }
    await tx.runAsync(
      'INSERT INTO app_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
      IMPORT_MARKER, '1'
    );
  });
  return result;
}
