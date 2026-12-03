import Ionicons from '@expo/vector-icons/Ionicons';
import { useFocusEffect, useRouter } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useState } from 'react';
import {
  ActivityIndicator, Alert, KeyboardAvoidingView, Modal, Platform,
  Pressable, ScrollView, StyleSheet, Text, TextInput, View, useColorScheme,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import SwipeTabScreen from '@/components/swipe-tab-screen';
import {
  addComplex, listComplexes, listGymVisits, type GymVisit, type WorkoutComplex,
} from '@/database/complexes';
import {
  addWorkout, CATEGORY_LABELS, formatDate, listWorkouts,
  type Workout, type WorkoutCategory,
} from '@/database/workouts';
import { formatTonnage } from '@/database/tonnage';
import { getLiveWorkout, type LiveWorkout } from '@/database/live-workout';
import { hasImportedNovemberBackup, replaceWorkoutsWithNovemberBackup } from '@/database/import-november';
import { restoreWorkoutBackup } from '@/database/workout-backup';
import { pickWorkoutBackup, shareWorkoutBackup } from '@/database/workout-backup-files';

const categories: WorkoutCategory[] = ['strength', 'cardio', 'home'];
type CreateMode = 'complex' | 'exercise';
type Tab = 'visits' | 'complexes' | 'exercises';

export default function WorkoutsScreen() {
  const db = useSQLiteContext();
  const router = useRouter();
  const dark = useColorScheme() === 'dark';
  const bg = dark ? '#101720' : '#F7F9FB';
  const fg = dark ? '#FFFFFF' : '#17212D';
  const muted = dark ? '#A0ACBA' : '#738294';
  const card = dark ? '#1B2633' : '#FFFFFF';
  const border = dark ? '#3D4A59' : '#DEE6EC';

  const [tab, setTab] = useState<Tab>('visits');
  const [visits, setVisits] = useState<GymVisit[]>([]);
  const [exercises, setExercises] = useState<Workout[]>([]);
  const [complexes, setComplexes] = useState<WorkoutComplex[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalVisible, setModalVisible] = useState(false);
  const [backupMenu, setBackupMenu] = useState(false);
  const [mode, setMode] = useState<CreateMode>('complex');
  const [name, setName] = useState('');
  const [category, setCategory] = useState<WorkoutCategory>('strength');
  const [saving, setSaving] = useState(false);
  const [importing, setImporting] = useState(false);
  const [hasImported, setHasImported] = useState(false);
  const [backupBusy, setBackupBusy] = useState(false);
  const [activeWorkout, setActiveWorkout] = useState<LiveWorkout | null>(null);

  const refresh = useCallback(async () => {
    try {
      const [ex, groups, sessions, imported, active] = await Promise.all([
        listWorkouts(db), listComplexes(db), listGymVisits(db), hasImportedNovemberBackup(db), getLiveWorkout(db),
      ]);
      setActiveWorkout(active);
      setExercises(ex);
      setComplexes(groups);
      setVisits(sessions);
      setHasImported(imported);
    } catch (e) {
      Alert.alert('Ошибка', e instanceof Error ? e.message : 'Не удалось загрузить тренировки');
    } finally { setLoading(false); }
  }, [db]);
  useFocusEffect(useCallback(() => { void refresh(); }, [refresh]));

  function openCreate() {
    setMode(tab === 'exercises' ? 'exercise' : 'complex');
    setName('');
    setCategory('strength');
    setModalVisible(true);
  }
  async function create() {
    if (saving) return;
    setSaving(true);
    try {
      const id = mode === 'complex' ? await addComplex(db, name, category) : await addWorkout(db, name, category);
      setModalVisible(false);
      await refresh();
      if (mode === 'complex') {
        router.push({ pathname: '/complex/[id]', params: { id: String(id) } });
      } else {
        router.push({ pathname: '/workout/[id]', params: { id: String(id) } });
      }
    } catch (e) {
      Alert.alert('Не удалось добавить', e instanceof Error ? e.message : 'Ошибка');
    } finally { setSaving(false); }
  }

  async function exportBackup() {
    if (backupBusy || importing || saving) return;
    setBackupMenu(false);
    setBackupBusy(true);
    try {
      const stats = await shareWorkoutBackup(db);
      Alert.alert('Файл подготовлен',
        `В копии: ${stats.complexes} комплексов, ${stats.exercises} упражнений, ` +
        `${stats.sessions} записей, ${stats.sets} подходов.\n\n` +
        'Выбери в системном меню «Файлы» или облако для сохранения копии вне приложения.');
    } catch (error) {
      Alert.alert('Ошибка экспорта', error instanceof Error ? error.message : 'Ошибка');
    } finally { setBackupBusy(false); }
  }

  async function selectBackupForRestore() {
    if (backupBusy || importing || saving) return;
    setBackupMenu(false);
    setBackupBusy(true);
    try {
      const selected = await pickWorkoutBackup();
      if (!selected) { setBackupBusy(false); return; }
      Alert.alert('Заменить журнал тренировок?',
        `Файл: ${selected.fileName}\n` +
        `${selected.stats.complexes} комплексов · ${selected.stats.exercises} упражнений\n` +
        `${selected.stats.sessions} записей · ${selected.stats.sets} подходов\n\n` +
        'Все нынешние комплексы и тренировки будут заменены. Данные шагов, замеров, веса и питания сохранятся.', [
          { text: 'Отмена', style: 'cancel', onPress: () => setBackupBusy(false) },
          { text: 'Восстановить', style: 'destructive', onPress: () => { void performRestore(selected.backup); } },
        ], { cancelable: false });
    } catch (error) {
      setBackupBusy(false);
      Alert.alert('Неверный файл', error instanceof Error ? error.message : 'Ошибка чтения');
    }
  }

  async function performRestore(backup: Parameters<typeof restoreWorkoutBackup>[1]) {
    try {
      const stats = await restoreWorkoutBackup(db, backup);
      setTab('visits');
      await refresh();
      Alert.alert('Восстановлено',
        `${stats.complexes} комплексов · ${stats.exercises} упражнений · ${stats.sessions} записей · ${stats.sets} подходов.`);
    } catch (error) {
      Alert.alert('Ошибка восстановления', error instanceof Error ? error.message : 'Изменения отменены');
    } finally { setBackupBusy(false); }
  }

  function confirmImport() {
    setBackupMenu(false);
    if (importing || saving || backupBusy) return;
    Alert.alert('Импорт тренировок за ноябрь?',
      'Удалятся все текущие комплексы, упражнения и история. Вместо них появятся 3 похода (9, 12, 16 ноября), 16 упражнений и 42 подхода. Данные веса, шагов, замеров и питания сохранятся.', [
        { text: 'Отмена', style: 'cancel' },
        { text: 'Заменить', style: 'destructive', onPress: () => { void performImport(); } },
      ]);
  }
  async function performImport() {
    setImporting(true);
    try {
      const result = await replaceWorkoutsWithNovemberBackup(db);
      await refresh();
      setTab('visits');
      Alert.alert('Готово', `${result.days} похода · ${result.exercises} упражнений · ${result.sets} подхода`);
    } catch (error) {
      Alert.alert('Ошибка импорта', error instanceof Error ? error.message : 'Ошибка');
    } finally { setImporting(false); }
  }

  const busy = saving || importing || backupBusy;
  return (
    <SwipeTabScreen>
      <SafeAreaView style={[styles.root, { backgroundColor: bg }]} edges={['top', 'left', 'right']}>
        <View style={styles.header}>
          <View style={{ flex: 1 }}>
            <Text style={styles.brand}>ARTIVITY</Text>
            <Text style={[styles.title, { color: fg }]}>Тренировки</Text>
          </View>
          <Pressable onPress={() => setBackupMenu(true)} disabled={busy}
            accessibilityRole="button" accessibilityLabel="Резервная копия тренировок"
            style={[styles.backupIcon, { backgroundColor: card, borderColor: border }, busy && { opacity: 0.5 }]}>
            <Ionicons name="cloud-upload-outline" color="#22A788" size={23}/>
          </Pressable>
          <Pressable onPress={openCreate} disabled={busy} accessibilityRole="button"
            accessibilityLabel="Добавить комплекс или упражнение" style={styles.plus}>
            <Ionicons name="add" color="#FFFFFF" size={30} />
          </Pressable>
        </View>

        <View style={[styles.tabs, { backgroundColor: dark ? '#1B2633' : '#EAF0F3' }]}>
          {([
            { key: 'visits' as const, title: 'Походы' },
            { key: 'complexes' as const, title: 'Комплексы' },
            { key: 'exercises' as const, title: 'Упражнения' },
          ]).map(option => (
            <Pressable key={option.key} onPress={() => setTab(option.key)} style={[styles.tab, tab === option.key && { backgroundColor: card }]}>
              <Text style={[styles.tabLabel, { color: tab === option.key ? '#22A788' : muted }]}>{option.title}</Text>
            </Pressable>
          ))}
        </View>

        {activeWorkout ? (
          <Pressable onPress={() => router.push('/live-workout')} accessibilityRole="button"
            style={{ backgroundColor: dark ? '#173F32' : '#E5F8ED', marginHorizontal: 18, marginBottom: 10, padding: 14, borderRadius: 16, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <Ionicons name="play-circle" size={29} color="#22A788"/>
            <View style={{ flex: 1 }}>
              <Text style={{ color: fg, fontSize: 15, fontWeight: '800' }}>Продолжить тренировку</Text>
              <Text style={{ color: muted, fontSize: 12 }}>{activeWorkout.complexName} · {activeWorkout.exercises.reduce((n, e) => n + e.sets.filter(s => s.done).length, 0)} подходов выполнено</Text>
            </View>
            <Ionicons name="chevron-forward" size={19} color="#22A788"/>
          </Pressable>
        ) : null}

        {loading ? <ActivityIndicator color="#22A788" style={{ marginTop: 45 }} /> : (
          <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
            {tab === 'visits' ? (
              <>
                <Text style={[styles.hint, { color: muted }]}>Один поход в зал — одна запись. Новые занятия сверху. Чтобы повторить комплекс, открой его на вкладке «Комплексы».</Text>
                {visits.length === 0 ? (
                  <Text style={[styles.empty, { color: muted }]}>Пока нет походов в зал. Создай комплекс и сохрани первое занятие.</Text>
                ) : visits.map(item => (
                  <Pressable key={item.id}
                    onPress={() => router.push({ pathname: '/complex/[id]', params: { id: String(item.complex_id), sessionId: String(item.id) } })}
                    style={[styles.item, { backgroundColor: card }]}>
                    <View style={styles.iconCircle}><Ionicons name="calendar-outline" size={22} color="#22A788"/></View>
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.itemTitle, { color: fg }]}>{formatDate(item.performed_on)} · {item.name}</Text>
                      <Text style={[styles.subtitle, { color: muted }]}>{item.exercise_count} упражнений · {formatTonnage(item.tonnage_kg)}</Text>
                    </View>
                    <Ionicons name="chevron-forward" size={19} color={muted}/>
                  </Pressable>
                ))}
                {complexes.length ? (
                  <View style={{ marginTop: 18 }}>
                    <Text style={[styles.sectionTitle, { color: fg }]}>Быстро повторить комплекс</Text>
                    <View style={styles.chips}>
                      {complexes.map(item => (
                        <Pressable key={item.id}
                          onPress={() => router.push({ pathname: '/complex/[id]', params: { id: String(item.id) } })}
                          style={[styles.chip, { backgroundColor: card, borderColor: border }]}>
                          <Ionicons name="repeat-outline" color="#22A788" size={15}/>
                          <Text style={{ fontSize: 12, fontWeight: '700', color: fg }}>{item.name}</Text>
                        </Pressable>
                      ))}
                    </View>
                  </View>
                ) : null}
              </>
            ) : tab === 'complexes' ? (
              <>
                <Text style={[styles.hint, { color: muted }]}>Готовые наборы упражнений. В новом походе можно менять состав — прежние занятия сохранятся.</Text>
                {complexes.length === 0 ? <Text style={[styles.empty, { color: muted }]}>Нажми +, чтобы создать первый комплекс.</Text> : null}
                {complexes.map(item => (
                  <Pressable key={item.id}
                    onPress={() => router.push({ pathname: '/complex/[id]', params: { id: String(item.id) } })}
                    style={[styles.item, { backgroundColor: card }]}>
                    <View style={styles.iconCircle}><Ionicons name="albums-outline" size={22} color="#22A788"/></View>
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.itemTitle, { color: fg }]}>{item.name}</Text>
                      <Text style={[styles.subtitle, { color: muted }]}>{item.session_count} занятий · {formatTonnage(item.tonnage_kg)} всего</Text>
                      {item.last_date ? <Text style={[styles.subtitle, { color: muted }]}>Последний: {formatDate(item.last_date)}</Text> : null}
                    </View>
                    <Ionicons name="chevron-forward" size={19} color={muted}/>
                  </Pressable>
                ))}
              </>
            ) : (
              <>
                <Text style={[styles.hint, { color: muted }]}>Библиотека упражнений. Любое упражнение можно включить в новый комплекс.</Text>
                {exercises.length === 0 ? <Text style={[styles.empty, { color: muted }]}>Нажми +, чтобы создать упражнение.</Text> : null}
                {exercises.map(item => (
                  <Pressable key={item.id}
                    onPress={() => router.push({ pathname: '/workout/[id]', params: { id: String(item.id) } })}
                    style={[styles.item, { backgroundColor: card }]}>
                    <View style={styles.iconCircle}>
                      <Ionicons name={item.category === 'cardio' ? 'heart-outline' : item.category === 'home' ? 'body-outline' : 'barbell-outline'}
                        color="#22A788" size={22} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.itemTitle, { color: fg }]}>{item.name}</Text>
                      <Text style={[styles.subtitle, { color: muted }]}>{item.session_count} записей{item.last_date ? ` · ${formatDate(item.last_date)}` : ''}</Text>
                      <Text style={[styles.tonnage, { color: '#22A788' }]}>{formatTonnage(item.tonnage_kg)} всего</Text>
                    </View>
                    <Ionicons name="chevron-forward" size={19} color={muted}/>
                  </Pressable>
                ))}
              </>
            )}
          </ScrollView>
        )}

        <Modal visible={backupMenu} animationType="fade" transparent onRequestClose={() => setBackupMenu(false)}>
          <Pressable style={styles.overlay} onPress={() => setBackupMenu(false)}>
            <View style={[styles.modal, { backgroundColor: card }]}>
              <Text style={[styles.modalTitle, { color: fg }]}>Резервная копия</Text>
              <Text style={[styles.hint, { color: muted, marginBottom: 12 }]}>Полный журнал комплексов и подходов</Text>
              <Pressable style={styles.menuRow} onPress={() => void exportBackup()}>
                <Ionicons name="share-outline" color="#22A788" size={23}/>
                <Text style={[styles.menuText, { color: fg }]}>Сохранить JSON</Text>
              </Pressable>
              <Pressable style={styles.menuRow} onPress={() => void selectBackupForRestore()}>
                <Ionicons name="download-outline" color="#22A788" size={23}/>
                <Text style={[styles.menuText, { color: fg }]}>Восстановить из файла</Text>
              </Pressable>
              {!hasImported ? (
                <Pressable style={styles.menuRow} onPress={confirmImport}>
                  <Ionicons name="archive-outline" color="#22A788" size={23}/>
                  <Text style={[styles.menuText, { color: fg }]}>Импорт ноября 2026</Text>
                </Pressable>
              ) : null}
              <Pressable style={styles.menuCancel} onPress={() => setBackupMenu(false)}><Text style={{ color: muted }}>Закрыть</Text></Pressable>
            </View>
          </Pressable>
        </Modal>

        <Modal visible={modalVisible} transparent animationType="fade" onRequestClose={() => setModalVisible(false)}>
          <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.overlay}>
            <View style={[styles.modal, { backgroundColor: card }]}>
              <Text style={[styles.modalTitle, { color: fg }]}>Добавить</Text>
              <View style={styles.choiceRow}>
                {(['complex', 'exercise'] as const).map(value => (
                  <Pressable key={value} onPress={() => setMode(value)}
                    style={[styles.choice, { borderColor: mode === value ? '#22A788' : border }]}>
                    <Text style={{ color: mode === value ? '#22A788' : fg, fontSize: 14, fontWeight: '700' }}>
                      {value === 'complex' ? 'Комплекс' : 'Упражнение'}
                    </Text>
                  </Pressable>
                ))}
              </View>
              <Text style={[styles.label, { color: muted }]}>Название</Text>
              <TextInput value={name} onChangeText={setName} maxLength={80} autoFocus
                placeholder={mode === 'complex' ? 'Например, день спины' : 'Например, жим гантелей'}
                placeholderTextColor={muted} style={[styles.input, { borderColor: border, color: fg }]} />
              <Text style={[styles.label, { color: muted }]}>Тип</Text>
              <View style={styles.choiceRow}>
                {categories.map(c => (
                  <Pressable key={c} onPress={() => setCategory(c)}
                    style={[styles.category, { borderColor: category === c ? '#22A788' : border }]}>
                    <Text style={{ color: category === c ? '#22A788' : fg, fontSize: 12, fontWeight: '700' }}>{CATEGORY_LABELS[c]}</Text>
                  </Pressable>
                ))}
              </View>
              <View style={styles.actions}>
                <Pressable onPress={() => setModalVisible(false)} style={styles.cancel}><Text style={{ color: muted }}>Отмена</Text></Pressable>
                <Pressable disabled={!name.trim() || saving} onPress={() => void create()}
                  style={[styles.save, (!name.trim() || saving) && { opacity: 0.45 }]}>
                  <Text style={styles.saveText}>{saving ? 'Сохраняем…' : 'Создать'}</Text>
                </Pressable>
              </View>
            </View>
          </KeyboardAvoidingView>
        </Modal>
      </SafeAreaView>
    </SwipeTabScreen>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  header: { paddingHorizontal: 18, paddingTop: 14, paddingBottom: 12, flexDirection: 'row', alignItems: 'center', gap: 10 },
  brand: { color: '#22A788', fontSize: 12, fontWeight: '900', letterSpacing: 2 },
  title: { fontSize: 28, fontWeight: '900', marginTop: 3 },
  plus: { height: 43, width: 43, borderRadius: 13, backgroundColor: '#22A788', alignItems: 'center', justifyContent: 'center' },
  backupIcon: { height: 43, width: 43, borderRadius: 13, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  tabs: { marginHorizontal: 18, marginBottom: 8, borderRadius: 14, padding: 4, flexDirection: 'row' },
  tab: { flex: 1, minWidth: 0, alignItems: 'center', paddingVertical: 11, borderRadius: 11 },
  tabLabel: { fontSize: 12, fontWeight: '800' },
  content: { paddingHorizontal: 18, paddingBottom: 48 },
  hint: { fontSize: 12, lineHeight: 18, marginBottom: 14 },
  empty: { padding: 18, textAlign: 'center', fontSize: 13 },
  item: { flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 17, padding: 12, marginBottom: 9 },
  iconCircle: { width: 44, height: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: '#22A78818' },
  itemTitle: { fontSize: 14, fontWeight: '800' }, subtitle: { fontSize: 11, marginTop: 5 },
  tonnage: { fontSize: 12, fontWeight: '800', marginTop: 5 },
  sectionTitle: { fontSize: 17, fontWeight: '800', marginBottom: 10 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
  chip: { borderWidth: 1, borderRadius: 11, paddingHorizontal: 11, paddingVertical: 9, flexDirection: 'row', alignItems: 'center', gap: 7 },
  overlay: { flex: 1, backgroundColor: '#00000088', padding: 20, justifyContent: 'center' },
  modal: { padding: 19, borderRadius: 22 }, modalTitle: { fontSize: 21, fontWeight: '900', marginBottom: 15 },
  menuRow: { paddingVertical: 14, flexDirection: 'row', alignItems: 'center', gap: 13, borderBottomColor: '#8892A022', borderBottomWidth: 1 },
  menuText: { fontWeight: '800', fontSize: 15 }, menuCancel: { alignSelf: 'center', padding: 14, marginTop: 9 },
  choiceRow: { flexDirection: 'row', gap: 8, marginBottom: 16 },
  choice: { flex: 1, alignItems: 'center', paddingVertical: 11, borderRadius: 11, borderWidth: 1 },
  label: { fontSize: 12, fontWeight: '700', marginBottom: 7 },
  input: { borderWidth: 1, borderRadius: 11, height: 47, paddingHorizontal: 13, marginBottom: 15 },
  category: { flex: 1, borderWidth: 1, borderRadius: 11, paddingVertical: 11, alignItems: 'center' },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center', gap: 13 },
  cancel: { padding: 12 },
  save: { backgroundColor: '#22A788', borderRadius: 11, paddingHorizontal: 21, paddingVertical: 13 },
  saveText: { fontWeight: '800', color: '#FFFFFF' },
});
