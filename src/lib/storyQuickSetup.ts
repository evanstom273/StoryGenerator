import type {
  EntityId,
  StoryCalendarDate,
  StoryPaymentSchedule,
  StoryIndexItem,
  StoryIndexLocation,
  StoryIndexRoom,
  StoryMoneyState,
} from "../types/models";
import { escapeBareQuotes } from "./ai/json";
import { createEntityId } from "./ids";
import { parseCalendarDate, parseWeekday } from "./storySchedule";
import { parseQuickSetupRpg, type QuickSetupRpg } from "./storyRpg";
import { createMoneyState, roundMoney } from "./storyMoney";

/**
 * Quick setup: Lyra describes a new story's starting world in a note (homes, cars,
 * belongings, money) and one AI call turns it into pinned index entries and a money setup.
 */

export interface QuickSetupRoom {
  name: string;
  description: string;
  owner?: string;
}

export interface QuickSetupLocation {
  name: string;
  kind?: string;
  description: string;
  associations: string[];
  rooms: QuickSetupRoom[];
  keep: boolean;
}

export interface QuickSetupItem {
  name: string;
  owner?: string;
  description: string;
  whereabouts?: string;
  keep: boolean;
}

export interface QuickSetupWallet {
  name: string;
  balance: number;
  isPlayer: boolean;
}

export interface QuickSetupRecurring {
  wallet: string;
  label: string;
  /** Signed: positive pays in, negative pays out. Transfers are negative. */
  amount: number;
  /** A transfer: the wallet the money goes into. */
  to?: string;
  /** Story Schedule: when it runs, if the note says. */
  schedule?: StoryPaymentSchedule;
}

export interface QuickSetupPrice {
  label: string;
  amount: number;
}

export interface QuickSetupMoney {
  currencySymbol?: string;
  currencyName?: string;
  wallets: QuickSetupWallet[];
  recurring: QuickSetupRecurring[];
  prices: QuickSetupPrice[];
  keep: boolean;
}

export interface QuickSetupDraft {
  locations: QuickSetupLocation[];
  items: QuickSetupItem[];
  money: QuickSetupMoney | null;
  /** Story Schedule: the day the story starts on, when the note says. */
  start?: { weekday?: number; date?: StoryCalendarDate; keep: boolean } | null;
  /** RPG: the party's template, stats, resources and gear, when the note describes them. */
  rpg?: (QuickSetupRpg & { keep: boolean }) | null;
}

export function isQuickSetupEmpty(draft: QuickSetupDraft | null): boolean {
  return !draft || (!draft.locations.length && !draft.items.length && !draft.money && !draft.start && !draft.rpg);
}

/** Whether applying this draft should switch Story Schedule on. */
export function quickSetupWantsSchedule(draft: QuickSetupDraft): boolean {
  return Boolean(draft.start?.keep || (draft.money?.keep && draft.money.recurring.some((r) => r.schedule)));
}

