import { useState, type ReactNode } from "react";
import type { QuickSetupDraft, QuickSetupLocation, QuickSetupItem, QuickSetupRecurring } from "../../lib/storyQuickSetup";
import { MONTHS, WEEKDAYS, describePaymentSchedule, formatCalendarDate } from "../../lib/storySchedule";
import type { StoryPaymentSchedule } from "../../types/models";

const box =
  "w-full rounded-[6px] border border-divider/60 bg-panel px-2 py-1.5 text-[12px] text-ink placeholder:text-ink-muted/70 focus:border-accent focus:outline-none focus:ring-1 focus:ring-accent";
const heading = "text-[10px] font-bold uppercase tracking-[0.2em] text-ink-muted";
const linkButton = "text-[11px] text-accent-soft hover:underline";

const num = (value: string) => {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
};

function Small({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block space-y-1">
      <span className="text-[10px] uppercase tracking-[0.14em] text-ink-muted">{label}</span>
      {children}
    </label>
  );
}

function Section({ title, onAdd, addLabel, children }: { title: string; onAdd?: () => void; addLabel?: string; children: ReactNode }) {
  return (
    <div>
      <div className="flex items-center justify-between gap-2">
        <div className={heading}>{title}</div>
        {onAdd ? (
          <button type="button" className={linkButton} onClick={onAdd}>
            {addLabel ?? "Add"}
          </button>
        ) : null}
      </div>
      <div className="mt-2 space-y-2">{children}</div>
    </div>
  );
}

function Row(props: { checked: boolean; onCheck: () => void; title: ReactNode; detail?: ReactNode; editing: boolean; onEdit: () => void; onRemove: () => void; children?: ReactNode }) {
  return (
    <div className="rounded-[8px] border border-divider/40 px-2.5 py-2">
      <div className="flex items-start gap-2.5">
        <input type="checkbox" className="mt-1" checked={props.checked} onChange={props.onCheck} aria-label="Keep" />
        <div className="min-w-0 flex-1">
          <div className="text-ink">{props.title}</div>
          {props.detail && !props.editing ? <div className="text-ink-muted">{props.detail}</div> : null}
        </div>
        <button type="button" className={linkButton} onClick={props.onEdit}>
          {props.editing ? "Done" : "Edit"}
        </button>
        <button type="button" className="text-[11px] text-ink-muted hover:text-rose-200" onClick={props.onRemove}>
          Remove
        </button>
      </div>
      {props.editing ? <div className="mt-2 space-y-2 pl-6">{props.children}</div> : null}
    </div>
  );
}

function ScheduleInput({ value, onChange }: { value: StoryPaymentSchedule | undefined; onChange: (next: StoryPaymentSchedule | undefined) => void }) {
  const kind = !value ? "none" : value.kind === "weekly" ? (value.everyWeeks === 2 ? "fortnightly" : "weekly") : value.kind;
  return (
    <div className="flex flex-wrap gap-2">
      <select
        className={`${box} w-auto`}
        value={kind}
        onChange={(event) => {
          const next = event.target.value;
          if (next === "none") onChange(undefined);
          else if (next === "weekly") onChange({ kind: "weekly", weekday: 4, everyWeeks: 1 });
          else if (next === "fortnightly") onChange({ kind: "weekly", weekday: 4, everyWeeks: 2, startDay: 0 });
          else if (next === "monthly") onChange({ kind: "monthly", dayOfMonth: 1 });
          else onChange({ kind: "once", date: { month: 1, day: 1 } });
        }}
      >
        <option value="none">When the story says</option>
        <option value="weekly">Every week</option>
        <option value="fortnightly">Every two weeks</option>
        <option value="monthly">Every month</option>
        <option value="once">Once</option>
      </select>
      {value?.kind === "weekly" ? (
        <select className={`${box} w-auto`} value={value.weekday} onChange={(event) => onChange({ ...value, weekday: Number(event.target.value) })}>
          {WEEKDAYS.map((day, at) => (
            <option key={day} value={at}>
              on {day}
            </option>
          ))}
        </select>
      ) : null}
      {value?.kind === "monthly" ? (
        <input
          className={`${box} w-20`}
          type="number"
          min={1}
          max={31}
          value={value.dayOfMonth}
          onChange={(event) => onChange({ kind: "monthly", dayOfMonth: Math.min(31, Math.max(1, Math.round(num(event.target.value)))) })}
          aria-label="Day of the month"
        />
      ) : null}
      {value?.kind === "once" ? (
        <DateInput value={value.date ?? { month: 1, day: 1 }} onChange={(date) => onChange({ kind: "once", date })} />
      ) : null}
    </div>
  );
}

