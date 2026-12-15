import type {
  EntityId,
  StoryCalendarDate,
  StoryDueOn,
  StoryIndexBet,
  StoryIndexThread,
  StoryMoneyState,
  StoryPaymentSchedule,
  StoryRecurringPayment,
  StoryScheduleChange,
  StoryScheduleInstruction,
  StoryScheduleState,
} from "../types/models";
import { createEntityId } from "./ids";
import { MONEY_NOTE_PREFIX, describeRecurring, payRecurring, undoEntry } from "./storyMoney";

/**
 * Experimental Story Schedule. Not a clock: the story moves the calendar ("It's now Thursday",
 * "three days later"), and the calendar runs what falls due. Every change is tied to the turn
 * that caused it, so deleting, editing or regenerating that turn unwinds it and what it ran.
 *
 * Days are counted from when the schedule was switched on (day 0). The weekday and the date are
 * pinned to those day numbers once the story (or Lyra) establishes them; neither is ever invented.
 */

export const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"] as const;
export const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
] as const;

/** Longest jump the schedule will run payments across in one go (about three years). */
const MAX_JUMP_DAYS = 1100;
/** Year used for date maths when the story hasn't given one (not a leap year). */
const REF_YEAR = 2001;
const DAY_MS = 86_400_000;
const EPOCH = Date.UTC(2001, 0, 1); // a Monday

export function parseWeekday(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isInteger(value) && value >= 0 && value < 7) return value;
  if (typeof value !== "string") return undefined;
  const key = value.trim().toLowerCase().slice(0, 3);
  const at = WEEKDAYS.findIndex((day) => day.toLowerCase().startsWith(key));
  return key.length >= 3 && at >= 0 ? at : undefined;
}

export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function serialOf(date: StoryCalendarDate, year = date.year ?? REF_YEAR): number {
  return Math.round((Date.UTC(year, date.month - 1, Math.min(date.day, daysInMonth(year, date.month))) - EPOCH) / DAY_MS);
}

function dateOfSerial(serial: number): { year: number; month: number; day: number } {
  const d = new Date(EPOCH + serial * DAY_MS);
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() };
}

/** Accepts {month, day, year?}, "2027-06-25", "06-25", "25 June", "June 25th 2027". */
export function parseCalendarDate(value: unknown): StoryCalendarDate | undefined {
  if (value && typeof value === "object") {
    const v = value as Record<string, unknown>;
    const month = Number(v.month);
    const day = Number(v.day);
    const year = v.year === undefined || v.year === null || v.year === "" ? undefined : Number(v.year);
    if (Number.isInteger(month) && month >= 1 && month <= 12 && Number.isInteger(day) && day >= 1 && day <= 31) {
      return { month, day, ...(year && Number.isInteger(year) && year > 0 ? { year } : {}) };
    }
    return undefined;
  }
  if (typeof value !== "string") return undefined;
  const text = value.trim().toLowerCase();
  let m = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (m) return parseCalendarDate({ year: Number(m[1]), month: Number(m[2]), day: Number(m[3]) });
  m = text.match(/^(\d{1,2})-(\d{1,2})$/);
  if (m) return parseCalendarDate({ month: Number(m[1]), day: Number(m[2]) });
  const monthAt = MONTHS.findIndex((name) => text.includes(name.toLowerCase().slice(0, 3)));
  const day = text.match(/\b(\d{1,2})(?:st|nd|rd|th)?\b/);
  const year = text.match(/\b(\d{4})\b/);
  if (monthAt >= 0 && day) return parseCalendarDate({ month: monthAt + 1, day: Number(day[1]), year: year ? Number(year[1]) : undefined });
  return undefined;
}

export function formatCalendarDate(date: StoryCalendarDate, opts?: { weekday?: number }): string {
  const parts = [`${date.day} ${MONTHS[date.month - 1]}`];
  if (date.year) parts.push(String(date.year));
  return `${opts?.weekday !== undefined ? `${WEEKDAYS[opts.weekday]} ` : ""}${parts.join(" ")}`;
}

// ── The calendar ─────────────────────────────────────────────────────────────

export interface StoryCalendar {
  /** Today, as a story day number (day 0 = when the schedule was switched on). */
  day: number;
  weekdayAnchor?: { day: number; weekday: number };
  dateAnchor?: { day: number; serial: number; yearKnown: boolean };
  /** The latest change, when it was a vague jump nobody has pinned down yet. */
  vague?: StoryScheduleChange;
}

