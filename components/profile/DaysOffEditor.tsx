import { ui } from '@/components/ui';
import { Polished } from '@/constants/theme';
import { Day, DaysOff, addDays, formatDay, ithacaDay, toDay } from '@/lib/time';
import { Ionicons } from '@expo/vector-icons';
import DateTimePicker from '@react-native-community/datetimepicker';
import { useState } from 'react';
import { Platform, StyleSheet, Text, TouchableOpacity, View } from 'react-native';

type Editing = { index: number; field: 'from' | 'to' };

/** Breaks and days away, as first and last day. Tap a day to change it. */
export default function DaysOffEditor({ daysOff, onChange }: { daysOff: DaysOff[]; onChange: (daysOff: DaysOff[]) => void }) {
  const [editing, setEditing] = useState<Editing | null>(null);
  const today = ithacaDay();

  const pick = ({ index, field }: Editing, day: Day) => {
    const off = daysOff[index];
    // Moving the first day past the last one moves both.
    const updated = field === 'from' ? { from: day, to: day > off.to ? day : off.to } : { ...off, to: day };
    onChange(daysOff.map((o, i) => (i === index ? updated : o)));
  };

  const add = () => {
    const last = daysOff.reduce((latest, off) => (off.to > latest ? off.to : latest), today);
    const day = addDays(last, 1);
    onChange([...daysOff, { from: day, to: day }]);
    setEditing({ index: daysOff.length, field: 'from' });
  };

  return (
    <View>
      {daysOff.map((off, index) => {
        const open = editing?.index === index ? editing : null;
        return (
          <View key={index}>
            <View style={[ui.row, styles.row]}>
              {(['from', 'to'] as const).map((field) => (
                <View key={field} style={ui.row}>
                  {field === 'to' && <Text style={ui.muted}>to</Text>}
                  <TouchableOpacity
                    style={[styles.day, open?.field === field && styles.dayOpen]}
                    onPress={() => setEditing(open?.field === field ? null : { index, field })}
                    activeOpacity={0.8}
                  >
                    <Text style={[ui.caption, { color: Polished.colors.text }]}>{formatDay(off[field])}</Text>
                  </TouchableOpacity>
                </View>
              ))}
              <TouchableOpacity
                style={{ padding: 4 }}
                onPress={() => {
                  onChange(daysOff.filter((_, i) => i !== index));
                  setEditing(null);
                }}
                accessibilityLabel="Remove days off"
              >
                <Ionicons name="close" size={16} color={Polished.colors.textMuted} />
              </TouchableOpacity>
            </View>
            {open && Platform.OS !== 'web' && (
              <DateTimePicker
                key={open.field}
                value={new Date(`${off[open.field]}T12:00:00`)}
                minimumDate={new Date(`${open.field === 'to' ? off.from : today}T00:00:00`)}
                mode="date"
                display={Platform.OS === 'ios' ? 'inline' : 'default'}
                accentColor={Polished.colors.primary}
                themeVariant="light"
                style={styles.picker}
                onChange={(_e, picked) => {
                  setEditing(null);
                  if (picked) pick(open, toDay(picked));
                }}
              />
            )}
          </View>
        );
      })}
      <TouchableOpacity style={[ui.row, styles.row]} onPress={add} activeOpacity={0.8}>
        <Ionicons name="add" size={20} color={Polished.colors.primary} />
        <Text style={[ui.body, { color: Polished.colors.primary }]}>Add days off</Text>
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  picker: { alignSelf: 'center' }, // always 320 wide, so on small phones it needs the card's padding on both sides
  row: { marginBottom: Polished.spacing.sm },
  day: {
    paddingHorizontal: Polished.spacing.md,
    paddingVertical: 6,
    borderRadius: Polished.radius.md,
    borderWidth: 1,
    borderColor: Polished.colors.border,
    backgroundColor: Polished.colors.background,
  },
  dayOpen: { borderColor: Polished.colors.primary },
});
