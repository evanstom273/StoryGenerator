import type {
  EntityId,
  StoryExperiments,
  StoryIndexHealth,
  StoryIndexItem,
  StoryInventoryItem,
  StoryItemCategory,
  StoryRollOutcome,
  StoryRpgEntry,
  StoryRpgMember,
  StoryRpgResourceDef,
  StoryRpgSkillDef,
  StoryRpgState,
} from "../types/models";
import { createEntityId } from "./ids";

/**
 * Experimental RPG systems: a character sheet (attributes, skills, XP), resources (health,
 * stamina, magicka…) and an inventory, for the party only. Every automatic change is an entry
 * tied to the turn that caused it, so deleting, editing or regenerating that turn undoes it,
 * the same way money, heat and the schedule work. Numbers that the rules fix (roll bonuses,
 * damage, item effects) are worked out here, never invented by the AI.
 */

// ── Templates ────────────────────────────────────────────────────────────────

export interface RpgTemplate {
  label: string;
  attributes: string[];
  skills: StoryRpgSkillDef[];
  resources: StoryRpgResourceDef[];
}

const skill = (name: string, attribute?: string): StoryRpgSkillDef => (attribute ? { name, attribute } : { name });

export const RPG_TEMPLATES: Record<string, RpgTemplate> = {
  fantasy: {
    label: "Fantasy",
    attributes: ["Strength", "Agility", "Endurance", "Intelligence", "Willpower", "Personality"],
    skills: [
      skill("One-Handed", "Strength"),
      skill("Two-Handed", "Strength"),
      skill("Archery", "Agility"),
      skill("Block", "Endurance"),
      skill("Heavy Armour", "Endurance"),
      skill("Light Armour", "Agility"),
      skill("Sneak", "Agility"),
      skill("Lockpicking", "Agility"),
      skill("Pickpocket", "Agility"),
      skill("Speech", "Personality"),
      skill("Alchemy", "Intelligence"),
      skill("Destruction", "Willpower"),
      skill("Restoration", "Willpower"),
      skill("Illusion", "Willpower"),
    ],
    resources: [
      { key: "health", label: "Health" },
      { key: "stamina", label: "Stamina", restores: true },
      { key: "magicka", label: "Magicka", restores: true },
    ],
  },
  modern: {
    label: "Modern / crime",
    attributes: ["Fitness", "Reflexes", "Smarts", "Nerve", "Charm"],
    skills: [
      skill("Driving", "Reflexes"),
      skill("Firearms", "Reflexes"),
      skill("Brawling", "Fitness"),
      skill("Athletics", "Fitness"),
      skill("Stealth", "Reflexes"),
      skill("Hacking", "Smarts"),
      skill("Investigation", "Smarts"),
      skill("Streetwise", "Smarts"),
      skill("First Aid", "Smarts"),
      skill("Persuasion", "Charm"),
      skill("Intimidation", "Nerve"),
    ],
    resources: [
      { key: "health", label: "Health" },
      { key: "stamina", label: "Stamina", restores: true },
    ],
  },
  superhero: {
    label: "Superhero",
    attributes: ["Might", "Speed", "Mind", "Resolve", "Presence"],
    skills: [
      skill("Combat", "Might"),
      skill("Acrobatics", "Speed"),
      skill("Science", "Mind"),
      skill("Detection", "Mind"),
      skill("Leadership", "Presence"),
      skill("Willpower", "Resolve"),
    ],
    resources: [
      { key: "health", label: "Health" },
      { key: "energy", label: "Energy", restores: true },
    ],
  },
  blank: {
    label: "Blank",
    attributes: [],
    skills: [],
    resources: [{ key: "health", label: "Health" }],
  },
};

export const DEFAULT_RESOURCE_MAX = 100;
export const ITEM_CATEGORIES: StoryItemCategory[] = ["weapon", "armour", "clothing", "tool", "consumable", "material", "misc"];

export function createMember(state: Pick<StoryRpgState, "resources">, name: string, isPlayer = false): StoryRpgMember {
  return {
    id: createEntityId("member"),
    name,
    ...(isPlayer ? { isPlayer: true } : {}),
    xp: 0,
    attributes: {},
    skills: {},
    resources: Object.fromEntries(state.resources.map((def) => [def.key, { current: DEFAULT_RESOURCE_MAX, max: DEFAULT_RESOURCE_MAX }])),
    inventory: [],
  };
}

