ARTIVITY 1.4.1 — ИСПРАВЛЕНИЕ СИНХРОНИЗАЦИИ ШАГОВ

Исправлено: неверный формат дат в запросе Health Connect (требуется ISO 8601 с часовым поясом).
Дополнительно сохранено исправление TypeScript (тип прав доступа getGrantedPermissions/requestPermission).

Установка в C:\Users\100nout\artivity:
Expand-Archive -LiteralPath "$env:USERPROFILE\Downloads\artivity-health-connect-date-fix-v1.4.1.zip" -DestinationPath . -Force
npx tsc --noEmit
eas build -p android --profile preview

Новый APK установить поверх старого, не удалять приложение и не очищать данные.
