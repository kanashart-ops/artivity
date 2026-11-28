import Ionicons from '@expo/vector-icons/Ionicons';
import { useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View, useColorScheme } from 'react-native';
import { artivityTheme, softShadow } from './artivity-theme';
import { connectAndSyncSteps, labelStepSource, syncStepsIfAuthorized } from '@/database/health-connect-steps';
import { getConfiguredStepSource, loadStepStatistics, prettySteps, type StepStatistics } from '@/database/steps';

const WEEK_DAYS = ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'];

export default function StepsAnalytics() {
  const db = useSQLiteContext();
  const dark = useColorScheme() === 'dark';
  const t = artivityTheme(dark);
  const [data, setData] = useState<StepStatistics | null>(null);
  const [connected, setConnected] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [source, setSource] = useState('all');

  const refresh = useCallback(async (ask: boolean, isActive: () => boolean) => {
    try {
      if (isActive()) setBusy(true);
      const result = ask ? await connectAndSyncSteps(db) : await syncStepsIfAuthorized(db);
      const [stats, origin] = await Promise.all([loadStepStatistics(db), getConfiguredStepSource(db)]);
      if (!isActive()) return;
      setData(stats);
      setSource(origin);
      setConnected(result.status === 'connected');
      setError(result.error ?? '');
    } catch (cause) {
      if (isActive()) setError(cause instanceof Error ? cause.message : 'Не удалось получить статистику');
    } finally {
      if (isActive()) setBusy(false);
    }
  }, [db]);

  useFocusEffect(useCallback(() => {
    let active = true;
    void refresh(false, () => active);
    return () => { active = false; };
  }, [refresh]));

  const max = Math.max(data?.goal ?? 10000, ...(data?.last7.map(day => day.steps ?? 0) ?? []));
  return (
    <View style={[styles.card, { backgroundColor: t.card, borderColor: t.border }]}>
      <View style={styles.header}>
        <Ionicons name="footsteps-outline" size={25} color="#13C875" />
        <Text style={[styles.heading, { color: t.text }]}>Аналитика шагов</Text>
        <View style={{ flex: 1 }} />
        <Pressable disabled={busy} onPress={() => { void refresh(true, () => true); }} accessibilityLabel="Синхронизировать шаги" style={styles.refresh}>
          {busy ? <ActivityIndicator color="#13C875" size="small" /> : <Ionicons name="sync-outline" size={21} color="#13C875" />}
        </Pressable>
      </View>
      {data ? (
        <>
          <View style={styles.metrics}>
            {[
              { label: 'Сегодня', value: prettySteps(data.todaySteps) },
              { label: 'Неделя', value: prettySteps(data.weekSteps) },
              { label: 'Месяц', value: prettySteps(data.monthSteps) },
              { label: 'Среднее / день', value: prettySteps(data.monthAverage) },
            ].map(item => (
              <View key={item.label} style={[styles.metric, { backgroundColor: t.cardAlt }]}>
                <Text style={[styles.metricLabel, { color: t.muted }]}>{item.label}</Text>
                <Text style={[styles.metricValue, { color: t.text }]} numberOfLines={1} adjustsFontSizeToFit>{item.value}</Text>
              </View>
            ))}
          </View>
          <Text style={[styles.caption, { color: t.muted }]}>Источник: {source === 'all' ? 'Все источники Health Connect' : labelStepSource(source)}</Text>
          <Text style={[styles.subheading, { color: t.text }]}>Последние 7 дней</Text>
          <View style={styles.barRow}>
            {data.last7.map(item => {
              const value = item.steps;
              const height = value === null ? 4 : Math.max(5, Math.round(value / max * 90));
              const completed = value !== null && value >= data.goal;
              const weekday = WEEK_DAYS[new Date(Number(item.date.slice(0,4)), Number(item.date.slice(5,7)) - 1, Number(item.date.slice(8,10))).getDay()];
              return (
                <View key={item.date} style={styles.barCol}>
                  <Text style={[styles.barValue, { color: t.muted }]}>{value === null ? '—' : value >= 1000 ? `${(value / 1000).toFixed(1)}к` : String(value)}</Text>
                  <View style={[styles.barTrack, { backgroundColor: t.border }]}>
                    <View style={{ height, borderRadius: 7, backgroundColor: value === null ? '#B9C1C8' : completed ? '#13C875' : '#F08081' }} />
                  </View>
                  <Text style={[styles.barLabel, { color: t.muted }]}>{weekday}</Text>
                </View>
              );
            })}
          </View>
          <Text style={[styles.caption, { color: t.muted }]}>
            Среднее за месяц рассчитывается только по дням с полученными шагами: {data.recordedMonthDays} из {data.elapsedMonthDays}. Цель: {prettySteps(data.goal)} в день.
          </Text>
        </>
      ) : <ActivityIndicator color="#13C875" />}
      <Text style={[styles.caption, { color: t.muted, marginTop: 6 }]}>
        {connected ? 'Данные синхронизированы с Health Connect при открытии экрана.' : 'Для данных с часов разреши чтение шагов в Health Connect.'}
      </Text>
      {error ? <Text style={styles.error}>{error}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: 21, borderWidth: 1, padding: 16, marginBottom: 14, ...softShadow },
  header: { flexDirection: 'row', alignItems: 'center', gap: 7, marginBottom: 13 },
  heading: { fontSize: 18, fontWeight: '900' },
  refresh: { padding: 7 },
  metrics: { flexDirection: 'row', flexWrap: 'wrap', gap: 9 },
  metric: { width: '48%', flexGrow: 1, borderRadius: 12, padding: 12 },
  metricLabel: { fontSize: 11 },
  metricValue: { fontSize: 23, fontWeight: '900', marginTop: 4 },
  subheading: { fontSize: 14, fontWeight: '800', marginTop: 15, marginBottom: 8 },
  barRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 5 },
  barCol: { flex: 1, alignItems: 'center' },
  barValue: { fontSize: 9, marginBottom: 5 },
  barTrack: { height: 90, width: '78%', justifyContent: 'flex-end', borderRadius: 7, overflow: 'hidden' },
  barLabel: { fontSize: 11, marginTop: 5, fontWeight: '700' },
  caption: { fontSize: 11, lineHeight: 16, marginTop: 12 },
  error: { fontSize: 11, color: '#E05555', marginTop: 7 },
});
