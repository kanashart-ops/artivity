import { Platform } from 'react-native';
import type { SQLiteDatabase } from 'expo-sqlite';
import {
  getConfiguredStepSource, localDayKey, replaceStepWindow,
  shiftDay, type StepDay,
} from './steps';

export type StepsConnection = 'connected' | 'not_connected' | 'unavailable';
export type StepSyncResult = { status: StepsConnection; error?: string };
export type StepDataSource = {
  packageName: string;
  label: string;
  isPhone: boolean;
  /** Шаги, записанные этим приложением за последние семь дней. null — данных нет. */
  stepsLast7: number | null;
};

let inFlight: Promise<StepSyncResult> | null = null;

/** DataOrigin identifies the WRITING APP, not necessarily the watch model. */
export function labelStepSource(packageName: string): string {
  const known: Record<string, string> = {
    android: 'Шаги телефона (Android)',
    'com.google.android.apps.healthdata': 'Шаги телефона / Health Connect',
    'com.sec.android.app.shealth': 'Samsung Health',
    'com.google.android.apps.fitness': 'Google Fit',
    'com.fitbit.FitbitMobile': 'Fitbit',
    'com.garmin.android.apps.connectmobile': 'Garmin Connect',
    'com.huami.watch.hmwatchmanager': 'Zepp',
    'com.xiaomi.hm.health': 'Zepp Life',
    'com.xiaomi.wearable': 'Mi Fitness',
    'com.huawei.health': 'Huawei Health',
    'nl.appyhapps.healthsync': 'Health Sync',
    'com.ouraring.oura': 'Oura',
  };
  return known[packageName] ?? packageName;
}

function sourceIsPhone(packageName: string): boolean {
  return packageName === 'android' || packageName === 'com.google.android.apps.healthdata';
}

async function client() {
  if (Platform.OS !== 'android') throw new Error('Health Connect доступен только на Android');
  return import('react-native-health-connect');
}

async function ensureClient() {
  const health = await client();
  const status = await health.getSdkStatus();
  if (status !== health.SdkAvailabilityStatus.SDK_AVAILABLE) return null;
  const ready = await health.initialize();
  return ready ? health : null;
}

async function canReadSteps(
  health: NonNullable<Awaited<ReturnType<typeof ensureClient>>>,
  requestPermission: boolean,
): Promise<boolean> {
  const granted = await health.getGrantedPermissions();
  if (granted.some(p => p.accessType === 'read' && p.recordType === 'Steps')) return true;
  if (!requestPermission) return false;
  // Do not reuse the getGrantedPermissions array: requestPermission returns a wider union type.
  const requested = await health.requestPermission([{ accessType: 'read', recordType: 'Steps' }]);
  return requested.some(p => p.accessType === 'read' && p.recordType === 'Steps');
}

/** Find actual data origins present in the accessible recent records, not a hard-coded watch list. */
export async function discoverStepSources(): Promise<StepDataSource[]> {
  const health = await ensureClient();
  if (!health) throw new Error('Health Connect недоступен');
  if (!(await canReadSteps(health, false))) {
    throw new Error('Сначала разреши Artivity читать шаги в Health Connect');
  }

  const now = new Date();
  const from = shiftDay(-6, now);
  const timeRangeFilter = {
    operator: 'between' as const,
    startTime: new Date(`${from}T00:00:00`).toISOString(),
    endTime: now.toISOString(),
  };
  const packages = new Set<string>();
  let pageToken: string | undefined;
  // Read only enough raw records to discover sources; use aggregate for actual totals.
  for (let page = 0; page < 12; page++) {
    const result = await health.readRecords('Steps', {
      timeRangeFilter,
      pageSize: 500,
      ascendingOrder: false,
      ...(pageToken ? { pageToken } : {}),
    });
    for (const record of result.records) {
      const packageName = record.metadata?.dataOrigin;
      if (typeof packageName === 'string' && packageName.length) packages.add(packageName);
    }
    if (!result.pageToken || result.pageToken === pageToken) break;
    pageToken = result.pageToken;
  }
  // Агрегируем по каждому источнику отдельно: ручное сложение сырых записей
  // может дать двойной подсчёт шагов от нескольких устройств.
  const sources = await Promise.all([...packages].map(async packageName => {
    let stepsLast7: number | null = null;
    try {
      const total = await health.aggregateRecord({
        recordType: 'Steps',
        timeRangeFilter,
        dataOriginFilter: [packageName],
      });
      const steps = total.COUNT_TOTAL;
      if (typeof steps === 'number' && Number.isFinite(steps) && steps > 0) {
        stepsLast7 = Math.round(steps);
      }
    } catch (error) {
      console.warn('Artivity: не удалось проверить источник шагов', packageName, error);
    }
    return {
      packageName,
      label: labelStepSource(packageName),
      isPhone: sourceIsPhone(packageName),
      stepsLast7,
    };
  }));
  return sources.sort((a, b) => Number(a.isPhone) - Number(b.isPhone) || a.label.localeCompare(b.label, 'ru'));
}

