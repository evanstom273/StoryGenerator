import { describe, expect, it } from "vitest";
import type { StoryMoneyState, StoryRecurringPayment, StoryScheduleState } from "../../types/models";
import {
  addScheduleChange,
  applyInstruction,
  createScheduleState,
  currentCalendar,
  dateOn,
  describeDay,
  dueOccurrences,
  formatScheduleForStoryAI,
  mentionsTime,
  nextOccurrence,
  parseCalendarDate,
  parseDueText,
  parseScheduleCheck,
  reconcileSchedule,
  resolveDueDay,
  scheduleOverview,
  weekdayOn,
} from "../storySchedule";
import { payRecurring } from "../storyMoney";

const now = "2026-12-15T00:00:00.000Z";
const MON = 0, THU = 3, FRI = 4;

function family(recurring: Array<Partial<StoryRecurringPayment> & Pick<StoryRecurringPayment, "id" | "label" | "amount">>): StoryMoneyState {
  return {
    enabled: true,
    enabledAt: now,
    currencySymbol: "$",
    wallets: [
      { id: "jamie", name: "Jamie", balance: 1000, isPlayer: true },
      { id: "rosa", name: "Rosa's personal account", balance: 1000 },
      { id: "joint", name: "Joint household checking account", balance: 0 },
    ],
    ledger: [],
    recurring: recurring.map((r) => ({ walletId: "jamie", ...r })),
    pending: [],
    processed: {},
  };
}

const balances = (money: StoryMoneyState | undefined) => money!.wallets.map((w) => w.balance);
const storyChange = (instruction: StoryScheduleState["history"][number]["instruction"], messageId: string, messageAt: string, reason = "") => ({
  instruction,
  source: "story" as const,
  reason,
  messageId,
  messageAt,
});

describe("the calendar", () => {
  it("counts weekdays forward and never invents a date", () => {
    let cal = currentCalendar(createScheduleState({ weekday: MON }, now));
    expect(describeDay(cal)).toBe("Monday");
    cal = applyInstruction(cal, { kind: "weekday", weekday: THU });
    expect(cal.day).toBe(3);
    expect(dateOn(cal, cal.day)).toBeUndefined();
    cal = applyInstruction(cal, { kind: "advance", days: 3 });
    expect(weekdayOn(cal, cal.day)).toBe(6); // Sunday
    // "It's now Thursday" said on a Thursday stays on that Thursday.
    const thu = applyInstruction(applyInstruction(currentCalendar(createScheduleState({ weekday: MON }, now)), { kind: "weekday", weekday: THU }), { kind: "weekday", weekday: THU });
    expect(thu.day).toBe(3);
  });

  it("knows the weekday once a full date is given, and rolls dates into next year", () => {
    let cal = currentCalendar(createScheduleState({ date: { day: 22, month: 6, year: 2026 } }, now));
    expect(describeDay(cal)).toBe("Monday 22 June 2026");
    cal = applyInstruction(cal, { kind: "date", date: { day: 25, month: 6 } });
    expect(describeDay(cal)).toBe("Thursday 25 June 2026");
    cal = applyInstruction(cal, { kind: "date", date: { day: 3, month: 1 } });
    expect(describeDay(cal)).toBe("Sunday 3 January 2027");
  });

  it("the story never goes back by itself, but a correction can", () => {
    const start = currentCalendar(createScheduleState({ date: { day: 27, month: 6 } }, now));
    expect(applyInstruction(start, { kind: "date", date: { day: 24, month: 6, year: 2026 } }).day).toBe(start.day);
    expect(applyInstruction(start, { kind: "setDate", date: { day: 24, month: 6 } }).day).toBe(-3);
    expect(applyInstruction(start, { kind: "move", days: -1 }).day).toBe(-1);
  });

  it("a vague jump leaves the day alone and is flagged until something pins it down", () => {
    const state = createScheduleState({ weekday: MON }, now);
    const vague = addScheduleChange(state, undefined, storyChange({ kind: "vague" }, "m1", "2026-12-15T01:00:00Z", "A few days later"), now);
    const cal = currentCalendar(vague.schedule);
    expect(cal.day).toBe(0);
    expect(cal.vague?.reason).toBe("A few days later");
    const fixed = addScheduleChange(vague.schedule, undefined, { instruction: { kind: "setWeekday", weekday: THU }, source: "manual", reason: "Set by hand", at: "2026-12-15T02:00:00Z" }, now);
    expect(currentCalendar(fixed.schedule).vague).toBeUndefined();
    expect(currentCalendar(fixed.schedule).day).toBe(3);
  });
});

