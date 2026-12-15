import { WEEKDAYS, describePaymentSchedule, formatCalendarDate } from "../../lib/storySchedule";
import { useState } from "react";
import { Field, TextAreaInput } from "../forms/Fields";
import { Button } from "../ui/Button";
import { Panel } from "../ui/Panel";
import type { QuickSetupDraft } from "../../lib/storyQuickSetup";
import { isQuickSetupEmpty } from "../../lib/storyQuickSetup";

/**
 * New-story quick setup: a note about the story's places, belongings and money, read by
 * the AI into a preview Lyra ticks through. Kept parts are saved when the story is created.
 */
export function QuickSetupPanel(props: {
  note: string;
  onNoteChange: (note: string) => void;
  draft: QuickSetupDraft | null;
  onDraftChange: (draft: QuickSetupDraft | null) => void;
  onRead: () => Promise<void>;
  disabled?: boolean;
}) {
  const { note, onNoteChange, draft, onDraftChange, onRead, disabled } = props;
  const [isReading, setIsReading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function read() {
    setIsReading(true);
    setError(null);
    try {
      await onRead();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't read the setup.");
    } finally {
      setIsReading(false);
    }
  }

  const toggle = (kind: "locations" | "items", at: number) => {
    if (!draft) return;
    onDraftChange({ ...draft, [kind]: draft[kind].map((entry, i) => (i === at ? { ...entry, keep: !entry.keep } : entry)) });
  };

  const money = draft?.money;
  const fmt = (n: number) => `${money?.currencyName ? "" : money?.currencySymbol ?? ""}${Math.abs(n).toLocaleString()}${money?.currencyName ? ` ${money.currencyName}` : ""}`;

  return (
    <Panel variant="flat" className="border-dashed border-white/12 bg-white/[0.03]" padding="lg">
      <div className="text-xs font-semibold uppercase tracking-[0.22em] text-accent-soft">Quick setup</div>
      <div className="mt-4 space-y-4">
        <Field
          label="Places, belongings and money"
          hint="Optional"
          help="Write it like a note. The AI turns it into pinned places with rooms, belongings, wallets, regular payments and usual prices, so the story starts with them in the index and money. You'll see what it found before anything's saved."
        >
          <TextAreaInput
            value={note}
            onChange={(event) => {
              onNoteChange(event.target.value);
              if (draft) onDraftChange(null);
            }}
            placeholder="Jamie's flat: 1-bed in Prospect Heights, third floor, balcony, underground garage. Grey 2022 Mazda3 in the garage. $2,400 in checking, rent $1,800 a month, paid $1,950 every two weeks. Coffee at the bodega is $3.50."
            disabled={disabled || isReading}
          />
        </Field>
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="secondary" size="sm" onClick={() => void read()} disabled={disabled || isReading || !note.trim()}>
            {isReading ? "Reading…" : draft ? "Read it again" : "Preview"}
          </Button>
          {!draft && note.trim() ? (
            <span className="text-xs text-ink-muted">Or just create the story: it's read and saved in full.</span>
          ) : null}
        </div>
        {error ? <p className="text-sm text-rose-200">{error}</p> : null}

        {draft && isQuickSetupEmpty(draft) ? (
          <p className="text-sm text-ink-muted">Nothing to set up in that note.</p>
        ) : null}

        {draft && !isQuickSetupEmpty(draft) ? (
          <div className="space-y-4 text-sm">
            {draft.locations.length ? (
              <div>
                <div className="text-[10px] font-bold uppercase tracking-[0.2em] text-ink-muted">Places</div>
                <ul className="mt-2 space-y-2">
                  {draft.locations.map((location, at) => (
                    <li key={`l${at}`}>
                      <label className="flex items-start gap-2.5">
                        <input type="checkbox" className="mt-1" checked={location.keep} onChange={() => toggle("locations", at)} />
                        <span>
                          <span className="font-semibold text-ink">{location.name}</span>
                          {location.kind ? <span className="text-ink-muted"> · {location.kind}</span> : null}
                          {location.description ? <span className="block text-ink-muted">{location.description}</span> : null}
                          {location.rooms.length ? (
                            <span className="block text-xs text-ink-muted">Rooms: {location.rooms.map((room) => room.name).join(", ")}</span>
                          ) : null}
                        </span>
                      </label>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
            {draft.items.length ? (
              <div>
                <div className="text-[10px] font-bold uppercase tracking-[0.2em] text-ink-muted">Belongings</div>
                <ul className="mt-2 space-y-2">
                  {draft.items.map((item, at) => (
                    <li key={`i${at}`}>
                      <label className="flex items-start gap-2.5">
                        <input type="checkbox" className="mt-1" checked={item.keep} onChange={() => toggle("items", at)} />
                        <span>
                          <span className="font-semibold text-ink">{item.name}</span>
                          {item.whereabouts ? <span className="text-ink-muted"> · {item.whereabouts}</span> : null}
                          {item.description ? <span className="block text-ink-muted">{item.description}</span> : null}
                        </span>
                      </label>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
            {draft.rpg ? (
              <div>
                <div className="text-[10px] font-bold uppercase tracking-[0.2em] text-ink-muted">RPG</div>
                <label className="mt-2 flex items-start gap-2.5">
                  <input type="checkbox" className="mt-1" checked={draft.rpg.keep} onChange={() => onDraftChange({ ...draft, rpg: { ...draft.rpg!, keep: !draft.rpg!.keep } })} />
                  <span className="space-y-0.5 text-ink-muted">
                    <span className="block text-ink">Switch RPG on ({draft.rpg.template}) for the party:</span>
                    {draft.rpg.party.map((member, at) => (
                      <span key={`m${at}`} className="block">
                        <span className="text-ink">{member.name}</span>
                        {Object.keys(member.attributes).length ? ` · ${Object.entries(member.attributes).map(([k, v]) => `${k} ${v >= 0 ? "+" : ""}${v}`).join(", ")}` : ""}
                        {Object.keys(member.skills).length ? ` · ${Object.entries(member.skills).map(([k, v]) => `${k} +${v}`).join(", ")}` : ""}
                        {Object.keys(member.resources).length ? ` · ${Object.entries(member.resources).map(([k, v]) => `${k} ${v}`).join(", ")}` : ""}
                        {member.inventory.length ? ` · ${member.inventory.map((i) => `${i.name}${i.quantity > 1 ? ` ×${i.quantity}` : ""}`).join(", ")}` : ""}
                      </span>
                    ))}
                  </span>
                </label>
              </div>
            ) : null}
            {draft.start ? (
              <div>
                <div className="text-[10px] font-bold uppercase tracking-[0.2em] text-ink-muted">Story Schedule</div>
                <label className="mt-2 flex items-start gap-2.5">
                  <input type="checkbox" className="mt-1" checked={draft.start.keep} onChange={() => onDraftChange({ ...draft, start: { ...draft.start!, keep: !draft.start!.keep } })} />
                  <span className="text-ink-muted">
                    <span className="text-ink">Switch it on, starting on </span>
                    {draft.start.date ? formatCalendarDate(draft.start.date, { weekday: draft.start.weekday }) : WEEKDAYS[draft.start.weekday ?? 0]}
                  </span>
                </label>
              </div>
            ) : null}
            {money ? (
              <div>
                <div className="text-[10px] font-bold uppercase tracking-[0.2em] text-ink-muted">Money</div>
                <label className="mt-2 flex items-start gap-2.5">
                  <input type="checkbox" className="mt-1" checked={money.keep} onChange={() => onDraftChange({ ...draft, money: { ...money, keep: !money.keep } })} />
                  <span className="space-y-0.5 text-ink-muted">
                    <span className="block text-ink">Switch money on with:</span>
                    {money.wallets.map((wallet, at) => (
                      <span key={`w${at}`} className="block">{wallet.name}: {wallet.balance < 0 ? "−" : ""}{fmt(wallet.balance)}</span>
                    ))}
                    {money.recurring.map((payment, at) => (
                      <span key={`r${at}`} className="block">
                        {payment.label}:{" "}
                        {payment.to
                          ? `${fmt(payment.amount)} from ${payment.wallet || "the player"} to ${payment.to}`
                          : `${payment.amount < 0 ? "pays out" : "pays in"} ${fmt(payment.amount)}${payment.wallet ? ` (${payment.wallet})` : ""}`}
                        {payment.schedule ? `, ${describePaymentSchedule(payment.schedule)}` : ""}
                      </span>
                    ))}
                    {money.prices.map((price, at) => (
                      <span key={`p${at}`} className="block">Usual price: {price.label}, {fmt(price.amount)}</span>
                    ))}
                  </span>
                </label>
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
    </Panel>
  );
}