export function weekdayOn(cal: StoryCalendar, day: number): number | undefined {
  if (cal.dateAnchor?.yearKnown) return (((cal.dateAnchor.serial + day - cal.dateAnchor.day) % 7) + 7) % 7;
  if (cal.weekdayAnchor) return (((cal.weekdayAnchor.weekday + day - cal.weekdayAnchor.day) % 7) + 7) % 7;
  return undefined;
}

export function dateOn(cal: StoryCalendar, day: number): StoryCalendarDate | undefined {
  if (!cal.dateAnchor) return undefined;
  const d = dateOfSerial(cal.dateAnchor.serial + day - cal.dateAnchor.day);
  return { month: d.month, day: d.day, ...(cal.dateAnchor.yearKnown ? { year: d.year } : {}) };
}

function serialOn(cal: StoryCalendar, day: number): number | undefined {
  return cal.dateAnchor ? cal.dateAnchor.serial + day - cal.dateAnchor.day : undefined;
}

export function describeDay(cal: StoryCalendar, day = cal.day): string {
  const weekday = weekdayOn(cal, day);
  const date = dateOn(cal, day);
  if (date) return formatCalendarDate(date, { weekday });
  if (weekday !== undefined) return WEEKDAYS[weekday]!;
  const offset = day;
  return offset === 0 ? "the day the schedule started" : `day ${offset}`;
}

function baseCalendar(state: Pick<StoryScheduleState, "start">): StoryCalendar {
  const cal: StoryCalendar = { day: 0 };
  if (state.start.weekday !== undefined) cal.weekdayAnchor = { day: 0, weekday: state.start.weekday };
  if (state.start.date) cal.dateAnchor = { day: 0, serial: serialOf(state.start.date), yearKnown: Boolean(state.start.date.year) };
  return cal;
}

/** Puts a date on the calendar at `day` (and the weekday too, when the year is known). */
function anchorDate(cal: StoryCalendar, day: number, date: StoryCalendarDate): StoryCalendar {
  const next: StoryCalendar = { ...cal, dateAnchor: { day, serial: serialOf(date), yearKnown: Boolean(date.year) } };
  if (date.year) delete next.weekdayAnchor;
  return next;
}

/** A date this recently past is a mention of the past, not next year's. */
const RECENTLY_PASSED_DAYS = 60;

/**
 * The serial for `date` on or after `fromSerial`: this year's, or next year's when this year's
 * passed a while ago ("the 3rd of January" in late December). A date that passed only recently
 * returns this year's (behind today), so the story doesn't leap a whole year on a slip.
 */
function nextSerialFor(date: StoryCalendarDate, fromSerial: number): number {
  if (date.year) return serialOf(date);
  const year = dateOfSerial(fromSerial).year;
  const thisYear = serialOf(date, year);
  if (thisYear >= fromSerial || fromSerial - thisYear <= RECENTLY_PASSED_DAYS) return thisYear;
  return serialOf(date, year + 1);
}

/** The serial for `date` nearest to `fromSerial` (a correction can go either way). */
function nearestSerialFor(date: StoryCalendarDate, fromSerial: number): number {
  if (date.year) return serialOf(date);
  const year = dateOfSerial(fromSerial).year;
  return [year - 1, year, year + 1]
    .map((y) => serialOf(date, y))
    .sort((a, b) => Math.abs(a - fromSerial) - Math.abs(b - fromSerial))[0]!;
}

/** Applies one instruction. Story changes only ever move forward; corrections by hand can go back. */
export function applyInstruction(cal: StoryCalendar, instruction: StoryScheduleInstruction): StoryCalendar {
  const next: StoryCalendar = { ...cal };
  delete next.vague;
  switch (instruction.kind) {
    case "advance":
      next.day += Math.max(0, Math.round(instruction.days));
      return next;
    case "move":
      next.day += Math.round(instruction.days);
      return next;
    case "weekday":
    case "setWeekday": {
      const today = weekdayOn(cal, cal.day);
      if (today === undefined) {
        next.weekdayAnchor = { day: cal.day, weekday: instruction.weekday };
        return next;
      }
      let delta = (instruction.weekday - today + 7) % 7;
      if (instruction.kind === "setWeekday" && delta > 3) delta -= 7;
      next.day += delta;
      return next;
    }
    case "date":
    case "setDate": {
      const today = serialOn(cal, cal.day);
      if (today === undefined) return anchorDate(next, cal.day, instruction.date);
      // Without a known year, only the day and month can be compared.
      const { year: _year, ...dayMonth } = instruction.date;
      const compare = cal.dateAnchor!.yearKnown ? instruction.date : dayMonth;
      const target = instruction.kind === "date" ? nextSerialFor(compare, today) : nearestSerialFor(compare, today);
      const delta = target - today;
      if (instruction.kind === "date" && delta < 0) return next; // the story never goes back by itself
      next.day += delta;
      // A year arriving for a date that didn't have one pins it down properly.
      if (instruction.date.year && !cal.dateAnchor!.yearKnown) return anchorDate(next, next.day, instruction.date);
      return next;
    }
    case "vague":
      return next;
  }
}