export function createRpgState(templateKey: string, playerName: string, now = new Date().toISOString()): StoryRpgState {
  const template = RPG_TEMPLATES[templateKey] ?? RPG_TEMPLATES.blank!;
  const base = {
    enabledAt: now,
    template: RPG_TEMPLATES[templateKey] ? templateKey : "blank",
    attributes: [...template.attributes],
    skills: template.skills.map((s) => ({ ...s })),
    resources: template.resources.map((r) => ({ ...r })),
    history: [],
    processed: {},
  };
  const player = createMember(base, playerName, true);
  player.attributes = Object.fromEntries(template.attributes.map((name) => [name, 0]));
  return { ...base, party: [player] };
}

// ── Levels ───────────────────────────────────────────────────────────────────

/** XP to reach a level: 100 for level 2, 300 for 3, 600 for 4… */
export function xpForLevel(level: number): number {
  return (100 * (level - 1) * level) / 2;
}

export function levelForXp(xp: number): number {
  let level = 1;
  while (xpForLevel(level + 1) <= xp && level < 100) level += 1;
  return level;
}

export function unspentBoosts(member: StoryRpgMember): number {
  return Math.max(0, levelForXp(member.xp) - 1 - (member.boostsSpent ?? 0));
}

/** Each level after the first adds 5 to max health. */
export const HEALTH_PER_LEVEL = 5;

export function effectiveMax(member: StoryRpgMember, key: string): number {
  const base = member.resources[key]?.max ?? 0;
  return key === "health" ? base + (levelForXp(member.xp) - 1) * HEALTH_PER_LEVEL : base;
}

/** Spends a level-up on +1 to an attribute or a skill (a new skill starts at +1). */
export function applyBoost(state: StoryRpgState, memberId: EntityId, stat: string): StoryRpgState {
  const target = state.party.find((m) => m.id === memberId);
  if (!target || !unspentBoosts(target)) return state;
  return mapMember(state, memberId, (member) => {
    const isAttribute = state.attributes.includes(stat) || stat in member.attributes;
    return {
      ...member,
      boostsSpent: (member.boostsSpent ?? 0) + 1,
      ...(isAttribute
        ? { attributes: { ...member.attributes, [stat]: (member.attributes[stat] ?? 0) + 1 } }
        : { skills: { ...member.skills, [stat]: (member.skills[stat] ?? 0) + 1 } }),
    };
  });
}

// ── Entries: every change, undoable ──────────────────────────────────────────

export const sameName = (a: string | undefined, b: string | undefined) => {
  if (!a || !b) return false;
  const ka = a.trim().toLowerCase();
  const kb = b.trim().toLowerCase();
  return ka === kb || ka.split(/\s+/)[0] === kb.split(/\s+/)[0];
};

export function findMember(state: StoryRpgState, name: string | undefined): StoryRpgMember | undefined {
  if (!name) return state.party.find((m) => m.isPlayer) ?? state.party[0];
  return state.party.find((m) => m.name.toLowerCase() === name.trim().toLowerCase()) ?? state.party.find((m) => sameName(m.name, name));
}

function mapMember(state: StoryRpgState, memberId: EntityId, update: (member: StoryRpgMember) => StoryRpgMember): StoryRpgState {
  return { ...state, party: state.party.map((member) => (member.id === memberId ? update(member) : member)) };
}

/** Adds (or with a negative delta removes) some of an item; a stack that reaches 0 goes. */
function changeItem(inventory: StoryInventoryItem[], snapshot: StoryInventoryItem, delta: number): StoryInventoryItem[] {
  const at = inventory.findIndex((item) => item.id === snapshot.id);
  if (at < 0) return delta > 0 ? [...inventory, { ...snapshot, quantity: delta }] : inventory;
  const quantity = inventory[at]!.quantity + delta;
  if (quantity <= 0) return inventory.filter((_, i) => i !== at);
  return inventory.map((item, i) => (i === at ? { ...item, quantity } : item));
}

/** Applies an entry's change (sign −1 to undo it). Returns the resource delta actually applied. */
function applyChange(member: StoryRpgMember, entry: Omit<StoryRpgEntry, "id" | "at">, sign: 1 | -1): { member: StoryRpgMember; appliedResource?: number } {
  let next = member;
  let appliedResource: number | undefined;
  if (entry.item) next = { ...next, inventory: changeItem(next.inventory, entry.item.snapshot, entry.item.delta * sign) };
  if (entry.xp) next = { ...next, xp: Math.max(0, next.xp + entry.xp * sign) };
  if (entry.resource) {
    const pool = next.resources[entry.resource.key];
    if (pool) {
      const max = effectiveMax(next, entry.resource.key);
      const current = Math.max(0, Math.min(max, pool.current + entry.resource.delta * sign));
      appliedResource = (current - pool.current) * sign;
      next = { ...next, resources: { ...next.resources, [entry.resource.key]: { ...pool, current } } };
    }
  }
  // Losing XP can drop a level, so health may need pulling back under its new max.
  const health = next.resources.health;
  if (health && health.current > effectiveMax(next, "health")) {
    next = { ...next, resources: { ...next.resources, health: { ...health, current: effectiveMax(next, "health") } } };
  }
  return { member: next, appliedResource };
}

