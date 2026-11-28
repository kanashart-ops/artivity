import type { SQLiteDatabase } from 'expo-sqlite';

// Персональная запись от 27.11.2026. Добавляется один раз и не удаляет другие данные.
const SEED_KEY = 'workout_seed_2026_11_27_chest_biceps_v1';
const DATE = '2026-11-27';
const COMPLEX = 'Грудь бицепс 2';

const EXERCISES = [
  {
    "name": "Жим штанги лёжа 45",
    "sets": [
      [
        20,
        15
      ],
      [
        25,
        15
      ],
      [
        25,
        15
      ]
    ]
  },
  {
    "name": "Жим гантелей — прямая спина",
    "sets": [
      [
        20,
        15
      ],
      [
        20,
        15
      ],
      [
        25,
        15
      ]
    ]
  },
  {
    "name": "Бабочка к низу",
    "sets": [
      [
        23,
        15
      ],
      [
        23,
        15
      ],
      [
        30,
        15
      ]
    ]
  },
  {
    "name": "Скот бицепс штанга",
    "sets": [
      [
        5,
        15
      ],
      [
        7.5,
        15
      ],
      [
        7.5,
        15
      ]
    ]
  },
  {
    "name": "Молотки стоя",
    "sets": [
      [
        12,
        12
      ],
      [
        14,
        12
      ],
      [
        14,
        12
      ]
    ]
  }
] as const;

export async function seedNov27Workout(db: SQLiteDatabase): Promise<void> {
  await db.withExclusiveTransactionAsync(async (tx) => {
    const marker = await tx.getFirstAsync<{ value: string }>(
      'SELECT value FROM app_settings WHERE key = ?', SEED_KEY
    );
    if (marker) return;

    let complexId = (await tx.getFirstAsync<{ id: number }>(
      'SELECT id FROM workout_complexes WHERE name = ? COLLATE NOCASE', COMPLEX
    ))?.id;

    // Если тренировка за дату уже сохранена пользователем, ничего не перезаписываем.
    if (complexId !== undefined) {
      const session = await tx.getFirstAsync<{ id: number }>(
        'SELECT id FROM workout_complex_sessions WHERE complex_id = ? AND performed_on = ? LIMIT 1',
        complexId, DATE
      );
      if (session) {
        await tx.runAsync(
          'INSERT OR IGNORE INTO app_settings (key, value) VALUES (?, ?)',
          SEED_KEY, 'already-exists'
        );
        return;
      }
    } else {
      const created = await tx.runAsync(
        'INSERT INTO workout_complexes (name, category) VALUES (?, ?)',
        COMPLEX, 'strength'
      );
      complexId = created.lastInsertRowId;
    }

    const session = await tx.runAsync(
      'INSERT INTO workout_complex_sessions (complex_id, performed_on) VALUES (?, ?)',
      complexId, DATE
    );
    const sessionId = session.lastInsertRowId;

    for (let i = 0; i < EXERCISES.length; i++) {
      const exercise = EXERCISES[i];
      let workoutId = (await tx.getFirstAsync<{ id: number }>(
        'SELECT id FROM workout_names WHERE name = ? COLLATE NOCASE', exercise.name
      ))?.id;
      if (workoutId === undefined) {
        const created = await tx.runAsync(
          'INSERT INTO workout_names (name, category) VALUES (?, ?)',
          exercise.name, 'strength'
        );
        workoutId = created.lastInsertRowId;
      }

      await tx.runAsync(
        `INSERT INTO workout_complex_items (complex_id, workout_id, sort_order)
         VALUES (?, ?, ?)
         ON CONFLICT(complex_id, workout_id) DO NOTHING`,
        complexId, workoutId, i + 1
      );
      const entry = await tx.runAsync(
        'INSERT INTO workout_entries (workout_id, performed_on, complex_session_id) VALUES (?, ?, ?)',
        workoutId, DATE, sessionId
      );
      for (let setIndex = 0; setIndex < exercise.sets.length; setIndex++) {
        const [weight, reps] = exercise.sets[setIndex];
        await tx.runAsync(
          'INSERT INTO workout_sets (entry_id, set_index, weight_kg, reps) VALUES (?, ?, ?, ?)',
          entry.lastInsertRowId, setIndex + 1, weight, reps
        );
      }
    }
    await tx.runAsync(
      'INSERT INTO app_settings (key, value) VALUES (?, ?)',
      SEED_KEY, 'imported'
    );
  });
}
