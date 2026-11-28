import fs from 'node:fs';

const appFile = 'app.json';
if (!fs.existsSync(appFile)) throw new Error('Запусти скрипт из корня Artivity — не найден app.json');
const data = JSON.parse(fs.readFileSync(appFile, 'utf8'));
if (!data.expo) throw new Error('Отсутствует expo в app.json');
// Не перезаписываем android, плагины Health Connect, уведомления или пакет приложения.
data.expo.version = '1.7.0';
fs.writeFileSync(appFile, JSON.stringify(data, null, 2) + '\n', 'utf8');
console.log('Artivity 1.7.0: версия обновлена. Health Connect, уведомления и Android ID сохранены.');
console.log('SQLite v9: журнал замеров тела добавится автоматически при запуске.');