const isLive = (change: StoryScheduleChange) => !change.undoneAt;

/** Today's calendar: the start, then every live change in order. */
export function currentCalendar(state: StoryScheduleState): StoryCalendar {
  let cal = baseCalendar(state);
  for (const change of state.history) {
    if (!isLive(change)) continue;
    cal = applyInstruction(cal, change.instruction);
    if (change.instruction.kind === "vague") cal.vague = change;
  }
  return cal;
}

export function createScheduleState(start: StoryScheduleState["start"] = {}, now = new Date().toISOString()): StoryScheduleState {
  return { enabledAt: now, start, history: [], processed: {} };
}

// ── Scheduled payments ───────────────────────────────────────────────────────

export const occurrenceKey = (recurringId: EntityId, day: number) => `${recurringId}@${day}`;
export function occurrenceDay(key: string): number | undefined {
  const day = Number(key.slice(key.lastIndexOf("@") + 1));
  return Number.isFinite(day) ? day : undefined;
}
const occurrenceRecurring = (key: string) => key.slice(0, key.lastIndexOf("@"));

/** Why a scheduled payment can't run yet, or null when it can. */
export function scheduleBlocker(schedule: StoryPaymentSchedule, cal: StoryCalendar): string | null {
  if (schedule.kind === "weekly" && weekdayOn(cal, cal.day) === undefined) return "needs the day of the week";
  if (schedule.kind === "monthly" && !cal.dateAnchor) return "needs a date";
  if (schedule.kind === "once" && schedule.day === undefined && schedule.date && !cal.dateAnchor) return "needs a date";
  return null;
}

function fallsOn(recurring: StoryRecurringPayment, cal: StoryCalendar, day: number): boolean {
  const schedule = recurring.schedule;
  if (!schedule) return false;
  switch (schedule.kind) {
    case "weekly": {
      if (weekdayOn(cal, day) !== schedule.weekday) return false;
      if ((schedule.everyWeeks ?? 1) === 1) return true;
      // Every two weeks: counted from the first matching weekday on or after startDay.
      const start = schedule.startDay ?? 0;
      const startWeekday = weekdayOn(cal, start);
      if (startWeekday === undefined) return false;
      const first = start + ((schedule.weekday - startWeekday + 7) % 7);
      return day >= first && (day - first) % 14 === 0;
    }
    case "monthly": {
      const date = dateOn(cal, day);
      if (!date) return false;
      const serial = serialOn(cal, day)!;
      const year = dateOfSerial(serial).year;
      return date.day === Math.min(schedule.dayOfMonth, daysInMonth(year, date.month));
    }
    case "once": {
      if (recurring.paidOccurrences?.length) return false;
      if (schedule.day !== undefined) return day === schedule.day;
      if (!schedule.date) return false;
      const date = dateOn(cal, day);
      if (!date || date.month !== schedule.date.month || date.day !== schedule.date.day) return false;
      return !schedule.date.year || dateOfSerial(serialOn(cal, day)!).year === schedule.date.year;
    }
  }
}

/** The scheduled occurrences that fall in (fromDay, toDay], in date order, skipping ones already paid. */
export function dueOccurrences(
  recurring: StoryRecurringPayment[],
  cal: StoryCalendar,
  fromDay: number,
  toDay: number,
): Array<{ key: string; recurringId: EntityId; day: number }> {
  const out: Array<{ key: string; recurringId: EntityId; day: number }> = [];
  const end = Math.min(toDay, fromDay + MAX_JUMP_DAYS);
  const onceDone = new Set<EntityId>();
  for (let day = fromDay + 1; day <= end; day += 1) {
    for (const payment of recurring) {
      if (!payment.schedule || onceDone.has(payment.id) || !fallsOn(payment, cal, day)) continue;
      const key = occurrenceKey(payment.id, day);
      if (payment.paidOccurrences?.includes(key)) continue;
      out.push({ key, recurringId: payment.id, day });
      // A one-off runs once even if the jump passes its date twice.
      if (payment.schedule.kind === "once") onceDone.add(payment.id);
    }
  }
  return out;
}