async function sync(db: SQLiteDatabase, requestPermission: boolean): Promise<StepSyncResult> {
  try {
    const health = await ensureClient();
    if (!health) return { status: 'unavailable', error: 'Health Connect недоступен на этом Android.' };
    if (!(await canReadSteps(health, requestPermission))) return { status: 'not_connected' };

    const source = await getConfiguredStepSource(db);
    const now = new Date();
    const from = shiftDay(-29, now);
    const to = localDayKey(now);
    const buckets = await health.aggregateGroupByPeriod({
      recordType: 'Steps',
      timeRangeFilter: {
        operator: 'between',
        startTime: new Date(`${from}T00:00:00`).toISOString(),
        endTime: now.toISOString(),
      },
      timeRangeSlicer: { period: 'DAYS', length: 1 },
      ...(source === 'all' ? {} : { dataOriginFilter: [source] }),
    });

    const days: StepDay[] = buckets.flatMap(bucket => {
      const date = bucket.startTime.slice(0, 10);
      const value = bucket.result.COUNT_TOTAL;
      // Missing data must not turn into a false zero / red day in the calendar.
      if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return [];
      return [{ date, steps: Math.round(value) }];
    });
    // If the user switched sources while the native request was running, do not cache stale totals.
    if (await getConfiguredStepSource(db) !== source) return { status: 'connected' };
    await replaceStepWindow(db, from, to, days);
    return {
      status: 'connected',
      ...(source !== 'all' && days.length === 0
        ? { error: 'Выбранный источник пока не передал шаги за последние 30 дней.' }
        : {}),
    };
  } catch (cause) {
    const error = cause instanceof Error ? cause.message : String(cause);
    if (/native module|not (be )?found|TurboModule|Cannot find module|Expo Go|undefined is not an object/i.test(error)) {
      return { status: 'unavailable', error: 'Для шагомера нужен APK с модулем Health Connect. В Expo Go он недоступен.' };
    }
    return { status: 'unavailable', error: `Не удалось синхронизировать шаги: ${error}` };
  }
}

function requestSync(db: SQLiteDatabase, askPermission: boolean): Promise<StepSyncResult> {
  if (inFlight) return inFlight;
  const task = sync(db, askPermission);
  inFlight = task;
  void task.finally(() => { if (inFlight === task) inFlight = null; });
  return task;
}

/** Permissions are requested only on an explicit button press. */
export function syncStepsIfAuthorized(db: SQLiteDatabase): Promise<StepSyncResult> {
  return requestSync(db, false);
}

export function connectAndSyncSteps(db: SQLiteDatabase): Promise<StepSyncResult> {
  return requestSync(db, true);
}

/** Wait for any previous request to finish before reading the newly selected source. */
export async function syncStepsAfterSourceChange(db: SQLiteDatabase): Promise<StepSyncResult> {
  if (inFlight) await inFlight;
  return requestSync(db, false);
}
