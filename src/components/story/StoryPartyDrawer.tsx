import { useMemo, useState } from "react";
import { useStoryEngine } from "../../app/providers/StoryEngineProvider";
import { DRAWER_PANEL_CLASS, OVERLAY_BACKDROP_CLASS } from "../../app/ui/motion";
import { Button } from "../ui/Button";
import { cn } from "../../utils/cn";
import { formatDateTime } from "../../lib/dates";
import { createEntityId } from "../../lib/ids";
import {
  ITEM_CATEGORIES,
  applyBoost,
  belongingToItem,
  createMember,
  effectiveMax,
  levelForXp,
  partyBelongings,
  recordRpgChange,
  undoRpgEntry,
  unspentBoosts,
  xpForLevel,
} from "../../lib/storyRpg";
import type { StoryInventoryItem, StoryItemCategory, StoryRpgMember, StoryRpgState } from "../../types/models";

interface StoryPartyDrawerProps {
  open: boolean;
  onClose: () => void;
  storyId: string;
}

const inputClass =
  "w-full rounded-[7px] border border-divider/60 bg-panel px-2.5 py-2 text-[13px] text-ink placeholder:text-ink-muted/60 focus:border-accent focus:outline-none focus:ring-1 focus:ring-accent";
const smallBtn = "rounded-[6px] border border-divider/50 px-2 py-0.5 text-[12px] text-ink-muted hover:text-ink disabled:opacity-40";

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

const signed = (n: number) => (n > 0 ? `+${n}` : `${n}`);

interface ItemDraft {
  id?: string;
  name: string;
  quantity: string;
  category: StoryItemCategory;
  container: string;
  equipped: boolean;
  bonusStat: string;
  bonusAmount: string;
  armour: string;
  effect: string;
  description: string;
}

const EMPTY_ITEM: ItemDraft = { name: "", quantity: "1", category: "misc", container: "", equipped: false, bonusStat: "", bonusAmount: "", armour: "", effect: "", description: "" };

function itemToDraft(item: StoryInventoryItem): ItemDraft {
  return {
    id: item.id,
    name: item.name,
    quantity: String(item.quantity),
    category: item.category,
    container: item.container ?? "",
    equipped: Boolean(item.equipped),
    bonusStat: item.bonus?.stat ?? "",
    bonusAmount: item.bonus ? String(item.bonus.amount) : "",
    armour: item.armour ? String(item.armour) : "",
    effect: (item.effect ?? []).map((e) => `${e.resource} ${signed(e.amount)}`).join(", "),
    description: item.description ?? "",
  };
}

/** "health +25, stamina +10" → effects. */
function parseEffects(text: string): Array<{ resource: string; amount: number }> {
  return text
    .split(",")
    .map((part) => part.trim().match(/^([a-z][a-z ]*?)\s*([+-]?\d+)$/i))
    .filter((m): m is RegExpMatchArray => Boolean(m))
    .map((m) => ({ resource: m[1]!.trim().toLowerCase(), amount: Number(m[2]) }))
    .filter((e) => e.amount);
}

function draftToItem(draft: ItemDraft, existing?: StoryInventoryItem): StoryInventoryItem {
  const bonusAmount = Math.round(Number(draft.bonusAmount));
  const armour = Math.round(Number(draft.armour));
  const effect = parseEffects(draft.effect);
  return {
    id: existing?.id ?? createEntityId("item"),
    name: draft.name.trim(),
    quantity: Math.max(1, Math.round(Number(draft.quantity)) || 1),
    category: draft.category,
    ...(draft.description.trim() ? { description: draft.description.trim() } : {}),
    ...(draft.container.trim() ? { container: draft.container.trim() } : {}),
    ...(draft.equipped ? { equipped: true } : {}),
    ...(draft.bonusStat.trim() && bonusAmount ? { bonus: { stat: draft.bonusStat.trim(), amount: bonusAmount } } : {}),
    ...(armour > 0 ? { armour } : {}),
    ...(effect.length ? { effect } : {}),
  };
}