/** The next occurrence of a scheduled payment from today (today counts), for "Pay now" and the drawer. */
export function nextOccurrence(payment: StoryRecurringPayment, cal: StoryCalendar, within = 400): { key: string; day: number } | undefined {
  if (!payment.schedule) return undefined;
  for (let day = cal.day; day <= cal.day + within; day += 1) {
    if (!fallsOn(payment, cal, day)) continue;
    const key = occurrenceKey(payment.id, day);
    if (!payment.paidOccurrences?.includes(key)) return { key, day };
  }
  return undefined;
}

/** Undoes the ledger entries for these occurrences and forgets they were paid. */
export function undoOccurrences(money: StoryMoneyState, keys: string[], now = new Date().toISOString()): StoryMoneyState {
  if (!keys.length) return money;
  const set = new Set(keys);
  let next = money;
  for (const entry of money.ledger) {
    if (entry.occurrence && set.has(entry.occurrence) && !entry.undoneAt) next = undoEntry(next, entry.id, now);
  }
  return {
    ...next,
    recurring: next.recurring.map((r) =>
      r.paidOccurrences?.some((key) => set.has(key)) ? { ...r, paidOccurrences: r.paidOccurrences.filter((key) => !set.has(key)) } : r,
    ),
  };
}

/** "Money: Thursday 25 June: Jamie's salary (+$8,500 for Jamie); …". */
export function buildScheduleNote(money: StoryMoneyState, cal: StoryCalendar, keys: string[]): string {
  const byDay = new Map<number, string[]>();
  for (const key of keys) {
    const day = occurrenceDay(key);
    const payment = money.recurring.find((r) => r.id === occurrenceRecurring(key));
    if (day === undefined || !payment) continue;
    const lines = byDay.get(day) ?? [];
    lines.push(`${payment.label} (${describeRecurring(money, payment)})`);
    byDay.set(day, lines);
  }
  const parts = [...byDay.entries()].sort((a, b) => a[0] - b[0]).map(([day, lines]) => `${describeDay(cal, day)}: ${lines.join("; ")}`);
  return `${MONEY_NOTE_PREFIX} Scheduled payments went through. ${parts.join(". ")}.`;
}

// ── Running changes ──────────────────────────────────────────────────────────

export interface ScheduleNoteWrite {
  id: EntityId;
  text: string;
  /** Put it straight after this turn (or at the end, for changes made by hand). */
  afterMessageId?: EntityId;
  afterAt?: string;
}

export interface ScheduleRun {
  schedule: StoryScheduleState;
  money: StoryMoneyState | undefined;
  /** Transcript notes to write (or rewrite, same id). */
  notes: ScheduleNoteWrite[];
  /** Transcript notes to delete. */
  removedNotes: EntityId[];
  /** One line per change that ran something, for the pop-up. */
  summary: string[];
}

const changeOrder = (change: StoryScheduleChange) => change.messageAt ?? change.at;

/**
 * Re-runs the calendar from history[fromIndex] on: undoes what those changes ran, drops the
 * ones in `drop`, then applies the rest again in order, running the payments that fall due.
 * Changes before fromIndex are left exactly as they are.
 */
