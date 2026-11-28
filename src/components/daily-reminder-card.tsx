import Ionicons from '@expo/vector-icons/Ionicons';
import { useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useState } from 'react';
import { Alert, Pressable, Text, View, useColorScheme } from 'react-native';
import type { TodaySnapshot } from '@/database/daily';
import { REMINDER_HOUR, syncDailyReminders, type ReminderState } from '@/database/daily-reminders';
import { artivityTheme } from './artivity-theme';

export default function DailyReminderCard({ today }: { today: TodaySnapshot }) {
  const db = useSQLiteContext();
  const t = artivityTheme(useColorScheme() === 'dark');
  const [status, setStatus] = useState<ReminderState | 'loading' | 'error'>('loading');
  const [busy, setBusy] = useState(false);

  useFocusEffect(useCallback(() => {
    let active = true;
    // The day's saved status is re-read by the scheduler, not trusted from UI state.
    void syncDailyReminders(db).then(
      value => { if (active) setStatus(value); },
      error => {
        console.warn('Artivity daily reminders:', error);
        if (active) setStatus('error');
      }
    );
    return () => { active = false; };
  }, [db, today.date, today.checkedIn]));

  async function enable() {
    if (busy) return;
    setBusy(true);
    try {
      const next = await syncDailyReminders(db, true);
      setStatus(next);
      if (next === 'disabled') {
        Alert.alert('Уведомления выключены', 'Разреши уведомления Artivity в системных настройках Android, затем открой приложение снова.');
      }
    } catch (error) {
      setStatus('error');
      Alert.alert('Напоминания', error instanceof Error ? error.message : 'Не удалось настроить напоминания');
    } finally { setBusy(false); }
  }

  return (
    <View style={{ marginTop: 12, padding: 14, borderRadius: 17, borderWidth: 1,
      backgroundColor: t.card, borderColor: t.border, flexDirection: 'row', alignItems: 'center', gap: 11 }}>
      <Ionicons name="notifications-outline" size={24} color={t.primary} />
      <View style={{ flex: 1 }}>
        <Text style={{ color: t.text, fontWeight: '800', fontSize: 13 }}>Напоминание о дне · {REMINDER_HOUR}:00</Text>
        <Text style={{ color: t.muted, fontSize: 11, marginTop: 3 }}>
          {status === 'enabled' ? 'Только если день не отмечен'
            : status === 'expo-go' ? 'В Expo Go отключено · проверим в APK'
            : status === 'loading' ? 'Проверка разрешения…'
            : status === 'error' ? 'Не удалось настроить'
            : 'Уведомления не разрешены'}
        </Text>
      </View>
      {status === 'disabled' || status === 'error' ? (
        <Pressable accessibilityRole="button" disabled={busy} onPress={() => void enable()}
          style={{ paddingVertical: 9, paddingHorizontal: 10, borderRadius: 11, backgroundColor: '#DDF8E9' }}>
          <Text style={{ color: '#13845F', fontSize: 12, fontWeight: '800' }}>Включить</Text>
        </Pressable>
      ) : null}
    </View>
  );
}