function DateInput({ value, onChange }: { value: { month: number; day: number; year?: number }; onChange: (next: { month: number; day: number; year?: number }) => void }) {
  return (
    <span className="flex gap-2">
      <input
        className={`${box} w-16`}
        type="number"
        min={1}
        max={31}
        value={value.day}
        onChange={(event) => onChange({ ...value, day: Math.min(31, Math.max(1, Math.round(num(event.target.value)))) })}
        aria-label="Day"
      />
      <select className={`${box} w-auto`} value={value.month} onChange={(event) => onChange({ ...value, month: Number(event.target.value) })} aria-label="Month">
        {MONTHS.map((month, at) => (
          <option key={month} value={at + 1}>
            {month}
          </option>
        ))}
      </select>
      <input
        className={`${box} w-20`}
        type="number"
        placeholder="Year"
        value={value.year ?? ""}
        onChange={(event) => {
          const year = Math.round(num(event.target.value));
          const { year: _old, ...rest } = value;
          onChange(event.target.value && year > 0 ? { ...rest, year } : rest);
        }}
        aria-label="Year (optional)"
      />
    </span>
  );
}

/**
 * Everything in a Quick Setup, ticked and editable by hand: places and rooms, belongings,
 * money, the start day and the RPG party (kept or dropped per member). Used for the new
 * story's setup and for templates.
 */
