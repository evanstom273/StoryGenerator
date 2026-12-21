// Setup templates: reusable Quick Setups. A template is a saved QuickSetupDraft, so it goes
// through the same path as a note the AI read: applying one copies it into the new story's
// draft, and creating the story mints fresh ids for everything (nothing links back).

import type { SetupTemplate, Story, StoryIndex } from "../types/models";
import { createEntityId } from "./ids";
import type { QuickSetupDraft, QuickSetupLocation } from "./storyQuickSetup";
import { currentCalendar, dateOn, weekdayOn } from "./storySchedule";

export type SetupSection = "locations" | "items" | "money" | "start" | "rpg";

export const SETUP_SECTIONS: Array<{ key: SetupSection; label: string }> = [
  { key: "locations", label: "Places and rooms" },
  { key: "items", label: "Belongings" },
  { key: "money", label: "Money" },
  { key: "start", label: "Start day" },
  { key: "rpg", label: "RPG party" },
];

export function emptySetup(): QuickSetupDraft {
  return { locations: [], items: [], money: null, start: null, rpg: null };
}

/** A deep copy, so edits to one never reach the other. */
export function cloneSetup(setup: QuickSetupDraft): QuickSetupDraft {
  return JSON.parse(JSON.stringify({ ...emptySetup(), ...setup })) as QuickSetupDraft;
}

/** The sections that have anything in them. */
export function setupSections(setup: QuickSetupDraft | null | undefined): SetupSection[] {
  if (!setup) return [];
  const has: Record<SetupSection, boolean> = {
    locations: setup.locations.length > 0,
    items: setup.items.length > 0,
    money: Boolean(setup.money && (setup.money.wallets.length || setup.money.recurring.length || setup.money.prices.length)),
    start: Boolean(setup.start && (setup.start.weekday !== undefined || setup.start.date)),
    rpg: Boolean(setup.rpg?.party.length),
  };
  return SETUP_SECTIONS.map((s) => s.key).filter((key) => has[key]);
}

/** Only the ticked parts, with every tick on (what a story or template keeps). */
export function keptSetup(setup: QuickSetupDraft): QuickSetupDraft {
  const copy = cloneSetup(setup);
  return {
    locations: copy.locations.filter((l) => l.keep),
    items: copy.items.filter((i) => i.keep),
    money: copy.money?.keep ? copy.money : null,
    start: copy.start?.keep ? copy.start : null,
    rpg: copy.rpg?.keep ? copy.rpg : null,
  };
}

/** A copy with only the chosen sections. */
export function pickSections(setup: QuickSetupDraft, sections: SetupSection[]): QuickSetupDraft {
  const copy = cloneSetup(setup);
  const want = new Set(sections);
  return {
    locations: want.has("locations") ? copy.locations : [],
    items: want.has("items") ? copy.items : [],
    money: want.has("money") ? copy.money : null,
    start: want.has("start") ? copy.start : null,
    rpg: want.has("rpg") ? copy.rpg : null,
  };
}

export function describeSetup(setup: QuickSetupDraft): string {
  const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
  const parts: string[] = [];
  if (setup.locations.length) parts.push(plural(setup.locations.length, "place", "places"));
  if (setup.items.length) parts.push(plural(setup.items.length, "belonging", "belongings"));
  if (setupSections(setup).includes("money")) parts.push("money");
  if (setupSections(setup).includes("start")) parts.push("start day");
  if (setup.rpg?.party.length) parts.push(`RPG party of ${setup.rpg.party.length}`);
  return parts.join(" · ") || "Empty";
}

export function newSetupTemplate(name: string, setup: QuickSetupDraft, extra: Partial<SetupTemplate> = {}): SetupTemplate {
  const now = new Date().toISOString();
  return { id: createEntityId("setup-template"), name: name.trim(), setup: keptSetup(setup), createdAt: now, updatedAt: now, ...extra };
}