/** Records and applies a change. Resource changes store what actually applied (after clamping). */
export function recordRpgChange(
  state: StoryRpgState,
  change: Omit<StoryRpgEntry, "id" | "at">,
  now = new Date().toISOString(),
): StoryRpgState {
  const member = state.party.find((m) => m.id === change.memberId);
  if (!member) return state;
  const { member: next, appliedResource } = applyChange(member, change, 1);
  if (change.resource && !appliedResource && !change.item && !change.xp) return state; // nothing actually changed
  const entry: StoryRpgEntry = {
    ...change,
    ...(change.resource ? { resource: { key: change.resource.key, delta: appliedResource ?? 0 } } : {}),
    id: createEntityId("rpg"),
    at: now,
  };
  return { ...mapMember(state, member.id, () => next), history: [entry, ...state.history].slice(0, 500) };
}

export function undoRpgEntry(state: StoryRpgState, entryId: EntityId, now = new Date().toISOString()): StoryRpgState {
  const entry = state.history.find((e) => e.id === entryId);
  if (!entry || entry.undoneAt) return state;
  const member = state.party.find((m) => m.id === entry.memberId);
  const party = member ? state.party.map((m) => (m.id === member.id ? applyChange(member, entry, -1).member : m)) : state.party;
  return { ...state, party, history: state.history.map((e) => (e.id === entryId ? { ...e, undoneAt: now } : e)) };
}

/**
 * Changes whose turn was deleted are undone; changes the mechanics check read from a turn that
 * has since been edited or regenerated are undone too, and the turn is checked again. Roll damage
 * stays with its turn's roll (it only goes if the turn does).
 */
export function reconcileRpg(state: StoryRpgState, liveHashes: Map<EntityId, string>, now = new Date().toISOString()): { state: StoryRpgState; changed: boolean } {
  let next = state;
  let changed = false;
  const stale = new Set<EntityId>();
  for (const [messageId, hash] of Object.entries(state.processed)) {
    if (liveHashes.get(messageId) !== hash) stale.add(messageId);
  }
  for (const entry of state.history) {
    if (entry.undoneAt || !entry.messageId || entry.source === "manual") continue;
    const gone = !liveHashes.has(entry.messageId);
    const edited = entry.source !== "roll" && stale.has(entry.messageId);
    if (gone || edited) {
      next = undoRpgEntry(next, entry.id, now);
      changed = true;
    }
  }
  if (stale.size) {
    const processed = { ...next.processed };
    for (const id of stale) delete processed[id];
    next = { ...next, processed };
    changed = true;
  }
  return { state: next, changed };
}

// ── Dice ─────────────────────────────────────────────────────────────────────

/** The roll bonus from the sheet: attribute + skill + equipped bonuses + health modifiers. */
export function rollBonuses(
  state: StoryRpgState,
  member: StoryRpgMember,
  picks: { attribute?: string; skill?: string },
  health: StoryIndexHealth[] = [],
): Array<{ label: string; amount: number }> {
  const out: Array<{ label: string; amount: number }> = [];
  const attribute = picks.attribute ? Object.keys(member.attributes).find((name) => sameName(name, picks.attribute)) ?? state.attributes.find((name) => sameName(name, picks.attribute)) : undefined;
  const skillName = picks.skill ? Object.keys(member.skills).find((name) => name.toLowerCase() === picks.skill!.toLowerCase()) ?? state.skills.find((s) => s.name.toLowerCase() === picks.skill!.toLowerCase())?.name : undefined;
  if (attribute) out.push({ label: attribute, amount: member.attributes[attribute] ?? 0 });
  if (skillName) out.push({ label: skillName, amount: member.skills[skillName] ?? 0 });
  for (const item of member.inventory) {
    if (!item.equipped || !item.bonus || item.container) continue;
    if ((attribute && item.bonus.stat.toLowerCase() === attribute.toLowerCase()) || (skillName && item.bonus.stat.toLowerCase() === skillName.toLowerCase())) {
      out.push({ label: item.name, amount: item.bonus.amount });
    }
  }
  for (const entry of health) {
    if (entry.status === "active" && entry.rollModifier && sameName(entry.person, member.name)) out.push({ label: entry.name, amount: entry.rollModifier });
  }
  return out.filter((bonus) => bonus.amount !== 0 || bonus.label === attribute || bonus.label === skillName);
}

