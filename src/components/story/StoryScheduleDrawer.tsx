import { useMemo, useState } from "react";
import { useStoryEngine } from "../../app/providers/StoryEngineProvider";
import { DRAWER_PANEL_CLASS, OVERLAY_BACKDROP_CLASS } from "../../app/ui/motion";
import { Button } from "../ui/Button";
import { cn } from "../../utils/cn";
import {
  WEEKDAYS,
  currentCalendar,
  dateOn,
  describeDay,
  parseCalendarDate,
  scheduleOverview,
  weekdayOn,
  type ScheduleItem,
  type StoryCalendar,
} from "../../lib/storySchedule";

interface StoryScheduleDrawerProps {
  open: boolean;
  onClose: () => void;
  storyId: string;
}

const inputClass =
  "w-full rounded-[7px] border border-divider/60 bg-panel px-2.5 py-2 text-[13px] text-ink placeholder:text-ink-muted/60 focus:border-accent focus:outline-none focus:ring-1 focus:ring-accent";

function Card({ title, children, action }: { title: string; children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="rounded-[12px] border border-divider/[0.35] bg-app-elevated">
      <div className="flex items-center justify-between gap-2 border-b border-divider/[0.25] px-3.5 py-2.5">
        <span className="text-[10px] font-bold uppercase tracking-[0.2em] text-ink-muted">{title}</span>
        {action}
      </div>
      <div className="p-3">{children}</div>
    </div>
  );
}

const KIND_LABEL: Record<ScheduleItem["kind"], string> = { payment: "Payment", thread: "Thread", bet: "Bet" };

function ItemList({ items, cal, empty, showDay }: { items: ScheduleItem[]; cal: StoryCalendar; empty: string; showDay?: boolean }) {
  if (!items.length) return <p className="text-[12px] text-ink-muted">{empty}</p>;
  return (
    <ul className="space-y-1.5">
      {items.map((item) => (
        <li key={`${item.kind}-${item.id}`} className="flex items-baseline gap-2 text-[13px]">
          <span className="shrink-0 rounded-full border border-divider/50 px-1.5 text-[10px] uppercase tracking-wider text-ink-muted">{KIND_LABEL[item.kind]}</span>
          <span className="min-w-0 flex-1">
            <span className="font-semibold text-ink">{item.label}</span>
            {item.detail ? <span className="text-ink-muted"> · {item.detail}</span> : null}
          </span>
          {showDay ? <span className="shrink-0 text-[11px] text-ink-muted">{describeDay(cal, item.day)}</span> : null}
        </li>
      ))}
    </ul>
  );
}

