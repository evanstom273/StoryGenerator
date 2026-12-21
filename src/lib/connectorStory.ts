// What the AI connection (worker/mcp) needs from a story beyond its transcript and index:
// a readable overview of its systems (money, Story Schedule, RPG party, police heat), and
// a new story built from a setup an outside AI wrote with Lyra, exactly as the app's own
// New Story page with Quick Setup would make it.

import type {
  EntityId,
  PlayerCharacter,
  Story,
  StoryIndex,
  StoryMessage,
  Universe,
  UniverseImport,
  UniversePackSnapshotV1,
} from "../types/models";
import { createEntityId } from "./ids";
import { HEAT_MEANING, clampHeat } from "./storyDice";
import { describeRecurring, formatMoney } from "./storyMoney";
import { isQuickSetupEmpty, quickSetupIndexEntries, quickSetupMoneyState, quickSetupWantsSchedule, type QuickSetupDraft } from "./storyQuickSetup";
import { keptSetup } from "./setupTemplates";
import { effectiveMax, levelForXp, quickSetupRpgState, unspentBoosts, xpForLevel } from "./storyRpg";
import { createScheduleState, currentCalendar, describeDay, describePaymentSchedule, scheduleOverview } from "./storySchedule";

const signed = (n: number) => (n >= 0 ? `+${n}` : `${n}`);
const RECENT = 15;

