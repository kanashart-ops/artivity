ARTIVITY 1.4 — ШАГИ И HEALTH CONNECT
===================================

УСТАНОВКА (PowerShell, в C:\Users\100nout\artivity)

1. Распакуй zip в корень проекта с заменой файлов.
   Expand-Archive -LiteralPath "$env:USERPROFILE\Downloads\artivity-steps-v1.4.zip" -DestinationPath . -Force

2. Поставь нативный модуль и Expo config-плагин:
   npm install react-native-health-connect@^4.1.3
   npx expo install expo-build-properties

3. Настрой app.json и eas.json (без сброса остальных параметров):
   node scripts/configure-health-connect.mjs

4. Проверь код:
   npx tsc --noEmit
   npx expo install --check

5. Создай и установи НОВЫЙ APK (тот же Android package и EAS Keystore):
   eas build -p android --profile preview

ВАЖНО
- Expo Go НЕ ПОДДЕРЖИВАЕТ react-native-health-connect. Нужен новый APK.
- На Android 14+ Health Connect встроен в систему. На Android 8–13 может потребоваться установка Health Connect.
- Часы должны передавать шаги в Health Connect через своё приложение; прямого Bluetooth-подключения в этом обновлении нет.
- Разрешаем только чтение шагов. Подключение запускается кнопкой на главной или в «Мой прогресс».
- Шаги читаются при открытии экранов. Фоновая синхронизация в этой версии не настроена.
- При отсутствии данных день не становится красным. Только завершённые дни с известным количеством ниже цели будут красными.
- Первоначальный доступ Health Connect к истории ограничен примерно 30 днями; далее сохраняем полученные дни в SQLite.
- Цель по умолчанию 10 000, можно изменить от 1000 до 50000.
- Если модель часов не экспортирует данные в Health Connect, потребуется её приложение-посредник или другая интеграция.
- В Google Play для разрешений Health Connect потребуется декларация доступа к данным здоровья.

ФАЙЛЫ
src/database/migrations.ts — миграция v8, таблица step_daily.
src/database/steps.ts — шаги, цель, статистика и кэш.
src/database/health-connect-steps.ts — Health Connect агрегаты за дни (без удвоения часов и телефона).
src/database/calendar.ts — шаги в записях календаря.
src/components/habit-calendar.tsx — красные дни, просмотр шагов.
src/components/modern-today-body.tsx — подключение карточки шагов.
src/components/steps-goal-card.tsx — дневная цель и разрешение доступа.
src/components/steps-analytics.tsx — статистика за день/неделю/месяц и среднее.
src/app/(tabs)/progress.tsx — блок шагов в «Мой прогресс».
scripts/configure-health-connect.mjs — настройка Android через Expo plugin.