describe("reading dates", () => {
  it("parses dates, weekdays and due text", () => {
    expect(parseCalendarDate("25 June")).toEqual({ month: 6, day: 25 });
    expect(parseCalendarDate("2027-06-25")).toEqual({ month: 6, day: 25, year: 2027 });
    expect(parseCalendarDate("June 1st 2027")).toEqual({ month: 6, day: 1, year: 2027 });
    expect(parseDueText("Thursday", 2)).toEqual({ weekday: THU, fromDay: 2 });
    expect(parseDueText("tomorrow", 2)).toEqual({ inDays: 1, fromDay: 2 });
    expect(parseDueText("20 August", 0)).toEqual({ date: { month: 8, day: 20 }, fromDay: 0 });
    expect(parseDueText("after dinner", 0)).toBeUndefined();
  });

  it("reads the check's answer, and only time words cost a check", () => {
    expect(parseScheduleCheck({ change: "advance", days: 3, reason: "Three days later" })).toEqual({ instruction: { kind: "advance", days: 3 }, reason: "Three days later" });
    expect(parseScheduleCheck({ change: "weekday", weekday: "Thursday" })?.instruction).toEqual({ kind: "weekday", weekday: THU });
    expect(parseScheduleCheck({ change: "date", date: { month: 12, day: 25, year: null } })?.instruction).toEqual({ kind: "date", date: { month: 12, day: 25 } });
    expect(parseScheduleCheck({ change: "none" })).toBeNull();
    expect(parseScheduleCheck({ change: "advance", days: 0 })).toBeNull();
    expect(mentionsTime("Director: *It's now Thursday morning.*")).toBe(true);
    expect(mentionsTime("Three days later, Rosa…")).toBe(true);
    expect(mentionsTime("Rosa shrugs. \"Fine.\"")).toBe(false);
    expect(mentionsTime("\"You may as well,\" she says later that morning.")).toBe(false);
    expect(mentionsTime("The next morning, Jamie wakes up.")).toBe(true);
    expect(mentionsTime("It's the 1st of May.")).toBe(true);
  });
});