/** Money, calendar, party and heat, as text for the connector. Empty when the story uses none. */
export function formatStorySystems(story: Story, index: StoryIndex | null): string[] {
  const out: string[] = [];
  const money = story.money;
  if (money?.enabled) {
    const walletName = (id: EntityId | undefined) => money.wallets.find((w) => w.id === id)?.name ?? "?";
    out.push("## Money", `Currency: ${money.currencyName ?? money.currencySymbol}`, "", "### Balances");
    for (const wallet of money.wallets) out.push(`- ${wallet.name}${wallet.isPlayer ? " (player character)" : ""}: ${formatMoney(wallet.balance, money)}`);
    for (const charge of money.pending) out.push(`- Quoted, not paid yet: ${charge.description} ${formatMoney(charge.amount, money)} (${walletName(charge.walletId)})`);
    if (money.recurring.length) {
      out.push("", "### Regular payments");
      for (const r of money.recurring) out.push(`- ${r.label}: ${describeRecurring(money, r)}${r.schedule ? `, ${describePaymentSchedule(r.schedule)}` : ", paid when the story says so"}`);
    }
    if (money.prices?.length) {
      out.push("", "### Usual prices");
      for (const price of money.prices) out.push(`- ${price.label}: ${formatMoney(price.amount, money)}`);
    }
    const ledger = money.ledger.filter((entry) => !entry.undoneAt).slice(0, RECENT);
    if (ledger.length) {
      out.push("", `### Recent money (newest first)`);
      for (const entry of ledger) {
        out.push(`- ${walletName(entry.walletId)} ${formatMoney(entry.amount, money, { signed: true })}: ${entry.reason} (now ${formatMoney(entry.balanceAfter, money)})`);
      }
    }
    out.push("");
  }

  if (story.experiments?.schedule && story.schedule) {
    const cal = currentCalendar(story.schedule);
    const overview = scheduleOverview(cal, { money: money?.enabled ? money : undefined, threads: index?.threads, bets: index?.bets }, 14);
    const item = (i: { kind: string; label: string; detail?: string }) => `${i.kind === "bet" ? `Bet: ${i.label}` : i.label}${i.detail ? ` (${i.detail})` : ""}${i.kind === "payment" ? " [payment]" : ""}`;
    out.push("## Story Schedule", `Today in the story: ${describeDay(cal)}`);
    if (overview.today.length) out.push("", "### Due today", ...overview.today.map((i) => `- ${item(i)}`));
    if (overview.overdue.length) out.push("", "### Overdue, still open", ...overview.overdue.map((i) => `- ${item(i)}, was due ${describeDay(cal, i.day)}`));
    if (overview.upcoming.length) out.push("", "### Next two weeks", ...overview.upcoming.map((i) => `- ${describeDay(cal, i.day)}: ${item(i)}`));
    if (overview.blocked.length) out.push("", "### Can't run yet", ...overview.blocked.map((b) => `- ${b.label}: ${b.reason}`));
    const changes = story.schedule.history.slice(-RECENT).reverse();
    if (changes.length) {
      out.push("", "### Recent calendar changes (newest first)");
      for (const change of changes) out.push(`- ${describeDay(cal, change.fromDay)} → ${describeDay(cal, change.toDay)}: ${change.reason}${change.source === "manual" ? " (set by Lyra)" : ""}`);
    }
    out.push("");
  }

  const rpg = story.rpg;
  const ex = story.experiments ?? {};
  if (rpg && (ex.sheet || ex.resources || ex.inventory)) {
    out.push("## RPG party", `Template: ${rpg.template}`);
    for (const member of rpg.party) {
      const level = levelForXp(member.xp);
      out.push("", `### ${member.name}${member.isPlayer ? " (player character)" : ""}`);
      if (ex.sheet) {
        out.push(`Level ${level} · ${member.xp} XP (next level at ${xpForLevel(level + 1)})${unspentBoosts(member) ? ` · ${unspentBoosts(member)} boost(s) to spend` : ""}`);
        const attributes = Object.entries(member.attributes).map(([name, value]) => `${name} ${signed(value)}`);
        const skills = Object.entries(member.skills).filter(([, value]) => value).map(([name, value]) => `${name} ${signed(value)}`);
        if (attributes.length) out.push(`Attributes: ${attributes.join(", ")}`);
        if (skills.length) out.push(`Skills: ${skills.join(", ")}`);
      }
      if (ex.resources && rpg.resources.length) {
        out.push(rpg.resources.map((def) => `${def.label} ${member.resources[def.key]?.current ?? 0}/${effectiveMax(member, def.key)}`).join(" · "));
      }
      if (ex.inventory) {
        const describe = (i: (typeof member.inventory)[number]) => `${i.name}${i.quantity > 1 ? ` ×${i.quantity}` : ""}${i.equipped ? " (equipped)" : ""}`;
        const carried = member.inventory.filter((i) => !i.container);
        out.push(`Carrying: ${carried.length ? carried.map(describe).join(", ") : "nothing"}`);
        const places = new Map<string, string[]>();
        for (const i of member.inventory) if (i.container) places.set(i.container, [...(places.get(i.container) ?? []), describe(i)]);
        for (const [where, things] of places) out.push(`In ${where}: ${things.join(", ")}`);
      }
    }
    const history = rpg.history.filter((entry) => !entry.undoneAt).slice(0, RECENT);
    if (history.length) {
      const who = (id: EntityId) => rpg.party.find((m) => m.id === id)?.name ?? "?";
      out.push("", "### Recent changes (newest first)");
      for (const entry of history) {
        const what = entry.resource
          ? `${rpg.resources.find((r) => r.key === entry.resource!.key)?.label ?? entry.resource.key} ${signed(entry.resource.delta)}`
          : entry.item
            ? `${entry.item.snapshot.name} ${signed(entry.item.delta)}`
            : entry.xp
              ? `${signed(entry.xp)} XP`
              : "";
        out.push(`- ${who(entry.memberId)}${what ? ` ${what}` : ""}: ${entry.reason}`);
      }
    }
    out.push("");
  }

  if (ex.heat) {
    const heat = story.heat;
    const level = clampHeat(heat?.level ?? 0);
    out.push("## Police heat", `${level}/5: ${HEAT_MEANING[level]}`);
    const history = (heat?.history ?? []).slice(0, 10);
    if (history.length) out.push("", "### Recent changes (newest first)", ...history.map((e) => `- ${e.from} → ${e.to}: ${e.reason}${e.source === "manual" ? " (set by Lyra)" : ""}`));
    out.push("");
  }

  return out;
}

