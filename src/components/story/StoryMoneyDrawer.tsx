import { useEffect, useMemo, useRef, useState } from "react";
import { useStoryEngine } from "../../app/providers/StoryEngineProvider";
import { Button } from "../ui/Button";
import { Badge } from "../ui/Badge";
import { DRAWER_PANEL_CLASS, OVERLAY_BACKDROP_CLASS } from "../../app/ui/motion";
import { cn } from "../../utils/cn";
import { createEntityId } from "../../lib/ids";
import { formatDateTime } from "../../lib/dates";
import { activeDenominations, applyEntry, currencyLabel, formatMoney, parseMoneyAmount, setWalletBalance, undoEntry } from "../../lib/storyMoney";
import type { StoryMoneyState, StoryPaymentSchedule, StoryRecurringPayment, StoryWallet } from "../../types/models";
import {
  WEEKDAYS,
  currentCalendar,
  describePaymentSchedule,
  formatCalendarDate,
  parseDueText,
  resolveDueDay,
  type StoryCalendar,
} from "../../lib/storySchedule";

interface StoryMoneyDrawerProps {
  open: boolean;
  onClose: () => void;
  storyId: string;
}

const inputClass =
  "w-full rounded-[7px] border border-divider/60 bg-panel px-2.5 py-2 text-[13px] text-ink placeholder:text-ink-muted/60 focus:border-accent focus:outline-none focus:ring-1 focus:ring-accent";


function InOutToggle({ value, onChange }: { value: "in" | "out"; onChange: (value: "in" | "out") => void }) {
  return (
    <div className="flex shrink-0 overflow-hidden rounded-[7px] border border-divider/60 text-[12px]">
      {(["in", "out"] as const).map((option) => (
        <button
          key={option}
          type="button"
          onClick={() => onChange(option)}
          className={cn(
            "px-3 py-2 transition",
            value === option ? (option === "in" ? "bg-emerald-500/20 text-emerald-200" : "bg-rose-500/20 text-rose-200") : "text-ink-muted hover:bg-panel-muted/40",
          )}
        >
          {option === "in" ? "In" : "Out"}
        </button>
      ))}
    </div>
  );
}

/** The schedule part of the regular payment form (Story Schedule). */
interface ScheduleDraft {
  kind: "" | "weekly" | "fortnightly" | "monthly" | "once";
  weekday: string;
  dayOfMonth: string;
  /** For one-offs: a date ("25 June") or a day ("Friday", "tomorrow"). */
  on: string;
}

const EMPTY_SCHEDULE: ScheduleDraft = { kind: "", weekday: "", dayOfMonth: "", on: "" };

function scheduleToDraft(schedule: StoryPaymentSchedule | undefined): ScheduleDraft {
  if (!schedule) return EMPTY_SCHEDULE;
  if (schedule.kind === "weekly") return { ...EMPTY_SCHEDULE, kind: (schedule.everyWeeks ?? 1) === 2 ? "fortnightly" : "weekly", weekday: String(schedule.weekday) };
  if (schedule.kind === "monthly") return { ...EMPTY_SCHEDULE, kind: "monthly", dayOfMonth: String(schedule.dayOfMonth) };
  return { ...EMPTY_SCHEDULE, kind: "once", on: schedule.date ? formatCalendarDate(schedule.date) : schedule.day !== undefined ? `day ${schedule.day}` : "" };
}

/** The schedule to save, or null when the form isn't filled in enough (undefined = no schedule). */
function draftToSchedule(draft: ScheduleDraft, cal: StoryCalendar | null, existing?: StoryPaymentSchedule): StoryPaymentSchedule | undefined | null {
  if (!draft.kind) return undefined;
  if (draft.kind === "weekly" || draft.kind === "fortnightly") {
    const weekday = Number(draft.weekday);
    if (!draft.weekday || !Number.isInteger(weekday)) return null;
    if (draft.kind === "weekly") return { kind: "weekly", weekday, everyWeeks: 1 };
    // Two-weekly: the cycle starts from today (kept when editing an existing one on the same day).
    const startDay = existing?.kind === "weekly" && existing.everyWeeks === 2 && existing.weekday === weekday ? existing.startDay : cal?.day ?? 0;
    return { kind: "weekly", weekday, everyWeeks: 2, startDay };
  }
  if (draft.kind === "monthly") {
    const dayOfMonth = Number(draft.dayOfMonth);
    return Number.isInteger(dayOfMonth) && dayOfMonth >= 1 && dayOfMonth <= 31 ? { kind: "monthly", dayOfMonth } : null;
  }
  const storyDay = draft.on.trim().match(/^day (-?\d+)$/i);
  if (storyDay) return { kind: "once", day: Number(storyDay[1]) };
  const due = parseDueText(draft.on, cal?.day ?? 0);
  if (!due) return null;
  if (due.date) return { kind: "once", date: due.date };
  const day = cal ? resolveDueDay(due, cal) : undefined;
  return day === undefined ? null : { kind: "once", day };
}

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