describe("scheduled payments", () => {
  const salaryPlan = () =>
    family([
      { id: "salary", label: "Jamie's salary", amount: 8500, schedule: { kind: "monthly", dayOfMonth: 25 } },
      { id: "transfer", label: "Household transfer", amount: -3500, toWalletId: "joint", schedule: { kind: "monthly", dayOfMonth: 26 } },
      { id: "bills", label: "Household bills", amount: -6505, walletId: "joint", schedule: { kind: "monthly", dayOfMonth: 1 } },
      { id: "allowance", label: "Allowance", amount: 20, schedule: { kind: "weekly", weekday: FRI } },
      { id: "byhand", label: "Unscheduled", amount: 5 },
    ]);

  it("a jump runs everything that fell due, in date order, transfers moving money both ways", () => {
    const state = createScheduleState({ date: { day: 20, month: 6, year: 2026 } }, now);
    const run = addScheduleChange(state, salaryPlan(), storyChange({ kind: "date", date: { day: 3, month: 7 } }, "m1", "2026-12-15T01:00:00Z", "It's the 3rd of July"), now);
    const change = run.schedule.history[0]!;
    expect(change.fromDay).toBe(0);
    expect(change.toDay).toBe(13);
    // Salary 25th, transfer 26th, bills 1st, allowance on Fridays 26 Jun and 3 Jul.
    expect(change.occurrences).toEqual(["salary@5", "transfer@6", "allowance@6", "bills@11", "allowance@13"]);
    expect(balances(run.money)).toEqual([1000 + 8500 - 3500 + 40, 1000, 3500 - 6505]);
    // Every entry belongs to the one note, written straight after the turn.
    expect(run.notes).toHaveLength(1);
    expect(run.notes[0]).toMatchObject({ afterMessageId: "m1", id: change.noteId });
    expect(run.notes[0]!.text).toMatch(/^Money: Scheduled payments went through\. Thursday 25 June 2026: Jamie's salary/);
    expect(run.money!.ledger.every((entry) => entry.messageId === change.noteId)).toBe(true);
    // The unscheduled payment never runs by itself.
    expect(run.money!.ledger.some((entry) => entry.recurringId === "byhand")).toBe(false);
  });

  it("mentioning the same day again runs nothing twice", () => {
    const state = createScheduleState({ date: { day: 24, month: 6, year: 2026 } }, now);
    const first = addScheduleChange(state, salaryPlan(), storyChange({ kind: "date", date: { day: 25, month: 6 } }, "m1", "2026-12-15T01:00:00Z"), now);
    const again = addScheduleChange(first.schedule, first.money, storyChange({ kind: "date", date: { day: 25, month: 6 } }, "m2", "2026-12-15T02:00:00Z"), now);
    expect(again.schedule.history[1]!.occurrences).toBeUndefined();
    expect(again.notes).toHaveLength(0);
    expect(balances(again.money)).toEqual(balances(first.money));
  });

  it("paying the next one early stops it running again", () => {
    const state = createScheduleState({ date: { day: 24, month: 6, year: 2026 } }, now);
    const money = salaryPlan();
    const cal = currentCalendar(state);
    const next = nextOccurrence(money.recurring[0]!, cal)!;
    expect(next).toEqual({ key: "salary@1", day: 1 });
    const early = payRecurring(money, "salary", { source: "payday", messageId: "note", occurrence: next.key });
    const run = addScheduleChange(state, early, storyChange({ kind: "advance", days: 2 }, "m1", "2026-12-15T01:00:00Z"), now);
    // Friday 26th: the transfer and the allowance, but not the salary again.
    expect(run.schedule.history[0]!.occurrences).toEqual(["transfer@2", "allowance@2"]);
    expect(run.money!.ledger.filter((entry) => entry.recurringId === "salary")).toHaveLength(1);
  });

  it("weekly and two-weekly payments need a weekday, monthly ones a date", () => {
    const fortnightly = family([{ id: "pay", label: "Wages", amount: 900, schedule: { kind: "weekly", weekday: FRI, everyWeeks: 2, startDay: 0 } }]);
    const cal = currentCalendar(createScheduleState({ weekday: MON }, now));
    expect(dueOccurrences(fortnightly.recurring, cal, 0, 30).map((o) => o.day)).toEqual([4, 18]);
    const noWeekday = currentCalendar(createScheduleState({}, now));
    expect(dueOccurrences(fortnightly.recurring, noWeekday, 0, 30)).toEqual([]);
    const overview = scheduleOverview(noWeekday, { money: salaryPlan() });
    expect(overview.blocked.map((b) => b.reason)).toContain("needs a date");
    expect(overview.blocked.map((b) => b.reason)).toContain("needs the day of the week");
  });

  it("a one-off runs once", () => {
    const money = family([{ id: "bonus", label: "Bonus", amount: 300, schedule: { kind: "once", date: { month: 6, day: 26 } } }]);
    const state = createScheduleState({ date: { day: 20, month: 6, year: 2026 } }, now);
    const run = addScheduleChange(state, money, storyChange({ kind: "advance", days: 400 }, "m1", "2026-12-15T01:00:00Z"), now);
    expect(run.schedule.history[0]!.occurrences).toEqual(["bonus@6"]);
  });
});

describe("unwinding", () => {
  const plan = () => family([{ id: "salary", label: "Jamie's salary", amount: 100, schedule: { kind: "weekly", weekday: FRI } }]);
  const start = () => createScheduleState({ weekday: MON }, now);

  it("deleting or regenerating the turn takes back the date change and what it paid", () => {
    let run = addScheduleChange(start(), plan(), storyChange({ kind: "weekday", weekday: FRI }, "m1", "2026-12-15T01:00:00Z", "It's Friday"), now);
    let schedule = { ...run.schedule, processed: { m1: "h1" } };
    expect(balances(run.money)[0]).toBe(1100);
    const noteId = run.schedule.history[0]!.noteId!;

    // Regenerated (new content, same id).
    const rerolled = reconcileSchedule(schedule, run.money, new Map([["m1", "h2"]]), now);
    expect(rerolled.changed).toBe(true);
    expect(currentCalendar(rerolled.schedule).day).toBe(0);
    expect(balances(rerolled.money)[0]).toBe(1000);
    expect(rerolled.removedNotes).toEqual([noteId]);
    expect(rerolled.schedule.processed.m1).toBeUndefined(); // checked again

    // Deleted.
    run = addScheduleChange(start(), plan(), storyChange({ kind: "weekday", weekday: FRI }, "m1", "2026-12-15T01:00:00Z"), now);
    schedule = { ...run.schedule, processed: { m1: "h1" } };
    const deleted = reconcileSchedule(schedule, run.money, new Map(), now);
    expect(balances(deleted.money)[0]).toBe(1000);
    expect(deleted.schedule.history[0]!.undoneAt).toBeTruthy();
  });

  it("removing an earlier jump re-runs the later ones from the corrected day", () => {
    let run = addScheduleChange(start(), plan(), storyChange({ kind: "advance", days: 2 }, "m1", "2026-12-15T01:00:00Z"), now);
    run = addScheduleChange(run.schedule, run.money, storyChange({ kind: "advance", days: 3 }, "m2", "2026-12-15T02:00:00Z"), now);
    // Wed (day 2), then Sat (day 5): Friday's pay ran on the second jump.
    expect(run.schedule.history[1]!.occurrences).toEqual(["salary@4"]);
    const schedule = { ...run.schedule, processed: { m1: "a", m2: "b" } };
    const result = reconcileSchedule(schedule, run.money, new Map([["m2", "b"]]), now);
    // Without the first jump it's Thursday: Friday hasn't come yet.
    expect(currentCalendar(result.schedule).day).toBe(3);
    expect(result.schedule.history[1]!.occurrences).toBeUndefined();
    expect(balances(result.money)[0]).toBe(1000);
  });

  it("going back by hand undoes what ran after the new day, so nothing's paid twice", () => {
    let run = addScheduleChange(start(), plan(), storyChange({ kind: "advance", days: 5 }, "m1", "2026-12-15T01:00:00Z"), now);
    expect(balances(run.money)[0]).toBe(1100);
    run = addScheduleChange(run.schedule, run.money, { instruction: { kind: "setWeekday", weekday: THU }, source: "manual", reason: "Set by hand", at: "2026-12-15T02:00:00Z" }, now);
    expect(currentCalendar(run.schedule).day).toBe(3);
    expect(balances(run.money)[0]).toBe(1000);
    expect(run.removedNotes).toHaveLength(1);
    run = addScheduleChange(run.schedule, run.money, storyChange({ kind: "advance", days: 1 }, "m2", "2026-12-15T03:00:00Z"), now);
    expect(balances(run.money)[0]).toBe(1100);
  });
});

describe("threads and bets with a day", () => {
  it("resolves due days and sorts them into today, overdue and coming up", () => {
    const state = createScheduleState({ weekday: MON }, now);
    const run = addScheduleChange(state, undefined, storyChange({ kind: "weekday", weekday: THU }, "m1", "2026-12-15T01:00:00Z"), now);
    const cal = currentCalendar(run.schedule);
    const thread = (id: string, dueOn: object, status: "open" | "resolved" = "open") => ({ id, name: id, aliases: [], involves: ["Mia"], description: "", status, developments: [], provenance: [], updatedAt: now, dueOn });
    const threads = [
      thread("school appointment", { weekday: THU, fromDay: 0 }),
      thread("meeting with Holt", { weekday: MON, fromDay: 0 }),
      thread("collect parcel", { inDays: 1, fromDay: 0 }),
      thread("done already", { inDays: 1, fromDay: 0 }, "resolved"),
    ];
    expect(resolveDueDay(threads[0]!.dueOn, cal)).toBe(3);
    const overview = scheduleOverview(cal, { threads });
    expect(overview.today.map((i) => i.label)).toEqual(["school appointment"]);
    expect(overview.overdue.map((i) => i.label)).toEqual(["meeting with Holt", "collect parcel"]);
    expect(overview.upcoming).toEqual([]);

    const bet = { id: "b", name: "Mia's chores", aliases: [], parties: [], stakes: "$20", status: "open" as const, description: "", developments: [], provenance: [], updatedAt: now, dueOn: { weekday: THU, fromDay: 0 } };
    const block = formatScheduleForStoryAI(run.schedule, { threads, bets: [bet] });
    expect(block).toContain("Today in the story: Thursday.");
    expect(block).toContain("DUE TODAY");
    expect(block).toContain('Bet "Mia\'s chores"');
    expect(block).toContain("settle it only when the story shows the outcome");
    expect(block).toContain("OVERDUE");
  });
});

describe("quick setup, the indexer and branches", () => {
  it("quick setup reads the start day and payment schedules without running anything", async () => {
    const { parseQuickSetup, quickSetupMoneyState, quickSetupWantsSchedule } = await import("../storyQuickSetup");
    const draft = parseQuickSetup({
      start: { weekday: "Monday", date: "06-22" },
      money: {
        currencySymbol: "$",
        wallets: [{ name: "Jamie", balance: 100, isPlayer: true }, { name: "Joint", balance: 0 }],
        recurring: [
          { wallet: "Jamie", label: "Salary", amount: 8500, schedule: { kind: "monthly", dayOfMonth: 25 } },
          { wallet: "Jamie", to: "Joint", label: "Household transfer", amount: -3500, schedule: { kind: "monthly", dayOfMonth: 26 } },
          { wallet: "Joint", label: "Bills", amount: -6505, schedule: { kind: "monthly", dayOfMonth: 1 } },
          { wallet: "Jamie", label: "Wages", amount: 900, schedule: { kind: "weekly", weekday: "Friday", everyWeeks: 2 } },
          { wallet: "Jamie", label: "Unscheduled", amount: 5 },
        ],
      },
    });
    expect(draft.start).toEqual({ weekday: MON, date: { month: 6, day: 22 }, keep: true });
    expect(quickSetupWantsSchedule(draft)).toBe(true);
    const money = quickSetupMoneyState(draft, "Jamie")!;
    expect(money.recurring.map((r) => r.schedule)).toEqual([
      { kind: "monthly", dayOfMonth: 25 },
      { kind: "monthly", dayOfMonth: 26 },
      { kind: "monthly", dayOfMonth: 1 },
      { kind: "weekly", weekday: FRI, everyWeeks: 2, startDay: 0 },
      undefined,
    ]);
    expect(money.recurring[1]!.toWalletId).toBe(money.wallets[1]!.id);
    expect(money.ledger).toEqual([]); // nothing runs until the story moves on

    // And from that start, "It's the 3rd of July" runs the 25th, 26th and 1st in order.
    const state = createScheduleState({ weekday: MON, date: { month: 6, day: 22 } }, now);
    const run = addScheduleChange(state, money, storyChange({ kind: "date", date: { month: 7, day: 3 } }, "m1", "2026-12-15T01:00:00Z"), now);
    const labels = run.schedule.history[0]!.occurrences!.map((key) => money.recurring.find((r) => key.startsWith(r.id))!.label);
    // 25th salary; Friday 26th the transfer and the first two-weekly wages; 1st the bills (wages next on the 10th).
    expect(labels).toEqual(["Salary", "Household transfer", "Wages", "Bills"]);
  });

  it("the indexer gives threads and bets a day counted from today, and keeps one already set", async () => {
    const { mergeExtractedThreads } = await import("../ai/storyIndexingPipeline");
    const { mergeBets } = await import("../storySystems");
    const threads = mergeExtractedThreads([], [{ name: "Mia's school appointment", dueOn: { weekday: "Thursday" }, involves: ["Mia"] }], ["m1"], now, 4);
    expect(threads[0]!.dueOn).toEqual({ weekday: THU, fromDay: 4 });
    const again = mergeExtractedThreads(threads, [{ name: "Mia's school appointment", dueOn: { inDays: 1 } }], ["m2"], now, 6);
    expect(again[0]!.dueOn).toEqual({ weekday: THU, fromDay: 4 });
    // With the schedule off, nothing is added.
    expect(mergeExtractedThreads([], [{ name: "x", dueOn: { inDays: 1 } }], ["m1"], now)[0]!.dueOn).toBeUndefined();
    const bets = mergeBets([], [{ name: "Who wins the bake-off", dueOn: { date: "08-20" } }], ["m1"], now, 0);
    expect(bets[0]!.dueOn).toEqual({ date: { month: 8, day: 20 }, fromDay: 0 });
  });

  it("a branch keeps the date changes before the cut and drops the ones after, with their payments", async () => {
    const { remapScheduleForBranch } = await import("../storySchedule");
    const plan = family([{ id: "salary", label: "Salary", amount: 100, schedule: { kind: "weekly", weekday: FRI } }]);
    let run = addScheduleChange(createScheduleState({ weekday: MON }, now), plan, storyChange({ kind: "advance", days: 1 }, "m1", "2026-12-15T01:00:00Z"), now);
    run = addScheduleChange(run.schedule, run.money, storyChange({ kind: "weekday", weekday: FRI }, "m2", "2026-12-15T02:00:00Z"), now);
    expect(balances(run.money)[0]).toBe(1100);
    const idMap = new Map([["m1", "b1"]]);
    const branched = remapScheduleForBranch({ ...run.schedule, processed: { m1: "h1", m2: "h2" } }, run.money, idMap, now);
    expect(branched.schedule.history.map((c) => [c.messageId, Boolean(c.undoneAt)])).toEqual([["b1", false], ["m2", true]]);
    expect(branched.schedule.processed).toEqual({ b1: "h1" });
    expect(currentCalendar(branched.schedule).day).toBe(1);
    expect(balances(branched.money)[0]).toBe(1000);
  });
});
