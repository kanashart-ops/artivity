import Constants, { ExecutionEnvironment } from 'expo-constants';
import { Platform } from 'react-native';
import type { SQLiteDatabase } from 'expo-sqlite';

const CHANNEL_ID = 'artivity-day-checkin';
const KIND = 'artivity-daily-checkin';
const ASKED_KEY = 'artivity_daily_reminders_asked_v1';
export const REMINDER_HOUR = 21;
const HORIZON_DAYS = 45;

// Detect the shared Expo Go host before loading expo-notifications.
// This avoids channel creation crashes in some Android Expo Go versions.
const isExpoGo =
  Constants.executionEnvironment === ExecutionEnvironment.StoreClient ||
  Constants.appOwnership === 'expo' ||
  Constants.expoGoConfig != null ||
  Constants.expoVersion != null;

export type ReminderState = 'enabled' | 'disabled' | 'expo-go';
type NotificationsModule = typeof import('expo-notifications');
let notificationsPromise: Promise<NotificationsModule> | null = null;

// This module must NOT be imported at file scope: importing it may execute
// native setup and print warnings in Expo Go even when no push is used.
function loadNotifications(): Promise<NotificationsModule> {
  if (!notificationsPromise) {
    notificationsPromise = import('expo-notifications').then((Notifications) => {
      Notifications.setNotificationHandler({
        handleNotification: async () => ({
          shouldShowBanner: true,
          shouldShowList: true,
          shouldPlaySound: true,
          shouldSetBadge: false,
        }),
      });
      return Notifications;
    });
  }
  return notificationsPromise;
}

function dateKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

async function permission(
  db: SQLiteDatabase,
  userRequested: boolean,
  Notifications: NotificationsModule
): Promise<boolean> {
  if (Platform.OS === 'web') return false;
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync(CHANNEL_ID, {
      name: 'Ежедневная отметка',
      importance: Notifications.AndroidImportance.DEFAULT,
      sound: 'default',
    });
  }
  let granted = await Notifications.getPermissionsAsync();
  if (!granted.granted) {
    let ask = userRequested;
    if (!ask) {
      const prompted = await db.getFirstAsync<{ value: string }>(
        'SELECT value FROM app_settings WHERE key = ?', ASKED_KEY
      );
      if (!prompted) {
        await db.runAsync('INSERT OR IGNORE INTO app_settings(key, value) VALUES (?, ?)', ASKED_KEY, '1');
        ask = true;
      }
    }
    if (ask && granted.canAskAgain) granted = await Notifications.requestPermissionsAsync();
  }
  return granted.granted;
}

async function performSync(db: SQLiteDatabase, userRequested: boolean): Promise<ReminderState> {
  if (isExpoGo) return 'expo-go';
  const Notifications = await loadNotifications();
  const hasPermission = await permission(db, userRequested, Notifications);
  if (!hasPermission) return 'disabled';

  const now = new Date();
  const today = dateKey(now);
  const last = dateKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() + HORIZON_DAYS - 1));
  const checked = await db.getAllAsync<{ date: string }>(
    'SELECT date FROM daily_entries WHERE checked_in = 1 AND date BETWEEN ? AND ?', today, last
  );
  const checkedDays = new Set(checked.map(row => row.date));
  const planned = new Map<string, Date>();
  for (let offset = 0; offset < HORIZON_DAYS; offset++) {
    const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset, REMINDER_HOUR, 0, 0, 0);
    if (date.getTime() <= Date.now() + 15_000 || checkedDays.has(dateKey(date))) continue;
    planned.set(dateKey(date), date);
  }

  const scheduled = await Notifications.getAllScheduledNotificationsAsync();
  const active = new Set<string>();
  for (const job of scheduled) {
    if (job.content.data?.kind !== KIND) continue;
    const day = job.content.data?.day;
    const date = typeof day === 'string' ? planned.get(day) : undefined;
    const isCurrent = date && job.content.data?.at === date.getTime();
    if (!isCurrent || active.has(day as string)) {
      await Notifications.cancelScheduledNotificationAsync(job.identifier);
    } else {
      active.add(day as string);
    }
  }

  for (const [day, date] of planned) {
    if (active.has(day)) continue;
    await Notifications.scheduleNotificationAsync({
      content: {
        title: 'Artivity — отметь день',
        body: 'Ты ещё не отметил сегодняшний день. Заполни короткую анкету.',
        sound: 'default',
        data: { kind: KIND, day, at: date.getTime() },
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DATE,
        date,
        channelId: CHANNEL_ID,
        delivery: 'bestEffort',
      },
    });
  }
  return 'enabled';
}

let queue: Promise<void> = Promise.resolve();
export function syncDailyReminders(db: SQLiteDatabase, userRequested = false): Promise<ReminderState> {
  const job = queue.then(() => performSync(db, userRequested));
  queue = job.then(() => undefined, () => undefined);
  return job;
}

/** Cancel pending evening reminder after the day's report has been saved. */
export async function cancelReminderForDay(day: string): Promise<void> {
  if (isExpoGo) return;
  const Notifications = await loadNotifications();
  const items = await Notifications.getAllScheduledNotificationsAsync();
  for (const item of items) {
    if (item.content.data?.kind === KIND && item.content.data?.day === day) {
      await Notifications.cancelScheduledNotificationAsync(item.identifier);
    }
  }
}
