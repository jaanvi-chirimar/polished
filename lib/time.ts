/** Times are stored as 24-hour "HH:MM" strings, e.g. "14:30". */
export type TimeBlock = { start: string; end: string };

/** A tech's weekly hours: day name → time blocks, e.g. { Monday: [{ start: "14:00", end: "18:00" }] }. */
export type Schedule = Record<string, TimeBlock[]>;

/** Days a tech isn't working, first and last included. */
export type DaysOff = { from: Day; to: Day };

/** Everything that decides which times a customer can ask for. */
export type Availability = {
  schedule: Schedule;
  /** How long they usually take. APPOINTMENT_MINUTES if they never said. */
  appointmentMinutes?: number;
  daysOff?: DaysOff[];
  /** True while they aren't taking new bookings. */
  paused?: boolean;
};

/** Monday-first, for showing a week. */
export const DAYS_OF_WEEK = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

const DAYS_BY_JS_INDEX = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** How long a booking takes, including setup and cleanup, unless the artist set their own usual length. */
export const APPOINTMENT_MINUTES = 90;

/**
 * Appointments happen in Ithaca, so schedules and slots are always Ithaca time,
 * even if the phone is somewhere else (e.g. a student at home over break).
 */
export const TIME_ZONE = 'America/New_York';

/** A calendar day with no time or time zone: "2027-01-05". */
export type Day = string;

const zoneFormat = new Intl.DateTimeFormat('en-US', {
  timeZone: TIME_ZONE,
  hourCycle: 'h23',
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
  hour: 'numeric',
  minute: 'numeric',
});

/** What Ithaca clocks show at `date`, as if that were UTC (in ms). */
function ithacaClock(date: Date): number {
  const parts = Object.fromEntries(zoneFormat.formatToParts(date).map((p) => [p.type, Number(p.value)]));
  return Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour % 24, parts.minute);
}

/** The day it is in Ithaca. */
export function ithacaDay(date: Date = new Date()): Day {
  return new Date(ithacaClock(date)).toISOString().slice(0, 10);
}

/** The time on Ithaca clocks: "14:30". */
export function ithacaHHMM(date: Date): string {
  return new Date(ithacaClock(date)).toISOString().slice(11, 16);
}

/** The exact moment it's `hhmm` in Ithaca on `day`. */
export function ithacaTime(day: Day, hhmm: string): Date {
  const target = Date.parse(`${day}T00:00:00Z`) + toMinutes(hhmm) * 60_000;
  // Correct a first guess by the time zone offset, twice in case the clocks change nearby.
  let result = target;
  for (let i = 0; i < 2; i++) result += target - ithacaClock(new Date(result));
  return new Date(result);
}

/** True if the phone's clock shows a different time than Ithaca's at `date`. */
export function isOutsideIthacaTime(date: Date = new Date()): boolean {
  const phoneClock = Math.floor(date.getTime() / 60_000) - date.getTimezoneOffset();
  return phoneClock !== ithacaClock(date) / 60_000;
}

export function addDays(day: Day, count: number): Day {
  return new Date(Date.parse(`${day}T00:00:00Z`) + count * 86_400_000).toISOString().slice(0, 10);
}

/** "Monday", "Tuesday"… */
export function dayName(day: Day): string {
  return DAYS_BY_JS_INDEX[new Date(`${day}T00:00:00Z`).getUTCDay()];
}

/** The Monday that starts the week containing `day`. */
export function mondayOf(day: Day): Day {
  return addDays(day, -DAYS_OF_WEEK.indexOf(dayName(day)));
}

/** "Jan 5–9", "Dec 20 – Jan 3", or just "Jan 5" */
export function formatDaysOff({ from, to }: DaysOff): string {
  if (from === to) return formatDay(from);
  return from.slice(0, 7) === to.slice(0, 7) ? `${formatDay(from)}–${Number(to.slice(8))}` : `${formatDay(from)} – ${formatDay(to)}`;
}