export const DAMAGE_SHARE = { light: 0.1, heavy: 0.25, severe: 0.4 } as const;

/** Health a roll costs: a 7–9 is a light hit, a miss a heavy one (severe when the danger is). Armour takes some off. */
export function rollDamage(
  member: StoryRpgMember,
  outcome: StoryRollOutcome,
  danger: "none" | "light" | "heavy" | "severe" | undefined,
): { amount: number; armour: number } | null {
  if (!danger || danger === "none" || outcome === "hit" || !member.resources.health) return null;
  const size = outcome === "mixed" ? "light" : danger === "severe" ? "severe" : "heavy";
  const raw = Math.round(effectiveMax(member, "health") * DAMAGE_SHARE[size]);
  const armour = member.inventory.filter((item) => item.equipped && !item.container).reduce((sum, item) => sum + (item.armour ?? 0), 0);
  return { amount: Math.max(1, raw - armour), armour: Math.min(armour, raw - 1) };
}

// ── The mechanics check ──────────────────────────────────────────────────────

const MECHANICS_WORDS =
  /\b(pick\w* up|picks|grab\w*|tak(?:e|es|ing) (?:the|a|an|it|some|one|out)|took|loot\w*|find\w*|found|buy\w*|bought|sell\w*|sold|trad\w*|giv\w*|gave|hand\w*|drop\w*|lost|lose|steal\w*|stole|pocket\w*|drink\w*|drank|eat\w*|ate|us(?:e|es|ed|ing)|consum\w*|craft\w*|forg\w*|brew\w*|equip\w*|wield\w*|wear\w*|wore|put on|draw\w*|drew|sheath\w*|potion\w*|scroll\w*|arrow\w*|ingot\w*|coin\w*|gold|heal\w*|cast\w*|spell\w*|magic\w*|mana|stamina|exhaust\w*|wound\w*|hurt|injur\w*|bleed\w*|hit|struck|stab\w*|slash\w*|shot|burn\w*|poison\w*|rest\w*|slept|sleep\w*|quest\w*|reward\w*|complet\w*|level|xp|experience|chest|satchel|bag|pack|inventory|stash\w*|stor(?:e|ed|es|ing))\b/i;

/** Cheap first check: only exchanges that might change the party's state cost a call. */
export function mentionsMechanics(text: string): boolean {
  return MECHANICS_WORDS.test(text);
}

export function describeMemberForCheck(state: StoryRpgState, member: StoryRpgMember, experiments: StoryExperiments): string {
  const lines = [`- ${member.name}${member.isPlayer ? " (player character)" : ""}`];
  if (experiments.resources) {
    lines.push(`  Resources: ${state.resources.map((def) => `${def.key} ${member.resources[def.key]?.current ?? 0}/${effectiveMax(member, def.key)}`).join(", ") || "none"}`);
  }
  if (experiments.inventory) {
    lines.push(
      `  Items: ${
        member.inventory.length
          ? member.inventory
              .slice(0, 60)
              .map((item) => `[${item.id}] ${item.name} ×${item.quantity}${item.container ? ` (in ${item.container})` : ""}${item.equipped ? " (equipped)" : ""}`)
              .join("; ")
          : "nothing"
      }`,
    );
  }
  return lines.join("\n");
}