export function StoryScheduleDrawer({ open, onClose, storyId }: StoryScheduleDrawerProps) {
  const { stories, storyIndexes, changeStorySchedule } = useStoryEngine();
  const story = useMemo(() => stories.find((s) => s.id === storyId), [stories, storyId]);
  const index = useMemo(() => storyIndexes.find((i) => i.storyId === storyId) ?? null, [storyIndexes, storyId]);
  const schedule = story?.schedule;
  const cal = useMemo(() => (schedule ? currentCalendar(schedule) : null), [schedule]);
  const overview = useMemo(
    () =>
      cal
        ? scheduleOverview(cal, { money: story?.money, threads: index?.threads, bets: story?.experiments?.bets ? index?.bets : undefined })
        : null,
    [cal, story, index],
  );
  const [dateText, setDateText] = useState("");
  const [busy, setBusy] = useState(false);

  if (!story || !schedule || !cal || !overview) return null;

  const run = async (instruction: Parameters<typeof changeStorySchedule>[1]) => {
    setBusy(true);
    try {
      await changeStorySchedule(storyId, instruction);
    } finally {
      setBusy(false);
    }
  };
  const today = weekdayOn(cal, cal.day);
  const parsedDate = parseCalendarDate(dateText);
  const recent = schedule.history.filter((change) => !change.undoneAt).slice(-6).reverse();

  return (
    <div
      className={cn(
        OVERLAY_BACKDROP_CLASS,
        "fixed inset-x-0 bottom-0 top-14 z-[70] flex justify-end lg:inset-0",
        open ? "pointer-events-auto opacity-100" : "pointer-events-none opacity-0",
      )}
      aria-hidden={!open}
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Story Schedule"
        className={cn(
          DRAWER_PANEL_CLASS,
          "flex h-full w-full max-w-lg flex-col overflow-hidden bg-app-elevated shadow-hero",
          open ? "translate-x-0" : "translate-x-full",
        )}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex shrink-0 items-center justify-between border-b border-divider bg-app/95 px-5 py-4 backdrop-blur">
          <div className="min-w-0">
            <div className="text-[9px] font-bold uppercase tracking-[0.22em] text-accent-soft">Story Schedule · experimental</div>
            <div className="mt-1 truncate text-xl font-bold text-ink">{story.title}</div>
          </div>
          <Button variant="ghost" onClick={onClose}>
            Close
          </Button>
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto overscroll-contain p-4">
          {!story.experiments?.schedule ? (
            <div className="rounded-[10px] border border-amber-400/30 bg-amber-400/10 px-3 py-2 text-[12px] text-amber-100">
              Story Schedule is switched off for this story. Turn it back on in Story Settings → Experimental.
            </div>
          ) : null}

          <Card title="Today in the story">
            <div className="text-2xl font-bold text-ink">{describeDay(cal)}</div>
            {!dateOn(cal, cal.day) ? (
              <p className="mt-1 text-[12px] text-ink-muted">No date yet. It's picked up when the story gives one, or set it below.</p>
            ) : null}
            {cal.vague ? (
              <div className="mt-2 rounded-[8px] border border-amber-400/30 bg-amber-400/10 px-2.5 py-2 text-[12px] text-amber-100">
                Time passed, but not how much ("{cal.vague.reason}"). Set the day below if it matters.
              </div>
            ) : null}
            <div className="mt-3 space-y-2">
              <div className="flex gap-2">
                <Button size="sm" variant="secondary" disabled={busy} onClick={() => void run({ kind: "move", days: -1 })}>
                  − 1 day
                </Button>
                <Button size="sm" variant="secondary" disabled={busy} onClick={() => void run({ kind: "move", days: 1 })}>
                  + 1 day
                </Button>
                <select
                  className={cn(inputClass, "py-1.5")}
                  value={today ?? ""}
                  disabled={busy || Boolean(cal.dateAnchor?.yearKnown)}
                  onChange={(e) => {
                    const weekday = Number(e.target.value);
                    if (Number.isInteger(weekday)) void run({ kind: "setWeekday", weekday });
                  }}
                >
                  <option value="">Day of the week…</option>
                  {WEEKDAYS.map((name, at) => (
                    <option key={name} value={at}>
                      {name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex gap-2">
                <input className={inputClass} placeholder="Set the date, e.g. 25 June" value={dateText} onChange={(e) => setDateText(e.target.value)} />
                <Button
                  size="sm"
                  disabled={busy || !parsedDate}
                  onClick={() => {
                    if (!parsedDate) return;
                    void run({ kind: "setDate", date: parsedDate }).then(() => setDateText(""));
                  }}
                >
                  Set
                </Button>
              </div>
              <p className="text-[11px] leading-snug text-ink-muted">
                Going forward runs what falls due. Going back undoes payments after the new day, so they run again when the story gets there.
              </p>
            </div>
          </Card>

          {overview.blocked.length ? (
            <Card title="Waiting on the calendar">
              <ul className="space-y-1 text-[12px]">
                {overview.blocked.map((item) => (
                  <li key={item.id}>
                    <span className="font-semibold text-ink">{item.label}</span> <span className="text-ink-muted">{item.reason}</span>
                  </li>
                ))}
              </ul>
            </Card>
          ) : null}

          <Card title="Due today">
            <ItemList items={overview.today} cal={cal} empty="Nothing due today." />
          </Card>

          {overview.overdue.length ? (
            <Card title="Overdue">
              <ItemList items={overview.overdue} cal={cal} empty="" showDay />
              <p className="mt-2 text-[11px] text-ink-muted">These stay until the story says they happened, were cancelled or moved.</p>
            </Card>
          ) : null}

          <Card title="Coming up">
            <ItemList items={overview.upcoming} cal={cal} empty="Nothing in the next two weeks." showDay />
          </Card>

          <Card title="Recently">
            {recent.length ? (
              <ul className="space-y-1.5 text-[12px]">
                {recent.map((change) => (
                  <li key={change.id}>
                    <span className="text-ink">{change.reason || (change.source === "manual" ? "Set by hand" : "The story moved on")}</span>
                    <span className="text-ink-muted">
                      {" "}
                      → {describeDay(cal, change.toDay)}
                      {change.occurrences?.length ? ` · ${change.occurrences.length} payment${change.occurrences.length === 1 ? "" : "s"}` : ""}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-[12px] text-ink-muted">Nothing yet. When the story moves on ("It's now Thursday"), it shows here.</p>
            )}
          </Card>

          <p className="text-[11px] leading-snug text-ink-muted">
            Give a regular payment a schedule in Money, and a thread or bet a day in Story State. Plans in conversation ("we're going on Saturday") don't move the calendar; only the story moving on does.
          </p>
        </div>
      </div>
    </div>
  );
}