export function runScheduleFrom(
  state: StoryScheduleState,
  money: StoryMoneyState | undefined,
  fromIndex: number,
  opts: { drop?: Set<EntityId>; now?: string } = {},
): ScheduleRun {
  const now = opts.now ?? new Date().toISOString();
  const drop = opts.drop ?? new Set<EntityId>();
  const history = state.history.map((change) => ({ ...change }));
  const notes: ScheduleNoteWrite[] = [];
  const removedNotes: EntityId[] = [];
  const summary: string[] = [];
  let wallet = money;

  // 1. Undo what the changes from fromIndex on ran, newest first.
  for (let at = history.length - 1; at >= fromIndex; at -= 1) {
    const change = history[at]!;
    if (!isLive(change)) continue;
    if (wallet && change.occurrences?.length) wallet = undoOccurrences(wallet, change.occurrences, now);
    if (change.noteId) removedNotes.push(change.noteId);
    delete change.occurrences;
    delete change.noteId;
    if (drop.has(change.id)) change.undoneAt = now;
  }

  // 2. The calendar as it stood just before fromIndex.
  let cal = baseCalendar(state);
  for (let at = 0; at < fromIndex && at < history.length; at += 1) {
    const change = history[at]!;
    if (!isLive(change)) continue;
    cal = applyInstruction(cal, change.instruction);
  }

  // 3. Apply the rest again.
  for (let at = fromIndex; at < history.length; at += 1) {
    const change = history[at]!;
    if (!isLive(change)) continue;
    const fromDay = cal.day;
    cal = applyInstruction(cal, change.instruction);
    change.fromDay = fromDay;
    change.toDay = cal.day;

    if (!wallet?.enabled) continue;
    if (cal.day > fromDay) {
      const due = dueOccurrences(wallet.recurring, cal, fromDay, cal.day);
      if (!due.length) continue;
      const noteId = createEntityId("story-message");
      for (const occurrence of due) {
        wallet = payRecurring(wallet, occurrence.recurringId, { source: "payday", messageId: noteId, occurrence: occurrence.key, now });
      }
      change.occurrences = due.map((o) => o.key);
      change.noteId = noteId;
      const text = buildScheduleNote(wallet, cal, change.occurrences);
      notes.push({ id: noteId, text, ...(change.messageId ? { afterMessageId: change.messageId, afterAt: change.messageAt } : {}) });
      summary.push(`${describeDay(cal)}: ${due.length === 1 ? "1 payment went through" : `${due.length} payments went through`}`);
    } else if (cal.day < fromDay) {
      // Going back by hand: what ran after the new day is undone, so it runs again when the story gets there.
      for (let earlier = 0; earlier < at; earlier += 1) {
        const prior = history[earlier]!;
        if (!isLive(prior) || !prior.occurrences?.length) continue;
        const later = prior.occurrences.filter((key) => (occurrenceDay(key) ?? 0) > cal.day);
        if (!later.length) continue;
        wallet = undoOccurrences(wallet, later, now);
        prior.occurrences = prior.occurrences.filter((key) => !later.includes(key));
        if (prior.noteId) {
          if (prior.occurrences.length) {
            notes.push({ id: prior.noteId, text: buildScheduleNote(wallet, cal, prior.occurrences), ...(prior.messageId ? { afterMessageId: prior.messageId, afterAt: prior.messageAt } : {}) });
          } else {
            removedNotes.push(prior.noteId);
            delete prior.noteId;
          }
        }
        summary.push(`Undid ${later.length === 1 ? "1 payment" : `${later.length} payments`} after ${describeDay(cal)}`);
      }
    }
  }

  return { schedule: { ...state, history }, money: wallet, notes, removedNotes, summary };
}

/** Adds a change in transcript order and runs the calendar from it. */
export function addScheduleChange(
  state: StoryScheduleState,
  money: StoryMoneyState | undefined,
  change: Omit<StoryScheduleChange, "id" | "fromDay" | "toDay" | "at"> & { at?: string },
  now = new Date().toISOString(),
): ScheduleRun {
  const full: StoryScheduleChange = { ...change, id: createEntityId("schedule"), fromDay: 0, toDay: 0, at: change.at ?? now };
  const order = changeOrder(full);
  let index = state.history.findIndex((existing) => changeOrder(existing) > order);
  if (index < 0) index = state.history.length;
  const history = [...state.history.slice(0, index), full, ...state.history.slice(index)];
  return runScheduleFrom({ ...state, history }, money, index, { now });
}

/**
 * Turns that were deleted, edited or regenerated take their calendar changes (and the payments
 * those ran) with them; the changes after them are re-run so the dates stay right.
 */
export function reconcileSchedule(
  state: StoryScheduleState,
  money: StoryMoneyState | undefined,
  liveHashes: Map<EntityId, string>,
  now = new Date().toISOString(),
): ScheduleRun & { changed: boolean } {
  const stale = new Set<EntityId>();
  let first = -1;
  state.history.forEach((change, at) => {
    if (!isLive(change) || change.source !== "story" || !change.messageId) return;
    const hash = liveHashes.get(change.messageId);
    if (hash === undefined || state.processed[change.messageId] !== hash) {
      stale.add(change.id);
      if (first < 0) first = at;
    }
  });
  // Turns edited since they were checked get checked again.
  const processed = { ...state.processed };
  let processedChanged = false;
  for (const [messageId, hash] of Object.entries(state.processed)) {
    if (liveHashes.get(messageId) !== hash) {
      delete processed[messageId];
      processedChanged = true;
    }
  }
  if (first < 0) {
    return { schedule: processedChanged ? { ...state, processed } : state, money, notes: [], removedNotes: [], summary: [], changed: processedChanged };
  }
  const run = runScheduleFrom({ ...state, processed }, money, first, { drop: stale, now });
  return { ...run, changed: true };
}