export function buildMechanicsCheckPrompt(params: {
  state: StoryRpgState;
  experiments: StoryExperiments;
  turn: string;
  reply: string;
  rolled: boolean;
}): { system: string; user: string } {
  const { state, experiments } = params;
  const parts = [
    "You track the RPG mechanics of a collaborative story for the PARTY only. Read one exchange (the writer's turn and the story's reply) and report what actually changed. Return JSON only.",
    "",
    "Return:",
    "{",
    experiments.inventory
      ? '  "items": [{ "member": "Name", "change": "add" | "remove", "itemId": "existing id when it\'s already listed", "name": "Iron ingot", "quantity": 3, "category": "weapon|armour|clothing|tool|consumable|material|misc", "description": "short", "effect": [{ "resource": "health", "amount": 25 }] }],\n  "use": [{ "member": "Name", "itemId": "existing id", "quantity": 1 }],'
      : "",
    experiments.resources ? '  "resources": [{ "member": "Name", "resource": "magicka", "amount": -20, "reason": "Cast a fireball" }],\n  "rest": { "kind": "none" | "short" | "full", "members": ["Name"] },' : "",
    experiments.sheet ? '  "xp": [{ "member": "Name", "size": "small" | "medium" | "large", "reason": "Finished the bandit camp quest" }],' : "",
    "}",
    "",
    "Rules:",
    "- Only what HAPPENED in this exchange. Mentioning an item, plans, intentions, hypotheticals, memories and things other people do with their own things change nothing.",
    "- A Director note is authoritative: \"Jamie has two potions\" adds them.",
    experiments.inventory
      ? "- items: things a party member gains (finds, buys, is given, crafts, loots) or loses (drops, sells, gives away, is robbed of, breaks). Use itemId for items already listed. use: a party member uses up something they carry (drinks a potion, eats, reads a scroll, fires arrows). Never remove or use what isn't listed. For a new consumable, give its effect once (a healing potion restores about 25 health). A purchase's money is tracked elsewhere: just report the item."
      : "",
    experiments.resources
      ? `- resources: changes not covered by a dice roll: casting a spell spends magicka, exertion spends stamina, a healer or spell restores health, an unrolled fall or trap hurts. Resource keys: ${state.resources.map((r) => r.key).join(", ")}. ${params.rolled ? "This turn was rolled: health lost in the rolled attempt is ALREADY applied, don't report it again." : ""} rest: "full" for a night's sleep or a long rest, "short" for a brief breather.`
      : "",
    experiments.sheet ? "- xp: only for real milestones (finishing a quest or thread, winning a hard fight, a major discovery). small for a minor one, medium for a real achievement, large for a big one. Usually none." : "",
    "- Empty arrays when nothing changed.",
  ];
  const user = [
    "### The party",
    state.party.map((member) => describeMemberForCheck(state, member, experiments)).join("\n"),
    "",
    "### The writer's turn",
    params.turn.trim() || "(none)",
    "",
    "### The story's reply",
    params.reply.trim(),
  ].join("\n");
  return { system: parts.filter((line) => line !== "").join("\n"), user };
}

export interface MechanicsResult {
  items: Array<{ member?: string; change: "add" | "remove"; itemId?: string; name: string; quantity: number; category?: StoryItemCategory; description?: string; effect?: Array<{ resource: string; amount: number }> }>;
  use: Array<{ member?: string; itemId: string; quantity: number }>;
  resources: Array<{ member?: string; resource: string; amount: number; reason: string }>;
  xp: Array<{ member?: string; size: "small" | "medium" | "large"; reason: string }>;
  rest: { kind: "none" | "short" | "full"; members: string[] };
}

const str = (value: unknown) => (typeof value === "string" ? value.trim() : "");
const list = (value: unknown): Array<Record<string, unknown>> =>
  Array.isArray(value) ? value.filter((v): v is Record<string, unknown> => Boolean(v && typeof v === "object")) : [];
const int = (value: unknown) => {
  const n = Math.round(Number(value));
  return Number.isFinite(n) ? n : 0;
};
const category = (value: unknown): StoryItemCategory | undefined => {
  const v = str(value).toLowerCase().replace("armor", "armour");
  return ITEM_CATEGORIES.find((c) => c === v);
};
function effects(value: unknown): Array<{ resource: string; amount: number }> | undefined {
  const out = list(value)
    .map((e) => ({ resource: str(e.resource).toLowerCase(), amount: int(e.amount) }))
    .filter((e) => e.resource && e.amount);
  return out.length ? out : undefined;
}

export function parseMechanicsCheck(raw: unknown): MechanicsResult {
  const root = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const rest = root.rest && typeof root.rest === "object" ? (root.rest as Record<string, unknown>) : {};
  const restKind = rest.kind === "short" || rest.kind === "full" ? rest.kind : "none";
  return {
    items: list(root.items)
      .map((i) => ({
        member: str(i.member) || undefined,
        change: i.change === "remove" ? ("remove" as const) : ("add" as const),
        itemId: str(i.itemId) || undefined,
        name: str(i.name),
        quantity: Math.max(1, int(i.quantity) || 1),
        category: category(i.category),
        description: str(i.description) || undefined,
        effect: effects(i.effect),
      }))
      .filter((i) => i.name || i.itemId),
    use: list(root.use)
      .map((u) => ({ member: str(u.member) || undefined, itemId: str(u.itemId), quantity: Math.max(1, int(u.quantity) || 1) }))
      .filter((u) => u.itemId),
    resources: list(root.resources)
      .map((r) => ({ member: str(r.member) || undefined, resource: str(r.resource).toLowerCase(), amount: int(r.amount), reason: str(r.reason) }))
      .filter((r) => r.resource && r.amount),
    xp: list(root.xp)
      .map((x) => ({ member: str(x.member) || undefined, size: x.size === "large" ? ("large" as const) : x.size === "medium" ? ("medium" as const) : ("small" as const), reason: str(x.reason) }))
      .filter((x) => x.reason),
    rest: { kind: restKind, members: Array.isArray(rest.members) ? rest.members.map(str).filter(Boolean) : [] },
  };
}

