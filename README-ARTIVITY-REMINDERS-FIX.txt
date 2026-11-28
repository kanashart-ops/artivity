Artivity 1.5.1 — исправление напоминаний в Expo Go

Заменены только два файла:
- src/database/daily-reminders.ts
- src/components/daily-reminder-card.tsx

В Expo Go native уведомления не запускаются (убирает падение Android notification channel).
В APK уведомления по-прежнему планируются на 21:00 и отменяются после отметки дня.

Установка:
Expand-Archive -LiteralPath "$env:USERPROFILE\Downloads\artivity-notifications-expo-go-fix-v1.5.1.zip" -DestinationPath . -Force
npx tsc --noEmit
npx expo start -c

Не удаляй приложение. Пересобирать APK только ради этого исправления сейчас не нужно.
Примечание: информационные предупреждения expo-notifications при импорте в Expo Go могут оставаться.