// ── Threads and bets with a day ──────────────────────────────────────────────

/** The story day something is due on, or undefined when the calendar can't tell yet. */
export function resolveDueDay(due: StoryDueOn | undefined, cal: StoryCalendar): number | undefined {
  if (!due) return undefined;
  const base = due.fromDay ?? cal.day;
  if (due.inDays !== undefined) return base + due.inDays;
  if (due.date) {
    const start = serialOn(cal, base);
    if (start === undefined) return undefined;
    return base + nextSerialFor(due.date, start) - start;
  }
  if (due.weekday !== undefined) {
    const weekday = weekdayOn(cal, base);
    if (weekday === undefined) return undefined;
    return base + ((due.weekday - weekday + 7) % 7);
  }
  return undefined;
}

/** Reads "Thursday", "tomorrow", "in 3 days", "25 June", "2027-06-25". */
export function parseDueText(text: string, fromDay: number): StoryDueOn | undefined {
  const value = text.trim().toLowerCase();
  if (!value) return undefined;
  if (value === "today") return { inDays: 0, fromDay };
  if (value === "tomorrow") return { inDays: 1, fromDay };
  const inDays = value.match(/^in (\d+) days?$/);
  if (inDays) return { inDays: Number(inDays[1]), fromDay };
  const weekday = parseWeekday(value.replace(/^(on |next |this )/, ""));
  if (weekday !== undefined && /^(on |next |this )?[a-z]+$/.test(value)) return { weekday, fromDay };
  const date = parseCalendarDate(value);
  return date ? { date, fromDay } : undefined;
}

export function describeDueOn(due: StoryDueOn): string {
  if (due.inDays !== undefined) return due.inDays === 0 ? "today" : due.inDays === 1 ? "tomorrow" : `in ${due.inDays} days`;
  if (due.date) return formatCalendarDate(due.date);
  if (due.weekday !== undefined) return WEEKDAYS[due.weekday]!;
  return "";
}

/** Reads an indexer's or a form's due value into a StoryDueOn. */
export function parseDueOn(value: unknown, fromDay: number): StoryDueOn | undefined {
  if (!value) return undefined;
  if (typeof value === "string") return parseDueText(value, fromDay);
  if (typeof value !== "object") return undefined;
  const v = value as Record<string, unknown>;
  const inDays = Number(v.inDays);
  if (v.inDays !== undefined && v.inDays !== null && Number.isInteger(inDays) && inDays >= 0) return { inDays, fromDay };
  const date = parseCalendarDate(v.date);
  if (date) return { date, fromDay };
  const weekday = parseWeekday(v.weekday);
  if (weekday !== undefined) return { weekday, fromDay };
  return undefined;
}

// ── What's due ───────────────────────────────────────────────────────────────

export interface ScheduleItem {
  kind: "payment" | "thread" | "bet";
  id: EntityId;
  label: string;
  day: number;
  detail?: string;
}

export interface ScheduleOverview {
  today: ScheduleItem[];
  overdue: ScheduleItem[];
  upcoming: ScheduleItem[];
  /** Scheduled payments that can't run yet, with why. */
  blocked: Array<{ id: EntityId; label: string; reason: string }>;
}

