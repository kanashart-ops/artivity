import * as DocumentPicker from 'expo-document-picker';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import type { SQLiteDatabase } from 'expo-sqlite';

import {
  createWorkoutBackup, validateWorkoutBackup,
  type WorkoutBackup, type WorkoutBackupSummary,
} from './workout-backup';

export async function shareWorkoutBackup(db: SQLiteDatabase): Promise<WorkoutBackupSummary> {
  const backup = await createWorkoutBackup(db);
  const stats = validateWorkoutBackup(backup).stats;
  if (!(await Sharing.isAvailableAsync())) {
    throw new Error('Системное меню сохранения файлов недоступно на этом устройстве');
  }
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const file = new File(Paths.cache, `artivity-workouts-${stamp}.json`);
  await file.write(JSON.stringify(backup, null, 2));
  await Sharing.shareAsync(file.uri, {
    mimeType: 'application/json',
    dialogTitle: 'Сохранить резервную копию тренировок Artivity',
    UTI: 'public.json',
  });
  return stats;
}

export type SelectedWorkoutBackup = {
  backup: WorkoutBackup;
  stats: WorkoutBackupSummary;
  fileName: string;
};

export async function pickWorkoutBackup(): Promise<SelectedWorkoutBackup | null> {
  const selection = await DocumentPicker.getDocumentAsync({
    type: '*/*', multiple: false, copyToCacheDirectory: true,
  });
  if (selection.canceled || !selection.assets[0]) return null;
  const asset = selection.assets[0];
  if (typeof asset.size === 'number' && asset.size > 15 * 1024 * 1024) {
    throw new Error('Файл слишком большой (больше 15 МБ)');
  }
  const jsonText = await new File(asset.uri).text();
  if (jsonText.length > 15 * 1024 * 1024) throw new Error('Файл слишком большой (больше 15 МБ)');
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText) as unknown;
  } catch {
    throw new Error('Выбранный файл не является корректным JSON');
  }
  const { backup, stats } = validateWorkoutBackup(parsed);
  return { backup, stats, fileName: asset.name };
}
