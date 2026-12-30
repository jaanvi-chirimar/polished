import { Polished } from '@/constants/theme';
import { formatDuration } from '@/lib/booking';
import { DAYS_OF_WEEK, Schedule, TimeBlock, dateAtTime, formatTime, fromMinutes, hhmmFromDate, nextBlock, overlappingDay, toMinutes } from '@/lib/time';
import { Ionicons } from '@expo/vector-icons';
import DateTimePicker from '@react-native-community/datetimepicker';
import { useState } from 'react';
import { Alert, Platform, StyleSheet, Text, TouchableOpacity, View } from 'react-native';

type Editing = { day: string; index: number; field: 'start' | 'end' };

/** Weekly hours editor: each day can have several time blocks. */
export default function ScheduleEditor({
  schedule,
  appointmentMinutes,
  onChange,
}: {
  schedule: Schedule;
  /** Their usual length, to warn about hours too short to book. */
  appointmentMinutes: number;
  onChange: (schedule: Schedule) => void;
}) {
  const [editing, setEditing] = useState<Editing | null>(null);

  const setDay = (day: string, blocks: TimeBlock[]) => {
    const next = { ...schedule, [day]: blocks };
    if (blocks.length === 0) delete next[day];
    onChange(next);
  };

  const pickTime = (day: string, index: number, field: 'start' | 'end', picked: Date) => {
    const block = schedule[day][index];
    const time = hhmmFromDate(picked);
    if (field === 'end' && toMinutes(time) <= toMinutes(block.start)) {
      Alert.alert('Invalid time', 'End time must be after start time.');
      return;
    }
    // Moving the start past the end pushes the end to one appointment later.
    const updated =
      field === 'start' && toMinutes(time) >= toMinutes(block.end)
        ? { start: time, end: fromMinutes(Math.min(toMinutes(time) + appointmentMinutes, 23 * 60 + 59)) }
        : { ...block, [field]: time };
    setDay(day, schedule[day].map((b, i) => (i === index ? updated : b)));
  };

  const addBlock = (day: string) => {
    const blocks = schedule[day] ?? [];
    const block = nextBlock(blocks, appointmentMinutes);
    if (!block) return Alert.alert('No room left', `Your ${day} hours already go late. Shorten them to add more.`);
    setDay(day, [...blocks, block]);
    setEditing(null);
  };

  const copyToAllDays = (day: string) => {
    Alert.alert('Copy to all days', `Apply ${day}'s hours to every day this week?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Copy',
        onPress: () => {
          onChange(Object.fromEntries(DAYS_OF_WEEK.map((d) => [d, schedule[day].map((b) => ({ ...b }))])));
          setEditing(null);
        },
      },
    ]);
  };

  return (
    <View>
      {DAYS_OF_WEEK.map((day) => {
        const blocks = schedule[day] ?? [];
        const hasBlocks = blocks.length > 0;
        const open = editing?.day === day && blocks[editing.index] ? editing : null;
        return (
          <View key={day} style={styles.day}>
            <View style={styles.dayRow}>
              <View style={[styles.dayCircle, hasBlocks && styles.dayCircleActive]}>
                <Text style={[styles.dayCircleText, hasBlocks && styles.dayCircleTextActive]}>{day[0]}</Text>
              </View>

              <View style={{ flex: 1 }}>
                {!hasBlocks && <Text style={styles.unavailable}>Unavailable</Text>}
                {blocks.map((block, index) => {
                  const isOpen = (field: Editing['field']) => open?.index === index && open.field === field;
                  return (
                    <View key={index}>
                      <View style={styles.blockRow}>
                        <TouchableOpacity
                          style={[styles.timeButton, isOpen('start') && styles.timeButtonOpen]}
                          onPress={() => setEditing(isOpen('start') ? null : { day, index, field: 'start' })}
                          activeOpacity={0.8}
                        >
                          <Text style={styles.timeText}>{formatTime(block.start)}</Text>
                        </TouchableOpacity>
                        <Text style={styles.dash}>–</Text>
                        <TouchableOpacity
                          style={[styles.timeButton, isOpen('end') && styles.timeButtonOpen]}
                          onPress={() => setEditing(isOpen('end') ? null : { day, index, field: 'end' })}
                          activeOpacity={0.8}
                        >
                          <Text style={styles.timeText}>{formatTime(block.end)}</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          style={styles.iconButton}
                          onPress={() => {
                            setDay(day, blocks.filter((_, i) => i !== index));
                            setEditing(null);
                          }}
                          activeOpacity={0.8}
                        >
                          <Ionicons name="close" size={16} color={Polished.colors.textMuted} />
                        </TouchableOpacity>
                      </View>
                      {toMinutes(block.end) - toMinutes(block.start) < appointmentMinutes && (
                        <Text style={styles.problem}>Too short to book. You usually take {formatDuration(appointmentMinutes)}.</Text>
                      )}
                    </View>
                  );
                })}
                {overlappingDay({ [day]: blocks }) && <Text style={styles.problem}>These hours overlap.</Text>}
              </View>

              <View style={styles.dayActions}>
                <TouchableOpacity
                  style={styles.iconButton}
                  onPress={() => addBlock(day)}
                  activeOpacity={0.8}
                  accessibilityLabel={`Add ${day} hours`}
                >
                  <Ionicons name="add" size={20} color={Polished.colors.primary} />
                </TouchableOpacity>
                {hasBlocks && (
                  <TouchableOpacity style={styles.iconButton} onPress={() => copyToAllDays(day)} activeOpacity={0.8}>
                    <Ionicons name="copy-outline" size={17} color={Polished.colors.textMuted} />
                  </TouchableOpacity>
                )}
              </View>
            </View>

            {/* Under the row, not inside it, because it needs the whole width. */}
            {open && Platform.OS !== 'web' && (
              <DateTimePicker
                key={`${open.index}-${open.field}`}
                value={dateAtTime(blocks[open.index][open.field])}
                mode="time"
                is24Hour={false}
                display={Platform.OS === 'ios' ? 'spinner' : 'default'}
                themeVariant="light"
                style={styles.picker}
                onChange={(_e, picked) => {
                  if (Platform.OS !== 'ios') setEditing(null);
                  if (picked) pickTime(day, open.index, open.field, picked);
                }}
              />
            )}
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  day: { paddingVertical: Polished.spacing.sm, borderBottomWidth: 1, borderBottomColor: Polished.colors.borderLight },
  dayRow: { flexDirection: 'row', alignItems: 'flex-start', gap: Polished.spacing.md },
  picker: { alignSelf: 'center' }, // always 320 wide, so on small phones it needs the card's padding on both sides
  dayCircle: {
    width: 32,
    height: 32,
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: Polished.colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  dayCircleActive: { backgroundColor: Polished.colors.primary, borderColor: Polished.colors.primary },
  dayCircleText: { ...Polished.typography.caption, fontWeight: '700', color: Polished.colors.textMuted },
  dayCircleTextActive: { color: '#fff' },
  problem: { ...Polished.typography.caption, color: Polished.colors.error, marginBottom: 4 },
  blockRow: { flexDirection: 'row', alignItems: 'center', gap: Polished.spacing.sm, marginBottom: 4 },
  timeButton: {
    paddingHorizontal: Polished.spacing.md,
    paddingVertical: 6,
    borderRadius: Polished.radius.md,
    borderWidth: 1,
    borderColor: Polished.colors.border,
    backgroundColor: Polished.colors.background,
  },
  timeButtonOpen: { borderColor: Polished.colors.primary },
  timeText: { ...Polished.typography.caption, color: Polished.colors.text, fontWeight: '500' },
  dash: { ...Polished.typography.caption, color: Polished.colors.textMuted },
  unavailable: { ...Polished.typography.caption, color: Polished.colors.textMuted, paddingVertical: 6 },
  dayActions: { alignItems: 'center', gap: 2 },
  iconButton: { padding: 4 },
});