export function scheduleOverview(
  cal: StoryCalendar,
  sources: { money?: StoryMoneyState; threads?: StoryIndexThread[]; bets?: StoryIndexBet[] },
  horizon = 14,
): ScheduleOverview {
  const overview: ScheduleOverview = { today: [], overdue: [], upcoming: [], blocked: [] };
  const place = (item: ScheduleItem, open: boolean) => {
    if (item.day === cal.day) overview.today.push(item);
    else if (item.day < cal.day) {
      if (open) overview.overdue.push(item);
    } else if (item.day <= cal.day + horizon) overview.upcoming.push(item);
  };
  if (sources.money?.enabled) {
    for (const payment of sources.money.recurring) {
      if (!payment.schedule) continue;
      const blocker = scheduleBlocker(payment.schedule, cal);
      if (blocker) {
        overview.blocked.push({ id: payment.id, label: payment.label, reason: blocker });
        continue;
      }
      const next = nextOccurrence(payment, cal, horizon);
      if (next) place({ kind: "payment", id: payment.id, label: payment.label, day: next.day, detail: describeRecurring(sources.money, payment) }, false);
    }
  }
  for (const thread of sources.threads ?? []) {
    if (thread.status !== "open") continue;
    const day = resolveDueDay(thread.dueOn, cal);
    if (day !== undefined) place({ kind: "thread", id: thread.id, label: thread.name, day, detail: thread.involves.join(", ") || undefined }, true);
  }
  for (const bet of sources.bets ?? []) {
    if (bet.status !== "open") continue;
    const day = resolveDueDay(bet.dueOn, cal);
    if (day !== undefined) place({ kind: "bet", id: bet.id, label: bet.name, day, detail: bet.stakes || undefined }, true);
  }
  const byDay = (a: ScheduleItem, b: ScheduleItem) => a.day - b.day;
  overview.overdue.sort(byDay);
  overview.upcoming.sort(byDay);
  return overview;
}

/** The calendar block the story AI sees. */
export function formatScheduleForStoryAI(
  state: StoryScheduleState,
  sources: { money?: StoryMoneyState; threads?: StoryIndexThread[]; bets?: StoryIndexBet[] },
): string {
  const cal = currentCalendar(state);
  const overview = scheduleOverview(cal, sources, 7);
  const line = (item: ScheduleItem) => {
    const what = item.kind === "bet" ? `Bet "${item.label}"${item.detail ? ` (stakes: ${item.detail})` : ""}` : item.label;
    return `${what}${item.kind === "thread" && item.detail ? ` (${item.detail})` : ""}`;
  };
  const out = [`### Story calendar`, `Today in the story: ${describeDay(cal)}.`];
  if (overview.today.length) {
    out.push("DUE TODAY (let it come up naturally; it doesn't have to happen, but don't forget it):");
    for (const item of overview.today) out.push(`- ${line(item)}${item.kind === "payment" ? " (payment, handled automatically)" : ""}`);
  }
  if (overview.overdue.length) {
    out.push("OVERDUE and still open (the story hasn't said whether it happened, was cancelled or moved):");
    for (const item of overview.overdue) out.push(`- ${line(item)}, was due ${describeDay(cal, item.day)}`);
  }
  const soon = overview.upcoming.filter((item) => item.kind !== "payment");
  if (soon.length) {
    out.push("Coming up:");
    for (const item of soon) out.push(`- ${describeDay(cal, item.day)}: ${line(item)}`);
  }
  if (overview.today.some((item) => item.kind === "bet") || overview.overdue.some((item) => item.kind === "bet")) {
    out.push("A bet being due doesn't decide it: settle it only when the story shows the outcome.");
  }
  out.push("Don't move the calendar yourself unless the scene calls for it; when time passes, say so plainly (\"The next morning…\").");
  return out.join("\n");
}

// ── Noticing the story move on ───────────────────────────────────────────────

// Phrases that can move the story to another day. Bare "later", "morning" and "may" are left
// out: they're everywhere in ordinary prose and would cost a check on almost every reply.
const TIME_WORDS =
  /\b(monday|tuesday|wednesday|thursday|friday|saturday|sunday|tomorrow|weekend|overnight|(?:next|following) (?:day|morning|afternoon|evening|week|month)|morning after|day after|(?:some time|a while|days|weeks|months) later|days?|weeks?|months?|fortnight|christmas|new year|easter|halloween|thanksgiving|boxing day|valentine|birthday|january|february|march|april|june|july|august|september|october|november|december|may \d|\d(?:st|nd|rd|th)? (?:of )?may|\d{1,2}(?:st|nd|rd|th))\b/i;

/** Cheap first check: only turns with time words cost the AI call. */
export function mentionsTime(text: string): boolean {
  return TIME_WORDS.test(text);
}

