import type { SQLiteDatabase } from 'expo-sqlite';

export const BODY_FIELDS = [
  { key: 'waist_cm', label: 'Талия' },
  { key: 'hips_cm', label: 'Бёдра' },
  { key: 'chest_cm', label: 'Грудь' },
  { key: 'shoulders_cm', label: 'Плечи (обхват)' },
  { key: 'arm_cm', label: 'Бицепс' },
  { key: 'thigh_cm', label: 'Бедро' },
  { key: 'neck_cm', label: 'Шея' },
  { key: 'calf_cm', label: 'Икра' },
] as const;

export type BodyField = (typeof BODY_FIELDS)[number]['key'];
export type BodyMeasurement = { date: string } & Record<BodyField, number | null>;

export async function listBodyMeasurements(db: SQLiteDatabase): Promise<BodyMeasurement[]> {
  return db.getAllAsync<BodyMeasurement>(
    `SELECT date, waist_cm, hips_cm, chest_cm, shoulders_cm, arm_cm, thigh_cm, neck_cm, calf_cm
     FROM body_measurements ORDER BY date DESC`
  );
}

function validateDate(value: string): void {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error('Дата должна быть в формате ГГГГ-ММ-ДД');
  const [y, m, d] = value.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  if (date.getFullYear() !== y || date.getMonth() !== m - 1 || date.getDate() !== d) throw new Error('Некорректная дата');
  const today = new Date();
  const todayKey = [today.getFullYear(), String(today.getMonth() + 1).padStart(2, '0'), String(today.getDate()).padStart(2, '0')].join('-');
  if (value > todayKey) throw new Error('Нельзя записать будущие замеры');
}

export async function saveBodyMeasurement(
  db: SQLiteDatabase,
  date: string,
  values: Record<BodyField, number | null>,
): Promise<void> {
  validateDate(date);
  const numbers = BODY_FIELDS.map(({ key }) => values[key]);
  if (numbers.every(x => x === null)) throw new Error('Введи хотя бы один замер');
  for (const value of numbers) {
    if (value !== null && (!Number.isFinite(value) || value <= 0 || value > 400)) {
      throw new Error('Значение должно быть больше 0 и не превышать 400 см');
    }
  }
  await db.runAsync(
    `INSERT INTO body_measurements
      (date, waist_cm, hips_cm, chest_cm, shoulders_cm, arm_cm, thigh_cm, neck_cm, calf_cm)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(date) DO UPDATE SET
       waist_cm = excluded.waist_cm,
       hips_cm = excluded.hips_cm,
       chest_cm = excluded.chest_cm,
       shoulders_cm = excluded.shoulders_cm,
       arm_cm = excluded.arm_cm,
       thigh_cm = excluded.thigh_cm,
       neck_cm = excluded.neck_cm,
       calf_cm = excluded.calf_cm,
       updated_at = CURRENT_TIMESTAMP`,
    date, ...numbers
  );
}

export async function deleteBodyMeasurement(db: SQLiteDatabase, date: string): Promise<void> {
  await db.runAsync('DELETE FROM body_measurements WHERE date = ?', date);
}