export interface NewStoryInput {
  title: string;
  universes: Universe[];
  /** Every universe import of those universes (they're copied into the story, as the app does). */
  universeImports: UniverseImport[];
  player: Pick<PlayerCharacter, "id" | "name">;
  importedCharacterIds: EntityId[];
  openingPrompt: string;
  setup: QuickSetupDraft | null;
  now?: string;
}

/** The records a new story starts with: the story, its "Chapter I." marker and (with a setup) its index. */
export function buildNewStory(input: NewStoryInput): { story: Story; chapterStart: StoryMessage; index: StoryIndex | null } {
  const now = input.now ?? new Date().toISOString();
  const storyId = createEntityId("story");
  const snapshots: UniversePackSnapshotV1[] = input.universes.map((universe) => ({
    snapshotVersion: 1,
    exportedAt: now,
    packVersion: 1,
    universe,
    universeImports: input.universeImports
      .filter((record) => record.universeId === universe.id)
      .sort((a, b) => new Date(b.importedAt).getTime() - new Date(a.importedAt).getTime()),
  }));
  let story: Story = {
    id: storyId,
    title: input.title.trim(),
    universeId: input.universes[0]!.id,
    universeIds: input.universes.map((u) => u.id),
    playerCharacterId: input.player.id,
    universePackSnapshot: snapshots[0],
    universePackSnapshots: snapshots.length > 1 ? snapshots : undefined,
    adultContentMode: "mature_non_graphic",
    matureFictionMode: true,
    autoIndexMode: "chapter",
    autoIndexInterval: 20,
    indexingCadence: "every_5_messages",
    currentSummary: input.openingPrompt.trim(),
    importedCharacterIds: [...new Set(input.importedCharacterIds.filter((id) => id && id !== input.player.id))],
    createdAt: now,
    updatedAt: now,
  };
  const chapterStart: StoryMessage = {
    id: createEntityId("story-message"),
    storyId,
    role: "system",
    content: "Chapter I.",
    timestamp: now,
    speakerType: "system",
    chapterBoundary: { kind: "start", label: "Chapter I" },
  };

  let index: StoryIndex | null = null;
  const setup = input.setup;
  if (setup) {
    if (!isQuickSetupEmpty(keptSetup(setup))) story = { ...story, startingSetup: keptSetup(setup) };
    const { locations, items } = quickSetupIndexEntries(setup, now);
    if (locations.length || items.length) {
      index = {
        id: `story-index:${storyId}`,
        storyId,
        chapterSummaries: [],
        characters: [],
        relationships: [],
        locations,
        items,
        indexedMessageCount: 0,
        updatedAt: now,
      };
    }
    const money = quickSetupMoneyState(setup, input.player.name, now);
    if (money) story = { ...story, money };
    if (setup.rpg?.keep) {
      const party = setup.rpg.party;
      const has = (count: (m: (typeof party)[number]) => number) => party.some((m) => count(m) > 0);
      const sheet = has((m) => Object.keys(m.attributes).length + Object.keys(m.skills).length);
      const resources = has((m) => Object.keys(m.resources).length);
      const inventory = has((m) => m.inventory.length);
      const all = !sheet && !resources && !inventory;
      story = {
        ...story,
        rpg: quickSetupRpgState(setup.rpg, input.player.name, now),
        experiments: { ...story.experiments, sheet: sheet || all, resources: resources || all, inventory: inventory || all },
      };
    }
    if (quickSetupWantsSchedule(setup)) {
      const start = setup.start?.keep
        ? { ...(setup.start.weekday !== undefined ? { weekday: setup.start.weekday } : {}), ...(setup.start.date ? { date: setup.start.date } : {}) }
        : {};
      story = { ...story, schedule: createScheduleState(start, now), experiments: { ...story.experiments, schedule: true } };
    }
  }
  return { story, chapterStart, index };
}