export function duplicateSetupTemplate(template: SetupTemplate, existingNames: string[]): SetupTemplate {
  const taken = new Set(existingNames.map((n) => n.toLowerCase()));
  let name = `${template.name} (copy)`;
  for (let n = 2; taken.has(name.toLowerCase()); n += 1) name = `${template.name} (copy ${n})`;
  const { id: _id, source: _source, ...rest } = template;
  return newSetupTemplate(name, rest.setup, { description: rest.description });
}

// ── Putting several setups together ───────────────────────────────────────────

/** keep the current entry, use the incoming one, or (places) add the rooms the current one lacks. */
export type ConflictChoice = "current" | "new" | "rooms";

export interface SetupConflict {
  key: string;
  section: SetupSection;
  name: string;
  /** What's different, in a few words. */
  detail: string;
  choices: ConflictChoice[];
}

const nameKey = (name: string) => name.trim().toLowerCase().replace(/^the\s+/, "").replace(/[’']/g, "'").replace(/\s+/g, " ");
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const withoutKeep = <T extends { keep?: boolean }>(entry: T) => {
  const { keep: _keep, ...rest } = entry;
  return rest;
};

function missingRooms(current: QuickSetupLocation, incoming: QuickSetupLocation) {
  const have = new Set(current.rooms.map((r) => nameKey(r.name)));
  return incoming.rooms.filter((r) => !have.has(nameKey(r.name)));
}

const walletKey = (w: { name: string; isPlayer: boolean }) => (w.isPlayer ? "@player" : nameKey(w.name));
const paymentKey = (p: { wallet: string; label: string }) => `${nameKey(p.wallet)}|${nameKey(p.label)}`;

/** Where adding `incoming` would clash with what's already in `current`. Identical entries don't clash. */
export function findSetupConflicts(current: QuickSetupDraft, incoming: QuickSetupDraft): SetupConflict[] {
  const out: SetupConflict[] = [];
  for (const place of incoming.locations) {
    const match = current.locations.find((l) => nameKey(l.name) === nameKey(place.name));
    if (!match || same(withoutKeep(match), withoutKeep(place))) continue;
    const extra = missingRooms(match, place);
    out.push({
      key: `place:${nameKey(place.name)}`,
      section: "locations",
      name: place.name,
      detail: extra.length ? `The new one has ${extra.length} room${extra.length === 1 ? "" : "s"} this one doesn't (${extra.map((r) => r.name).join(", ")})` : "Described differently",
      choices: extra.length ? ["current", "new", "rooms"] : ["current", "new"],
    });
  }
  for (const item of incoming.items) {
    const match = current.items.find((i) => nameKey(i.name) === nameKey(item.name));
    if (match && !same(withoutKeep(match), withoutKeep(item))) {
      out.push({ key: `item:${nameKey(item.name)}`, section: "items", name: item.name, detail: "Described differently", choices: ["current", "new"] });
    }
  }
  if (current.money && incoming.money) {
    for (const wallet of incoming.money.wallets) {
      const match = current.money.wallets.find((w) => walletKey(w) === walletKey(wallet));
      if (match && match.balance !== wallet.balance) {
        out.push({ key: `wallet:${walletKey(wallet)}`, section: "money", name: wallet.isPlayer ? `${wallet.name} (player)` : wallet.name, detail: `Balance ${match.balance} now, ${wallet.balance} in the new one`, choices: ["current", "new"] });
      }
    }
    for (const payment of incoming.money.recurring) {
      const match = current.money.recurring.find((r) => paymentKey(r) === paymentKey(payment));
      if (match && !same(match, payment)) {
        out.push({ key: `payment:${paymentKey(payment)}`, section: "money", name: payment.label, detail: `${match.amount} now, ${payment.amount} in the new one`, choices: ["current", "new"] });
      }
    }
    for (const price of incoming.money.prices) {
      const match = current.money.prices.find((p) => nameKey(p.label) === nameKey(price.label));
      if (match && match.amount !== price.amount) {
        out.push({ key: `price:${nameKey(price.label)}`, section: "money", name: price.label, detail: `${match.amount} now, ${price.amount} in the new one`, choices: ["current", "new"] });
      }
    }
  }
  if (current.start && incoming.start && !same(withoutKeep(current.start), withoutKeep(incoming.start))) {
    out.push({ key: "start", section: "start", name: "Start day", detail: "The new one starts on a different day", choices: ["current", "new"] });
  }
  if (current.rpg && incoming.rpg) {
    for (const member of incoming.rpg.party) {
      const match = current.rpg.party.find((m) => nameKey(m.name) === nameKey(member.name));
      if (match && !same(match, member)) {
        out.push({ key: `rpg:${nameKey(member.name)}`, section: "rpg", name: member.name, detail: "Different stats or gear", choices: ["current", "new"] });
      }
    }
  }
  return out;
}

/**
 * Adds `incoming` to `current`. New things are added; clashes follow `choices` (default: keep
 * current, so nothing is ever overwritten without asking). Returns notes on what was kept.
 */
export function mergeSetup(
  current: QuickSetupDraft,
  incomingSetup: QuickSetupDraft,
  choices: Record<string, ConflictChoice> = {},
): { setup: QuickSetupDraft; notes: string[] } {
  const next = cloneSetup(current);
  const incoming = cloneSetup(incomingSetup);
  const notes: string[] = [];
  const choice = (key: string) => choices[key] ?? "current";

  for (const place of incoming.locations) {
    const at = next.locations.findIndex((l) => nameKey(l.name) === nameKey(place.name));
    if (at < 0) next.locations.push(place);
    else if (choice(`place:${nameKey(place.name)}`) === "new") next.locations[at] = place;
    else if (choice(`place:${nameKey(place.name)}`) === "rooms") {
      next.locations[at] = { ...next.locations[at]!, rooms: [...next.locations[at]!.rooms, ...missingRooms(next.locations[at]!, place)] };
    }
  }
  for (const item of incoming.items) {
    const at = next.items.findIndex((i) => nameKey(i.name) === nameKey(item.name));
    if (at < 0) next.items.push(item);
    else if (choice(`item:${nameKey(item.name)}`) === "new") next.items[at] = item;
  }

  if (incoming.money) {
    if (!next.money) next.money = incoming.money;
    else {
      const money = next.money;
      const from = incoming.money;
      const label = (m: typeof money) => m.currencyName || m.currencySymbol || "";
      if ((from.currencyName || from.currencySymbol) && label(from) !== label(money) && (money.currencyName || money.currencySymbol)) {
        notes.push(`Kept ${label(money)} as the currency (the new setup uses ${label(from)}).`);
      }
      if (!money.currencyName && !money.currencySymbol) {
        if (from.currencySymbol) money.currencySymbol = from.currencySymbol;
        if (from.currencyName) money.currencyName = from.currencyName;
      }
      for (const wallet of from.wallets) {
        const at = money.wallets.findIndex((w) => walletKey(w) === walletKey(wallet));
        if (at < 0) money.wallets.push(wallet);
        else if (choice(`wallet:${walletKey(wallet)}`) === "new") money.wallets[at] = wallet;
      }
      for (const payment of from.recurring) {
        const at = money.recurring.findIndex((r) => paymentKey(r) === paymentKey(payment));
        if (at < 0) money.recurring.push(payment);
        else if (choice(`payment:${paymentKey(payment)}`) === "new") money.recurring[at] = payment;
      }
      for (const price of from.prices) {
        const at = money.prices.findIndex((p) => nameKey(p.label) === nameKey(price.label));
        if (at < 0) money.prices.push(price);
        else if (choice(`price:${nameKey(price.label)}`) === "new") money.prices[at] = price;
      }
      money.keep = money.keep || from.keep;
    }
  }

  if (incoming.start && (!next.start || choice("start") === "new")) next.start = incoming.start;

  if (incoming.rpg) {
    if (!next.rpg) next.rpg = incoming.rpg;
    else {
      if (incoming.rpg.template !== next.rpg.template) notes.push(`Kept the ${next.rpg.template} RPG template (the new setup uses ${incoming.rpg.template}).`);
      for (const member of incoming.rpg.party) {
        const at = next.rpg.party.findIndex((m) => nameKey(m.name) === nameKey(member.name));
        if (at < 0) next.rpg.party.push(member);
        else if (choice(`rpg:${nameKey(member.name)}`) === "new") next.rpg.party[at] = member;
      }
      next.rpg.keep = next.rpg.keep || incoming.rpg.keep;
    }
  }
  return { setup: next, notes };
}

// ── From a story ─────────────────────────────────────────────────────────────

/**
 * A story's places, belongings, money, day and party as they stand now, as a setup: the
 * facts only, without moments, developments, history or anything else the story has done.
 */
export function setupFromStory(story: Story, index: StoryIndex | null): QuickSetupDraft {
  const locations = (index?.locations ?? [])
    .filter((place) => place.status !== "former")
    .map((place) => ({
      name: place.name,
      ...(place.kind ? { kind: place.kind } : {}),
      description: place.description ?? "",
      associations: [...(place.associations ?? [])],
      rooms: (place.rooms ?? []).map((room) => ({ name: room.name, description: room.description ?? "", ...(room.owner ? { owner: room.owner } : {}) })),
      keep: true,
    }));
  const items = (index?.items ?? [])
    .filter((item) => item.status !== "gone")
    .map((item) => ({
      name: item.name,
      ...(item.owner ? { owner: item.owner } : {}),
      description: item.description ?? "",
      ...(item.whereabouts ? { whereabouts: item.whereabouts } : {}),
      keep: true,
    }));

  const m = story.money;
  const walletName = (id: string | undefined) => m?.wallets.find((w) => w.id === id)?.name ?? "";
  const money = m?.enabled
    ? {
        currencySymbol: m.currencySymbol,
        ...(m.currencyName ? { currencyName: m.currencyName } : {}),
        wallets: m.wallets.map((w) => ({ name: w.name, balance: w.balance, isPlayer: Boolean(w.isPlayer) })),
        recurring: m.recurring.map((r) => ({
          wallet: walletName(r.walletId),
          label: r.label,
          amount: r.amount,
          ...(r.toWalletId ? { to: walletName(r.toWalletId) } : {}),
          ...(r.schedule ? { schedule: r.schedule } : {}),
        })),
        prices: (m.prices ?? []).map((p) => ({ label: p.label, amount: p.amount })),
        keep: true,
      }
    : null;

  let start: QuickSetupDraft["start"] = null;
  if (story.experiments?.schedule && story.schedule) {
    const cal = currentCalendar(story.schedule);
    const weekday = weekdayOn(cal, cal.day);
    const date = dateOn(cal, cal.day);
    if (weekday !== undefined || date) start = { ...(weekday !== undefined ? { weekday } : {}), ...(date ? { date } : {}), keep: true };
  }

  const r = story.rpg;
  const rpg = r?.party.length
    ? {
        template: r.template,
        // The player character goes first: whoever plays the new story takes that place.
        party: [...r.party]
          .sort((a, b) => Number(Boolean(b.isPlayer)) - Number(Boolean(a.isPlayer)))
          .map((member) => ({
            name: member.name,
            attributes: { ...member.attributes },
            skills: { ...member.skills },
            resources: Object.fromEntries(Object.entries(member.resources).map(([key, pool]) => [key, pool.max])),
            inventory: member.inventory.map(({ id: _id, ...item }) => ({ ...item })),
          })),
        keep: true,
      }
    : null;

  return { locations, items, money, start, rpg };
}
