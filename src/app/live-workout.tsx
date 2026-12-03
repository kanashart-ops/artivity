import Ionicons from '@expo/vector-icons/Ionicons';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useRef, useState } from 'react';
import {
  ActivityIndicator, Alert, KeyboardAvoidingView, Modal, Platform, Pressable,
  ScrollView, StyleSheet, Text, TextInput, View, useColorScheme,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  discardLiveWorkout, finishLiveWorkout, getLiveWorkout, saveLiveWorkout, startLiveWorkout,
  type LiveExercise, type LiveSet, type LiveWorkout,
} from '@/database/live-workout';
import { addWorkout, listWorkouts, type Workout } from '@/database/workouts';
import { formatTonnage } from '@/database/tonnage';

const GREEN = '#22A788';
const blankSet = (): LiveSet => ({ weight: '', reps: '', done: false });

export default function LiveWorkoutScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const router = useRouter();
  const db = useSQLiteContext();
  const dark = useColorScheme() === 'dark';
  const fg = dark ? '#F5F8FA' : '#17212D';
  const bg = dark ? '#101720' : '#F3F8FA';
  const card = dark ? '#1B2633' : '#FFFFFF';
  const muted = dark ? '#9DACBC' : '#778596';
  const border = dark ? '#37495A' : '#DCE6EA';

  const [draft, setDraft] = useState<LiveWorkout | null>(null);
  const draftRef = useRef<LiveWorkout | null>(null);
  const writeQueue = useRef<Promise<void>>(Promise.resolve());
  const writeError = useRef<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [available, setAvailable] = useState<Workout[]>([]);
  const [search, setSearch] = useState('');
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const current = await getLiveWorkout(db);
      const complexId = Number(id);
      const loaded = current ?? (Number.isSafeInteger(complexId) && complexId > 0
        ? await startLiveWorkout(db, complexId) : null);
      draftRef.current = loaded;
      setDraft(loaded);
      writeError.current = null;
      setError('');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Не удалось начать тренировку');
    } finally {
      setLoading(false);
    }
  }, [db, id]);

  useFocusEffect(useCallback(() => {
    setLoading(true);
    void load();
  }, [load]));

  function change(transform: (v: LiveWorkout) => LiveWorkout) {
    if (!draftRef.current || busy) return;
    const updated = transform(draftRef.current);
    draftRef.current = updated;
    setDraft(updated);
    // Writes run sequentially, so the latest keystroke cannot be overwritten by an older one.
    writeQueue.current = writeQueue.current.catch(() => {}).then(() => saveLiveWorkout(db, updated))
      .then(() => { writeError.current = null; setError(''); })
      .catch(cause => {
        writeError.current = cause instanceof Error ? cause.message : 'Ошибка сохранения';
        setError(writeError.current);
      });
  }
  function changeSet(workoutId: number, index: number, patch: Partial<LiveSet>) {
    change(w => ({
      ...w,
      exercises: w.exercises.map(e => e.workoutId !== workoutId ? e : ({
        ...e, sets: e.sets.map((s, i) => i === index ? { ...s, ...patch } : s),
      })),
    }));
  }
  function addSet(workoutId: number) {
    change(w => ({
      ...w,
      exercises: w.exercises.map(e => e.workoutId !== workoutId ? e : ({
        ...e, sets: [...e.sets, { ...(e.sets[e.sets.length - 1] ?? blankSet()), done: false }],
      })),
    }));
  }
  function removeSet(workoutId: number, index: number) {
    change(w => ({
      ...w,
      exercises: w.exercises.map(e => e.workoutId !== workoutId ? e : ({
        ...e, sets: e.sets.length > 1 ? e.sets.filter((_, i) => i !== index) : [blankSet()],
      })),
    }));
  }
  function removeExercise(workoutId: number) {
    change(w => ({ ...w, exercises: w.exercises.filter(e => e.workoutId !== workoutId) }));
  }
  function includeExercise(item: { id: number; name: string }) {
    change(w => w.exercises.some(e => e.workoutId === item.id) ? w : ({
      ...w,
      exercises: [...w.exercises, {
        workoutId: item.id, name: item.name, sets: [blankSet(), blankSet(), blankSet()],
      }],
    }));
    setPickerOpen(false);
  }
  async function openPicker() {
    try {
      setAvailable(await listWorkouts(db));
      setSearch('');
      setPickerOpen(true);
    } catch (e) { Alert.alert('Ошибка', e instanceof Error ? e.message : 'Не удалось открыть упражнения'); }
  }
  async function createExercise() {
    if (!search.trim()) return;
    try {
      const name = search.trim();
      const newId = await addWorkout(db, name, 'strength');
      includeExercise({ id: newId, name });
    } catch (e) {
      Alert.alert('Не удалось создать упражнение', e instanceof Error ? e.message : 'Ошибка');
    }
  }
  async function finish() {
    if (busy) return;
    setBusy(true);
    try {
      await writeQueue.current;
      if (writeError.current) throw new Error('Не сохранён черновик: ' + writeError.current);
      const result = await finishLiveWorkout(db);
      draftRef.current = null;
      setDraft(null);
      Alert.alert(
        'Тренировка завершена',
        result.exercises + ' упражнений · ' + result.sets + ' подходов · ' +
        formatTonnage(result.tonnageKg) + '. Занятие сохранено в истории.',
        [{ text: 'Готово', onPress: () => router.replace('/workouts') }],
      );
    } catch (e) {
      Alert.alert('Не удалось завершить', e instanceof Error ? e.message : 'Ошибка');
    } finally { setBusy(false); }
  }
  function discard() {
    Alert.alert(
      'Удалить незавершённую тренировку?',
      'Удалится только черновик. История предыдущих занятий не пострадает.',
      [
        { text: 'Продолжить', style: 'cancel' },
        { text: 'Удалить черновик', style: 'destructive', onPress: () => {
          void (async () => {
            setBusy(true);
            await writeQueue.current;
            await discardLiveWorkout(db);
            draftRef.current = null;
            setDraft(null);
            router.replace('/workouts');
          })().catch(e => Alert.alert('Ошибка', String(e))).finally(() => setBusy(false));
        }},
      ],
    );
  }

  const total = draft?.exercises.reduce((n, e) => n + e.sets.length, 0) ?? 0;
  const completed = draft?.exercises.reduce((n, e) => n + e.sets.filter(s => s.done).length, 0) ?? 0;
  const tonnage = draft?.exercises.reduce((n, e) => n + e.sets.reduce((sum, s) => {
    if (!s.done) return sum;
    const w = Number(s.weight.replace(',', '.'));
    const reps = Number(s.reps);
    return sum + (Number.isFinite(w) && w > 0 && Number.isFinite(reps) && reps > 0 ? w * reps : 0);
  }, 0), 0) ?? 0;

  return (
    <SafeAreaView style={[styles.root, { backgroundColor: bg }]} edges={['top', 'bottom']}>
      <View style={[styles.top, { borderBottomColor: border }]}>
        <Pressable onPress={() => router.back()} accessibilityLabel="Назад" style={styles.topBtn}>
          <Ionicons name="arrow-back" size={24} color={fg}/>
        </Pressable>
        <Text style={[styles.topTitle, { color: fg }]}>Тренировка сейчас</Text>
        <Pressable disabled={busy || !draft} onPress={discard} accessibilityLabel="Удалить черновик" style={styles.topBtn}>
          <Ionicons name="trash-outline" size={23} color="#DB5757"/>
        </Pressable>
      </View>
      {loading ? (
        <ActivityIndicator color={GREEN} style={{ marginTop: 45 }}/>
      ) : !draft ? (
        <View style={{ padding: 22 }}>
          <Text style={{ color: muted }}>{error || 'Нет активной тренировки. Выбери комплекс в разделе «Тренировки».'}</Text>
          <Pressable onPress={() => router.replace('/workouts')} style={styles.button}>
            <Text style={styles.buttonText}>К комплексам</Text>
          </Pressable>
        </View>
      ) : (
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
            <Text style={[styles.title, { color: fg }]}>{draft.complexName}</Text>
            <Text style={[styles.hint, { color: muted, marginBottom: 15 }]}>
              {draft.date.split('-').reverse().join('.')} · Начало {new Date(draft.startedAt).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}
            </Text>
            <View style={[styles.summary, { backgroundColor: card, borderColor: border }]}>
              <Ionicons name="checkmark-done-outline" size={27} color={GREEN}/>
              <View style={{ flex: 1 }}>
                <Text style={[styles.progress, { color: fg }]}>{completed} из {total} подходов</Text>
                <Text style={[styles.hint, { color: muted }]}>Тоннаж выполненных: {formatTonnage(tonnage)}</Text>
              </View>
            </View>
            <Text style={[styles.hint, { color: muted, marginBottom: 14 }]}>
              Отмечай выполненные подходы галочками. Веса и повторы можно менять прямо во время занятия. Черновик сохраняется автоматически.
            </Text>

            {draft.exercises.map((exercise: LiveExercise) => (
              <View key={exercise.workoutId} style={[styles.exercise, { backgroundColor: card, borderColor: border }]}>
                <View style={styles.exerciseHead}>
                  <Text style={[styles.exerciseTitle, { color: fg, flex: 1 }]}>{exercise.name}</Text>
                  <Pressable onPress={() => removeExercise(exercise.workoutId)} accessibilityLabel={'Убрать ' + exercise.name} style={styles.iconTap}>
                    <Ionicons name="close-circle-outline" color={muted} size={22}/>
                  </Pressable>
                </View>
                <View style={styles.setRow}>
                  <Text style={[styles.checkHead, { color: muted }]}>✓</Text>
                  <Text style={[styles.fieldHead, { color: muted }]}>Вес, кг</Text>
                  <Text style={[styles.fieldHead, { color: muted }]}>Повторы</Text>
                  <View style={{ width: 28 }}/>
                </View>
                {exercise.sets.map((s, i) => (
                  <View key={i} style={styles.setRow}>
                    <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: s.done }}
                      accessibilityLabel={exercise.name + ', подход ' + (i + 1)}
                      onPress={() => changeSet(exercise.workoutId, i, { done: !s.done })}
                      style={[styles.check, { borderColor: s.done ? GREEN : border, backgroundColor: s.done ? GREEN : 'transparent' }]}>
                      {s.done ? <Ionicons name="checkmark" color="#FFFFFF" size={20}/> : <Text style={{ color: muted }}>{i + 1}</Text>}
                    </Pressable>
                    <TextInput value={s.weight} onChangeText={value => changeSet(exercise.workoutId, i, { weight: value })}
                      keyboardType="decimal-pad" placeholder="—" placeholderTextColor={muted}
                      style={[styles.input, { color: fg, borderColor: border }]}/>
                    <TextInput value={s.reps} onChangeText={value => changeSet(exercise.workoutId, i, { reps: value })}
                      keyboardType="number-pad" placeholder="—" placeholderTextColor={muted}
                      style={[styles.input, { color: fg, borderColor: border }]}/>
                    <Pressable onPress={() => removeSet(exercise.workoutId, i)} accessibilityLabel="Удалить подход" style={styles.iconTap}>
                      <Ionicons name="close-outline" size={22} color={muted}/>
                    </Pressable>
                  </View>
                ))}
                <Pressable style={styles.inlineAdd} onPress={() => addSet(exercise.workoutId)}>
                  <Ionicons name="add-circle-outline" color={GREEN} size={18}/>
                  <Text style={styles.inlineAddText}>Добавить подход</Text>
                </Pressable>
              </View>
            ))}

            <Pressable onPress={() => void openPicker()} style={[styles.addExercise, { borderColor: GREEN }]}>
              <Ionicons name="add" size={21} color={GREEN}/>
              <Text style={styles.inlineAddText}>Добавить упражнение</Text>
            </Pressable>
            {error ? <Text style={styles.error}>{error}</Text> : null}
            <Pressable onPress={() => void finish()} disabled={busy || completed === 0}
              style={[styles.button, (busy || completed === 0) && { opacity: 0.5 }]}>
              <Ionicons name="checkmark-circle-outline" size={22} color="#FFFFFF"/>
              <Text style={styles.buttonText}>{busy ? 'Сохраняем…' : 'Завершить тренировку'}</Text>
            </Pressable>
            <Text style={[styles.hint, { color: muted, textAlign: 'center', marginTop: 10 }]}>
              В историю попадут только отмеченные подходы.
            </Text>
          </ScrollView>
        </KeyboardAvoidingView>
      )}

      <Modal visible={pickerOpen} animationType="slide" onRequestClose={() => setPickerOpen(false)}>
        <SafeAreaView style={{ flex: 1, backgroundColor: bg }} edges={['top', 'bottom']}>
          <View style={styles.pickerHead}>
            <Text style={[styles.exerciseTitle, { color: fg }]}>Добавить упражнение</Text>
            <Pressable onPress={() => setPickerOpen(false)} accessibilityLabel="Закрыть">
              <Ionicons name="close" size={26} color={fg}/>
            </Pressable>
          </View>
          <TextInput value={search} onChangeText={setSearch} placeholder="Поиск или новое упражнение"
            placeholderTextColor={muted} style={[styles.search, { color: fg, borderColor: border }]}/>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: 18, paddingBottom: 35 }}>
            {available.filter(w => !draft?.exercises.some(e => e.workoutId === w.id) &&
              w.name.toLowerCase().includes(search.trim().toLowerCase())).map(w => (
              <Pressable key={w.id} style={[styles.pickerRow, { borderColor: border }]} onPress={() => includeExercise(w)}>
                <Text style={{ color: fg, flex: 1 }}>{w.name}</Text>
                <Ionicons name="add-circle-outline" size={23} color={GREEN}/>
              </Pressable>
            ))}
            {search.trim() ? (
              <Pressable style={styles.button} onPress={() => void createExercise()}>
                <Text style={styles.buttonText}>Создать «{search.trim()}»</Text>
              </Pressable>
            ) : null}
          </ScrollView>
        </SafeAreaView>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 12, paddingVertical: 8, borderBottomWidth: 1 },
  topBtn: { padding: 10 },
  topTitle: { fontSize: 17, fontWeight: '800' },
  content: { paddingHorizontal: 17, paddingTop: 10, paddingBottom: 45 },
  title: { fontSize: 25, fontWeight: '900' },
  hint: { fontSize: 12, lineHeight: 18 },
  summary: { borderWidth: 1, borderRadius: 16, padding: 14, marginBottom: 16, flexDirection: 'row', alignItems: 'center', gap: 12 },
  progress: { fontSize: 19, fontWeight: '900' },
  exercise: { borderWidth: 1, borderRadius: 16, padding: 14, marginBottom: 12 },
  exerciseHead: { flexDirection: 'row', alignItems: 'center', marginBottom: 10 },
  exerciseTitle: { fontSize: 16, fontWeight: '800' },
  iconTap: { width: 28, height: 35, alignItems: 'center', justifyContent: 'center' },
  setRow: { flexDirection: 'row', alignItems: 'center', gap: 7, marginBottom: 8 },
  checkHead: { width: 38, fontSize: 12, textAlign: 'center' },
  fieldHead: { flex: 1, fontSize: 12, textAlign: 'center' },
  check: { width: 38, height: 39, borderWidth: 1, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  input: { flex: 1, minWidth: 0, borderWidth: 1, borderRadius: 10, height: 41, textAlign: 'center', fontSize: 15 },
  inlineAdd: { flexDirection: 'row', alignItems: 'center', gap: 7, paddingVertical: 7 },
  inlineAddText: { color: GREEN, fontWeight: '800', fontSize: 14 },
  addExercise: { borderWidth: 1, borderRadius: 13, padding: 13, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, marginBottom: 12 },
  button: { minHeight: 47, borderRadius: 12, backgroundColor: GREEN, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 8, marginTop: 10 },
  buttonText: { color: '#FFFFFF', fontSize: 15, fontWeight: '800' },
  error: { color: '#DA5151', marginBottom: 10 },
  pickerHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 18 },
  search: { marginHorizontal: 18, borderWidth: 1, borderRadius: 12, padding: 13, marginBottom: 11 },
  pickerRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 14, borderBottomWidth: 1 },
});