/** The setup's JSON shape and rules (shared with the AI connection's create_story). */
export function quickSetupFormat(playerName: string): string {
  return [
    "Use only what the note says. Don't invent places, rooms, objects or amounts it doesn't mention. Keep EVERY detail it gives, close to its own wording: makes, colours, engines, floors, what's in each room, who owns it and how (mortgage, paid off, jointly), how long, who maintains it, what it's used for. Don't summarise.",
    "",
    "Return:",
    "{",
    '  "locations": [{ "name": "Jamie\'s Apartment", "kind": "home", "description": "…", "associations": ["Jamie lives here"], "rooms": [{ "name": "Bedroom", "floor": "First floor", "description": "…", "owner": "Jamie" }] }],',
    '  "items": [{ "name": "Jamie\'s Car", "owner": "Jamie", "description": "…", "whereabouts": "In the underground garage" }],',
    '  "money": { "currencySymbol": "$", "currencyName": null, "wallets": [{ "name": "Jamie", "balance": 2400, "isPlayer": true }], "recurring": [{ "wallet": "Jamie", "label": "Rent", "amount": -1800 }, { "wallet": "Jamie", "to": "Joint savings", "label": "Savings transfer", "amount": -750 }], "prices": [{ "label": "Coffee at the bodega", "amount": 3.5 }] },',
    '  "start": { "weekday": "Monday", "date": "06-22" },',
    '  "rpg": { "template": "fantasy", "party": [{ "name": "Jamie", "attributes": { "Strength": 2 }, "skills": { "Archery": 1 }, "resources": { "health": 120, "magicka": 50 }, "inventory": [{ "name": "Hunting bow", "quantity": 1, "category": "weapon", "equipped": true, "bonus": { "stat": "Archery", "amount": 1 } }, { "name": "Healing potion", "quantity": 3, "category": "consumable", "effect": [{ "resource": "health", "amount": 25 }] }, { "name": "Iron armour", "category": "armour", "equipped": true, "armour": 5 }, { "name": "Spare arrows", "quantity": 40, "category": "weapon", "container": "Chest at home" }] }] }',
    "}",
    "",
    "- rpg: only if the note describes RPG stats, skills, health/stamina/magicka, a party or the party's gear; otherwise null. template is fantasy, modern, superhero or blank (whichever fits). party: the player character first, then companions. attributes run about -1 to +3, skills +1 or +2; leave out what the note doesn't say. resources: maximums only. inventory: what each party member carries (container empty) or keeps somewhere (container named), with quantities, equipped gear, bonuses, armour and what consumables do. When rpg is given, the party's own gear goes ONLY in rpg, not in items.",
    "- start: only if the note says what day or date the story begins on. date is \"MM-DD\", or \"YYYY-MM-DD\" when it gives a year; omit what it doesn't say. Never invent a year. Use null when the note says neither.",
    '- A regular payment with a day gets "schedule": {"kind": "monthly", "dayOfMonth": 25}, {"kind": "weekly", "weekday": "Friday", "everyWeeks": 1} (2 for every two weeks), or {"kind": "once", "date": "07-01"}. Omit schedule when the note gives no day.',
    "- locations: homes, workplaces, hangouts and other places. kind is a short word (home, workplace, school, hangout, shop). Rooms and areas (garage, balcony, a kid's bedroom) go in rooms, with owner when it's someone's room. When the note says which floor or part of the place a room is on, including by listing it under a heading (GROUND FLOOR, BASEMENT, GROUNDS), EVERY room under it gets that as floor. Otherwise omit floor.",
    "- items: belongings and objects (cars, phones, pets' gear, keepsakes). One person's thing is its own entry. Name it with the owner (\"Jamie's Car\").",
    `- money: only if the note mentions money. ${playerName}'s wallet has isPlayer true. Others (a joint account, a sibling) get their own wallet. recurring is wages, allowance, rent and bills: positive pays in, negative pays out. A regular transfer between two wallets is ONE entry: wallet is where it comes from, to is where it goes, amount negative. Never split a transfer into two entries. prices are usual costs of things. Use currencyName instead of a symbol for named currencies ("Septims"). Use null for money if the note has none.`,
    "- Use people's names as the note gives them. A wallet keeps its full name (\"Jamie Diaz\", not \"Jamie\"), and a payment's wallet and to repeat that name exactly.",
  ].join("\n");
}

export function buildQuickSetupPrompt(params: { playerName: string; otherNames: string[]; note: string }): {
  system: string;
  user: string;
} {
  const system = [
    "You turn a writer's setup note for a new story into structured starting facts. Return JSON only.",
    quickSetupFormat(params.playerName),
  ].join("\n");
  const user = [
    `Player character: ${params.playerName}`,
    params.otherNames.length ? `Other characters in this story: ${params.otherNames.join(", ")}` : "",
    "",
    "Setup note:",
    params.note.trim(),
  ]
    .filter((line, at, all) => line || all[at - 1])
    .join("\n");
  return { system, user };
}

const str = (value: unknown): string => (typeof value === "string" ? value.trim() : "");
const num = (value: unknown): number | null => {
  const n = typeof value === "number" ? value : typeof value === "string" ? Number(value.replace(/[^0-9.-]/g, "")) : NaN;
  return Number.isFinite(n) ? n : null;
};
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const obj = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};

/** Reads the model's reply. Throws a plain message when it's cut short or isn't usable JSON, never half a setup. */
export function parseQuickSetupReply(text: string, truncated = false): QuickSetupDraft {
  if (truncated) {
    throw new Error("That setup was too long to read in one go. Split the note in two and preview each half: the second is added to the first.");
  }
  const json = text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1);
  for (const candidate of [json, escapeBareQuotes(json)]) {
    try {
      return parseQuickSetup(JSON.parse(candidate));
    } catch {
      // try the next one
    }
  }
  throw new Error("The AI's answer came back garbled, so nothing was set up. Your note is fine: press Preview again.");
}