export const XP_SIZE = { small: 10, medium: 25, large: 50 } as const;

/** Rest: a full rest refills restoring resources and gives back half of max health; a short one half of the restoring ones. */
export function restChanges(state: StoryRpgState, member: StoryRpgMember, kind: "short" | "full"): Array<{ key: string; delta: number }> {
  const out: Array<{ key: string; delta: number }> = [];
  for (const def of state.resources) {
    const pool = member.resources[def.key];
    if (!pool) continue;
    const max = effectiveMax(member, def.key);
    const share = def.restores ? (kind === "full" ? 1 : 0.5) : def.key === "health" && kind === "full" ? 0.5 : 0;
    const delta = Math.min(max - pool.current, Math.round(max * share));
    if (delta > 0) out.push({ key: def.key, delta });
  }
  return out;
}

/** Applies a mechanics check's findings as entries tied to the turn. Unknown items and people are ignored. */
export function applyMechanics(
  state: StoryRpgState,
  result: MechanicsResult,
  opts: { messageId: EntityId; experiments: StoryExperiments; now?: string },
): { state: StoryRpgState; summary: string[] } {
  const now = opts.now ?? new Date().toISOString();
  const { experiments } = opts;
  let next = state;
  const summary: string[] = [];
  const record = (change: Omit<StoryRpgEntry, "id" | "at" | "messageId" | "source">, source: StoryRpgEntry["source"] = "story") => {
    const before = next;
    next = recordRpgChange(next, { ...change, source, messageId: opts.messageId }, now);
    return next !== before;
  };
  const member = (name?: string) => findMember(next, name);

  if (experiments.inventory) {
    for (const item of result.items) {
      const who = member(item.member);
      if (!who) continue;
      const existing =
        (item.itemId && who.inventory.find((i) => i.id === item.itemId)) ||
        who.inventory.find((i) => i.name.toLowerCase() === item.name.toLowerCase());
      if (item.change === "remove") {
        if (!existing) continue; // never remove what isn't there
        const quantity = Math.min(item.quantity, existing.quantity);
        if (record({ memberId: who.id, reason: `Lost ${existing.name}`, item: { snapshot: existing, delta: -quantity } })) summary.push(`${who.name}: −${quantity} ${existing.name}`);
        continue;
      }
      const snapshot: StoryInventoryItem = existing ?? {
        id: createEntityId("item"),
        name: item.name,
        quantity: 0,
        category: item.category ?? (item.effect ? "consumable" : "misc"),
        ...(item.description ? { description: item.description } : {}),
        ...(item.effect ? { effect: item.effect } : {}),
      };
      if (record({ memberId: who.id, reason: `Got ${snapshot.name}`, item: { snapshot, delta: item.quantity } })) summary.push(`${who.name}: +${item.quantity} ${snapshot.name}`);
    }
    for (const use of result.use) {
      const who = member(use.member);
      const item = who?.inventory.find((i) => i.id === use.itemId);
      if (!who || !item) continue;
      const quantity = Math.min(use.quantity, item.quantity);
      record({ memberId: who.id, reason: `Used ${item.name}`, item: { snapshot: item, delta: -quantity } });
      summary.push(`${who.name} used ${quantity > 1 ? `${quantity} × ` : ""}${item.name}`);
      if (experiments.resources) {
        for (const effect of item.effect ?? []) {
          record({ memberId: who.id, reason: `${item.name}`, resource: { key: effect.resource, delta: effect.amount * quantity } });
        }
      }
    }
  }

  if (experiments.resources) {
    for (const change of result.resources) {
      const who = member(change.member);
      if (!who?.resources[change.resource]) continue;
      if (record({ memberId: who.id, reason: change.reason || "The story", resource: { key: change.resource, delta: change.amount } })) {
        summary.push(`${who.name}: ${change.amount > 0 ? "+" : ""}${change.amount} ${change.resource}`);
      }
    }
    if (result.rest.kind !== "none") {
      const names = result.rest.members.length ? result.rest.members : next.party.map((m) => m.name);
      for (const name of names) {
        const who = member(name);
        if (!who) continue;
        for (const change of restChanges(next, who, result.rest.kind)) {
          record({ memberId: who.id, reason: result.rest.kind === "full" ? "A full rest" : "A short rest", resource: change }, "rest");
        }
      }
      summary.push(result.rest.kind === "full" ? "The party rested" : "A short rest");
    }
  }

  if (experiments.sheet) {
    for (const award of result.xp) {
      const who = member(award.member);
      if (!who) continue;
      const before = levelForXp(who.xp);
      record({ memberId: who.id, reason: award.reason, xp: XP_SIZE[award.size] });
      const after = levelForXp(next.party.find((m) => m.id === who.id)!.xp);
      summary.push(`${who.name}: +${XP_SIZE[award.size]} XP${after > before ? ` (level ${after}!)` : ""}`);
    }
  }
  return { state: next, summary };
}

