import { useState } from "react";
import { useStoryEngine } from "../../app/providers/StoryEngineProvider";
import { CURRENCY_PRESETS, activeDenominations, createMoneyState, describeExchange, formatMoney } from "../../lib/storyMoney";
import { RPG_TEMPLATES } from "../../lib/storyRpg";
import { WEEKDAYS, currentCalendar, describeDay, parseCalendarDate, parseWeekday } from "../../lib/storySchedule";
import type { Story, StoryCurrencyDenomination, StoryExperiments, StoryMoneyState } from "../../types/models";
import { cn } from "../../utils/cn";

const SYMBOLS = ["£", "$", "€", "¥"];

/** Story Settings → Experimental. Money is per story and off by default. */
const SYSTEMS: Array<{ key: keyof StoryExperiments; title: string; blurb: string }> = [
  {
    key: "dice",
    title: "Dice",
    blurb: "Risky attempts get a roll (2d6 + a skill bonus): 10+ it works, 7–9 it works with a cost, 6 or less it fails and things get worse. A roll card shows under your turn, regenerating keeps the roll, and the story AI pushes back like a game master. Turns that look like attempts cost a small extra AI call.",
  },
  {
    key: "heat",
    title: "Heat",
    blurb: "Police wanted stars (0–5) on the bottom bar. Crimes and chases raise them; laying low, a Pay 'n' Spray, ditching the car or paying someone off lowers them. High heat makes police-related rolls harder. Replies that mention police or crime cost a small extra AI call.",
  },
  {
    key: "bets",
    title: "Bets",
    blurb: "Real wagers with agreed stakes, in Story State. Money bets pay out between wallets when settled (if Money is on); other stakes become an open thread until they're paid.",
  },
  {
    key: "scoreboards",
    title: "Scoreboards",
    blurb: "Running tallies in Story State: the bets record, recurring contests (heists, game nights, prank wars) and boards you make, with StoryEngine adding points.",
  },
  {
    key: "health",
    title: "Health",
    blurb: "Conditions, readings over time, meds and supplies, injuries, illnesses and appointments, for anyone with something going on. Appointments also become open threads.",
  },
  {
    key: "phone",
    title: "Phone",
    blurb: "A phone button on the bottom bar with everyone's texts and group chats. Texts you send from your phone go into the story as a turn.",
  },
];

function Switch({ on, label, disabled, onToggle }: { on: boolean; label: string; disabled?: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      disabled={disabled}
      onClick={onToggle}
      className={cn(
        "relative mt-0.5 h-6 w-11 shrink-0 rounded-full border transition disabled:opacity-50",
        on ? "border-accent/60 bg-accent/70" : "border-divider bg-panel-muted",
      )}
    >
      <span className={cn("absolute top-0.5 h-[18px] w-[18px] rounded-full bg-[#fff] shadow transition-all", on ? "left-[22px]" : "left-0.5")} />
    </button>
  );
}

function StorySystemsToggles({ story }: { story: Story }) {
  const { updateStory } = useStoryEngine();
  const [busy, setBusy] = useState<keyof StoryExperiments | null>(null);
  const toggle = async (key: keyof StoryExperiments) => {
    setBusy(key);
    try {
      await updateStory(story.id, { experiments: { ...(story.experiments ?? {}), [key]: !story.experiments?.[key] } });
    } finally {
      setBusy(null);
    }
  };
  return (
    <>
      {SYSTEMS.map((system) => (
        <div key={system.key} className="rounded-[10px] border border-divider/40 bg-panel-muted/30 p-3">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="text-[13px] font-semibold text-ink">{system.title}</div>
              <div className="mt-0.5 text-[11px] leading-snug text-ink-muted">{system.blurb}</div>
            </div>
            <Switch on={Boolean(story.experiments?.[system.key])} label={system.title} disabled={busy !== null} onToggle={() => void toggle(system.key)} />
          </div>
        </div>
      ))}
      <p className="text-[10px] leading-snug text-ink-muted">
        Bets, scoreboards, health and the phone are filled in by the story index as it updates, so they don't cost extra AI calls. Run Update or Rebuild in Story State to catch up on earlier chapters.
      </p>
    </>
  );
}