/** The floor goes at the front of the room's description, where the story and the index both see it. */
function roomDescription(floor: string, description: string): string {
  if (!floor || description.toLowerCase().includes(floor.toLowerCase())) return description;
  const where = `${floor.charAt(0).toUpperCase()}${floor.slice(1).replace(/\.$/, "")}.`;
  return description ? `${where} ${description}` : where;
}

export function parseQuickSetup(raw: unknown): QuickSetupDraft {
  const root = obj(raw);
  const locations = list(root.locations)
    .map(obj)
    .filter((l) => str(l.name))
    .map<QuickSetupLocation>((l) => ({
      name: str(l.name),
      ...(str(l.kind) ? { kind: str(l.kind) } : {}),
      description: str(l.description),
      associations: list(l.associations).map(str).filter(Boolean),
      rooms: list(l.rooms)
        .map(obj)
        .filter((r) => str(r.name))
        .map((r) => ({ name: str(r.name), description: roomDescription(str(r.floor), str(r.description)), ...(str(r.owner) ? { owner: str(r.owner) } : {}) })),
      keep: true,
    }));
  const items = list(root.items)
    .map(obj)
    .filter((i) => str(i.name))
    .map<QuickSetupItem>((i) => ({
      name: str(i.name),
      ...(str(i.owner) ? { owner: str(i.owner) } : {}),
      description: str(i.description),
      ...(str(i.whereabouts) ? { whereabouts: str(i.whereabouts) } : {}),
      keep: true,
    }));
  const m = root.money && typeof root.money === "object" ? obj(root.money) : null;
  let money: QuickSetupMoney | null = null;
  if (m) {
    const wallets = list(m.wallets)
      .map(obj)
      .filter((w) => str(w.name))
      .map((w) => ({ name: str(w.name), balance: num(w.balance) ?? 0, isPlayer: w.isPlayer === true }));
    const recurring = list(m.recurring)
      .map(obj)
      .map((r) => {
        const schedule = parsePaymentSchedule(r.schedule);
        return { wallet: str(r.wallet), label: str(r.label), amount: num(r.amount) ?? 0, ...(str(r.to) ? { to: str(r.to) } : {}), ...(schedule ? { schedule } : {}) };
      })
      .filter((r) => r.label && r.amount);
    const prices = list(m.prices)
      .map(obj)
      .map((p) => ({ label: str(p.label), amount: Math.abs(num(p.amount) ?? 0) }))
      .filter((p) => p.label && p.amount);
    if (wallets.length || recurring.length || prices.length) {
      money = {
        ...(str(m.currencySymbol) ? { currencySymbol: str(m.currencySymbol) } : {}),
        ...(str(m.currencyName) ? { currencyName: str(m.currencyName) } : {}),
        wallets,
        recurring,
        prices,
        keep: true,
      };
    }
  }
  const s = root.start && typeof root.start === "object" ? obj(root.start) : null;
  const startDate = s ? parseCalendarDate(s.date) : undefined;
  const startWeekday = s ? parseWeekday(s.weekday) : undefined;
  const start = startDate || startWeekday !== undefined
    ? { ...(startWeekday !== undefined ? { weekday: startWeekday } : {}), ...(startDate ? { date: startDate } : {}), keep: true }
    : null;
  const parsedRpg = parseQuickSetupRpg(root.rpg);
  return { locations, items, money, start, rpg: parsedRpg ? { ...parsedRpg, keep: true } : null };
}

/** The kept places and belongings as pinned index entries, so indexing never overwrites them. */
export function quickSetupIndexEntries(
  draft: QuickSetupDraft,
  now = new Date().toISOString(),
): { locations: StoryIndexLocation[]; items: StoryIndexItem[] } {
  const locations = draft.locations
    .filter((l) => l.keep)
    .map<StoryIndexLocation>((l) => ({
      id: createEntityId("location"),
      name: l.name,
      aliases: [],
      ...(l.kind ? { kind: l.kind } : {}),
      description: l.description,
      associations: l.associations,
      status: "current",
      developments: [],
      provenance: [],
      pinned: true,
      rooms: l.rooms.map<StoryIndexRoom>((r) => ({
        id: createEntityId("room"),
        name: r.name,
        aliases: [],
        description: r.description,
        ...(r.owner ? { owner: r.owner } : {}),
        moments: [],
        developments: [],
        provenance: [],
        pinned: true,
        updatedAt: now,
      })),
      updatedAt: now,
    }));
  const items = draft.items
    .filter((i) => i.keep)
    .map<StoryIndexItem>((i) => ({
      id: createEntityId("item"),
      name: i.name,
      aliases: [],
      ...(i.owner ? { owner: i.owner } : {}),
      description: i.description,
      ...(i.whereabouts ? { whereabouts: i.whereabouts } : {}),
      status: "current",
      developments: [],
      provenance: [],
      pinned: true,
      updatedAt: now,
    }));
  return { locations, items };
}

