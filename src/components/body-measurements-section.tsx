import Ionicons from '@expo/vector-icons/Ionicons';
import { useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useState } from 'react';
import {
  Alert, KeyboardAvoidingView, Modal, Platform, Pressable,
  ScrollView, StyleSheet, Text, TextInput, View, useColorScheme,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { artivityTheme, softShadow } from './artivity-theme';
import {
  BODY_FIELDS, deleteBodyMeasurement, listBodyMeasurements, saveBodyMeasurement,
  type BodyField, type BodyMeasurement,
} from '@/database/body-measurements';

function todayKey(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function friendly(date: string): string {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short', year: 'numeric' });
}
function displayDate(date: string): string {
  const [y, m, d] = date.split('-');
  return `${d}.${m}.${y}`;
}
function inputToIso(date: string): string {
  const match = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(date.trim());
  if (!match) throw new Error('Введи дату ДД.ММ.ГГГГ');
  return `${match[3]}-${match[2].padStart(2, '0')}-${match[1].padStart(2, '0')}`;
}
function emptyDraft(): Record<BodyField, string> {
  return Object.fromEntries(BODY_FIELDS.map(({ key }) => [key, ''])) as Record<BodyField, string>;
}
function pretty(value: number): string {
  return value.toLocaleString('ru-RU', { maximumFractionDigits: 1 });
}

export default function BodyMeasurementsSection() {
  const db = useSQLiteContext();
  const dark = useColorScheme() === 'dark';
  const t = artivityTheme(dark);
  const [rows, setRows] = useState<BodyMeasurement[]>([]);
  const [open, setOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [date, setDate] = useState(displayDate(todayKey()));
  const [draft, setDraft] = useState<Record<BodyField, string>>(emptyDraft());
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const refresh = useCallback(async () => {
    try {
      setRows(await listBodyMeasurements(db));
      setError('');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Не удалось загрузить замеры');
    }
  }, [db]);

  useFocusEffect(useCallback(() => { void refresh(); }, [refresh]));

  function beginEdit(row?: BodyMeasurement) {
    setDate(displayDate(row?.date ?? todayKey()));
    setDraft(row
      ? Object.fromEntries(BODY_FIELDS.map(({ key }) => [key, row[key] === null ? '' : String(row[key])])) as Record<BodyField, string>
      : emptyDraft());
    setOpen(true);
  }

  async function save() {
    if (saving) return;
    try {
      const values = {} as Record<BodyField, number | null>;
      for (const field of BODY_FIELDS) {
        const value = draft[field.key].trim().replace(',', '.');
        values[field.key] = value === '' ? null : Number(value);
      }
      setSaving(true);
      await saveBodyMeasurement(db, inputToIso(date), values);
      setOpen(false);
      await refresh();
    } catch (e) {
      Alert.alert('Ошибка замеров', e instanceof Error ? e.message : 'Не удалось сохранить');
    } finally { setSaving(false); }
  }

  function confirmDelete(dateToDelete: string) {
    Alert.alert('Удалить замеры?', `Запись за ${friendly(dateToDelete)} будет удалена.`, [
      { text: 'Отмена', style: 'cancel' },
      { text: 'Удалить', style: 'destructive', onPress: () => {
        void deleteBodyMeasurement(db, dateToDelete)
          .then(() => refresh())
          .catch(() => Alert.alert('Ошибка', 'Не удалось удалить запись'));
      } },
    ]);
  }

  const latest = rows[0];
  const previous = rows[1];
  return (
    <View style={[styles.section, { backgroundColor: t.card, borderColor: t.border }]}>
      <View style={styles.heading}>
        <Ionicons name="body-outline" color={t.primary} size={23} />
        <View style={{ flex: 1 }}>
          <Text style={[styles.headingText, { color: t.text }]}>Замеры тела</Text>
          <Text style={[styles.caption, { color: t.muted }]}>Окружности в сантиметрах</Text>
        </View>
        <Pressable onPress={() => beginEdit()} style={styles.add} accessibilityLabel="Добавить замеры тела">
          <Ionicons name="add" color="#FFFFFF" size={23} />
        </Pressable>
      </View>

      {latest ? (
        <>
          <Text style={[styles.caption, { color: t.muted, marginBottom: 10 }]}>Последний замер: {friendly(latest.date)}</Text>
          <View style={styles.grid}>
            {BODY_FIELDS.filter(f => latest[f.key] !== null).map(({ key, label }) => {
              const value = latest[key];
              const before = previous?.[key];
              const delta = value !== null && before != null ? value - before : null;
              return (
                <View key={key} style={[styles.tile, { backgroundColor: t.cardAlt }]}>
                  <Text style={[styles.tileTitle, { color: t.muted }]}>{label}</Text>
                  <Text style={[styles.tileValue, { color: t.text }]}>{pretty(value!)} <Text style={styles.unit}>см</Text></Text>
                  {delta !== null ? <Text style={[styles.delta, { color: delta <= 0 ? '#13B879' : '#EF9360' }]}>
                    {delta > 0 ? '+' : ''}{pretty(delta)} см к предыдущему
                  </Text> : null}
                </View>
              );
            })}
          </View>
          <Pressable style={styles.historyButton} onPress={() => setHistoryOpen(v => !v)}>
            <Ionicons name="time-outline" size={18} color={t.primary} />
            <Text style={styles.historyButtonText}>История ({rows.length})</Text>
            <Ionicons name={historyOpen ? 'chevron-up' : 'chevron-down'} size={18} color={t.primary} />
          </Pressable>
          {historyOpen ? rows.map(row => (
            <View key={row.date} style={[styles.historyRow, { borderTopColor: t.border }]}>
              <Pressable style={{ flex: 1 }} onPress={() => beginEdit(row)}>
                <Text style={[styles.historyDate, { color: t.text }]}>{friendly(row.date)}</Text>
                <Text style={[styles.caption, { color: t.muted }]} numberOfLines={2}>
                  {BODY_FIELDS.filter(f => row[f.key] !== null).map(f => `${f.label}: ${pretty(row[f.key]!)} см`).join(' · ')}
                </Text>
              </Pressable>
              <Pressable onPress={() => confirmDelete(row.date)} accessibilityLabel={`Удалить замеры за ${friendly(row.date)}`} style={{ padding: 7 }}>
                <Ionicons name="trash-outline" color="#E46161" size={20} />
              </Pressable>
            </View>
          )) : null}
        </>
      ) : <Text style={[styles.caption, { color: t.muted, marginTop: 12 }]}>
        Пока нет замеров. Нажми +, чтобы записать талию, бёдра, плечи и другие окружности.
      </Text>}
      {error ? <Text style={{ color: '#D84D4D', marginTop: 10 }}>{error}</Text> : null}

      <Modal visible={open} animationType="slide" onRequestClose={() => { if (!saving) setOpen(false); }}>
        <SafeAreaView style={{ flex: 1, backgroundColor: t.bg }} edges={['top', 'bottom']}>
          <View style={styles.modalHeader}>
            <Pressable onPress={() => setOpen(false)} disabled={saving} accessibilityLabel="Назад"><Ionicons name="arrow-back" size={24} color={t.text}/></Pressable>
            <Text style={[styles.modalTitle, { color: t.text }]}>Замеры тела</Text>
            <View style={{ width: 24 }} />
          </View>
          <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
            <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.form}>
              <Text style={[styles.caption, { color: t.muted }]}>Дата (ДД.ММ.ГГГГ)</Text>
              <TextInput value={date} onChangeText={setDate} placeholder="26.11.2026" placeholderTextColor={t.muted}
                style={[styles.input, { borderColor: t.border, backgroundColor: t.card, color: t.text }]} />
              <Text style={[styles.caption, { color: t.muted, marginVertical: 12 }]}>Заполняй только те параметры, которые измерял. Пустые значения не учитываются.</Text>
              <View style={styles.formGrid}>
                {BODY_FIELDS.map(field => (
                  <View key={field.key} style={styles.field}>
                    <Text style={[styles.fieldTitle, { color: t.muted }]}>{field.label}</Text>
                    <TextInput value={draft[field.key]}
                      onChangeText={value => setDraft(old => ({ ...old, [field.key]: value }))}
                      keyboardType="decimal-pad" placeholder="см" placeholderTextColor={t.muted}
                      style={[styles.input, { backgroundColor: t.card, borderColor: t.border, color: t.text }]}/>
                  </View>
                ))}
              </View>
              <Pressable onPress={() => void save()} disabled={saving} style={[styles.save, saving && { opacity: .5 }]}>
                <Text style={styles.saveText}>{saving ? 'Сохраняем…' : 'Сохранить замеры'}</Text>
              </Pressable>
            </ScrollView>
          </KeyboardAvoidingView>
        </SafeAreaView>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  section: { borderWidth: 1, borderRadius: 21, padding: 16, marginBottom: 14, ...softShadow },
  heading: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 10 },
  headingText: { fontSize: 17, fontWeight: '900' },
  caption: { fontSize: 11, lineHeight: 16 },
  add: { backgroundColor: '#12C873', width: 35, height: 35, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  tile: { width: '47%', flexGrow: 1, padding: 11, borderRadius: 12 },
  tileTitle: { fontSize: 11 }, tileValue: { fontSize: 20, fontWeight: '900', marginTop: 5 }, unit: { fontSize: 11 },
  delta: { fontSize: 10, marginTop: 3 },
  historyButton: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 15, paddingVertical: 8 },
  historyButtonText: { fontWeight: '800', color: '#12C873', flex: 1 },
  historyRow: { flexDirection: 'row', alignItems: 'center', borderTopWidth: 1, paddingVertical: 11, gap: 10 },
  historyDate: { fontSize: 13, fontWeight: '800', marginBottom: 3 },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', padding: 17, alignItems: 'center' },
  modalTitle: { fontSize: 20, fontWeight: '900' },
  form: { padding: 18, paddingBottom: 50 },
  formGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  field: { width: '46%', flexGrow: 1 }, fieldTitle: { fontSize: 12, marginBottom: 5 },
  input: { borderWidth: 1, borderRadius: 12, height: 47, paddingHorizontal: 13, fontSize: 15 },
  save: { backgroundColor: '#12C873', minHeight: 50, borderRadius: 13, alignItems: 'center', justifyContent: 'center', marginTop: 22 },
  saveText: { fontSize: 15, fontWeight: '800', color: '#FFFFFF' },
});