export function StoryExperimentalSettings({ story, playerName }: { story: Story; playerName: string }) {
  const { updateStoryMoney } = useStoryEngine();
  const [busy, setBusy] = useState(false);
  const money = story.money;
  const enabled = Boolean(money?.enabled);

  const toggle = async () => {
    setBusy(true);
    try {
      await updateStoryMoney(story.id, (current) => {
        if (current) return { ...current, enabled: !current.enabled, ...(current.enabled ? {} : { enabledAt: new Date().toISOString() }) };
        return createMoneyState(playerName);
      });
    } finally {
      setBusy(false);
    }
  };


  return (
    <div className="space-y-3">
      <p className="text-[11px] leading-snug text-ink-muted">
        Features that are still being tried out. They can change, and they're off unless you switch them on for this story.
      </p>
      <div className="rounded-[10px] border border-divider/40 bg-panel-muted/30 p-3 space-y-2.5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="text-[13px] font-semibold text-ink">Money</div>
            <div className="mt-0.5 text-[11px] leading-snug text-ink-muted">
              Wallets and balances on the bottom bar, regular payments with a payday button, and StoryEngine noticing when money changes hands in the story. Only replies that mention money cost an extra AI call.
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={enabled}
            aria-label="Money"
            disabled={busy}
            onClick={() => void toggle()}
            className={cn(
              "relative mt-0.5 h-6 w-11 shrink-0 rounded-full border transition disabled:opacity-50",
              enabled ? "border-accent/60 bg-accent/70" : "border-divider bg-panel-muted",
            )}
          >
            <span className={cn("absolute top-0.5 h-[18px] w-[18px] rounded-full bg-[#fff] shadow transition-all", enabled ? "left-[22px]" : "left-0.5")} />
          </button>
        </div>
        {enabled && money ? <CurrencyEditor money={money} onChange={(patch) => void updateStoryMoney(story.id, (current) => (current ? { ...current, ...patch } : null))} /> : null}
        {money && !enabled ? (
          <div className="text-[10px] text-ink-muted">Switched off. Wallets and history are kept if you turn it back on.</div>
        ) : null}
      </div>
      <StoryScheduleToggle story={story} />
      <StoryRpgToggles story={story} />
      <StorySystemsToggles story={story} />
    </div>
  );
}