export function StoryMoneyDrawer({ open, onClose, storyId }: StoryMoneyDrawerProps) {
  const { stories, updateStoryMoney, payStoryRecurring } = useStoryEngine();
  const story = useMemo(() => stories.find((s) => s.id === storyId), [stories, storyId]);
  const money = story?.money;
  const scrollRef = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<string | null>(null);

  // Wallet editing
  const [walletEdit, setWalletEdit] = useState<{ id?: string; name: string; balance: string } | null>(null);
  // Quick transaction
  const [tx, setTx] = useState({ walletId: "", amount: "", direction: "out" as "in" | "out", reason: "" });
  // Regular payment editing
  const [recurringEdit, setRecurringEdit] = useState<{ id?: string; label: string; amount: string; direction: "in" | "out"; walletId: string; toWalletId: string; schedule: ScheduleDraft } | null>(null);
  const [showUndone, setShowUndone] = useState(false);
  // Usual prices
  const [priceEdit, setPriceEdit] = useState<{ id?: string; label: string; amount: string } | null>(null);

  useEffect(() => {
    if (!open) return;
    const original = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    scrollRef.current?.scrollTo({ top: 0 });
    return () => {
      document.body.style.overflow = original;
    };
  }, [open]);

  const update = async (fn: (current: StoryMoneyState) => StoryMoneyState) => {
    setError(null);
    try {
      await updateStoryMoney(storyId, (current) => (current ? fn(current) : null));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't save.");
    }
  };

  if (!money) {
    return null;
  }

  const sym = money;
  const parseAmount = (text: string) => parseMoneyAmount(text, money);
  const coins = activeDenominations(money);
  // Plain number keypad for £/$; a normal keyboard when amounts are typed in coins.
  const amountInputMode = coins ? "text" : "decimal";
  const amountHint = coins ? `e.g. 2 ${coins[0]!.name} 5 ${coins[1]!.name}` : currencyLabel(sym);
  const walletName = (id: string) => money.wallets.find((w) => w.id === id)?.name ?? "Unknown wallet";
  const defaultWalletId = money.wallets.find((w) => w.isPlayer)?.id ?? money.wallets[0]?.id ?? "";
  const scheduleOn = Boolean(story?.experiments?.schedule && story.schedule);
  const calendar = story?.schedule ? currentCalendar(story.schedule) : null;
  const ledger = money.ledger.filter((entry) => showUndone || !entry.undoneAt);

  const saveWallet = async () => {
    if (!walletEdit || !walletEdit.name.trim()) return;
    const balance = parseAmount(walletEdit.balance);
    await update((current) => {
      if (walletEdit.id) {
        let next: StoryMoneyState = {
          ...current,
          wallets: current.wallets.map((w) => (w.id === walletEdit.id ? { ...w, name: walletEdit.name.trim() } : w)),
        };
        const wallet = next.wallets.find((w) => w.id === walletEdit.id);
        if (wallet && balance !== null && balance !== wallet.balance) next = setWalletBalance(next, wallet.id, balance);
        return next;
      }
      const wallet: StoryWallet = { id: createEntityId("wallet"), name: walletEdit.name.trim(), balance: 0 };
      let next: StoryMoneyState = { ...current, wallets: [...current.wallets, wallet] };
      if (balance) next = setWalletBalance(next, wallet.id, balance);
      return next;
    });
    setWalletEdit(null);
  };

  const addTransaction = async () => {
    const amount = parseAmount(tx.amount);
    const walletId = tx.walletId || defaultWalletId;
    if (!amount || !walletId) return;
    await update((current) =>
      applyEntry(current, {
        walletId,
        amount: tx.direction === "in" ? Math.abs(amount) : -Math.abs(amount),
        reason: tx.reason.trim() || (tx.direction === "in" ? "Money in" : "Money out"),
        source: "manual",
      }),
    );
    setTx({ walletId, amount: "", direction: tx.direction, reason: "" });
  };

  const saveRecurring = async () => {
    if (!recurringEdit || !recurringEdit.label.trim()) return;
    const amount = parseAmount(recurringEdit.amount);
    if (!amount) return;
    const walletId = recurringEdit.walletId || defaultWalletId;
    const toWalletId = recurringEdit.toWalletId && recurringEdit.toWalletId !== walletId ? recurringEdit.toWalletId : undefined;
    // A transfer always leaves its source wallet.
    const signed = recurringEdit.direction === "in" && !toWalletId ? Math.abs(amount) : -Math.abs(amount);
    const existing = recurringEdit.id ? money.recurring.find((r) => r.id === recurringEdit.id) : undefined;
    // With Story Schedule off, a payment keeps whatever schedule it had.
    const schedule = scheduleOn ? draftToSchedule(recurringEdit.schedule, calendar, existing?.schedule) : existing?.schedule;
    if (schedule === null) return;
    await update((current) => {
      if (recurringEdit.id) {
        return {
          ...current,
          recurring: current.recurring.map((r) => {
            if (r.id !== recurringEdit.id) return r;
            const { toWalletId: _old, schedule: _oldSchedule, ...rest } = r;
            return { ...rest, label: recurringEdit.label.trim(), amount: signed, walletId, ...(toWalletId ? { toWalletId } : {}), ...(schedule ? { schedule } : {}) };
          }),
        };
      }
      const entry: StoryRecurringPayment = { id: createEntityId("recurring"), label: recurringEdit.label.trim(), amount: signed, walletId, ...(toWalletId ? { toWalletId } : {}), ...(schedule ? { schedule } : {}) };
      return { ...current, recurring: [...current.recurring, entry] };
    });
    setRecurringEdit(null);
  };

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
        aria-label="Money"
        className={cn(
          DRAWER_PANEL_CLASS,
          "flex h-full w-full max-w-lg flex-col overflow-hidden bg-app-elevated shadow-hero",
          open ? "translate-x-0" : "translate-x-full",
        )}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex shrink-0 items-center justify-between border-b border-divider bg-app/95 px-5 py-4 backdrop-blur">
          <div className="min-w-0">
            <div className="text-[9px] font-bold uppercase tracking-[0.22em] text-accent-soft">Money · experimental</div>
            <div className="mt-1 truncate text-xl font-bold text-ink">{story?.title}</div>
          </div>
          <Button variant="ghost" onClick={onClose}>
            Close
          </Button>
        </div>

        <div ref={scrollRef} className="flex-1 space-y-3 overflow-y-auto overscroll-contain p-4">
          {!money.enabled ? (
            <div className="rounded-[10px] border border-amber-400/30 bg-amber-400/10 px-3 py-2 text-[12px] text-amber-100">
              Money is switched off for this story. Turn it back on in Story Settings → Experimental.
            </div>
          ) : null}
          {error ? <div className="rounded-[10px] border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-[12px] text-rose-200">{error}</div> : null}

          {/* Wallets */}
          <Card
            title="Wallets"
            action={
              <button type="button" className="text-[11px] font-medium text-accent-soft hover:text-accent" onClick={() => setWalletEdit({ name: "", balance: "" })}>
                + Add wallet
              </button>
            }
          >
            <div className="space-y-1.5">
              {money.wallets.map((wallet) =>
                walletEdit?.id === wallet.id ? null : (
                  <button
                    key={wallet.id}
                    type="button"
                    onClick={() => setWalletEdit({ id: wallet.id, name: wallet.name, balance: coins ? formatMoney(wallet.balance, money) : String(wallet.balance) })}
                    className="flex w-full items-center justify-between gap-3 rounded-[8px] px-2 py-2 text-left transition hover:bg-panel-muted/30"
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <span className="truncate text-[14px] font-semibold text-ink">{wallet.name}</span>
                      {wallet.isPlayer ? <Badge variant="accent">on bar</Badge> : null}
                    </span>
                    <span className={cn("shrink-0 text-[16px] font-bold tabular-nums", wallet.balance < 0 ? "text-rose-300" : "text-ink")}>
                      {formatMoney(wallet.balance, sym)}
                    </span>
                  </button>
                ),
              )}
              {walletEdit ? (
                <div className="space-y-2 rounded-[8px] border border-divider/40 bg-panel-muted/20 p-2.5">
                  <input autoFocus className={inputClass} placeholder="Whose money? e.g. Family joint account" value={walletEdit.name} onChange={(e) => setWalletEdit({ ...walletEdit, name: e.target.value })} />
                  <input className={inputClass} inputMode={amountInputMode} placeholder={`Balance (${amountHint})`} value={walletEdit.balance} onChange={(e) => setWalletEdit({ ...walletEdit, balance: e.target.value })} />
                  <div className="flex flex-wrap items-center gap-2">
                    {walletEdit.id && !money.wallets.find((w) => w.id === walletEdit.id)?.isPlayer ? (
                      <>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          onClick={() => {
                            void update((current) => ({ ...current, wallets: current.wallets.map((w) => ({ ...w, isPlayer: w.id === walletEdit.id })) }));
                            setWalletEdit(null);
                          }}
                        >
                          Show on bar
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          className="text-rose-400 hover:text-rose-300"
                          onClick={() => {
                            void update((current) => ({
                              ...current,
                              wallets: current.wallets.filter((w) => w.id !== walletEdit.id),
                              recurring: current.recurring.filter((r) => r.walletId !== walletEdit.id && r.toWalletId !== walletEdit.id),
                              pending: current.pending.filter((p) => p.walletId !== walletEdit.id),
                            }));
                            setWalletEdit(null);
                          }}
                        >
                          Delete wallet
                        </Button>
                      </>
                    ) : null}
                    <div className="ml-auto flex gap-2">
                      <Button type="button" size="sm" variant="ghost" onClick={() => setWalletEdit(null)}>
                        Cancel
                      </Button>
                      <Button type="button" size="sm" onClick={() => void saveWallet()} disabled={!walletEdit.name.trim()}>
                        Save
                      </Button>
                    </div>
                  </div>
                  {walletEdit.id ? <p className="text-[10px] text-ink-muted">Changing the balance records a "Balance set by hand" entry you can undo.</p> : null}
                </div>
              ) : null}
            </div>
          </Card>

          {/* Quick transaction */}
          <Card title="Add or take money">
            <div className="space-y-2">
              <div className="flex gap-2">
                <InOutToggle value={tx.direction} onChange={(direction) => setTx({ ...tx, direction })} />
                <input className={inputClass} inputMode={amountInputMode} placeholder={`Amount (${amountHint})`} value={tx.amount} onChange={(e) => setTx({ ...tx, amount: e.target.value })} />
              </div>
              <input className={inputClass} placeholder="What for? e.g. Pizza with Mac" value={tx.reason} onChange={(e) => setTx({ ...tx, reason: e.target.value })} />
              <div className="flex gap-2">
                {money.wallets.length > 1 ? (
                  <select className={inputClass} value={tx.walletId || defaultWalletId} onChange={(e) => setTx({ ...tx, walletId: e.target.value })}>
                    {money.wallets.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.name}
                      </option>
                    ))}
                  </select>
                ) : null}
                <Button type="button" className="ml-auto shrink-0" onClick={() => void addTransaction()} disabled={!parseAmount(tx.amount)}>
                  Add
                </Button>
              </div>
            </div>
          </Card>

          {/* Regular payments */}
          <Card
            title="Regular payments"
            action={
              <button
                type="button"
                className="text-[11px] font-medium text-accent-soft hover:text-accent"
                onClick={() => setRecurringEdit({ label: "", amount: "", direction: "in", walletId: defaultWalletId, toWalletId: "", schedule: EMPTY_SCHEDULE })}
              >
                + Add
              </button>
            }
          >
            <div className="space-y-1.5">
              {money.recurring.length === 0 && !recurringEdit ? (
                <p className="text-[12px] leading-snug text-ink-muted">
                  Set up things like pocket money, wages or rent. Pay them with the payday button on the bottom bar, or just say so in the story ("my allowance has gone in").
                </p>
              ) : null}
              {money.recurring.map((recurring) =>
                recurringEdit?.id === recurring.id ? null : (
                  <div key={recurring.id} className="flex items-center gap-2 rounded-[8px] px-2 py-1.5">
                    <button
                      type="button"
                      className="min-w-0 flex-1 text-left"
                      onClick={() =>
                        setRecurringEdit({
                          id: recurring.id,
                          label: recurring.label,
                          amount: coins ? formatMoney(Math.abs(recurring.amount), money) : String(Math.abs(recurring.amount)),
                          direction: recurring.amount >= 0 ? "in" : "out",
                          walletId: recurring.walletId,
                          toWalletId: recurring.toWalletId ?? "",
                          schedule: scheduleToDraft(recurring.schedule),
                        })
                      }
                    >
                      <div className="truncate text-[13px] font-semibold text-ink">{recurring.label}</div>
                      <div className="truncate text-[11px] text-ink-muted">
                        {walletName(recurring.walletId)}
                        {recurring.toWalletId ? ` → ${walletName(recurring.toWalletId)}` : ""}
                        {scheduleOn && recurring.schedule ? ` · ${describePaymentSchedule(recurring.schedule)}` : ""}
                        {recurring.lastPaidAt ? ` · last paid ${formatDateTime(recurring.lastPaidAt)}` : " · not paid yet"}
                      </div>
                    </button>
                    <span className={cn("shrink-0 text-[13px] font-semibold tabular-nums", recurring.toWalletId ? "text-ink-soft" : recurring.amount >= 0 ? "text-emerald-300" : "text-rose-300")}>
                      {recurring.toWalletId ? formatMoney(Math.abs(recurring.amount), sym) : formatMoney(recurring.amount, sym, { signed: true })}
                    </span>
                    <Button type="button" size="sm" variant="secondary" disabled={!money.enabled} onClick={() => void payStoryRecurring(storyId, recurring.id)}>
                      Pay now
                    </Button>
                  </div>
                ),
              )}
              {recurringEdit ? (
                <div className="space-y-2 rounded-[8px] border border-divider/40 bg-panel-muted/20 p-2.5">
                  <input autoFocus className={inputClass} placeholder="e.g. Allowance" value={recurringEdit.label} onChange={(e) => setRecurringEdit({ ...recurringEdit, label: e.target.value })} />
                  <div className="flex gap-2">
                    {recurringEdit.toWalletId ? null : (
                      <InOutToggle value={recurringEdit.direction} onChange={(direction) => setRecurringEdit({ ...recurringEdit, direction })} />
                    )}
                    <input className={inputClass} inputMode={amountInputMode} placeholder={`Amount (${amountHint})`} value={recurringEdit.amount} onChange={(e) => setRecurringEdit({ ...recurringEdit, amount: e.target.value })} />
                  </div>
                  {money.wallets.length > 1 ? (
                    <>
                      <select className={inputClass} value={recurringEdit.walletId} onChange={(e) => setRecurringEdit({ ...recurringEdit, walletId: e.target.value })}>
                        {money.wallets.map((w) => (
                          <option key={w.id} value={w.id}>
                            {recurringEdit.toWalletId ? `From ${w.name}` : w.name}
                          </option>
                        ))}
                      </select>
                      <select className={inputClass} value={recurringEdit.toWalletId} onChange={(e) => setRecurringEdit({ ...recurringEdit, toWalletId: e.target.value })}>
                        <option value="">Not a transfer</option>
                        {money.wallets
                          .filter((w) => w.id !== (recurringEdit.walletId || defaultWalletId))
                          .map((w) => (
                            <option key={w.id} value={w.id}>
                              Transfer to {w.name}
                            </option>
                          ))}
                      </select>
                    </>
                  ) : null}
                  {scheduleOn ? (
                    <div className="space-y-2">
                      <select
                        className={inputClass}
                        value={recurringEdit.schedule.kind}
                        onChange={(e) => setRecurringEdit({ ...recurringEdit, schedule: { ...recurringEdit.schedule, kind: e.target.value as ScheduleDraft["kind"] } })}
                      >
                        <option value="">No schedule (pay it yourself)</option>
                        <option value="weekly">Every week</option>
                        <option value="fortnightly">Every two weeks</option>
                        <option value="monthly">Every month</option>
                        <option value="once">Once</option>
                      </select>
                      {recurringEdit.schedule.kind === "weekly" || recurringEdit.schedule.kind === "fortnightly" ? (
                        <select
                          className={inputClass}
                          value={recurringEdit.schedule.weekday}
                          onChange={(e) => setRecurringEdit({ ...recurringEdit, schedule: { ...recurringEdit.schedule, weekday: e.target.value } })}
                        >
                          <option value="">On…</option>
                          {WEEKDAYS.map((name, at) => (
                            <option key={name} value={at}>
                              On {name}
                            </option>
                          ))}
                        </select>
                      ) : null}
                      {recurringEdit.schedule.kind === "monthly" ? (
                        <input
                          className={inputClass}
                          inputMode="numeric"
                          placeholder="On the… (1–31)"
                          value={recurringEdit.schedule.dayOfMonth}
                          onChange={(e) => setRecurringEdit({ ...recurringEdit, schedule: { ...recurringEdit.schedule, dayOfMonth: e.target.value } })}
                        />
                      ) : null}
                      {recurringEdit.schedule.kind === "once" ? (
                        <input
                          className={inputClass}
                          placeholder="On… (25 June, Friday, tomorrow)"
                          value={recurringEdit.schedule.on}
                          onChange={(e) => setRecurringEdit({ ...recurringEdit, schedule: { ...recurringEdit.schedule, on: e.target.value } })}
                        />
                      ) : null}
                      {recurringEdit.schedule.kind && draftToSchedule(recurringEdit.schedule, calendar) === null ? (
                        <div className="text-[11px] text-ink-muted">
                          {recurringEdit.schedule.kind === "once" && calendar && !calendar.weekdayAnchor && !calendar.dateAnchor
                            ? "The story has no day yet: give a date (\"25 June\"), or set the day in the schedule first."
                            : "Fill in when it runs."}
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                  <div className="flex items-center gap-2">
                    {recurringEdit.id ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        className="text-rose-400 hover:text-rose-300"
                        onClick={() => {
                          void update((current) => ({ ...current, recurring: current.recurring.filter((r) => r.id !== recurringEdit.id) }));
                          setRecurringEdit(null);
                        }}
                      >
                        Delete
                      </Button>
                    ) : null}
                    <div className="ml-auto flex gap-2">
                      <Button type="button" size="sm" variant="ghost" onClick={() => setRecurringEdit(null)}>
                        Cancel
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => void saveRecurring()}
                        disabled={!recurringEdit.label.trim() || !parseAmount(recurringEdit.amount) || (scheduleOn && draftToSchedule(recurringEdit.schedule, calendar) === null)}
                      >
                        Save
                      </Button>
                    </div>
                  </div>
                </div>
              ) : null}
            </div>
          </Card>

          {/* Usual prices */}
          <Card
            title="Usual prices"
            action={
              <button type="button" className="text-[11px] font-medium text-accent-soft hover:text-accent" onClick={() => setPriceEdit({ label: "", amount: "" })}>
                + Add
              </button>
            }
          >
            <div className="space-y-1.5">
              {(money.prices ?? []).length === 0 && !priceEdit ? (
                <p className="text-[12px] leading-snug text-ink-muted">
                  Things with a set price in this story, like a Pay 'n' Spray or a bus fare. When the story has one happen without naming a price, it's charged automatically.
                </p>
              ) : null}
              {(money.prices ?? []).map((price) =>
                priceEdit?.id === price.id ? null : (
                  <button
                    key={price.id}
                    type="button"
                    className="flex w-full items-center gap-2 rounded-[8px] px-2 py-1.5 text-left hover:bg-panel-muted/30"
                    onClick={() => setPriceEdit({ id: price.id, label: price.label, amount: coins ? formatMoney(price.amount, money) : String(price.amount) })}
                  >
                    <span className="min-w-0 flex-1 truncate text-[13px] font-semibold text-ink">{price.label}</span>
                    <span className="shrink-0 text-[13px] font-semibold tabular-nums text-ink-soft">{formatMoney(price.amount, sym)}</span>
                  </button>
                ),
              )}
              {priceEdit ? (
                <div className="space-y-2 rounded-[8px] border border-divider/40 bg-panel-muted/20 p-2.5">
                  <input autoFocus className={inputClass} placeholder="e.g. Pay 'n' Spray" value={priceEdit.label} onChange={(e) => setPriceEdit({ ...priceEdit, label: e.target.value })} />
                  <input className={inputClass} inputMode={amountInputMode} placeholder={`Price (${amountHint})`} value={priceEdit.amount} onChange={(e) => setPriceEdit({ ...priceEdit, amount: e.target.value })} />
                  <div className="flex items-center gap-2">
                    {priceEdit.id ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        className="text-rose-400 hover:text-rose-300"
                        onClick={() => {
                          void update((current) => ({ ...current, prices: (current.prices ?? []).filter((p) => p.id !== priceEdit.id) }));
                          setPriceEdit(null);
                        }}
                      >
                        Delete
                      </Button>
                    ) : null}
                    <div className="ml-auto flex gap-2">
                      <Button type="button" size="sm" variant="ghost" onClick={() => setPriceEdit(null)}>
                        Cancel
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        disabled={!priceEdit.label.trim() || !parseAmount(priceEdit.amount)}
                        onClick={() => {
                          const amount = Math.abs(parseAmount(priceEdit.amount) ?? 0);
                          if (!priceEdit.label.trim() || !amount) return;
                          void update((current) => {
                            const prices = current.prices ?? [];
                            const entry = { id: priceEdit.id ?? createEntityId("price"), label: priceEdit.label.trim(), amount };
                            return { ...current, prices: priceEdit.id ? prices.map((p) => (p.id === priceEdit.id ? entry : p)) : [...prices, entry] };
                          });
                          setPriceEdit(null);
                        }}
                      >
                        Save
                      </Button>
                    </div>
                  </div>
                </div>
              ) : null}
            </div>
          </Card>

          {/* Pending */}
          {money.pending.length ? (
            <Card title="Quoted, not paid yet">
              <div className="space-y-1">
                {money.pending.map((charge) => (
                  <div key={charge.id} className="flex items-center gap-2 px-2 py-1.5 text-[12px]">
                    <span className="min-w-0 flex-1 truncate text-ink">
                      {charge.description} <span className="text-ink-muted">· {walletName(charge.walletId)}</span>
                    </span>
                    <span className="tabular-nums text-ink-soft">{formatMoney(charge.amount, sym)}</span>
                    <Button type="button" size="sm" variant="ghost" onClick={() => void update((current) => ({ ...current, pending: current.pending.filter((p) => p.id !== charge.id) }))}>
                      Dismiss
                    </Button>
                  </div>
                ))}
              </div>
            </Card>
          ) : null}

          {/* History */}
          <Card
            title="History"
            action={
              money.ledger.some((entry) => entry.undoneAt) ? (
                <button type="button" className="text-[11px] text-ink-muted hover:text-ink" onClick={() => setShowUndone((v) => !v)}>
                  {showUndone ? "Hide undone" : "Show undone"}
                </button>
              ) : undefined
            }
          >
            {ledger.length === 0 ? (
              <p className="text-[12px] text-ink-muted">Nothing yet. Money the story spends or earns shows up here, and you can undo anything it got wrong.</p>
            ) : (
              <div className="divide-y divide-divider/[0.18]">
                {ledger.map((entry) => (
                  <div key={entry.id} className={cn("flex items-start gap-2 py-2", entry.undoneAt && "opacity-50")}>
                    <div className="min-w-0 flex-1">
                      <div className={cn("truncate text-[13px] text-ink", entry.undoneAt && "line-through")}>{entry.reason}</div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[10px] text-ink-muted">
                        <span>{formatDateTime(entry.at)}</span>
                        {money.wallets.length > 1 ? <span>· {walletName(entry.walletId)}</span> : null}
                        <Badge variant={entry.source === "story" ? "accent" : "neutral"}>{entry.source === "story" ? "from story" : entry.source === "payday" ? "payday" : "by you"}</Badge>
                        {entry.undoneAt ? <span>· undone</span> : null}
                      </div>
                    </div>
                    <div className="shrink-0 text-right">
                      <div className={cn("text-[13px] font-semibold tabular-nums", entry.amount >= 0 ? "text-emerald-300" : "text-rose-300")}>
                        {formatMoney(entry.amount, sym, { signed: true })}
                      </div>
                      {!entry.undoneAt ? (
                        <button type="button" className="text-[10px] text-ink-muted hover:text-ink" onClick={() => void update((current) => undoEntry(current, entry.id))}>
                          Undo
                        </button>
                      ) : null}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}