export function buildScheduleCheckPrompt(params: { today: string; speaker: string; text: string }): { system: string; user: string } {
  const system = [
    "You track the CURRENT day in a piece of collaborative fiction. Decide whether this one turn moves the story's present to a later day. Return JSON only.",
    "",
    'Return {"change":"none"} or one of:',
    '{"change":"advance","days":3,"reason":"Three days later"}',
    '{"change":"weekday","weekday":"Thursday","reason":"It\'s now Thursday"}',
    '{"change":"date","date":{"month":6,"day":25,"year":null},"reason":"It\'s the 25th of June"}',
    '{"change":"vague","reason":"A few days later"}',
    "",
    "Rules:",
    "- Only the story's present moving counts: narration or a Director note saying time has passed (\"The next morning\", \"Three days later\", \"It's now Thursday\", \"A week later\", \"Christmas Day\").",
    "- NOT plans or arrangements (\"We're going shopping on Saturday\"), memories, flashbacks, dreams, hypotheticals, or talk about other days. Those are \"none\".",
    "- Later the same day (\"that evening\", \"an hour later\") is \"none\".",
    "- \"The next morning\" / \"the following day\" = advance 1. \"A week later\" = advance 7. \"A fortnight later\" = 14. \"A month later\" = advance 30 only if no date is given.",
    "- Named holidays become a date (Christmas Day = 25 December). Never invent a year: year is null unless the text gives one.",
    "- If time clearly passed but not how much (\"a few days later\", \"later that week\", \"some time later\"), use \"vague\".",
    "- When unsure, \"none\".",
  ].join("\n");
  const user = [`Today in the story: ${params.today}.`, "", `Turn (${params.speaker}):`, params.text.trim()].join("\n");
  return { system, user };
}

/** Reads the check's answer into an instruction (or null for no change). */
export function parseScheduleCheck(raw: unknown): { instruction: StoryScheduleInstruction; reason: string } | null {
  if (!raw || typeof raw !== "object") return null;
  const v = raw as Record<string, unknown>;
  const reason = typeof v.reason === "string" ? v.reason.trim().slice(0, 140) : "";
  switch (v.change) {
    case "advance": {
      const days = Math.round(Number(v.days));
      return Number.isFinite(days) && days > 0 && days <= MAX_JUMP_DAYS ? { instruction: { kind: "advance", days }, reason } : null;
    }
    case "weekday": {
      const weekday = parseWeekday(v.weekday);
      return weekday === undefined ? null : { instruction: { kind: "weekday", weekday }, reason };
    }
    case "date": {
      const date = parseCalendarDate(v.date);
      return date ? { instruction: { kind: "date", date }, reason } : null;
    }
    case "vague":
      return { instruction: { kind: "vague" }, reason };
    default:
      return null;
  }
}

/** How a payment's schedule reads in the money drawer and the AI's money block. */
export function describePaymentSchedule(schedule: StoryPaymentSchedule): string {
  switch (schedule.kind) {
    case "weekly":
      return `${(schedule.everyWeeks ?? 1) === 2 ? "every other" : "every"} ${WEEKDAYS[schedule.weekday]}`;
    case "monthly": {
      const n = schedule.dayOfMonth;
      const suffix = n % 10 === 1 && n !== 11 ? "st" : n % 10 === 2 && n !== 12 ? "nd" : n % 10 === 3 && n !== 13 ? "rd" : "th";
      return `monthly on the ${n}${suffix}`;
    }
    case "once":
      return schedule.date ? `once, on ${formatCalendarDate(schedule.date)}` : `once, on day ${schedule.day}`;
  }
}


/**
 * A branch copies the transcript under new ids: changes follow their turns (and notes) to the
 * copies, and changes whose turn isn't in the branch are dropped with what they paid.
 */
export function remapScheduleForBranch(
  state: StoryScheduleState,
  money: StoryMoneyState | undefined,
  idMap: Map<EntityId, EntityId>,
  now = new Date().toISOString(),
): { schedule: StoryScheduleState; money: StoryMoneyState | undefined } {
  const dropped: string[] = [];
  const history = state.history.map((change) => {
    if (change.undoneAt || !change.messageId) return change;
    const messageId = idMap.get(change.messageId);
    if (!messageId) {
      dropped.push(...(change.occurrences ?? []));
      return { ...change, undoneAt: now };
    }
    const noteId = change.noteId ? idMap.get(change.noteId) : undefined;
    const { noteId: _old, ...rest } = change;
    return { ...rest, messageId, ...(noteId ? { noteId } : {}) };
  });
  const processed: Record<string, string> = {};
  for (const [id, hash] of Object.entries(state.processed)) {
    const mapped = idMap.get(id);
    if (mapped) processed[mapped] = hash;
  }
  return {
    schedule: { ...state, history, processed },
    money: money && dropped.length ? undoOccurrences(money, dropped, now) : money,
  };
}