/** Story Schedule: switching it on asks what day the story's on (both optional). */
function StoryScheduleToggle({ story }: { story: Story }) {
  const { setStorySchedule } = useStoryEngine();
  const [busy, setBusy] = useState(false);
  const [weekday, setWeekday] = useState("");
  const [date, setDate] = useState("");
  const [asking, setAsking] = useState(false);
  const on = Boolean(story.experiments?.schedule);
  const needsDate = Boolean(story.money?.recurring.some((r) => r.schedule && (r.schedule.kind === "monthly" || (r.schedule.kind === "once" && r.schedule.date))));

  const start = async () => {
    setBusy(true);
    try {
      const parsedDate = parseCalendarDate(date);
      const day = parseWeekday(weekday);
      await setStorySchedule(story.id, true, { ...(day !== undefined && !parsedDate?.year ? { weekday: day } : {}), ...(parsedDate ? { date: parsedDate } : {}) });
      setAsking(false);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rounded-[10px] border border-divider/40 bg-panel-muted/30 p-3 space-y-2.5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="text-[13px] font-semibold text-ink">Story Schedule</div>
          <div className="mt-0.5 text-[11px] leading-snug text-ink-muted">
            Keeps track of what day it is in the story, and moves on when the story does ("It's now Thursday", "three days later"). Scheduled payments go through when their day comes, and threads and bets with a day show as due. A calendar button on the bottom bar shows what's coming up. Turns that mention days or time passing cost a small extra AI call.
          </div>
        </div>
        <Switch
          on={on}
          label="Story Schedule"
          disabled={busy}
          onToggle={() => {
            if (on) void setStorySchedule(story.id, false);
            else if (story.schedule) void setStorySchedule(story.id, true);
            else setAsking((value) => !value);
          }}
        />
      </div>
      {asking && !on ? (
        <div className="space-y-2 rounded-[8px] border border-divider/40 bg-panel-muted/20 p-2.5">
          <div className="text-[11px] text-ink-muted">
            What day is it in the story right now? Leave blank what the story hasn't said; it'll pick it up when it does.
            {needsDate ? " Monthly and dated payments need a date to run." : ""}
          </div>
          <div className="flex gap-2">
            <select className="min-w-0 flex-1 rounded-[6px] border border-divider/50 bg-panel px-2 py-1.5 text-[12px] text-ink" value={weekday} onChange={(e) => setWeekday(e.target.value)}>
              <option value="">Day of the week…</option>
              {WEEKDAYS.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
            <input className="min-w-0 flex-1 rounded-[6px] border border-divider/50 bg-panel px-2 py-1.5 text-[12px] text-ink" placeholder="Date, e.g. 22 June" value={date} onChange={(e) => setDate(e.target.value)} />
          </div>
          {date.trim() && !parseCalendarDate(date) ? <div className="text-[11px] text-rose-300">Couldn't read that date. Try "22 June" or "22 June 2026".</div> : null}
          <div className="flex justify-end gap-2">
            <button type="button" className="rounded-[6px] px-3 py-1.5 text-[12px] text-ink-muted hover:text-ink" onClick={() => setAsking(false)}>
              Cancel
            </button>
            <button type="button" disabled={busy || Boolean(date.trim() && !parseCalendarDate(date))} className="rounded-[6px] bg-accent/80 px-3 py-1.5 text-[12px] font-semibold text-white disabled:opacity-50" onClick={() => void start()}>
              Switch on
            </button>
          </div>
        </div>
      ) : null}
      {on && story.schedule ? (
        <div className="text-[11px] text-ink-muted">Today in the story: {describeDay(currentCalendar(story.schedule))}. Change it from the calendar button.</div>
      ) : null}
      {!on && story.schedule && !asking ? <div className="text-[10px] text-ink-muted">Switched off. The calendar is kept if you turn it back on.</div> : null}
    </div>
  );
}

type CurrencyKind = "symbol" | "named" | "coins";
type CurrencyPatch = Partial<Pick<StoryMoneyState, "currencySymbol" | "currencyName" | "currencyNameSingular" | "wholeNumbers" | "denominations">>;

const smallInput =
  "h-8 rounded-[6px] border border-divider/60 bg-panel px-2 text-[12px] text-ink placeholder:text-ink-muted/60 focus:border-accent focus:outline-none";

function CurrencyEditor({ money, onChange }: { money: StoryMoneyState; onChange: (patch: CurrencyPatch) => void }) {
  const initialKind: CurrencyKind = activeDenominations(money) ? "coins" : money.currencyName?.trim() ? "named" : "symbol";
  const [kind, setKind] = useState<CurrencyKind>(initialKind);
  const [coins, setCoins] = useState<StoryCurrencyDenomination[]>(
    money.denominations?.length ? money.denominations : [{ name: "", per: 10 }, { name: "" }],
  );
  const hasHistory = money.ledger.length > 0 || money.wallets.some((wallet) => wallet.balance !== 0);

  const chooseKind = (next: CurrencyKind) => {
    setKind(next);
    if (next === "symbol") onChange({ currencyName: undefined, currencyNameSingular: undefined, denominations: undefined, wholeNumbers: undefined });
    if (next === "named") onChange({ denominations: undefined });
    if (next === "coins") onChange({ currencyName: undefined, currencyNameSingular: undefined, denominations: coins.filter((c) => c.name.trim()).length >= 2 ? coins : undefined });
  };

  const saveCoins = (next: StoryCurrencyDenomination[]) => {
    setCoins(next);
    const valid = next.filter((coin) => coin.name.trim());
    onChange({ denominations: valid.length >= 2 ? valid.map((coin) => ({ ...coin, name: coin.name.trim(), singular: coin.singular?.trim() || undefined })) : undefined });
  };

  const preview = formatMoney(kind === "coins" ? 1234 : 1234.5, money);

  return (
    <div className="space-y-2.5 border-t border-divider/30 pt-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-semibold text-ink-soft">Currency</span>
        <span className="text-[11px] text-ink-muted">
          Looks like: <span className="text-ink">{preview}</span>
        </span>
      </div>
      <div className="flex overflow-hidden rounded-[7px] border border-divider/60 text-[11px]">
        {([
          ["symbol", "Symbol"],
          ["named", "Named"],
          ["coins", "Several coins"],
        ] as const).map(([value, label]) => (
          <button
            key={value}
            type="button"
            onClick={() => chooseKind(value)}
            className={cn("flex-1 px-2 py-1.5 transition", kind === value ? "bg-accent/20 text-ink" : "text-ink-muted hover:bg-panel-muted/40")}
          >
            {label}
          </button>
        ))}
      </div>

      {kind === "symbol" ? (
        <div className="flex flex-wrap items-center gap-1.5">
          {SYMBOLS.map((symbol) => (
            <button
              key={symbol}
              type="button"
              onClick={() => onChange({ currencySymbol: symbol })}
              className={cn(
                "h-8 min-w-8 rounded-[6px] border px-2 text-[13px] transition",
                money.currencySymbol === symbol ? "border-accent/60 bg-accent/15 text-ink" : "border-divider/60 text-ink-muted hover:bg-panel-muted/50",
              )}
            >
              {symbol}
            </button>
          ))}
          <input
            aria-label="Custom currency symbol"
            className={cn(smallInput, "w-20")}
            placeholder="Other"
            defaultValue={SYMBOLS.includes(money.currencySymbol) ? "" : money.currencySymbol}
            onBlur={(event) => event.target.value.trim() && onChange({ currencySymbol: event.target.value.trim().slice(0, 4) })}
          />
        </div>
      ) : null}

      {kind === "named" ? (
        <div className="space-y-2">
          <div className="grid grid-cols-2 gap-2">
            <input
              aria-label="Currency name"
              className={smallInput}
              placeholder="Name, e.g. Septims"
              defaultValue={money.currencyName ?? ""}
              onBlur={(event) => onChange({ currencyName: event.target.value.trim() || undefined })}
            />
            <input
              aria-label="Currency name for one"
              className={smallInput}
              placeholder="For one, e.g. Septim"
              defaultValue={money.currencyNameSingular ?? ""}
              onBlur={(event) => onChange({ currencyNameSingular: event.target.value.trim() || undefined })}
            />
          </div>
          <label className="flex items-center gap-2 text-[11px] text-ink-muted">
            <input type="checkbox" checked={Boolean(money.wholeNumbers)} onChange={(event) => onChange({ wholeNumbers: event.target.checked || undefined })} />
            Whole numbers only (no pence or cents)
          </label>
        </div>
      ) : null}

      {kind === "coins" ? (
        <div className="space-y-2">
          <div className="flex flex-wrap gap-1.5">
            {CURRENCY_PRESETS.map((preset) => (
              <button
                key={preset.label}
                type="button"
                onClick={() => saveCoins(preset.denominations.map((coin) => ({ ...coin })))}
                className="rounded-full border border-divider/60 px-2.5 py-1 text-[11px] text-ink-muted transition hover:bg-panel-muted/50 hover:text-ink"
              >
                {preset.label}
              </button>
            ))}
          </div>
          <p className="text-[10px] text-ink-muted">Biggest coin first. Each one says how many of the next coin down it's worth.</p>
          {coins.map((coin, index) => (
            <div key={index} className="space-y-1">
              <div className="flex items-center gap-1.5">
                <input
                  aria-label={`Coin ${index + 1} name`}
                  className={cn(smallInput, "min-w-0 flex-1")}
                  placeholder={index === 0 ? "e.g. Galleons" : "e.g. Sickles"}
                  value={coin.name}
                  onChange={(event) => setCoins(coins.map((c, i) => (i === index ? { ...c, name: event.target.value } : c)))}
                  onBlur={() => saveCoins(coins)}
                />
                <input
                  aria-label={`Coin ${index + 1} name for one`}
                  className={cn(smallInput, "min-w-0 flex-1")}
                  placeholder="For one (optional)"
                  value={coin.singular ?? ""}
                  onChange={(event) => setCoins(coins.map((c, i) => (i === index ? { ...c, singular: event.target.value } : c)))}
                  onBlur={() => saveCoins(coins)}
                />
                {coins.length > 2 ? (
                  <button
                    type="button"
                    aria-label={`Remove ${coin.name || "coin"}`}
                    onClick={() => saveCoins(coins.filter((_, i) => i !== index))}
                    className="h-8 shrink-0 rounded-[6px] px-2 text-[12px] text-ink-muted hover:bg-rose-500/10 hover:text-rose-300"
                  >
                    ✕
                  </button>
                ) : null}
              </div>
              {index < coins.length - 1 ? (
                <div className="flex items-center gap-1.5 pl-1 text-[11px] text-ink-muted">
                  <span>1 {coin.singular?.trim() || coin.name.trim() || "of these"} =</span>
                  <input
                    aria-label={`How many ${coins[index + 1]!.name || "of the next coin"} in one ${coin.singular || coin.name || "coin"}`}
                    className={cn(smallInput, "h-7 w-16")}
                    inputMode="numeric"
                    value={coin.per ?? ""}
                    onChange={(event) => setCoins(coins.map((c, i) => (i === index ? { ...c, per: Math.max(1, Math.round(Number(event.target.value) || 0)) || undefined } : c)))}
                    onBlur={() => saveCoins(coins)}
                  />
                  <span>{coins[index + 1]!.name.trim() || "of the next coin"}</span>
                </div>
              ) : null}
            </div>
          ))}
          <button
            type="button"
            onClick={() => setCoins([...coins.map((c, i) => (i === coins.length - 1 ? { ...c, per: c.per ?? 10 } : c)), { name: "" }])}
            className="text-[11px] font-medium text-accent-soft hover:text-accent"
          >
            + Add a smaller coin
          </button>
          {activeDenominations(money) ? <p className="text-[10px] text-ink-muted">{describeExchange(money)}</p> : null}
        </div>
      ) : null}

      {hasHistory ? (
        <p className="text-[10px] leading-snug text-amber-200/80">
          Changing the currency doesn't convert balances you already have. Set them again in the money panel if needed.
        </p>
      ) : null}
    </div>
  );
}

const RPG_SYSTEMS: Array<{ key: "sheet" | "resources" | "inventory"; title: string; blurb: string }> = [
  {
    key: "sheet",
    title: "Character sheet",
    blurb: "Attributes, skills, levels and XP for the party. With Dice on, the roll bonus is worked out from the sheet (Strength +2, Athletics +1) instead of guessed. XP comes from real milestones; each level-up you pick a boost.",
  },
  {
    key: "resources",
    title: "Health and resources",
    blurb: "Health plus stamina, magicka or energy for the party. Dice failures that could hurt cost health (armour softens it), spells and exertion spend the rest, potions and rest bring it back.",
  },
  {
    key: "inventory",
    title: "Inventory",
    blurb: "What the party carries and stores, with quantities, equipped gear and effects (a healing potion restores 25 health). Using, finding, buying and losing things in the story updates it. The party's carried belongings live here instead of in Belongings.",
  },
];

/** RPG: three switches; the first one on asks for a starting template. */
function StoryRpgToggles({ story }: { story: Story }) {
  const { setStoryRpgSystem } = useStoryEngine();
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<"sheet" | "resources" | "inventory" | null>(null);
  const [template, setTemplate] = useState("fantasy");

  const turn = async (key: "sheet" | "resources" | "inventory", on: boolean) => {
    setBusy(true);
    try {
      await setStoryRpgSystem(story.id, key, on, template);
      setPending(null);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rounded-[10px] border border-divider/40 bg-panel-muted/30 p-3 space-y-3">
      <div>
        <div className="text-[13px] font-semibold text-ink">RPG</div>
        <div className="mt-0.5 text-[11px] leading-snug text-ink-muted">
          For stories you want to play more like a tabletop RPG. Only the party (you and companions you add) gets numbers; everyone else stays story. Each part is separate. A character button on the bottom bar opens the sheet and inventory. Exchanges that mention items, injuries, magic or rewards cost a small extra AI call.
        </div>
      </div>
      {RPG_SYSTEMS.map((system) => {
        const on = Boolean(story.experiments?.[system.key]);
        return (
          <div key={system.key} className="space-y-2">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="text-[12px] font-semibold text-ink">{system.title}</div>
                <div className="mt-0.5 text-[11px] leading-snug text-ink-muted">{system.blurb}</div>
              </div>
              <Switch
                on={on}
                label={system.title}
                disabled={busy}
                onToggle={() => {
                  if (on) void turn(system.key, false);
                  else if (story.rpg) void turn(system.key, true);
                  else setPending((value) => (value === system.key ? null : system.key));
                }}
              />
            </div>
            {pending === system.key && !story.rpg ? (
              <div className="space-y-2 rounded-[8px] border border-divider/40 bg-panel-muted/20 p-2.5">
                <div className="text-[11px] text-ink-muted">Start from a template (you can rename, add and remove everything after):</div>
                <select className="w-full rounded-[6px] border border-divider/50 bg-panel px-2 py-1.5 text-[12px] text-ink" value={template} onChange={(e) => setTemplate(e.target.value)}>
                  {Object.entries(RPG_TEMPLATES).map(([key, value]) => (
                    <option key={key} value={key}>
                      {value.label}
                      {value.attributes.length ? ` (${value.attributes.join(", ")})` : ""}
                    </option>
                  ))}
                </select>
                <div className="flex justify-end gap-2">
                  <button type="button" className="rounded-[6px] px-3 py-1.5 text-[12px] text-ink-muted hover:text-ink" onClick={() => setPending(null)}>
                    Cancel
                  </button>
                  <button type="button" disabled={busy} className="rounded-[6px] bg-accent/80 px-3 py-1.5 text-[12px] font-semibold text-white disabled:opacity-50" onClick={() => void turn(system.key, true)}>
                    Switch on
                  </button>
                </div>
              </div>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}
