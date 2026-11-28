import type { SQLiteDatabase } from 'expo-sqlite';

export const DEFAULT_STEP_GOAL = 10000;
const GOAL_KEY = 'steps_daily_goal';

export type StepDay = { date: string; steps: number };
export type StepStatistics = {
  todaySteps: number | null;
  goal: number;
  weekSteps: number | null;
  monthSteps: number | null;
  monthAverage: number | null;
  recordedMonthDays: number;
  elapsedMonthDays: number;
  last7: Array<{ date: string; steps: number | null }>;
};

export function localDayKey(value: Date = new Date()): string {
  return [value.getFullYear(), String(value.getMonth() + 1).padStart(2, '0'), String(value.getDate()).padStart(2, '0')].join('-');
}

export function localDateTime(value: Date): string {
  return `${localDayKey(value)}T${String(value.getHours()).padStart(2, '0')}:${String(value.getMinutes()).padStart(2, '0')}:${String(value.getSeconds()).padStart(2, '0')}`;
}

export function shiftDay(days: number, from = new Date()): string {
  return localDayKey(new Date(from.getFullYear(), from.getMonth(), from.getDate() + days));
}

export async function getStepGoal(db: SQLiteDatabase): Promise<number> {
  const row = await db.getFirstAsync<{ value: string }>('SELECT value FROM app_settings WHERE key = ?', GOAL_KEY);
  const n = Number(row?.value);
  return Number.isInteger(n) && n >= 1000 && n <= 50000 ? n : DEFAULT_STEP_GOAL;
}

export async function saveStepGoal(db: SQLiteDatabase, count: number): Promise<void> {
  if (!Number.isInteger(count) || count < 1000 || count > 50000) {
    throw new Error('Цель должна быть от 1 000 до 50 000 шагов');
  }
  await db.runAsync(
    'INSERT INTO app_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    GOAL_KEY, String(count)
  );
}

/** Only replace the window after Health Connect has successfully returned aggregate data. */
export async function replaceStepWindow(
  db: SQLiteDatabase, from: string, to: string, days: StepDay[]
): Promise<void> {
  await db.withTransactionAsync(async () => {
    await db.runAsync('DELETE FROM step_daily WHERE date >= ? AND date <= ?', from, to);
    for (const day of days) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(day.date) || day.date < from || day.date > to) continue;
      if (!Number.isFinite(day.steps) || day.steps < 0) continue;
      await db.runAsync(
        `INSERT INTO step_daily (date, steps, synced_at) VALUES (?, ?, CURRENT_TIMESTAMP)
         ON CONFLICT(date) DO UPDATE SET steps = excluded.steps, synced_at = CURRENT_TIMESTAMP`,
        day.date, Math.round(day.steps)
      );
    }
  });
}

export async function getTodaySteps(db: SQLiteDatabase): Promise<number | null> {
  const row = await db.getFirstAsync<{ steps: number }>('SELECT steps FROM step_daily WHERE date = ?', localDayKey());
  return row?.steps ?? null;
}

export async function loadStepStatistics(db: SQLiteDatabase): Promise<StepStatistics> {
  const today = new Date();
  const weekStart = new Date(today.getFullYear(), today.getMonth(), today.getDate() - ((today.getDay() + 6) % 7));
  const monthStart = new Date(today.getFullYear(), today.getMonth(), 1);
  const beginning = [shiftDay(-6, today), localDayKey(weekStart), localDayKey(monthStart)].sort()[0];
  const [rows, goal] = await Promise.all([
    db.getAllAsync<StepDay>(
      'SELECT date, steps FROM step_daily WHERE date BETWEEN ? AND ? ORDER BY date',
      beginning, localDayKey(today)
    ),
    getStepGoal(db),
  ]);
  const byDate = new Map(rows.map(row => [row.date, row.steps]));
  const weekKey = localDayKey(weekStart);
  const monthKey = localDayKey(monthStart);
  const weekData = rows.filter(row => row.date >= weekKey);
  const monthData = rows.filter(row => row.date >= monthKey);
  const monthSteps = monthData.reduce((sum, row) => sum + row.steps, 0);
  return {
    todaySteps: byDate.get(localDayKey(today)) ?? null,
    goal,
    weekSteps: weekData.length ? weekData.reduce((sum, row) => sum + row.steps, 0) : null,
    monthSteps: monthData.length ? monthSteps : null,
    monthAverage: monthData.length ? Math.round(monthSteps / monthData.length) : null,
    recordedMonthDays: monthData.length,
    elapsedMonthDays: today.getDate(),
    last7: Array.from({ length: 7 }, (_, i) => {
      const date = shiftDay(i - 6, today);
      return { date, steps: byDate.get(date) ?? null };
    }),
  };
}

export function prettySteps(value: number | null): string {
  return value === null ? '—' : Math.round(value).toLocaleString('ru-RU');
}

// An app package from Health Connect, or 'all' for the user's prioritized aggregate.
const STEP_SOURCE_SETTING = 'steps_data_origin';

export async function getConfiguredStepSource(db: SQLiteDatabase): Promise<string> {
  const row = await db.getFirstAsync<{ value: string }>(
    'SELECT value FROM app_settings WHERE key = ?', STEP_SOURCE_SETTING
  );
  return row?.value && row.value !== 'all' ? row.value : 'all';
}

/** Clearing the previous source's cached totals prevents mixing phone and watch statistics. */
export async function saveConfiguredStepSource(db: SQLiteDatabase, packageName: string): Promise<void> {
  if (packageName !== 'all' && !/^[a-zA-Z0-9_.]+$/.test(packageName)) {
    throw new Error('Некорректный источник шагов');
  }
  await db.withExclusiveTransactionAsync(async txn => {
    const previous = await txn.getFirstAsync<{ value: string }>(
      'SELECT value FROM app_settings WHERE key = ?', STEP_SOURCE_SETTING
    );
    if ((previous?.value ?? 'all') === packageName) return;
    await txn.runAsync(
      `INSERT INTO app_settings (key, value) VALUES (?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
      STEP_SOURCE_SETTING, packageName
    );
    await txn.runAsync('DELETE FROM step_daily');
  });
}