// ── What the story AI sees ───────────────────────────────────────────────────

const signed = (n: number) => (n >= 0 ? `+${n}` : `${n}`);

export function formatRpgForStoryAI(state: StoryRpgState, experiments: StoryExperiments): string {
  const out: string[] = [];
  for (const member of state.party) {
    out.push(`${member.name}${member.isPlayer ? " (player character)" : ""}${experiments.sheet ? `, level ${levelForXp(member.xp)}` : ""}:`);
    if (experiments.sheet) {
      const attributes = Object.entries(member.attributes).map(([name, value]) => `${name} ${signed(value)}`);
      const skills = Object.entries(member.skills).filter(([, value]) => value).map(([name, value]) => `${name} ${signed(value)}`);
      if (attributes.length) out.push(`- Attributes: ${attributes.join(", ")}`);
      if (skills.length) out.push(`- Skills: ${skills.join(", ")}`);
    }
    if (experiments.resources) {
      out.push(`- ${state.resources.map((def) => `${def.label} ${member.resources[def.key]?.current ?? 0}/${effectiveMax(member, def.key)}`).join(", ")}`);
    }
    if (experiments.inventory) {
      const carried = member.inventory.filter((item) => !item.container);
      const stored = member.inventory.filter((item) => item.container);
      const describe = (item: StoryInventoryItem) =>
        `${item.name}${item.quantity > 1 ? ` ×${item.quantity}` : ""}${item.equipped ? " (equipped)" : ""}`;
      out.push(`- Carrying: ${carried.length ? carried.slice(0, 40).map(describe).join(", ") : "nothing"}`);
      const byContainer = new Map<string, StoryInventoryItem[]>();
      for (const item of stored) byContainer.set(item.container!, [...(byContainer.get(item.container!) ?? []), item]);
      for (const [where, items] of byContainer) out.push(`- In ${where}: ${items.slice(0, 20).map(describe).join(", ")}`);
    }
  }
  out.push("");
  out.push("These numbers are real and tracked by StoryEngine. Don't state them unless it's natural.");
  if (experiments.inventory) {
    out.push("The party carries ONLY what's listed. If a turn uses something that isn't there, it isn't: show them reaching for it and coming up empty. A Director note that gives them something always counts.");
  }
  if (experiments.resources) {
    out.push("Nobody spends what they haven't got: no stamina means no sprint, no magicka means the spell fizzles. Someone at very low health is in real trouble and acts like it.");
  }
  return out.join("\n");
}

// ── Belongings, Quick Setup, branches, sequels ───────────────────────────────

/** A party member's carried belonging, moved into their inventory. */
export function belongingToItem(belonging: StoryIndexItem): StoryInventoryItem {
  return {
    id: createEntityId("item"),
    name: belonging.name,
    quantity: 1,
    category: "misc",
    ...(belonging.description ? { description: belonging.description } : {}),
  };
}

/** Belongings that look like they belong to a party member (candidates to move into the inventory). */
export function partyBelongings(state: StoryRpgState, belongings: StoryIndexItem[]): StoryIndexItem[] {
  return belongings.filter((b) => b.status === "current" && state.party.some((member) => sameName(b.owner, member.name)));
}

export interface QuickSetupRpg {
  template: string;
  party: Array<{
    name: string;
    attributes: Record<string, number>;
    skills: Record<string, number>;
    resources: Record<string, number>;
    inventory: Array<Omit<StoryInventoryItem, "id">>;
  }>;
}

