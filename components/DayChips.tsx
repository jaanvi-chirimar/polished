import { Chip, ui } from '@/components/ui';
import { addDays, Day, dayName, formatDay, ithacaDay } from '@/lib/time';
import React from 'react';
import { ScrollView } from 'react-native';

/** How far ahead people can book. */
const DAYS_AHEAD = 21;

/** A sideways row of the next three weeks. */
export default function DayChips({ selected, onSelect, isOpen }: { selected: Day | null; onSelect: (day: Day) => void; isOpen?: (day: Day) => boolean }) {
  const today = ithacaDay();
  const days = Array.from({ length: DAYS_AHEAD }, (_, i) => addDays(today, i));
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={ui.row}>
      {days.map((day) => (
        <Chip
          key={day}
          label={`${day === today ? 'Today' : dayName(day).slice(0, 3)}\n${formatDay(day)}`}
          selected={selected === day}
          disabled={isOpen && !isOpen(day)}
          onPress={() => onSelect(day)}
        />
      ))}
    </ScrollView>
  );
}
