import Ionicons from '@expo/vector-icons/Ionicons';
import { useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useState } from 'react';
import {
  ActivityIndicator, Alert, Modal, Pressable, ScrollView, StyleSheet,
  Text, TextInput, View, useColorScheme,
} from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import { artivityTheme, softShadow } from './artivity-theme';
import {
  connectAndSyncSteps, discoverStepSources, labelStepSource, syncStepsIfAuthorized,
  syncStepsAfterSourceChange,
  type StepDataSource, type StepsConnection,
} from '@/database/health-connect-steps';
import {
  getConfiguredStepSource, getStepGoal, getTodaySteps, prettySteps,
  saveConfiguredStepSource, saveStepGoal,
} from '@/database/steps';

type Props = { onDataChanged: () => void };

export default function StepsGoalCard({ onDataChanged }: Props) {
  const db = useSQLiteContext();
  const dark = useColorScheme() === 'dark';
  const t = artivityTheme(dark);
  const [goal, setGoal] = useState(10000);
  const [steps, setSteps] = useState<number | null>(null);
  const [connection, setConnection] = useState<StepsConnection>('not_connected');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [edit, setEdit] = useState(false);
  const [goalInput, setGoalInput] = useState('10000');
  const [selectedSource, setSelectedSource] = useState('all');
  const [sourceModal, setSourceModal] = useState(false);
  const [sourceBusy, setSourceBusy] = useState(false);
  const [sourceError, setSourceError] = useState('');
  const [sources, setSources] = useState<StepDataSource[]>([]);

  const refresh = useCallback(async (askPermission: boolean, active: () => boolean) => {
    try {
      if (active()) setBusy(true);
      const result = askPermission ? await connectAndSyncSteps(db) : await syncStepsIfAuthorized(db);
      const [value, daily, origin] = await Promise.all([getStepGoal(db), getTodaySteps(db), getConfiguredStepSource(db)]);
      if (!active()) return;
      setConnection(result.status);
      setMessage(result.error ?? '');
      setGoal(value);
      setSteps(daily);
      setSelectedSource(origin);
      if (result.status === 'connected') onDataChanged();
      if (askPermission && result.status === 'not_connected') {
        Alert.alert('Шаги', 'Доступ не предоставлен. Разреши чтение шагов в Health Connect.');
      }
      if (askPermission && result.error) Alert.alert('Шаги', result.error);
    } catch (cause) {
      if (active()) setMessage(cause instanceof Error ? cause.message : 'Не удалось получить шаги');
    } finally {
      if (active()) setBusy(false);
    }
  }, [db, onDataChanged]);

  useFocusEffect(useCallback(() => {
    let active = true;
    void refresh(false, () => active);
    return () => { active = false; };
  }, [refresh]));

  async function saveGoal() {
    const n = Number(goalInput.trim().replace(/\s/g, ''));
    try {
      await saveStepGoal(db, n);
      setGoal(n);
      setEdit(false);
      onDataChanged();
    } catch (cause) {
      Alert.alert('Цель по шагам', cause instanceof Error ? cause.message : 'Некорректная цель');
    }
  }

  async function openSourcePicker() {
    setSourceModal(true);
    setSourceError('');
    setSourceBusy(true);
    try {
      const [found, current] = await Promise.all([
        discoverStepSources(), getConfiguredStepSource(db),
      ]);
      setSources(found);
      setSelectedSource(current);
    } catch (cause) {
      setSourceError(cause instanceof Error ? cause.message : 'Не удалось найти источники');
    } finally {
      setSourceBusy(false);
    }
  }

  function chooseSource(packageName: string) {
    if (sourceBusy) return;
    if (packageName === selectedSource) { setSourceModal(false); return; }
    Alert.alert(
      'Сменить источник шагов?',
      'Старые подсчёты шагов будут удалены и заменены данными выбранного источника. Тренировки, вес и питание сохранятся.',
      [
        { text: 'Отмена', style: 'cancel' },
        { text: 'Сменить', onPress: () => { void applySource(packageName); } },
      ],
    );
  }

  async function applySource(packageName: string) {
    setSourceBusy(true);
    setSourceError('');
    try {
      await saveConfiguredStepSource(db, packageName);
      const result = await syncStepsAfterSourceChange(db);
      const current = await getTodaySteps(db);
      setSelectedSource(packageName);
      setSteps(current);
      setConnection(result.status);
      setMessage(result.error ?? '');
      setSourceModal(false);
      onDataChanged();
      if (result.error) Alert.alert('Источник шагов', result.error);
    } catch (cause) {
      setSourceError(cause instanceof Error ? cause.message : 'Не удалось изменить источник');
    } finally {
      setSourceBusy(false);
    }
  }

  const displayedSources = selectedSource !== 'all' && !sources.some(s => s.packageName === selectedSource)
    ? [...sources, { packageName: selectedSource, label: labelStepSource(selectedSource), isPhone: false, stepsLast7: null }]
    : sources;

  const ratio = steps === null ? 0 : Math.min(1, steps / goal);
  const ringSize = 104;
  const radius = 43;
  const circumference = 2 * Math.PI * radius;
  const progressLabel = steps === null ? '—' : `${Math.round(steps / goal * 100)}%`;

  return (
    <View style={[styles.card, { backgroundColor: t.card, borderColor: t.border }]}>
      <View style={styles.header}>
        <View style={styles.headingRow}>
          <Ionicons name="footsteps-outline" color={t.primary} size={23} />
          <Text style={[styles.heading, { color: t.text }]}>Шаги сегодня</Text>
        </View>
        <Pressable onPress={() => { setGoalInput(String(goal)); setEdit(true); }} accessibilityLabel="Изменить цель по шагам" style={styles.editButton}>
          <Ionicons name="settings-outline" color={t.muted} size={20} />
        </Pressable>
      </View>
      <View style={styles.body}>
        <View style={{ width: ringSize, height: ringSize, justifyContent: 'center', alignItems: 'center' }}>
          <Svg width={ringSize} height={ringSize} viewBox="0 0 104 104">
            <Circle cx="52" cy="52" r={radius} stroke={t.border} strokeWidth="10" fill="none" />
            <Circle cx="52" cy="52" r={radius} stroke="#14C875" strokeWidth="10" fill="none"
              strokeLinecap="round" strokeDasharray={`${circumference} ${circumference}`}
              strokeDashoffset={circumference * (1 - ratio)} rotation={-90} origin="52,52" />
          </Svg>
          <View style={styles.ringLabel}>
            <Text style={[styles.percent, { color: t.text }]}>{progressLabel}</Text>
            <Text style={[styles.ringHint, { color: t.muted }]}>цели</Text>
          </View>
        </View>
        <View style={styles.description}>
          <Text style={[styles.value, { color: t.text }]}>{prettySteps(steps)}</Text>
          <Text style={[styles.subtitle, { color: t.muted }]}>из {prettySteps(goal)} шагов</Text>
          <Text style={[styles.hint, { color: t.muted }]}>
            {steps === null ? 'Шаги ещё не получены' : ratio >= 1 ? 'Цель на сегодня выполнена!' : `Осталось ${prettySteps(Math.max(0, goal - steps))}`}
          </Text>
          <Pressable disabled={busy} onPress={() => { void refresh(true, () => true); }} style={styles.syncButton}>
            {busy ? <ActivityIndicator color="#FFFFFF" size="small" /> : <Ionicons name="sync-outline" size={15} color="#FFFFFF" />}
            <Text style={styles.syncText}>{connection === 'connected' ? 'Обновить шаги' : 'Подключить шаги'}</Text>
          </Pressable>
        </View>
      </View>
      <Pressable onPress={() => { void openSourcePicker(); }} accessibilityRole="button" style={styles.sourceButton}>
        <Ionicons name="watch-outline" size={18} color={t.primary} />
        <View style={{ flex: 1 }}>
          <Text style={[styles.sourceTitle, { color: t.text }]}>Источник: {selectedSource === 'all' ? 'Все источники Health Connect' : labelStepSource(selectedSource)}</Text>
          <Text style={[styles.footnote, { color: t.muted }]}>Нажми, чтобы выбрать приложение часов</Text>
        </View>
        <Ionicons name="chevron-forward" size={17} color={t.muted} />
      </Pressable>
      {selectedSource === 'all' ? (
        <Text style={[styles.sourceExplanation, { color: '#C77F24', marginTop: 7, marginBottom: 0 }]}>
          Сейчас учитываются все доступные источники — в том числе телефон. Для шагов с часов открой «Источник» и выбери приложение, которое действительно записывает шаги часов.
        </Text>
      ) : null}
      {message ? <Text style={styles.error}>{message}</Text> : null}

      <Modal transparent visible={sourceModal} animationType="fade" onRequestClose={() => { if (!sourceBusy) setSourceModal(false); }}>
        <View style={styles.overlay}>
          <View style={[styles.modalCard, { backgroundColor: t.card, maxHeight: '80%' }]}>
            <Text style={[styles.modalTitle, { color: t.text }]}>Источник шагов</Text>
            <Text style={[styles.sourceExplanation, { color: t.muted }]}>
              Ниже показано, сколько шагов реально записал каждый источник за последние 7 дней. Приоритет в Health Connect не создаёт синхронизацию с часами. Для Huawei часто нужен Health Sync.
            </Text>
            <Pressable
              onPress={() => chooseSource('all')}
              disabled={sourceBusy}
              style={[styles.sourceOption, { backgroundColor: t.cardAlt, borderColor: t.border }]}
            >
              <Ionicons name={selectedSource === 'all' ? 'radio-button-on' : 'radio-button-off'} color={t.primary} size={22} />
              <View style={{ flex: 1 }}>
                <Text style={[styles.optionName, { color: t.text }]}>Все источники</Text>
                <Text style={[styles.optionHint, { color: t.muted }]}>Используется приоритет Health Connect</Text>
              </View>
            </Pressable>
            {sourceBusy ? <ActivityIndicator style={{ marginVertical: 20 }} color={t.primary} /> : null}
            <ScrollView style={{ flexGrow: 0 }} contentContainerStyle={{ gap: 8 }}>
              {displayedSources.map(source => (
                <Pressable
                  key={source.packageName}
                  disabled={sourceBusy}
                  onPress={() => chooseSource(source.packageName)}
                  style={[styles.sourceOption, { backgroundColor: t.cardAlt, borderColor: t.border }]}
                >
                  <Ionicons name={selectedSource === source.packageName ? 'radio-button-on' : 'radio-button-off'} color={t.primary} size={22} />
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.optionName, { color: t.text }]}>{source.label}</Text>
                    <Text style={[styles.optionHint, { color: t.muted }]}>{source.packageName}</Text>
                    <Text style={[styles.optionHint, { color: source.stepsLast7 === null ? '#DD8D46' : t.muted }]}>
                      {source.stepsLast7 === null
                        ? 'Нет полученных шагов за 7 дней'
                        : `За 7 дней: ${prettySteps(source.stepsLast7)} шагов`}
                    </Text>
                  </View>
                </Pressable>
              ))}
              {!sourceBusy && displayedSources.length === 0 ? (
                <Text style={[styles.sourceExplanation, { color: t.muted }]}>
                  Health Connect не вернул ни одного источника шагов за последние 7 дней. Открой Health Connect → Данные и доступ → Шаги и проверь, кто записывал данные. Для Huawei может потребоваться Health Sync.
                </Text>
              ) : null}
            </ScrollView>
            {sourceError ? <Text style={styles.error}>{sourceError}</Text> : null}
            <Pressable disabled={sourceBusy} onPress={() => { void openSourcePicker(); }} style={styles.scanButton}>
              <Ionicons name="refresh-outline" color={t.primary} size={17} />
              <Text style={[styles.optionName, { color: t.primary }]}>Обновить список</Text>
            </Pressable>
            <Pressable disabled={sourceBusy} onPress={() => setSourceModal(false)} style={styles.modalCancel}>
              <Text style={[styles.modalActionText, { color: t.text, textAlign: 'center' }]}>Закрыть</Text>
            </Pressable>
          </View>
        </View>
      </Modal>

      <Modal transparent visible={edit} animationType="fade" onRequestClose={() => setEdit(false)}>
        <View style={styles.overlay}>
          <View style={[styles.modalCard, { backgroundColor: t.card }]}>
            <Text style={[styles.modalTitle, { color: t.text }]}>Цель на каждый день</Text>
            <Text style={[styles.subtitle, { color: t.muted, marginBottom: 12 }]}>От 1 000 до 50 000 шагов</Text>
            <TextInput value={goalInput} onChangeText={setGoalInput} autoFocus keyboardType="number-pad"
              style={[styles.input, { color: t.text, borderColor: t.border }]} placeholder="10000" placeholderTextColor={t.muted} />
            <View style={styles.modalRow}>
              <Pressable onPress={() => setEdit(false)} style={styles.modalCancel}><Text style={[styles.modalActionText, { color: t.text }]}>Отмена</Text></Pressable>
              <Pressable onPress={() => { void saveGoal(); }} style={styles.modalSave}><Text style={[styles.modalActionText, { color: '#FFFFFF' }]}>Сохранить</Text></Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: 22, padding: 16, marginBottom: 13, ...softShadow },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 7 },
  headingRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  heading: { fontSize: 18, fontWeight: '900' },
  editButton: { padding: 7 },
  body: { flexDirection: 'row', alignItems: 'center', gap: 16 },
  ringLabel: { position: 'absolute', alignItems: 'center' },
  percent: { fontSize: 22, fontWeight: '900' },
  ringHint: { fontSize: 11 },
  description: { flex: 1 },
  value: { fontSize: 32, fontWeight: '900', letterSpacing: -1 },
  subtitle: { fontSize: 12 },
  hint: { fontSize: 12, marginTop: 6, marginBottom: 10 },
  syncButton: { backgroundColor: '#13C875', paddingHorizontal: 11, paddingVertical: 10, borderRadius: 11, flexDirection: 'row', gap: 6, alignItems: 'center', alignSelf: 'flex-start' },
  syncText: { fontSize: 12, fontWeight: '800', color: '#FFFFFF' },
  footnote: { marginTop: 2, fontSize: 10, lineHeight: 15 },
  sourceButton: { flexDirection: 'row', gap: 9, alignItems: 'center', marginTop: 13, paddingVertical: 10, paddingHorizontal: 11, borderRadius: 11, backgroundColor: '#13C87512' },
  sourceTitle: { fontSize: 12, fontWeight: '800' },
  sourceExplanation: { fontSize: 12, lineHeight: 18, marginBottom: 12 },
  sourceOption: { borderWidth: 1, borderRadius: 11, padding: 11, flexDirection: 'row', alignItems: 'center', gap: 10 },
  optionName: { fontSize: 13, fontWeight: '800' },
  optionHint: { fontSize: 10, marginTop: 3 },
  scanButton: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 7, padding: 11, marginTop: 8 },
  error: { marginTop: 6, fontSize: 11, color: '#E05555' },
  overlay: { flex: 1, backgroundColor: '#00000088', padding: 24, justifyContent: 'center' },
  modalCard: { borderRadius: 20, padding: 20 },
  modalTitle: { fontSize: 19, fontWeight: '900' },
  input: { borderRadius: 11, borderWidth: 1, padding: 12, fontSize: 19 },
  modalRow: { flexDirection: 'row', justifyContent: 'flex-end', gap: 12, marginTop: 16 },
  modalCancel: { padding: 12 },
  modalSave: { paddingHorizontal: 19, paddingVertical: 12, backgroundColor: '#13C875', borderRadius: 10 },
  modalActionText: { fontWeight: '800' },
});