export function SetupEditor({ setup, onChange, playerName }: { setup: QuickSetupDraft; onChange: (next: QuickSetupDraft) => void; playerName: string }) {
  const [open, setOpen] = useState<string | null>(null);
  const toggleOpen = (key: string) => setOpen((current) => (current === key ? null : key));

  const setLocation = (at: number, next: QuickSetupLocation) => onChange({ ...setup, locations: setup.locations.map((l, i) => (i === at ? next : l)) });
  const setItem = (at: number, next: QuickSetupItem) => onChange({ ...setup, items: setup.items.map((l, i) => (i === at ? next : l)) });
  const money = setup.money;
  const setMoney = (patch: Partial<NonNullable<QuickSetupDraft["money"]>>) => money && onChange({ ...setup, money: { ...money, ...patch } });
  const setPayment = (at: number, next: QuickSetupRecurring) => money && setMoney({ recurring: money.recurring.map((r, i) => (i === at ? next : r)) });
  const fmt = (n: number) => `${money?.currencyName ? "" : money?.currencySymbol ?? ""}${Math.abs(n).toLocaleString()}${money?.currencyName ? ` ${money.currencyName}` : ""}`;
  const walletNames = money?.wallets.map((w) => w.name) ?? [];

  return (
    <div
      className="space-y-5 text-sm"
      onKeyDown={(event) => {
        // Enter in a field mustn't submit the New Story form around it.
        if (event.key === "Enter" && (event.target as HTMLElement).tagName === "INPUT") event.preventDefault();
      }}
    >
      <Section
        title="Places"
        onAdd={() => {
          onChange({ ...setup, locations: [...setup.locations, { name: "New place", description: "", associations: [], rooms: [], keep: true }] });
          setOpen(`l${setup.locations.length}`);
        }}
        addLabel="Add a place"
      >
        {setup.locations.map((place, at) => (
          <Row
            key={`l${at}`}
            checked={place.keep}
            onCheck={() => setLocation(at, { ...place, keep: !place.keep })}
            title={
              <>
                <span className="font-semibold">{place.name}</span>
                {place.kind ? <span className="text-ink-muted"> · {place.kind}</span> : null}
              </>
            }
            detail={
              <>
                {place.description ? <span className="block">{place.description}</span> : null}
                {place.rooms.length ? <span className="block text-xs">Rooms: {place.rooms.map((r) => r.name).join(", ")}</span> : null}
              </>
            }
            editing={open === `l${at}`}
            onEdit={() => toggleOpen(`l${at}`)}
            onRemove={() => onChange({ ...setup, locations: setup.locations.filter((_, i) => i !== at) })}
          >
            <div className="grid gap-2 sm:grid-cols-[1fr_10rem]">
              <Small label="Name">
                <input className={box} value={place.name} onChange={(event) => setLocation(at, { ...place, name: event.target.value })} />
              </Small>
              <Small label="Kind">
                <input className={box} value={place.kind ?? ""} placeholder="home, workplace…" onChange={(event) => {
                  const { kind: _kind, ...rest } = place;
                  setLocation(at, event.target.value ? { ...rest, kind: event.target.value } : rest);
                }} />
              </Small>
            </div>
            <Small label="Description">
              <textarea className={box} rows={3} value={place.description} onChange={(event) => setLocation(at, { ...place, description: event.target.value })} />
            </Small>
            <Small label="Who and how (one per line)">
              <textarea
                className={box}
                rows={2}
                value={place.associations.join("\n")}
                onChange={(event) => setLocation(at, { ...place, associations: event.target.value.split("\n") })}
                onBlur={() => setLocation(at, { ...place, associations: place.associations.map((a) => a.trim()).filter(Boolean) })}
              />
            </Small>
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[10px] uppercase tracking-[0.14em] text-ink-muted">Rooms</span>
                <button type="button" className={linkButton} onClick={() => setLocation(at, { ...place, rooms: [...place.rooms, { name: "New room", description: "" }] })}>
                  Add a room
                </button>
              </div>
              {place.rooms.map((room, roomAt) => {
                const setRoom = (next: typeof room) => setLocation(at, { ...place, rooms: place.rooms.map((r, i) => (i === roomAt ? next : r)) });
                return (
                  <div key={`r${roomAt}`} className="space-y-1.5 rounded-[6px] border border-divider/30 p-2">
                    <div className="grid gap-2 sm:grid-cols-[1fr_10rem_auto]">
                      <input className={box} value={room.name} aria-label="Room name" onChange={(event) => setRoom({ ...room, name: event.target.value })} />
                      <input className={box} value={room.owner ?? ""} placeholder="Whose (optional)" aria-label="Whose room" onChange={(event) => {
                        const { owner: _owner, ...rest } = room;
                        setRoom(event.target.value ? { ...rest, owner: event.target.value } : rest);
                      }} />
                      <button type="button" className="text-[11px] text-ink-muted hover:text-rose-200" onClick={() => setLocation(at, { ...place, rooms: place.rooms.filter((_, i) => i !== roomAt) })}>
                        Remove
                      </button>
                    </div>
                    <textarea className={box} rows={2} value={room.description} placeholder="What's in it" aria-label="Room description" onChange={(event) => setRoom({ ...room, description: event.target.value })} />
                  </div>
                );
              })}
            </div>
          </Row>
        ))}
        {!setup.locations.length ? <p className="text-xs text-ink-muted">None.</p> : null}
      </Section>

      <Section
        title="Belongings"
        onAdd={() => {
          onChange({ ...setup, items: [...setup.items, { name: "New belonging", description: "", keep: true }] });
          setOpen(`i${setup.items.length}`);
        }}
        addLabel="Add a belonging"
      >
        {setup.items.map((item, at) => (
          <Row
            key={`i${at}`}
            checked={item.keep}
            onCheck={() => setItem(at, { ...item, keep: !item.keep })}
            title={
              <>
                <span className="font-semibold">{item.name}</span>
                {item.whereabouts ? <span className="text-ink-muted"> · {item.whereabouts}</span> : null}
              </>
            }
            detail={item.description || undefined}
            editing={open === `i${at}`}
            onEdit={() => toggleOpen(`i${at}`)}
            onRemove={() => onChange({ ...setup, items: setup.items.filter((_, i) => i !== at) })}
          >
            <div className="grid gap-2 sm:grid-cols-2">
              <Small label="Name">
                <input className={box} value={item.name} onChange={(event) => setItem(at, { ...item, name: event.target.value })} />
              </Small>
              <Small label="Whose">
                <input className={box} value={item.owner ?? ""} onChange={(event) => {
                  const { owner: _owner, ...rest } = item;
                  setItem(at, event.target.value ? { ...rest, owner: event.target.value } : rest);
                }} />
              </Small>
            </div>
            <Small label="Where it starts">
              <input className={box} value={item.whereabouts ?? ""} onChange={(event) => {
                const { whereabouts: _w, ...rest } = item;
                setItem(at, event.target.value ? { ...rest, whereabouts: event.target.value } : rest);
              }} />
            </Small>
            <Small label="Description">
              <textarea className={box} rows={2} value={item.description} onChange={(event) => setItem(at, { ...item, description: event.target.value })} />
            </Small>
          </Row>
        ))}
        {!setup.items.length ? <p className="text-xs text-ink-muted">None.</p> : null}
      </Section>

      <Section
        title="Money"
        onAdd={
          money
            ? undefined
            : () => {
                onChange({ ...setup, money: { currencySymbol: "£", wallets: [{ name: playerName, balance: 0, isPlayer: true }], recurring: [], prices: [], keep: true } });
                setOpen("money");
              }
        }
        addLabel="Add money"
      >
        {money ? (
          <Row
            checked={money.keep}
            onCheck={() => setMoney({ keep: !money.keep })}
            title="Switch money on"
            detail={
              <>
                {money.wallets.map((w, at) => (
                  <span key={`w${at}`} className="block">
                    {w.name}
                    {w.isPlayer ? " (player)" : ""}: {w.balance < 0 ? "−" : ""}
                    {fmt(w.balance)}
                  </span>
                ))}
                {money.recurring.map((r, at) => (
                  <span key={`r${at}`} className="block">
                    {r.label}: {r.to ? `${fmt(r.amount)} from ${r.wallet} to ${r.to}` : `${r.amount < 0 ? "pays out" : "pays in"} ${fmt(r.amount)} (${r.wallet})`}
                    {r.schedule ? `, ${describePaymentSchedule(r.schedule)}` : ""}
                  </span>
                ))}
                {money.prices.map((p, at) => (
                  <span key={`p${at}`} className="block">
                    Usual price: {p.label}, {fmt(p.amount)}
                  </span>
                ))}
              </>
            }
            editing={open === "money"}
            onEdit={() => toggleOpen("money")}
            onRemove={() => onChange({ ...setup, money: null })}
          >
            <div className="grid grid-cols-2 gap-2">
              <Small label="Symbol">
                <input className={box} value={money.currencySymbol ?? ""} placeholder="£" onChange={(event) => setMoney({ currencySymbol: event.target.value })} />
              </Small>
              <Small label="Or a named currency">
                <input className={box} value={money.currencyName ?? ""} placeholder="Septims" onChange={(event) => setMoney({ currencyName: event.target.value || undefined })} />
              </Small>
            </div>

            <div className="flex items-center justify-between">
              <span className="text-[10px] uppercase tracking-[0.14em] text-ink-muted">Wallets</span>
              <button type="button" className={linkButton} onClick={() => setMoney({ wallets: [...money.wallets, { name: "New wallet", balance: 0, isPlayer: false }] })}>
                Add a wallet
              </button>
            </div>
            {money.wallets.map((wallet, at) => (
              <div key={`w${at}`} className="flex flex-wrap items-center gap-2">
                <input className={`${box} min-w-[9rem] flex-1`} value={wallet.name} aria-label="Wallet name" onChange={(event) => setMoney({ wallets: money.wallets.map((w, i) => (i === at ? { ...w, name: event.target.value } : w)) })} />
                <input className={`${box} w-28`} type="number" value={wallet.balance} aria-label="Starting balance" onChange={(event) => setMoney({ wallets: money.wallets.map((w, i) => (i === at ? { ...w, balance: num(event.target.value) } : w)) })} />
                <label className="flex items-center gap-1 text-[11px] text-ink-muted">
                  <input type="radio" checked={wallet.isPlayer} onChange={() => setMoney({ wallets: money.wallets.map((w, i) => ({ ...w, isPlayer: i === at })) })} />
                  Player
                </label>
                <button type="button" className="text-[11px] text-ink-muted hover:text-rose-200" onClick={() => setMoney({ wallets: money.wallets.filter((_, i) => i !== at) })}>
                  Remove
                </button>
              </div>
            ))}

            <div className="flex items-center justify-between">
              <span className="text-[10px] uppercase tracking-[0.14em] text-ink-muted">Regular payments</span>
              <button
                type="button"
                className={linkButton}
                onClick={() => setMoney({ recurring: [...money.recurring, { wallet: walletNames[0] ?? playerName, label: "New payment", amount: -10 }] })}
              >
                Add a payment
              </button>
            </div>
            {money.recurring.map((payment, at) => {
              const direction = payment.to ? "transfer" : payment.amount < 0 ? "out" : "in";
              const size = Math.abs(payment.amount);
              return (
                <div key={`r${at}`} className="space-y-1.5 rounded-[6px] border border-divider/30 p-2">
                  <div className="grid gap-2 sm:grid-cols-[1fr_7rem_auto]">
                    <input className={box} value={payment.label} aria-label="What it's for" onChange={(event) => setPayment(at, { ...payment, label: event.target.value })} />
                    <input className={box} type="number" min={0} value={size} aria-label="Amount" onChange={(event) => setPayment(at, { ...payment, amount: direction === "in" ? Math.abs(num(event.target.value)) : -Math.abs(num(event.target.value)) })} />
                    <button type="button" className="text-[11px] text-ink-muted hover:text-rose-200" onClick={() => setMoney({ recurring: money.recurring.filter((_, i) => i !== at) })}>
                      Remove
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <select
                      className={`${box} w-auto`}
                      value={direction}
                      aria-label="Direction"
                      onChange={(event) => {
                        const next = event.target.value;
                        const { to: _to, ...rest } = payment;
                        if (next === "in") setPayment(at, { ...rest, amount: size });
                        else if (next === "out") setPayment(at, { ...rest, amount: -size });
                        else setPayment(at, { ...rest, amount: -size, to: walletNames.find((n) => n !== payment.wallet) ?? "" });
                      }}
                    >
                      <option value="in">Pays into</option>
                      <option value="out">Pays out of</option>
                      <option value="transfer">Moves from</option>
                    </select>
                    <select className={`${box} w-auto`} value={payment.wallet} aria-label="Wallet" onChange={(event) => setPayment(at, { ...payment, wallet: event.target.value })}>
                      {[...new Set([payment.wallet, ...walletNames])].map((name) => (
                        <option key={name} value={name}>
                          {name}
                        </option>
                      ))}
                    </select>
                    {direction === "transfer" ? (
                      <select className={`${box} w-auto`} value={payment.to} aria-label="To" onChange={(event) => setPayment(at, { ...payment, to: event.target.value })}>
                        {[...new Set([payment.to ?? "", ...walletNames])].map((name) => (
                          <option key={name} value={name}>
                            to {name || "…"}
                          </option>
                        ))}
                      </select>
                    ) : null}
                  </div>
                  <ScheduleInput
                    value={payment.schedule}
                    onChange={(schedule) => {
                      const { schedule: _old, ...rest } = payment;
                      setPayment(at, schedule ? { ...rest, schedule } : rest);
                    }}
                  />
                </div>
              );
            })}

            <div className="flex items-center justify-between">
              <span className="text-[10px] uppercase tracking-[0.14em] text-ink-muted">Usual prices</span>
              <button type="button" className={linkButton} onClick={() => setMoney({ prices: [...money.prices, { label: "New price", amount: 1 }] })}>
                Add a price
              </button>
            </div>
            {money.prices.map((price, at) => (
              <div key={`p${at}`} className="flex flex-wrap items-center gap-2">
                <input className={`${box} min-w-[9rem] flex-1`} value={price.label} aria-label="What" onChange={(event) => setMoney({ prices: money.prices.map((p, i) => (i === at ? { ...p, label: event.target.value } : p)) })} />
                <input className={`${box} w-28`} type="number" min={0} value={price.amount} aria-label="Price" onChange={(event) => setMoney({ prices: money.prices.map((p, i) => (i === at ? { ...p, amount: Math.abs(num(event.target.value)) } : p)) })} />
                <button type="button" className="text-[11px] text-ink-muted hover:text-rose-200" onClick={() => setMoney({ prices: money.prices.filter((_, i) => i !== at) })}>
                  Remove
                </button>
              </div>
            ))}
          </Row>
        ) : (
          <p className="text-xs text-ink-muted">Off.</p>
        )}
      </Section>

      <Section
        title="Start day (Story Schedule)"
        onAdd={setup.start ? undefined : () => onChange({ ...setup, start: { weekday: 0, keep: true } })}
        addLabel="Add a start day"
      >
        {setup.start ? (
          <Row
            checked={setup.start.keep}
            onCheck={() => onChange({ ...setup, start: { ...setup.start!, keep: !setup.start!.keep } })}
            title={
              <>
                Switch it on, starting on{" "}
                {setup.start.date ? formatCalendarDate(setup.start.date, { weekday: setup.start.weekday }) : WEEKDAYS[setup.start.weekday ?? 0]}
              </>
            }
            editing={open === "start"}
            onEdit={() => toggleOpen("start")}
            onRemove={() => onChange({ ...setup, start: null })}
          >
            <div className="flex flex-wrap items-center gap-2">
              <select
                className={`${box} w-auto`}
                value={setup.start.weekday ?? ""}
                aria-label="Weekday"
                onChange={(event) => {
                  const { weekday: _w, ...rest } = setup.start!;
                  onChange({ ...setup, start: event.target.value === "" ? rest : { ...rest, weekday: Number(event.target.value) } });
                }}
              >
                <option value="">Any weekday</option>
                {WEEKDAYS.map((day, at) => (
                  <option key={day} value={at}>
                    {day}
                  </option>
                ))}
              </select>
              {setup.start.date ? (
                <>
                  <DateInput value={setup.start.date} onChange={(date) => onChange({ ...setup, start: { ...setup.start!, date } })} />
                  <button type="button" className={linkButton} onClick={() => {
                    const { date: _d, ...rest } = setup.start!;
                    onChange({ ...setup, start: rest });
                  }}>
                    No date
                  </button>
                </>
              ) : (
                <button type="button" className={linkButton} onClick={() => onChange({ ...setup, start: { ...setup.start!, date: { month: 1, day: 1 } } })}>
                  Add a date
                </button>
              )}
            </div>
          </Row>
        ) : (
          <p className="text-xs text-ink-muted">Not set.</p>
        )}
      </Section>

      {setup.rpg ? (
        <Section title="RPG party">
          <Row
            checked={setup.rpg.keep}
            onCheck={() => onChange({ ...setup, rpg: { ...setup.rpg!, keep: !setup.rpg!.keep } })}
            title={<>Switch RPG on ({setup.rpg.template})</>}
            detail={setup.rpg.party.map((m) => m.name).join(", ")}
            editing={open === "rpg"}
            onEdit={() => toggleOpen("rpg")}
            onRemove={() => onChange({ ...setup, rpg: null })}
          >
            <p className="text-xs text-ink-muted">The first member becomes the player character. Stats and gear can be changed in the party drawer once the story exists.</p>
            {setup.rpg.party.map((member, at) => (
              <div key={`m${at}`} className="flex items-start justify-between gap-2 text-ink-muted">
                <span>
                  <span className="text-ink">{member.name}</span>
                  {at === 0 ? " (player)" : ""}
                  {Object.keys(member.attributes).length ? ` · ${Object.entries(member.attributes).map(([k, v]) => `${k} ${v >= 0 ? "+" : ""}${v}`).join(", ")}` : ""}
                  {member.inventory.length ? ` · ${member.inventory.map((i) => `${i.name}${i.quantity > 1 ? ` ×${i.quantity}` : ""}`).join(", ")}` : ""}
                </span>
                <button
                  type="button"
                  className="text-[11px] text-ink-muted hover:text-rose-200"
                  onClick={() => onChange({ ...setup, rpg: { ...setup.rpg!, party: setup.rpg!.party.filter((_, i) => i !== at) } })}
                >
                  Remove
                </button>
              </div>
            ))}
          </Row>
        </Section>
      ) : null}
    </div>
  );
}
