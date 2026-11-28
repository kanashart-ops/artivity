import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const appPath = path.join(root, 'app.json');
const todayPath = path.join(root, 'src', 'app', '(tabs)', 'index.tsx');
if (!fs.existsSync(appPath) || !fs.existsSync(todayPath)) {
  console.error('Запускай скрипт из корня Artivity — там, где лежит app.json');
  process.exit(1);
}

const original = fs.readFileSync(todayPath, 'utf8');
let changed = original;
const anchor = "import ModernTodayBody from '@/components/modern-today-body';";
const addedImport = "import { cancelReminderForDay } from '@/database/daily-reminders';";
if (!changed.includes(addedImport)) {
  if (!changed.includes(anchor)) throw new Error('Не удалось найти импорт ModernTodayBody. Файл Сегодня изменился; не перезаписывай его, пришли текущую версию.');
  changed = changed.replace(anchor, `${anchor}\n${addedImport}`);
}
const saveAnchor = '      setModalOpen(false);\n      await refresh();';
const replacement = `      setModalOpen(false);
      // The day is saved: remove today's alert before returning to Home.
      // A notification error must never invalidate a successfully saved day.
      try { await cancelReminderForDay(today.date); }
      catch (error) { console.warn('Artivity reminder cancellation:', error); }
      await refresh();`;
if (!changed.includes('await cancelReminderForDay(today.date)')) {
  if (!changed.includes(saveAnchor)) throw new Error('Не удалось найти обработчик сохранения анкеты. Файл Сегодня изменился; ничего не обновлено.');
  changed = changed.replace(saveAnchor, replacement);
}

const app = JSON.parse(fs.readFileSync(appPath, 'utf8'));
if (!app.expo || !Array.isArray(app.expo.plugins)) throw new Error('Проверь app.json — нет expo.plugins');
if (!app.expo.plugins.some(v => (typeof v === 'string' ? v : v[0]) === 'expo-notifications')) {
  app.expo.plugins.push(['expo-notifications', { color: '#13C875', enableRemoteNotifications: false }]);
}
app.expo.version = '1.5.0';
// Preserve Health Connect, Android package, SDK level, existing plugins and signing settings.
if (changed !== original) fs.writeFileSync(todayPath, changed, 'utf8');
fs.writeFileSync(appPath, JSON.stringify(app, null, 2) + '\n', 'utf8');
console.log('Artivity 1.5: добавлены локальные уведомления, подтверждена отмена напоминания после отметки дня.');
console.log('Health Connect, идентификатор Android и существующие данные не менялись.');