/** {"kind":"monthly","dayOfMonth":25} / {"kind":"weekly","weekday":"Friday","everyWeeks":2} / {"kind":"once","date":"07-01"}. */
function parsePaymentSchedule(value: unknown): StoryPaymentSchedule | undefined {
  const v = obj(value);
  if (v.kind === "monthly") {
    const dayOfMonth = Math.round(Number(v.dayOfMonth));
    return dayOfMonth >= 1 && dayOfMonth <= 31 ? { kind: "monthly", dayOfMonth } : undefined;
  }
  if (v.kind === "weekly") {
    const weekday = parseWeekday(v.weekday);
    if (weekday === undefined) return undefined;
    // Two-weekly cycles count from the day the story starts (day 0).
    return Number(v.everyWeeks) === 2 ? { kind: "weekly", weekday, everyWeeks: 2, startDay: 0 } : { kind: "weekly", weekday, everyWeeks: 1 };
  }
  if (v.kind === "once") {
    const date = parseCalendarDate(v.date);
    return date ? { kind: "once", date } : undefined;
  }
  return undefined;
}

const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * The one wallet a payment means: the same name, or a shorter or longer form of it ("Jamie" for
 * "Jamie Diaz"). Nothing if two could match, so money never goes to a guess.
 */
function matchWallet<T extends { name: string }>(wallets: readonly T[], name: string | undefined): T | undefined {
  if (!name?.trim()) return undefined;
  const exact = wallets.find((w) => sameName(w.name, name));
  if (exact) return exact;
  const words = (value: string) => value.toLowerCase().replace(/['’]s\b/g, "").split(/[^\p{L}\p{N}]+/u).filter((w) => w && w !== "wallet" && w !== "account");
  const wanted = words(name);
  const close = wallets.filter((w) => {
    const has = words(w.name);
    const [short, long] = has.length < wanted.length ? [has, wanted] : [wanted, has];
    return short.length > 0 && short.every((word, at) => long[at] === word);
  });
  return close.length === 1 ? close[0] : undefined;
}

/** A fresh money setup from the kept money section (null when there's none to keep). */
export function quickSetupMoneyState(
  draft: QuickSetupDraft,
  playerName: string,
  now = new Date().toISOString(),
): StoryMoneyState | null {
  const money = draft.money;
  if (!money?.keep) return null;
  const state = createMoneyState(playerName, money.currencySymbol || "£", now);
  if (money.currencyName) state.currencyName = money.currencyName;
  const player = state.wallets[0]!;
  // Payments name wallets as the setup does, which for the player may not be their full name.
  const named: { name: string; id: EntityId }[] = [{ name: playerName, id: player.id }];
  for (const wallet of money.wallets) {
    if (wallet.isPlayer || sameName(wallet.name, playerName)) {
      if (!sameName(wallet.name, playerName)) named.push({ name: wallet.name, id: player.id });
      player.balance = roundMoney(wallet.balance);
    } else if (!state.wallets.some((w) => sameName(w.name, wallet.name))) {
      const id = createEntityId("wallet");
      state.wallets.push({ id, name: wallet.name, balance: roundMoney(wallet.balance) });
      named.push({ name: wallet.name, id });
    }
  }
  const walletId = (name: string): EntityId => matchWallet(named, name)?.id ?? player.id;
  state.recurring = money.recurring.map((r) => {
    const from = walletId(r.wallet);
    const to = matchWallet(named, r.to)?.id;
    return {
      id: createEntityId("recurring"),
      walletId: from,
      label: r.label,
      ...(to && to !== from ? { toWalletId: to, amount: -Math.abs(roundMoney(r.amount)) } : { amount: roundMoney(r.amount) }),
      ...(r.schedule ? { schedule: r.schedule } : {}),
    };
  });
  if (money.prices.length) {
    state.prices = money.prices.map((p) => ({ id: createEntityId("price"), label: p.label, amount: roundMoney(p.amount) }));
  }
  return state;
}
