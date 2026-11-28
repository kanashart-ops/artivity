Artivity 1.5.3 — Expo Go: исправление уведомлений

Два файла:
- src/database/daily-reminders.ts
- src/components/daily-reminder-card.tsx

Что исправлено:
- Expo Go определяется несколькими признаками (executionEnvironment, appOwnership, expoGoConfig, expoVersion).
- В Expo Go модуль expo-notifications вообще не загружается, не создаётся Android-канал и не назначаются уведомления.
- В отдельном APK сохраняются уведомления в 21:00 и отмена после отметки дня.
- Не меняются SQLite, импорт тренировок 1.5.2, Health Connect и настройки EAS.

В PowerShell, в папке Artivity:
Expand-Archive -LiteralPath "$env:USERPROFILE\Downloads\artivity-notifications-expo-go-fix-v1.5.3.zip" -DestinationPath . -Force
Select-String -LiteralPath 'src/database/daily-reminders.ts' -Pattern 'expoGoConfig','loadNotifications'
npx tsc --noEmit
npx expo start -c

В Expo Go в карточке напоминаний будет «В Expo Go отключено · проверим в APK».
Для проверки фактической доставки уведомлений нужен новый APK; сейчас его не собираем.