export function parseQuickSetupRpg(raw: unknown): QuickSetupRpg | null {
  if (!raw || typeof raw !== "object") return null;
  const v = raw as Record<string, unknown>;
  const template = RPG_TEMPLATES[str(v.template).toLowerCase()] ? str(v.template).toLowerCase() : "blank";
  const numbers = (value: unknown) =>
    Object.fromEntries(
      Object.entries(value && typeof value === "object" ? (value as Record<string, unknown>) : {})
        .map(([key, n]) => [key.trim(), int(n)] as const)
        .filter(([key]) => key),
    );
  const party = list(v.party)
    .map((m) => ({
      name: str(m.name),
      attributes: numbers(m.attributes),
      skills: numbers(m.skills),
      resources: Object.fromEntries(Object.entries(numbers(m.resources)).map(([k, n]) => [k.toLowerCase(), n])),
      inventory: list(m.inventory)
        .map((i) => {
          const bonusStat = str((i.bonus as Record<string, unknown> | undefined)?.stat);
          const bonusAmount = int((i.bonus as Record<string, unknown> | undefined)?.amount);
          return {
            name: str(i.name),
            quantity: Math.max(1, int(i.quantity) || 1),
            category: category(i.category) ?? "misc",
            ...(str(i.description) ? { description: str(i.description) } : {}),
            ...(str(i.container) ? { container: str(i.container) } : {}),
            ...(i.equipped === true ? { equipped: true } : {}),
            ...(bonusStat && bonusAmount ? { bonus: { stat: bonusStat, amount: bonusAmount } } : {}),
            ...(int(i.armour) > 0 ? { armour: int(i.armour) } : {}),
            ...(effects(i.effect) ? { effect: effects(i.effect) } : {}),
          };
        })
        .filter((i) => i.name),
    }))
    .filter((m) => m.name);
  return party.length ? { template, party } : null;
}

/** Builds the starting RPG state from Quick Setup (the first member is the player). */
export function quickSetupRpgState(setup: QuickSetupRpg, playerName: string, now = new Date().toISOString()): StoryRpgState {
  let state = createRpgState(setup.template, playerName, now);
  const members: StoryRpgMember[] = [];
  setup.party.forEach((entry, at) => {
    const isPlayer = at === 0 || sameName(entry.name, playerName);
    const base = isPlayer && !members.some((m) => m.isPlayer) ? { ...state.party[0]!, name: isPlayer && at === 0 ? playerName : entry.name } : createMember(state, entry.name);
    const member: StoryRpgMember = {
      ...base,
      attributes: { ...base.attributes, ...entry.attributes },
      skills: { ...entry.skills },
      resources: Object.fromEntries(
        Object.entries(base.resources).map(([key, pool]) => {
          const max = entry.resources[key] ?? pool.max;
          return [key, { current: max, max }];
        }),
      ),
      inventory: entry.inventory.map((item) => ({ ...item, id: createEntityId("item") })),
    };
    for (const name of Object.keys(entry.attributes)) if (!state.attributes.includes(name)) state = { ...state, attributes: [...state.attributes, name] };
    for (const name of Object.keys(entry.skills)) if (!state.skills.some((s) => s.name === name)) state = { ...state, skills: [...state.skills, { name }] };
    members.push(member);
  });
  if (!members.some((m) => m.isPlayer)) members.unshift(state.party[0]!);
  return { ...state, party: members };
}

export function remapRpgForBranch(state: StoryRpgState, idMap: Map<EntityId, EntityId>, now = new Date().toISOString()): StoryRpgState {
  let next = state;
  for (const entry of state.history) {
    if (!entry.undoneAt && entry.messageId && !idMap.has(entry.messageId)) next = undoRpgEntry(next, entry.id, now);
  }
  const processed: Record<string, string> = {};
  for (const [id, hash] of Object.entries(next.processed)) {
    const mapped = idMap.get(id);
    if (mapped) processed[mapped] = hash;
  }
  return {
    ...next,
    history: next.history
      .filter((entry) => !entry.messageId || idMap.has(entry.messageId))
      .map((entry) => (entry.messageId ? { ...entry, messageId: idMap.get(entry.messageId)! } : entry)),
    processed,
  };
}

/** A sequel keeps the party as they are, with a fresh history. */
export function carryRpgIntoSequel(state: StoryRpgState, now = new Date().toISOString()): StoryRpgState {
  return { ...state, enabledAt: now, history: [], processed: {} };
}