/** "Jan 5" */
export function formatDay(day: Day): string {
  return new Date(`${day}T00:00:00Z`).toLocaleDateString(undefined, { timeZone: 'UTC', month: 'short', day: 'numeric' });
}

export function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

export function fromMinutes(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function hhmmFromDate(date: Date): string {
  return fromMinutes(date.getHours() * 60 + date.getMinutes());
}

/** The day a date picker shows, on the phone's calendar. Use `ithacaDay` for bookings. */
export function toDay(date: Date): Day {
  return new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate())).toISOString().slice(0, 10);
}

/** Today at "HH:MM" on the phone's clock. Only for the time picker; use `ithacaTime` for bookings. */
export function dateAtTime(hhmm: string): Date {
  const d = new Date();
  const mins = toMinutes(hhmm);
  d.setHours(Math.floor(mins / 60), mins % 60, 0, 0);
  return d;
}

/** "14:30" → "2:30 PM" */
export function formatTime(hhmm: string): string {
  const mins = toMinutes(hhmm);
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  const hour = h % 12 === 0 ? 12 : h % 12;
  return `${hour}:${String(m).padStart(2, '0')} ${h >= 12 ? 'PM' : 'AM'}`;
}

/** Start times every half hour that leave room for a full appointment, e.g. 14:00–16:00 → ["14:00", "14:30"]. */
export function generateSlots(blocks: TimeBlock[], appointmentMinutes = APPOINTMENT_MINUTES): string[] {
  // A set, because hours saved before overlaps were refused can repeat a time.
  const slots = new Set<string>();
  for (const block of blocks) {
    const end = toMinutes(block.end);
    for (let t = toMinutes(block.start); t + appointmentMinutes <= end; t += 30) slots.add(fromMinutes(t));
  }
  return [...slots].sort();
}

/** Start times in the artist's hours on `day` that aren't past. Empty on a day off, or while they're paused. */
export function slotsOn(day: Day, availability: Availability | undefined, now = new Date()): string[] {
  if (!availability || availability.paused) return [];
  if (availability.daysOff?.some((off) => day >= off.from && day <= off.to)) return [];
  return generateSlots(availability.schedule?.[dayName(day)] ?? [], availability.appointmentMinutes)
    .filter((slot) => ithacaTime(day, slot) > now);
}

/** The first day with hours that run into each other, or null. Back-to-back is fine. */
export function overlappingDay(schedule: Schedule): string | null {
  return DAYS_OF_WEEK.find((day) => {
    const blocks = [...(schedule[day] ?? [])].sort((a, b) => toMinutes(a.start) - toMinutes(b.start));
    return blocks.some((b, i) => i > 0 && toMinutes(b.start) < toMinutes(blocks[i - 1].end));
  }) ?? null;
}

/** Hours to start from when adding a block: an hour after the day's last one. Null if there's no room left. */
export function nextBlock(blocks: TimeBlock[], appointmentMinutes = APPOINTMENT_MINUTES): TimeBlock | null {
  if (blocks.length === 0) return { start: '10:00', end: '18:00' };
  const start = Math.max(...blocks.map((b) => toMinutes(b.end))) + 60;
  const end = start + appointmentMinutes;
  return end < 24 * 60 ? { start: fromMinutes(start), end: fromMinutes(end) } : null;
}

/** "Mon 2:00 PM–6:00 PM · Wed 10:00 AM–12:00 PM", in week order. Empty string if no hours. */
export function formatSchedule(schedule: Schedule | undefined): string {
  if (!schedule) return '';
  return DAYS_OF_WEEK.filter((day) => schedule[day]?.length)
    .map((day) => {
      const times = schedule[day].map((b) => `${formatTime(b.start)}–${formatTime(b.end)}`).join(', ');
      return `${day.slice(0, 3)} ${times}`;
    })
    .join(' · ');
}
