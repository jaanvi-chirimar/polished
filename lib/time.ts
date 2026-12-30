/** Times are stored as 24-hour "HH:MM" strings, e.g. "14:30". */
export type TimeBlock = { start: string; end: string };

/** A tech's weekly hours: day name → time blocks, e.g. { Monday: [{ start: "14:00", end: "18:00" }] }. */
export type Schedule = Record<string, TimeBlock[]>;

/** Monday-first, for showing a week. */
export const DAYS_OF_WEEK = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

const DAYS_BY_JS_INDEX = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** How long a booking usually takes, including setup and cleanup. The artist sets the real length when they accept. */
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

/** Start times that leave room for a full appointment, e.g. 14:00–16:00 → ["14:00", "14:30"]. */
export function generateSlots(blocks: TimeBlock[], stepMinutes = 30): string[] {
  const slots: string[] = [];
  for (const block of blocks) {
    const end = toMinutes(block.end);
    for (let t = toMinutes(block.start); t + APPOINTMENT_MINUTES <= end; t += stepMinutes) {
      slots.push(fromMinutes(t));
    }
  }
  return slots;
}

/** Times still open on `day`: long enough for an appointment, and not already past. */
export function slotsOn(day: Day, schedule: Schedule | undefined, now = new Date()): string[] {
  return generateSlots(schedule?.[dayName(day)] ?? []).filter((slot) => ithacaTime(day, slot) > now);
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