export function StoryPartyDrawer({ open, onClose, storyId }: StoryPartyDrawerProps) {
  const { stories, storyIndexes, updateStoryRpg, saveStoryIndexEntries } = useStoryEngine();
  const story = useMemo(() => stories.find((s) => s.id === storyId), [stories, storyId]);
  const index = useMemo(() => storyIndexes.find((i) => i.storyId === storyId) ?? null, [storyIndexes, storyId]);
  const rpg = story?.rpg;
  const experiments = story?.experiments ?? {};
  const [memberId, setMemberId] = useState<string | null>(null);
  const [tab, setTab] = useState<"character" | "inventory" | "history">("character");
  const [newCompanion, setNewCompanion] = useState("");
  const [newStat, setNewStat] = useState("");
  const [boostStat, setBoostStat] = useState("");
  const [itemEdit, setItemEdit] = useState<ItemDraft | null>(null);
  const [moving, setMoving] = useState<Set<string>>(() => new Set());

  if (!story || !rpg) return null;
  const member = rpg.party.find((m) => m.id === memberId) ?? rpg.party.find((m) => m.isPlayer) ?? rpg.party[0]!;
  const update = (fn: (current: StoryRpgState) => StoryRpgState | undefined) => void updateStoryRpg(storyId, fn);
  const editMember = (fn: (m: StoryRpgMember) => StoryRpgMember) =>
    update((current) => ({ ...current, party: current.party.map((m) => (m.id === member.id ? fn(m) : m)) }));
  const manual = (change: Parameters<typeof recordRpgChange>[1]) => update((current) => recordRpgChange(current, change));

  const level = levelForXp(member.xp);
  const boosts = unspentBoosts(member);
  const tabs = [
    { id: "character" as const, label: "Character", show: experiments.sheet || experiments.resources },
    { id: "inventory" as const, label: "Inventory", show: experiments.inventory },
    { id: "history" as const, label: "History", show: true },
  ].filter((t) => t.show);
  const activeTab = tabs.some((t) => t.id === tab) ? tab : tabs[0]!.id;
  const statNames = [...rpg.attributes, ...rpg.skills.map((s) => s.name)];
  const movable = experiments.inventory ? partyBelongings(rpg, index?.items ?? []) : [];
  const containers = new Map<string, StoryInventoryItem[]>();
  for (const item of member.inventory) containers.set(item.container ?? "", [...(containers.get(item.container ?? "") ?? []), item]);

  const saveItem = () => {
    if (!itemEdit || !itemEdit.name.trim()) return;
    const existing = itemEdit.id ? member.inventory.find((i) => i.id === itemEdit.id) : undefined;
    const item = draftToItem(itemEdit, existing);
    if (existing) {
      // Quantity changes go through the history (so they can be undone); the rest is a plain edit. One save, so neither is lost.
      const delta = item.quantity - existing.quantity;
      update((current) => {
        const edited = {
          ...current,
          party: current.party.map((m) =>
            m.id === member.id ? { ...m, inventory: m.inventory.map((i) => (i.id === existing.id ? { ...item, quantity: i.quantity } : i)) } : m,
          ),
        };
        return delta ? recordRpgChange(edited, { memberId: member.id, reason: "Changed by hand", source: "manual", item: { snapshot: item, delta } }) : edited;
      });
    } else {
      manual({ memberId: member.id, reason: "Added by hand", source: "manual", item: { snapshot: { ...item, quantity: 0 }, delta: item.quantity } });
    }
    setItemEdit(null);
  };

  const useItem = (item: StoryInventoryItem) =>
    update((current) => {
      let next = recordRpgChange(current, { memberId: member.id, reason: `Used ${item.name}`, source: "manual", item: { snapshot: item, delta: -1 } });
      if (experiments.resources) {
        for (const effect of item.effect ?? []) {
          next = recordRpgChange(next, { memberId: member.id, reason: item.name, source: "manual", resource: { key: effect.resource, delta: effect.amount } });
        }
      }
      return next;
    });

  const giveItem = (item: StoryInventoryItem, toId: string) =>
    update((current) => {
      let next = recordRpgChange(current, { memberId: member.id, reason: "Given away", source: "manual", item: { snapshot: item, delta: -item.quantity } });
      const target = next.party.find((m) => m.id === toId);
      const theirs = target?.inventory.find((i) => i.name.toLowerCase() === item.name.toLowerCase());
      next = recordRpgChange(next, {
        memberId: toId,
        reason: `From ${member.name}`,
        source: "manual",
        item: { snapshot: theirs ?? { ...item, id: createEntityId("item"), quantity: 0, equipped: false }, delta: item.quantity },
      });
      return next;
    });

  const moveBelongings = async () => {
    const chosen = movable.filter((b) => moving.has(b.id));
    if (!chosen.length) return;
    await updateStoryRpg(storyId, (current) => {
      let next = current;
      for (const belonging of chosen) {
        const owner = next.party.find((m) => belonging.owner?.toLowerCase().startsWith(m.name.toLowerCase().split(" ")[0]!)) ?? next.party[0]!;
        next = recordRpgChange(next, { memberId: owner.id, reason: "Moved from Belongings", source: "manual", item: { snapshot: { ...belongingToItem(belonging), quantity: 0 }, delta: 1 } });
      }
      return next;
    });
    await saveStoryIndexEntries(storyId, { items: (index?.items ?? []).filter((b) => !moving.has(b.id)) });
    setMoving(new Set());
  };

  return (
    <div
      className={cn(OVERLAY_BACKDROP_CLASS, "fixed inset-x-0 bottom-0 top-14 z-[70] flex justify-end lg:inset-0", open ? "pointer-events-auto opacity-100" : "pointer-events-none opacity-0")}
      aria-hidden={!open}
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Party"
        className={cn(DRAWER_PANEL_CLASS, "flex h-full w-full max-w-lg flex-col overflow-hidden bg-app-elevated shadow-hero", open ? "translate-x-0" : "translate-x-full")}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="shrink-0 border-b border-divider bg-app/95 px-5 py-4 backdrop-blur">
          <div className="flex items-center justify-between">
            <div className="min-w-0">
              <div className="text-[9px] font-bold uppercase tracking-[0.22em] text-accent-soft">Party · experimental</div>
              <div className="mt-1 truncate text-xl font-bold text-ink">{member.name}</div>
            </div>
            <Button variant="ghost" onClick={onClose}>
              Close
            </Button>
          </div>
          {rpg.party.length > 1 ? (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {rpg.party.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setMemberId(m.id)}
                  className={cn("rounded-full border px-2.5 py-0.5 text-[12px]", m.id === member.id ? "border-accent/60 bg-accent/15 text-ink" : "border-divider/50 text-ink-muted")}
                >
                  {m.name}
                </button>
              ))}
            </div>
          ) : null}
          <div className="mt-3 flex gap-1">
            {tabs.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={cn("rounded-[6px] px-3 py-1 text-[12px] font-semibold", activeTab === t.id ? "bg-accent/20 text-ink" : "text-ink-muted hover:text-ink")}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto overscroll-contain p-4">
          {activeTab === "character" ? (
            <>
              {experiments.resources ? (
                <Card title="Resources">
                  <div className="space-y-2.5">
                    {rpg.resources.map((def) => {
                      const pool = member.resources[def.key] ?? { current: 0, max: 0 };
                      const max = effectiveMax(member, def.key);
                      return (
                        <div key={def.key}>
                          <div className="flex items-center justify-between text-[12px]">
                            <span className="font-semibold text-ink">{def.label}</span>
                            <span className="tabular-nums text-ink-muted">
                              {pool.current}/{max}
                            </span>
                          </div>
                          <div className="mt-1 h-2 overflow-hidden rounded-full bg-panel-muted">
                            <div className={cn("h-full rounded-full", def.key === "health" ? "bg-rose-400/80" : def.key === "stamina" ? "bg-emerald-400/80" : "bg-sky-400/80")} style={{ width: `${max ? Math.round((pool.current / max) * 100) : 0}%` }} />
                          </div>
                          <div className="mt-1.5 flex items-center gap-1.5">
                            {[-10, -1, 1, 10].map((delta) => (
                              <button key={delta} type="button" className={smallBtn} onClick={() => manual({ memberId: member.id, reason: "Set by hand", source: "manual", resource: { key: def.key, delta } })}>
                                {signed(delta)}
                              </button>
                            ))}
                            <span className="ml-auto text-[11px] text-ink-muted">Max</span>
                            <input
                              className={cn(inputClass, "w-20 py-1 text-[12px]")}
                              inputMode="numeric"
                              defaultValue={pool.max}
                              key={`${member.id}-${def.key}-${pool.max}`}
                              onBlur={(e) => {
                                const value = Math.max(1, Math.round(Number(e.target.value)) || pool.max);
                                if (value !== pool.max) editMember((m) => ({ ...m, resources: { ...m.resources, [def.key]: { current: Math.min(pool.current, value), max: value } } }));
                              }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </Card>
              ) : null}

              {experiments.sheet ? (
                <>
                  <Card title={`Level ${level}`}>
                    <div className="text-[12px] text-ink-muted">
                      {member.xp} XP · next level at {xpForLevel(level + 1)}
                    </div>
                    <div className="mt-1 h-2 overflow-hidden rounded-full bg-panel-muted">
                      <div className="h-full rounded-full bg-amber-300/80" style={{ width: `${Math.round(((member.xp - xpForLevel(level)) / (xpForLevel(level + 1) - xpForLevel(level))) * 100)}%` }} />
                    </div>
                    <div className="mt-2 flex items-center gap-1.5">
                      {[-10, 10, 25].map((delta) => (
                        <button key={delta} type="button" className={smallBtn} onClick={() => manual({ memberId: member.id, reason: "XP by hand", source: "manual", xp: delta })}>
                          {signed(delta)} XP
                        </button>
                      ))}
                    </div>
                    {boosts ? (
                      <div className="mt-3 space-y-2 rounded-[8px] border border-amber-300/30 bg-amber-300/10 p-2.5">
                        <div className="text-[12px] text-amber-100">
                          {boosts === 1 ? "A level-up to spend" : `${boosts} level-ups to spend`}: +1 to an attribute or a skill.
                        </div>
                        <div className="flex gap-2">
                          <select className={cn(inputClass, "py-1.5")} value={boostStat} onChange={(e) => setBoostStat(e.target.value)}>
                            <option value="">Pick…</option>
                            {statNames.map((name) => (
                              <option key={name} value={name}>
                                {name}
                              </option>
                            ))}
                          </select>
                          <Button size="sm" disabled={!boostStat} onClick={() => { update((current) => applyBoost(current, member.id, boostStat)); setBoostStat(""); }}>
                            Boost
                          </Button>
                        </div>
                      </div>
                    ) : null}
                  </Card>

                  <Card title="Attributes and skills">
                    <div className="space-y-1">
                      {[...rpg.attributes.map((name) => ({ name, kind: "attributes" as const })), ...Object.keys(member.skills).map((name) => ({ name, kind: "skills" as const }))].map(({ name, kind }) => (
                        <div key={`${kind}-${name}`} className="flex items-center gap-2 text-[13px]">
                          <span className={cn("flex-1", kind === "attributes" ? "font-semibold text-ink" : "text-ink-soft")}>{name}</span>
                          <button type="button" className={smallBtn} onClick={() => editMember((m) => ({ ...m, [kind]: { ...m[kind], [name]: (m[kind][name] ?? 0) - 1 } }))}>
                            −
                          </button>
                          <span className="w-8 text-center tabular-nums text-ink">{signed(member[kind][name] ?? 0)}</span>
                          <button type="button" className={smallBtn} onClick={() => editMember((m) => ({ ...m, [kind]: { ...m[kind], [name]: (m[kind][name] ?? 0) + 1 } }))}>
                            +
                          </button>
                          {kind === "skills" ? (
                            <button
                              type="button"
                              className="text-[12px] text-ink-muted/70 hover:text-rose-300"
                              aria-label={`Remove ${name}`}
                              onClick={() => editMember((m) => { const skills = { ...m.skills }; delete skills[name]; return { ...m, skills }; })}
                            >
                              ×
                            </button>
                          ) : null}
                        </div>
                      ))}
                    </div>
                    <div className="mt-3 flex gap-2">
                      <input className={inputClass} list="rpg-skill-options" placeholder="Add a skill (or a new attribute)" value={newStat} onChange={(e) => setNewStat(e.target.value)} />
                      <datalist id="rpg-skill-options">
                        {rpg.skills.filter((s) => !(s.name in member.skills)).map((s) => (
                          <option key={s.name} value={s.name} />
                        ))}
                      </datalist>
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={!newStat.trim()}
                        onClick={() => {
                          const name = newStat.trim();
                          update((current) => ({
                            ...current,
                            skills: current.skills.some((s) => s.name === name) ? current.skills : [...current.skills, { name }],
                            party: current.party.map((m) => (m.id === member.id ? { ...m, skills: { ...m.skills, [name]: m.skills[name] ?? 1 } } : m)),
                          }));
                          setNewStat("");
                        }}
                      >
                        Skill
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={!newStat.trim() || rpg.attributes.includes(newStat.trim())}
                        onClick={() => {
                          const name = newStat.trim();
                          update((current) => ({
                            ...current,
                            attributes: [...current.attributes, name],
                            party: current.party.map((m) => ({ ...m, attributes: { ...m.attributes, [name]: m.attributes[name] ?? 0 } })),
                          }));
                          setNewStat("");
                        }}
                      >
                        Attribute
                      </Button>
                    </div>
                  </Card>
                </>
              ) : null}

              <Card title="Party">
                <ul className="space-y-1 text-[13px]">
                  {rpg.party.map((m) => (
                    <li key={m.id} className="flex items-center justify-between">
                      <span className="text-ink">
                        {m.name}
                        {m.isPlayer ? <span className="text-ink-muted"> · you</span> : null}
                      </span>
                      {!m.isPlayer ? (
                        <button type="button" className="text-[12px] text-ink-muted hover:text-rose-300" onClick={() => update((current) => ({ ...current, party: current.party.filter((x) => x.id !== m.id) }))}>
                          Remove
                        </button>
                      ) : null}
                    </li>
                  ))}
                </ul>
                <div className="mt-2 flex gap-2">
                  <input className={inputClass} placeholder="Add a companion, e.g. Lydia" value={newCompanion} onChange={(e) => setNewCompanion(e.target.value)} />
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={!newCompanion.trim()}
                    onClick={() => {
                      const name = newCompanion.trim();
                      update((current) => {
                        const companion = createMember(current, name);
                        companion.attributes = Object.fromEntries(current.attributes.map((a) => [a, 0]));
                        return { ...current, party: [...current.party, companion] };
                      });
                      setNewCompanion("");
                    }}
                  >
                    Add
                  </Button>
                </div>
                <p className="mt-2 text-[11px] text-ink-muted">Only the party gets numbers. Everyone else stays story.</p>
              </Card>
            </>
          ) : null}

          {activeTab === "inventory" ? (
            <>
              {movable.length ? (
                <Card title="From Belongings">
                  <p className="text-[12px] text-ink-muted">These belongings are the party's. Tick the ones to move into the inventory (they come out of Belongings).</p>
                  <ul className="mt-2 space-y-1">
                    {movable.map((b) => (
                      <li key={b.id}>
                        <label className="flex items-start gap-2 text-[13px]">
                          <input
                            type="checkbox"
                            className="mt-1"
                            checked={moving.has(b.id)}
                            onChange={() => setMoving((current) => { const next = new Set(current); if (next.has(b.id)) next.delete(b.id); else next.add(b.id); return next; })}
                          />
                          <span>
                            <span className="text-ink">{b.name}</span>
                            <span className="text-ink-muted"> · {b.owner}</span>
                          </span>
                        </label>
                      </li>
                    ))}
                  </ul>
                  <div className="mt-2 flex justify-end">
                    <Button size="sm" disabled={!moving.size} onClick={() => void moveBelongings()}>
                      Move {moving.size || ""}
                    </Button>
                  </div>
                </Card>
              ) : null}

              {[...containers.entries()].sort((a, b) => (a[0] ? 1 : 0) - (b[0] ? 1 : 0) || a[0].localeCompare(b[0])).map(([where, items]) => (
                <Card key={where || "carried"} title={where ? `In ${where}` : "Carrying"}>
                  <ul className="space-y-1.5">
                    {items.map((item) => (
                      <li key={item.id} className="flex items-center gap-2 text-[13px]">
                        <button type="button" className="min-w-0 flex-1 text-left" onClick={() => setItemEdit(itemToDraft(item))}>
                          <span className="font-semibold text-ink">{item.name}</span>
                          {item.quantity > 1 ? <span className="text-ink-muted"> ×{item.quantity}</span> : null}
                          {item.equipped ? <span className="ml-1 rounded-full border border-accent/40 px-1.5 text-[10px] text-accent-soft">equipped</span> : null}
                          <span className="block truncate text-[11px] text-ink-muted">
                            {[
                              item.category,
                              item.bonus ? `${signed(item.bonus.amount)} ${item.bonus.stat}` : "",
                              item.armour ? `armour ${item.armour}` : "",
                              item.effect?.map((e) => `${e.resource} ${signed(e.amount)}`).join(", ") ?? "",
                            ]
                              .filter(Boolean)
                              .join(" · ")}
                          </span>
                        </button>
                        {item.effect?.length || item.category === "consumable" ? (
                          <button type="button" className={smallBtn} onClick={() => useItem(item)}>
                            Use
                          </button>
                        ) : null}
                        {rpg.party.length > 1 ? (
                          <select className="rounded-[6px] border border-divider/50 bg-panel px-1 py-0.5 text-[11px] text-ink-muted" value="" onChange={(e) => e.target.value && giveItem(item, e.target.value)}>
                            <option value="">Give…</option>
                            {rpg.party.filter((m) => m.id !== member.id).map((m) => (
                              <option key={m.id} value={m.id}>
                                {m.name}
                              </option>
                            ))}
                          </select>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                </Card>
              ))}
              {!member.inventory.length ? <p className="text-[12px] text-ink-muted">Nothing yet. Things {member.name} finds, buys or is given in the story turn up here.</p> : null}

              {itemEdit ? (
                <Card title={itemEdit.id ? "Edit item" : "New item"}>
                  <div className="space-y-2">
                    <input autoFocus className={inputClass} placeholder="Healing potion" value={itemEdit.name} onChange={(e) => setItemEdit({ ...itemEdit, name: e.target.value })} />
                    <div className="flex gap-2">
                      <input className={cn(inputClass, "w-20")} inputMode="numeric" placeholder="Qty" value={itemEdit.quantity} onChange={(e) => setItemEdit({ ...itemEdit, quantity: e.target.value })} />
                      <select className={inputClass} value={itemEdit.category} onChange={(e) => setItemEdit({ ...itemEdit, category: e.target.value as StoryItemCategory })}>
                        {ITEM_CATEGORIES.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                    </div>
                    <input className={inputClass} placeholder="Kept in (leave empty if carried): Chest at home" value={itemEdit.container} onChange={(e) => setItemEdit({ ...itemEdit, container: e.target.value })} />
                    <label className="flex items-center gap-2 text-[12px] text-ink-muted">
                      <input type="checkbox" checked={itemEdit.equipped} onChange={(e) => setItemEdit({ ...itemEdit, equipped: e.target.checked })} />
                      Equipped
                    </label>
                    <div className="flex gap-2">
                      <input className={inputClass} list="rpg-stat-options" placeholder="Bonus to (Archery)" value={itemEdit.bonusStat} onChange={(e) => setItemEdit({ ...itemEdit, bonusStat: e.target.value })} />
                      <datalist id="rpg-stat-options">
                        {statNames.map((name) => (
                          <option key={name} value={name} />
                        ))}
                      </datalist>
                      <input className={cn(inputClass, "w-20")} inputMode="numeric" placeholder="+1" value={itemEdit.bonusAmount} onChange={(e) => setItemEdit({ ...itemEdit, bonusAmount: e.target.value })} />
                      <input className={cn(inputClass, "w-24")} inputMode="numeric" placeholder="Armour" value={itemEdit.armour} onChange={(e) => setItemEdit({ ...itemEdit, armour: e.target.value })} />
                    </div>
                    <input className={inputClass} placeholder="When used: health +25, magicka +10" value={itemEdit.effect} onChange={(e) => setItemEdit({ ...itemEdit, effect: e.target.value })} />
                    <input className={inputClass} placeholder="Description" value={itemEdit.description} onChange={(e) => setItemEdit({ ...itemEdit, description: e.target.value })} />
                    <div className="flex items-center gap-2">
                      {itemEdit.id ? (
                        <Button
                          size="sm"
                          variant="ghost"
                          className="text-rose-400 hover:text-rose-300"
                          onClick={() => {
                            const existing = member.inventory.find((i) => i.id === itemEdit.id);
                            if (existing) manual({ memberId: member.id, reason: "Removed by hand", source: "manual", item: { snapshot: existing, delta: -existing.quantity } });
                            setItemEdit(null);
                          }}
                        >
                          Remove
                        </Button>
                      ) : null}
                      <div className="ml-auto flex gap-2">
                        <Button size="sm" variant="ghost" onClick={() => setItemEdit(null)}>
                          Cancel
                        </Button>
                        <Button size="sm" disabled={!itemEdit.name.trim()} onClick={saveItem}>
                          Save
                        </Button>
                      </div>
                    </div>
                  </div>
                </Card>
              ) : (
                <Button variant="secondary" onClick={() => setItemEdit({ ...EMPTY_ITEM })}>
                  + Add an item
                </Button>
              )}
            </>
          ) : null}

          {activeTab === "history" ? (
            <Card title="What changed">
              {rpg.history.length ? (
                <ul className="space-y-2">
                  {rpg.history.slice(0, 80).map((entry) => {
                    const who = rpg.party.find((m) => m.id === entry.memberId)?.name ?? "?";
                    const what = entry.item
                      ? `${entry.item.delta > 0 ? "+" : "−"}${Math.abs(entry.item.delta)} ${entry.item.snapshot.name}`
                      : entry.resource
                        ? `${signed(entry.resource.delta)} ${entry.resource.key}`
                        : entry.xp
                          ? `${signed(entry.xp)} XP`
                          : "";
                    return (
                      <li key={entry.id} className={cn("flex items-start gap-2 text-[12px]", entry.undoneAt && "opacity-50 line-through")}>
                        <div className="min-w-0 flex-1">
                          <div className="text-ink">
                            {who}: {what}
                          </div>
                          <div className="text-[11px] text-ink-muted">
                            {entry.reason} · {formatDateTime(entry.at)} · {entry.source === "manual" ? "by you" : entry.source}
                          </div>
                        </div>
                        {!entry.undoneAt ? (
                          <button type="button" className="text-[11px] text-ink-muted hover:text-ink" onClick={() => update((current) => undoRpgEntry(current, entry.id))}>
                            Undo
                          </button>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className="text-[12px] text-ink-muted">Nothing yet. Changes from the story, the dice and you show here, and any of them can be undone.</p>
              )}
            </Card>
          ) : null}
        </div>
      </div>
    </div>
  );
}

/** Bottom bar: the player's health (with stamina/magicka as thin lines), or a plain button without resources. */
export function StoryPartyBar({ story, onOpen }: { story: { rpg?: StoryRpgState; experiments?: { resources?: boolean } }; onOpen: () => void }) {
  const rpg = story.rpg;
  if (!rpg) return null;
  const player = rpg.party.find((m) => m.isPlayer) ?? rpg.party[0];
  const showBars = story.experiments?.resources && player;
  const bar = (key: string) => {
    const pool = player?.resources[key];
    const max = player ? effectiveMax(player, key) : 0;
    return pool && max ? Math.round((pool.current / max) * 100) : 0;
  };
  const others = showBars ? rpg.resources.filter((r) => r.key !== "health" && player!.resources[r.key]) : [];
  const health = player?.resources.health;
  return (
    <button
      type="button"
      title="Party"
      aria-label="Party"
      onClick={onOpen}
      className="flex shrink-0 items-center gap-1.5 rounded-[6px] p-[7px] text-white/45 transition hover:bg-white/[0.05] hover:text-white/75"
    >
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <path d="M12 3l7 3v6c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6l7-3z" />
      </svg>
      {showBars && health ? (
        <span className="flex w-14 flex-col gap-[2px]" aria-label={`Health ${health.current} of ${effectiveMax(player!, "health")}`}>
          <span className="h-[5px] overflow-hidden rounded-full bg-white/10">
            <span className="block h-full rounded-full bg-rose-400/80" style={{ width: `${bar("health")}%` }} />
          </span>
          {others.slice(0, 2).map((r) => (
            <span key={r.key} className="h-[2px] overflow-hidden rounded-full bg-white/10">
              <span className={cn("block h-full rounded-full", r.key === "stamina" ? "bg-emerald-400/80" : "bg-sky-400/80")} style={{ width: `${bar(r.key)}%` }} />
            </span>
          ))}
        </span>
      ) : null}
    </button>
  );
}
