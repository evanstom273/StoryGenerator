/**
 * Experimental per-story systems that ride along with indexing: bets, scoreboards,
 * health and the phone. They're extracted in the same AI call as the rest of the
 * index (no extra calls), merged here, and fed back to the story AI.
 */
import { parseDueOn } from "./storySchedule";
import { createEntityId } from "./ids";
import type {
  EntityId,
  StoryExperiments,
  StoryHealthKind,
  StoryHealthReading,
  StoryIndex,
  StoryIndexBet,
  StoryIndexHealth,
  StoryIndexPhoneChat,
  StoryIndexScoreboard,
  StoryIndexThread,
  StoryMoneyState,
  StoryWallet,
} from "../types/models";

// ── Extraction shapes ──────────────────────────────────────────────────────────

export interface ExtractedBet {
  name: string;
  matchedId?: string;
  parties?: string[];
  stakes?: string;
  amount?: number;
  status?: "open" | "settled" | "off";
  winner?: string;
  loser?: string;
  description?: string;
  developments?: string[];
  /** Story Schedule: the day it's decided, read with parseDueOn. */
  dueOn?: unknown;
}

export interface ExtractedScoreboard {
  name: string;
  matchedId?: string;
  players?: string[];
  results?: Array<{ winner: string; points?: number; note?: string }>;
}

export interface ExtractedHealth {
  name: string;
  matchedId?: string;
  person: string;
  kind?: StoryHealthKind;
  description?: string;
  management?: string;
  item?: string;
  due?: string;
  status?: "active" | "resolved";
  readings?: StoryHealthReading[];
  developments?: string[];
}

export interface ExtractedPhoneChat {
  matchedId?: string;
  name?: string;
  members: string[];
  isGroup?: boolean;
  messages: Array<{ from: string; text: string }>;
}

export interface SystemsExtraction {
  bets?: ExtractedBet[];
  scoreboards?: ExtractedScoreboard[];
  health?: ExtractedHealth[];
  phone?: ExtractedPhoneChat[];
}

export const MAX_HEALTH_READINGS = 40;
export const MAX_PHONE_MESSAGES = 300;
const HEALTH_KINDS: StoryHealthKind[] = ["condition", "injury", "illness", "medication", "appointment"];

export function anyExperimentOn(experiments: StoryExperiments | undefined): boolean {
  return Boolean(experiments?.bets || experiments?.scoreboards || experiments?.health || experiments?.phone);
}

// ── Helpers ────────────────────────────────────────────────────────────────────

export const nameKey = (value: string) =>
  value.trim().toLowerCase().replace(/['"“”‘’]/g, "").replace(/\s+/g, " ");
const looseKey = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

const text = (value: unknown) => (typeof value === "string" && value.trim() ? value.trim() : undefined);
function list(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((v): v is string => typeof v === "string" && Boolean(v.trim())).map((v) => v.trim());
}
const records = (value: unknown) =>
  Array.isArray(value) ? value.filter((v): v is Record<string, unknown> => Boolean(v && typeof v === "object")) : [];

function addUnique(target: string[], values: string[] | undefined) {
  for (const value of values ?? []) {
    if (!target.some((existing) => nameKey(existing) === nameKey(value))) target.push(value);
  }
}

function findNamed<T extends { id: string; name: string; aliases: string[] }>(entries: T[], name: string, matchedId?: string) {
  if (matchedId) {
    const byId = entries.find((entry) => entry.id === matchedId);
    if (byId) return byId;
  }
  const key = nameKey(name);
  return entries.find((entry) => nameKey(entry.name) === key || entry.aliases.some((alias) => nameKey(alias) === key));
}

const samePerson = (a: string | undefined, b: string | undefined) => {
  if (!a || !b) return false;
  const ka = nameKey(a);
  const kb = nameKey(b);
  return ka === kb || ka.split(" ")[0] === kb.split(" ")[0];
};

function parseNumber(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value) && value > 0) return value;
  if (typeof value === "string") {
    const n = Number(value.replace(/[^0-9.]/g, ""));
    if (Number.isFinite(n) && n > 0) return n;
  }
  return undefined;
}

// ── Parse ──────────────────────────────────────────────────────────────────────

export function parseSystemsExtraction(obj: Record<string, unknown>): SystemsExtraction {
  const result: SystemsExtraction = {};
  if (Array.isArray(obj.bets)) {
    result.bets = records(obj.bets)
      .map((b) => {
        const status = text(b.status)?.toLowerCase();
        return {
          name: text(b.name) ?? "",
          matchedId: text(b.matchedId),
          parties: list(b.parties),
          stakes: text(b.stakes),
          amount: parseNumber(b.amount),
          status: status === "settled" || status === "won" || status === "lost" ? ("settled" as const) : status === "off" || status === "called off" ? ("off" as const) : status === "open" ? ("open" as const) : undefined,
          winner: text(b.winner),
          loser: text(b.loser),
          description: text(b.description),
          developments: list(b.developments),
          ...(b.dueOn && typeof b.dueOn === "object" ? { dueOn: b.dueOn } : {}),
        };
      })
      .filter((b) => Boolean(b.name));
  }
  if (Array.isArray(obj.scoreboards)) {
    result.scoreboards = records(obj.scoreboards)
      .map((s) => ({
        name: text(s.name) ?? "",
        matchedId: text(s.matchedId),
        players: list(s.players),
        results: records(s.results)
          .map((r) => ({ winner: text(r.winner) ?? "", points: parseNumber(r.points), note: text(r.note) }))
          .filter((r) => Boolean(r.winner)),
      }))
      .filter((s) => Boolean(s.name));
  }
  if (Array.isArray(obj.health)) {
    result.health = records(obj.health)
      .map((h) => {
        const kind = text(h.kind)?.toLowerCase() as StoryHealthKind | undefined;
        const status = text(h.status)?.toLowerCase();
        return {
          name: text(h.name) ?? "",
          matchedId: text(h.matchedId),
          person: text(h.person) ?? "",
          kind: kind && HEALTH_KINDS.includes(kind) ? kind : undefined,
          description: text(h.description),
          management: text(h.management),
          item: text(h.item),
          due: text(h.due),
          status: status === "resolved" ? ("resolved" as const) : status === "active" ? ("active" as const) : undefined,
          readings: records(h.readings)
            .map((r) => ({ value: text(r.value) ?? "", ...(text(r.note) ? { note: text(r.note) } : {}) }))
            .filter((r) => Boolean(r.value)),
          developments: list(h.developments),
        };
      })
      .filter((h) => Boolean(h.name && h.person));
  }
  if (Array.isArray(obj.phone)) {
    result.phone = records(obj.phone)
      .map((c) => ({
        matchedId: text(c.matchedId),
        name: text(c.name),
        members: list(c.members),
        isGroup: typeof c.isGroup === "boolean" ? c.isGroup : undefined,
        messages: records(c.messages)
          .map((m) => ({ from: text(m.from) ?? "", text: text(m.text) ?? "" }))
          .filter((m) => Boolean(m.from && m.text)),
      }))
      .filter((c) => c.messages.length > 0 && (c.members.length >= 2 || Boolean(c.matchedId) || Boolean(c.name)));
  }
  return result;
}

// ── Indexing prompt ────────────────────────────────────────────────────────────

export function buildSystemsPromptSections(
  experiments: StoryExperiments | undefined,
  index: Pick<StoryIndex, "bets" | "scoreboards" | "health" | "phone"> | null,
  /** RPG inventory: the party, whose carried things live in the inventory. */
  partyNames?: string[],
): {
  existing: string[];
  guidance: string[];
  schema: string[];
} {
  const existing: string[] = [];
  const guidance: string[] = [];
  const schema: string[] = [];
  if (!experiments) return { existing, guidance, schema };

  if (experiments.inventory && partyNames?.length) {
    guidance.push(
      "### Inventory:",
      `- The party (${partyNames.join(", ")}) has its own inventory tracked elsewhere. Don't add new Belongings for things they carry or keep (weapons, potions, gear, loot); Belongings are for everyone else's things and places.`,
      "",
    );
  }

  if (experiments.schedule) {
    guidance.push(
      "### Story Schedule:",
      '- For an open thread or bet with a CONCRETE day the story states, add "dueOn": {"weekday": "Thursday"}, {"date": "06-25"} (or "2027-06-25" if a year is given), or {"inDays": 1} for "tomorrow" (counted from the day it was said). Omit dueOn when there is no concrete day ("soon", "after dinner", "some time").',
      "",
    );
  }

  if (experiments.bets) {
    const bets = index?.bets ?? [];
    existing.push(
      "### Existing Bets:",
      bets.length
        ? bets.map((b) => `- ID: ${b.id} | Bet: "${b.name}" | Between: [${b.parties.join(", ")}] | Stakes: ${b.stakes || "?"} | Status: ${b.status}${b.winner ? ` | Won by: ${b.winner}` : ""}`).join("\n")
        : "None recorded yet.",
      "",
    );
    guidance.push(
      "### Bets:",
      "- Record a bet ONLY when characters make a real wager with agreed stakes (\"twenty bucks says…\", \"loser does the dishes for a week\", a shaken-on bet). Not a figure of speech (\"I bet you're tired\"), not a dare with nothing staked, not a threat.",
      "- stakes is what the loser owes, in plain words. amount is the money each loser owes as a plain number, ONLY when the stake is money (\"$5\" gives 5); omit it for anything else.",
      "- status is \"open\" until the story settles it; \"settled\" once there's a winner, with winner and loser; \"off\" if it's called off. Never settle a bet the story hasn't settled. If matching an existing bet listed above, put its ID in matchedId.",
      "",
    );
    schema.push(
      '  "bets": [',
      '    { "matchedId": "Existing bet ID or omit", "name": "What was bet on", "parties": ["Who is in on it"], "stakes": "What the loser owes", "amount": "Money stake as a number, or omit", "status": "open | settled | off", "winner": "When settled", "loser": "When settled", "description": "The terms", "developments": ["How it played out"] }',
      "  ],",
    );
  }

  if (experiments.scoreboards) {
    const boards = index?.scoreboards ?? [];
    existing.push(
      "### Existing Scoreboards:",
      boards.length
        ? boards.map((s) => `- ID: ${s.id} | Board: "${s.name}"${s.rule ? ` | Point for: ${s.rule}` : ""} | Scores: [${s.scores.map((p) => `${p.name} ${p.points}`).join(", ")}] | Results so far: [${s.history.slice(-5).map((h) => `"${h}"`).join(", ")}]`).join("\n")
        : "None recorded yet.",
      "",
    );
    guidance.push(
      "### Scoreboards:",
      "- A scoreboard is a RECURRING contest with winners: an annual heist, game nights, a prank war, a running competition the characters keep score of. Not a single one-off game, and not bets (those are tracked separately).",
      "- Return a result only when the story says someone won or scored in these messages: winner, points (default 1) and a short note (\"Halloween Heist: Amy won with the fake crown\"). Never repeat a result already listed. For a board with a \"Point for\" rule above, return a result each time that happens.",
      "",
    );
    schema.push(
      '  "scoreboards": [',
      '    { "matchedId": "Existing board ID or omit", "name": "The contest", "players": ["Who competes"], "results": [{ "winner": "Who won or scored", "points": 1, "note": "What happened, briefly" }] }',
      "  ],",
    );
  }

  if (experiments.health) {
    const health = index?.health ?? [];
    existing.push(
      "### Existing Health Records:",
      health.length
        ? health
            .map((h) => `- ID: ${h.id} | ${h.person}: "${h.name}" | Kind: ${h.kind} | Status: ${h.status}${h.management ? ` | Managed: ${h.management}` : ""}${h.item ? ` | Item: ${h.item}` : ""}${h.due ? ` | When: ${h.due}` : ""}${h.readings.length ? ` | Last reading: ${h.readings[h.readings.length - 1]!.value}` : ""}`)
            .join("\n")
        : "None recorded yet.",
      "",
    );
    guidance.push(
      "### Health:",
      "- Record health for ANY character with something going on: conditions (diabetes, asthma, allergies: long-term things and how they're managed), injuries, illnesses, medications and medical supplies, and appointments.",
      "- Only what the story establishes. Same precision rules as above: never turn symptoms into a diagnosis or name a condition the story hasn't named.",
      "- readings are numbers the story actually gives (blood sugar, oxygen, peak flow, temperature, heart rate), one per reading, with a short note of when (\"before lunch\", \"after PE\"). Return only new readings. Put them on the condition they belong to.",
      "- For medications and supplies, item is the name of the matching belonging from the belongings list if there is one (keep recording the object under belongings too). Running low, refills and changes of dose are developments.",
      "- Appointments: due ONLY when the story states when. status \"resolved\" once it has happened, a injury or illness has healed, or a medication is stopped. Conditions stay \"active\".",
      "- If matching an existing health record listed above, put its ID in matchedId.",
      "",
    );
    schema.push(
      '  "health": [',
      '    { "matchedId": "Existing record ID or omit", "person": "Whose it is", "name": "Condition, injury, illness, medication or appointment", "kind": "condition | injury | illness | medication | appointment", "description": "As established", "management": "How it\'s managed, if said", "item": "Linked belonging name, for meds and supplies", "due": "Appointments: when, if stated", "status": "active | resolved", "readings": [{ "value": "112 mg/dL, steady", "note": "before lunch" }], "developments": ["Changes"] }',
      "  ],",
    );
  }

  if (experiments.phone) {
    const chats = index?.phone ?? [];
    existing.push(
      "### Existing Phone Chats:",
      chats.length
        ? chats
            .map((c) => {
              const last = c.messages.slice(-3).map((m) => `${m.from}: "${m.text}"`).join(" / ");
              return `- ID: ${c.id} | ${c.isGroup ? `Group "${c.name}"` : "Chat"} | Members: [${c.members.join(", ")}]${last ? ` | Last texts: ${last}` : ""}`;
            })
            .join("\n")
        : "None recorded yet.",
      "",
    );
    guidance.push(
      "### Phone:",
      "- Record texts and messages sent by phone (texts, group chats, DMs, voice notes) with the words as sent, one per message, in order. Not spoken dialogue and not phone calls.",
      "- Lines like 'Jamie texts Mac: \"…\"' or a Director line 'Jamie texts Mac: (\"…\")' are texts too, with those words. If the story says a text was sent without giving the words, record it briefly in square brackets (\"[asks where he is]\").",
      "- members is everyone in that chat (a one-to-one chat has two). A group chat has a name if the story gives one and isGroup true. If it matches an existing chat listed above, put its ID in matchedId. Return only new texts, never ones already listed.",
      "",
    );
    schema.push(
      '  "phone": [',
      '    { "matchedId": "Existing chat ID or omit", "name": "Group chat name, or omit", "members": ["Everyone in the chat"], "isGroup": false, "messages": [{ "from": "Sender", "text": "The text as sent" }] }',
      "  ],",
    );
  }

  return { existing, guidance, schema };
}

// ── Merge ──────────────────────────────────────────────────────────────────────

export function mergeBets(existing: StoryIndexBet[], extracted: ExtractedBet[], messageIds: EntityId[], now: string, scheduleDay?: number): StoryIndexBet[] {
  const bets = existing.map((b) => ({ ...b, aliases: [...b.aliases], parties: [...b.parties], developments: [...b.developments], provenance: [...b.provenance] }));
  for (const bet of extracted) {
    const dueOn = scheduleDay === undefined ? undefined : parseDueOn(bet.dueOn, scheduleDay);
    const match = findNamed(bets, bet.name, bet.matchedId);
    if (match) {
      addUnique(match.parties, bet.parties);
      // Settling is live state (it happened in the story), so it applies to pinned bets too.
      if (bet.status && bet.status !== "open" && match.status === "open" && !match.settleRepeat) {
        match.status = bet.status;
        if (bet.winner) match.winner = bet.winner;
        if (bet.loser) match.loser = bet.loser;
      }
      if (dueOn && !match.dueOn) match.dueOn = dueOn;
      if (!match.pinned) {
        if (bet.stakes && !match.stakes) match.stakes = bet.stakes;
        if (bet.amount && match.amount === undefined) match.amount = bet.amount;
        if (bet.description && bet.description.length > match.description.length) match.description = bet.description;
      }
      if (nameKey(bet.name) !== nameKey(match.name)) addUnique(match.aliases, [bet.name]);
      addUnique(match.developments, bet.developments);
      for (const id of messageIds) if (!match.provenance.includes(id)) match.provenance.push(id);
      match.updatedAt = now;
    } else {
      const status = bet.status ?? "open";
      bets.push({
        id: createEntityId("bet"),
        name: bet.name,
        aliases: [],
        parties: bet.parties ?? [],
        stakes: bet.stakes ?? "",
        ...(bet.amount ? { amount: bet.amount } : {}),
        status,
        ...(status === "settled" && bet.winner ? { winner: bet.winner } : {}),
        ...(status === "settled" && bet.loser ? { loser: bet.loser } : {}),
        description: bet.description ?? "",
        developments: bet.developments ?? [],
        ...(dueOn ? { dueOn } : {}),
        provenance: [...messageIds],
        updatedAt: now,
      });
    }
  }
  return bets;
}

function addPoints(board: StoryIndexScoreboard, name: string, points: number) {
  const at = board.scores.findIndex((score) => samePerson(score.name, name));
  if (at >= 0) board.scores[at] = { ...board.scores[at]!, points: board.scores[at]!.points + points };
  else board.scores.push({ name, points });
}

export function mergeScoreboards(existing: StoryIndexScoreboard[], extracted: ExtractedScoreboard[], messageIds: EntityId[], now: string): StoryIndexScoreboard[] {
  const boards = existing.map((s) => ({ ...s, aliases: [...s.aliases], scores: s.scores.map((p) => ({ ...p })), history: [...s.history], developments: [...s.developments], provenance: [...s.provenance] }));
  for (const found of extracted) {
    let board = findNamed(boards, found.name, found.matchedId);
    if (!board) {
      if (!found.results?.length && !found.players?.length) continue;
      board = {
        id: createEntityId("board"),
        name: found.name,
        aliases: [],
        kind: "contest",
        scores: [],
        history: [],
        developments: [],
        provenance: [],
        updatedAt: now,
      };
      boards.push(board);
    } else if (nameKey(found.name) !== nameKey(board.name)) {
      addUnique(board.aliases, [found.name]);
    }
    for (const player of found.players ?? []) {
      if (!board.scores.some((score) => samePerson(score.name, player))) board.scores.push({ name: player, points: 0 });
    }
    for (const result of found.results ?? []) {
      const note = result.note || `${result.winner} scored`;
      if (board.history.some((line) => looseKey(line) === looseKey(note))) continue;
      addPoints(board, result.winner, result.points ?? 1);
      board.history.push(note);
    }
    for (const id of messageIds) if (!board.provenance.includes(id)) board.provenance.push(id);
    board.updatedAt = now;
  }
  return boards;
}

const readingKey = (reading: StoryHealthReading) => looseKey(`${reading.value} ${reading.note ?? ""}`);

export function mergeHealth(existing: StoryIndexHealth[], extracted: ExtractedHealth[], messageIds: EntityId[], now: string, chapterLabel?: string): StoryIndexHealth[] {
  const records = existing.map((h) => ({ ...h, aliases: [...h.aliases], readings: [...h.readings], developments: [...h.developments], provenance: [...h.provenance] }));
  for (const found of extracted) {
    const sameOwner = records.filter((record) => samePerson(record.person, found.person));
    const match = (found.matchedId && records.find((record) => record.id === found.matchedId)) || findNamed(sameOwner, found.name);
    const readings = (found.readings ?? []).map((reading) => ({ ...reading, ...(chapterLabel ? { chapter: chapterLabel } : {}) }));
    if (match) {
      if (found.status === "resolved") match.status = "resolved";
      if (!match.pinned) {
        if (found.description && found.description.length > match.description.length) match.description = found.description;
        if (found.management) match.management = found.management;
        if (found.item && !match.item) match.item = found.item;
      }
      if (found.due) match.due = found.due;
      if (nameKey(found.name) !== nameKey(match.name)) addUnique(match.aliases, [found.name]);
      for (const reading of readings) {
        if (!match.readings.some((r) => readingKey(r) === readingKey(reading))) match.readings.push(reading);
      }
      match.readings = match.readings.slice(-MAX_HEALTH_READINGS);
      addUnique(match.developments, found.developments);
      for (const id of messageIds) if (!match.provenance.includes(id)) match.provenance.push(id);
      match.updatedAt = now;
    } else {
      records.push({
        id: createEntityId("health"),
        person: found.person,
        name: found.name,
        aliases: [],
        kind: found.kind ?? "condition",
        description: found.description ?? "",
        ...(found.management ? { management: found.management } : {}),
        ...(found.item ? { item: found.item } : {}),
        ...(found.due ? { due: found.due } : {}),
        status: found.status ?? "active",
        readings: readings.slice(-MAX_HEALTH_READINGS),
        developments: found.developments ?? [],
        provenance: [...messageIds],
        updatedAt: now,
      });
    }
  }
  return records;
}

const membersKey = (members: string[]) => members.map((m) => nameKey(m).split(" ")[0]).sort().join("|");
const textKey = (from: string, body: string) => `${nameKey(from).split(" ")[0]}|${looseKey(body)}`;

export function findChat(chats: StoryIndexPhoneChat[], found: { matchedId?: string; name?: string; members: string[]; isGroup?: boolean }) {
  if (found.matchedId) {
    const byId = chats.find((chat) => chat.id === found.matchedId);
    if (byId) return byId;
  }
  if (found.name) {
    const key = nameKey(found.name);
    const byName = chats.find((chat) => chat.isGroup && (nameKey(chat.name) === key || chat.aliases.some((a) => nameKey(a) === key)));
    if (byName) return byName;
  }
  if (found.members.length >= 2) {
    const key = membersKey(found.members);
    return chats.find((chat) => membersKey(chat.members) === key);
  }
  return undefined;
}

/** Same person ("Jamie" and "Jamie Peralta") counts once in a chat's members; the fuller name wins. */
function addMembers(members: string[], names: string[] | undefined) {
  for (const name of names ?? []) {
    const at = members.findIndex((m) => samePerson(m, name));
    if (at < 0) members.push(name);
    else if (name.trim().length > members[at]!.trim().length) members[at] = name;
  }
}

/**
 * One name per person on the phone. A nickname that isn't the start of the full name ("Jamie" for
 * James Welton-Davies) would otherwise get its own, empty phone. The player's names win a clash,
 * and a nickname two other people share is left as it is.
 */
export function phoneNames(
  characters: ReadonlyArray<{ id?: EntityId; canonicalName: string; aliases?: string[] }>,
  player: { id?: EntityId; names: ReadonlyArray<string | undefined> },
): { me: string; resolve: (name: string) => string } {
  const given = player.names.filter((name): name is string => Boolean(name?.trim()));
  const mine = new Set(given.map(nameKey));
  const self =
    characters.find((c) => player.id !== undefined && c.id === player.id) ??
    characters.find((c) => mine.has(nameKey(c.canonicalName)));
  const me = self?.canonicalName ?? given[0] ?? "";
  for (const name of [self?.canonicalName, ...(self?.aliases ?? [])]) if (name?.trim()) mine.add(nameKey(name));
  const others = characters.filter((c) => c !== self);
  const resolve = (name: string) => {
    const key = nameKey(name);
    if (mine.has(key)) return me;
    const exact = others.find((c) => nameKey(c.canonicalName) === key);
    if (exact) return exact.canonicalName;
    const known = others.filter((c) => c.aliases?.some((alias) => nameKey(alias) === key));
    return known.length === 1 ? known[0]!.canonicalName : name;
  };
  return { me, resolve };
}

/** Puts everyone's full name on the chats, joining one-to-one chats that turn out to be the same two people. */
export function renamePhoneChats(chats: StoryIndexPhoneChat[], resolve: (name: string) => string): StoryIndexPhoneChat[] {
  let changed = false;
  const next: StoryIndexPhoneChat[] = [];
  for (const chat of chats) {
    const members = chat.members.map(resolve).filter((name, at, all) => all.indexOf(name) === at);
    const messages = chat.messages.map((m) => (resolve(m.from) === m.from ? m : { ...m, from: resolve(m.from) }));
    const renamed = members.join("|") !== chat.members.join("|") || messages.some((m, at) => m !== chat.messages[at]);
    const twin = chat.isGroup ? undefined : next.find((c) => !c.isGroup && membersKey(c.members) === membersKey(members));
    if (twin) {
      changed = true;
      twin.messages = [...twin.messages, ...messages.filter((m) => !twin.messages.some((t) => sameText(t, m)))];
      twin.provenance = [...new Set([...twin.provenance, ...chat.provenance])];
      if (chat.pinned) twin.pinned = true;
      if (chat.updatedAt > twin.updatedAt) twin.updatedAt = chat.updatedAt;
      continue;
    }
    if (renamed) changed = true;
    next.push({ ...chat, members, messages });
  }
  return changed ? next : chats;
}

export function mergePhone(
  existing: StoryIndexPhoneChat[],
  extracted: ExtractedPhoneChat[],
  messageIds: EntityId[],
  now: string,
  chapterLabel?: string,
  /** When the texts all come from one transcript message (a live check of a reply). */
  sourceMessageId?: EntityId,
  /** The revision of that message, so a regenerated reply's old texts can be told apart. */
  sourceRevision?: number,
): StoryIndexPhoneChat[] {
  const chats = existing.map((c) => ({ ...c, aliases: [...c.aliases], members: [...c.members], messages: c.messages.map((m) => ({ ...m })), developments: [...c.developments], provenance: [...c.provenance] }));
  for (const found of extracted) {
    let chat = findChat(chats, found);
    if (!chat) {
      const members: string[] = [];
      addMembers(members, found.members);
      for (const message of found.messages) addMembers(members, [message.from]);
      if (members.length < 2) continue;
      const isGroup = found.isGroup ?? members.length > 2;
      chat = {
        id: createEntityId("chat"),
        name: isGroup ? found.name ?? "" : "",
        aliases: [],
        members,
        isGroup,
        messages: [],
        developments: [],
        provenance: [],
        updatedAt: now,
      };
      chats.push(chat);
    } else {
      addMembers(chat.members, found.members);
      if (found.name && chat.isGroup && !chat.name) chat.name = found.name;
    }
    for (const message of found.messages) {
      addMembers(chat.members, [message.from]);
      const key = textKey(message.from, message.text);
      const already = chat.messages.find((m) => textKey(m.from, m.text) === key);
      if (already) {
        // A text sent from the phone drawer, now seen in the story.
        if (already.sentByPlayer) delete already.sentByPlayer;
        if (!already.chapter && chapterLabel) already.chapter = chapterLabel;
        continue;
      }
      chat.messages.push({
        id: createEntityId("text"),
        from: message.from,
        text: message.text,
        ...(chapterLabel ? { chapter: chapterLabel } : {}),
        ...(sourceMessageId ? { messageId: sourceMessageId, messageRevision: sourceRevision ?? 0 } : {}),
      });
    }
    // The same text sent twice in a row from the phone drawer (a double tap) is one text.
    chat.messages = chat.messages.filter((m, at) => {
      const before = chat!.messages[at - 1];
      return !(before && m.sentByPlayer && textKey(before.from, before.text) === textKey(m.from, m.text));
    });
    chat.messages = chat.messages.slice(-MAX_PHONE_MESSAGES);
    const tidy: string[] = [];
    addMembers(tidy, chat.members);
    chat.members = tidy;
    if (chat.members.length > 2 && !chat.isGroup) chat.isGroup = true;
    for (const id of messageIds) if (!chat.provenance.includes(id)) chat.provenance.push(id);
    chat.updatedAt = now;
  }
  return chats;
}

/**
 * Open threads made by the systems: the loser's obligation once a non-money bet
 * is settled, and upcoming appointments. Made once, when the change happens.
 */
export function deriveSystemThreads(params: {
  before: Pick<StoryIndex, "bets" | "health">;
  after: Pick<StoryIndex, "bets" | "health">;
  threads: StoryIndexThread[];
  messageIds: EntityId[];
  now: string;
}): StoryIndexThread[] {
  const { before, after, messageIds, now } = params;
  const threads = [...params.threads];
  const has = (name: string) => threads.find((t) => nameKey(t.name) === nameKey(name) || t.aliases.some((a) => nameKey(a) === nameKey(name)));
  const add = (thread: Omit<StoryIndexThread, "id" | "aliases" | "developments" | "provenance" | "updatedAt" | "status">) => {
    if (has(thread.name)) return;
    threads.push({ id: createEntityId("thread"), aliases: [], status: "open", developments: [], provenance: [...messageIds], updatedAt: now, ...thread });
  };

  for (const bet of after.bets ?? []) {
    if (bet.status !== "settled" || bet.amount || !bet.winner || !bet.loser || !bet.stakes) continue;
    const previous = (before.bets ?? []).find((b) => b.id === bet.id);
    if (previous?.status === "settled") continue;
    add({
      name: `${bet.loser} owes ${bet.winner}: ${bet.stakes}`,
      kind: "debt",
      involves: [bet.loser, bet.winner],
      description: `Lost the bet: ${bet.name}.`,
    });
  }

  for (const record of after.health ?? []) {
    if (record.kind !== "appointment") continue;
    const previous = (before.health ?? []).find((h) => h.id === record.id);
    const name = `${record.person}: ${record.name}`;
    if (!previous && record.status === "active") {
      add({ name, kind: "appointment", ...(record.due ? { due: record.due } : {}), involves: [record.person], description: record.description });
    } else if (previous?.status === "active" && record.status === "resolved") {
      const thread = has(name);
      if (thread && thread.status === "open") {
        const at = threads.indexOf(thread);
        threads[at] = { ...thread, status: "resolved", developments: [...thread.developments, "The appointment happened."], updatedAt: now };
      }
    }
  }
  return threads;
}

// ── Bets tally and payouts ─────────────────────────────────────────────────────

/** Wins and losses from settled bets, best first. */
/**
 * Bets linked to a scoreboard ("settles when Mia's chores reaches 5") settle themselves
 * once the score gets there, whether the points came from the story or from Lyra's taps.
 */
export function settleBetsFromScoreboards<T extends Pick<StoryIndex, "bets" | "scoreboards">>(index: T, now = new Date().toISOString()): T {
  const bets = index.bets;
  if (!bets?.some((bet) => bet.status === "open" && bet.settleBoard && bet.settlePoints)) return index;
  let changed = false;
  const next = bets.map((bet) => {
    if (bet.status !== "open" || !bet.settleBoard || !bet.settlePoints) return bet;
    const board = (index.scoreboards ?? []).find(
      (b) => nameKey(b.name) === nameKey(bet.settleBoard!) || b.aliases.some((alias) => nameKey(alias) === nameKey(bet.settleBoard!)),
    );
    if (!board) return bet;
    const target = bet.settlePoints;
    if (bet.settleRepeat) {
      // Each full lot of points pays once; the bet stays open for the next one.
      const best = bet.winner
        ? board.scores.find((score) => samePerson(score.name, bet.winner))
        : [...board.scores].sort((a, b) => b.points - a.points)[0];
      const times = best ? Math.floor(best.points / target) : 0;
      if (!best || times <= (bet.settledTimes ?? 0)) return bet;
      changed = true;
      return {
        ...bet,
        winner: bet.winner || best.name,
        settledTimes: times,
        developments: [...bet.developments, `${best.name} reached ${times * target} on ${board.name}`],
        updatedAt: now,
      };
    }
    const row = bet.winner
      ? board.scores.find((score) => samePerson(score.name, bet.winner) && score.points >= target)
      : [...board.scores].sort((a, b) => b.points - a.points).find((score) => score.points >= target);
    if (!row) return bet;
    changed = true;
    return {
      ...bet,
      status: "settled" as const,
      winner: bet.winner || row.name,
      developments: [...bet.developments, `Settled: ${row.name} reached ${target} on ${board.name}`],
      updatedAt: now,
    };
  });
  return changed ? { ...index, bets: next } : index;
}

export function betTally(bets: StoryIndexBet[]): Array<{ name: string; won: number; lost: number }> {
  const rows: Array<{ name: string; won: number; lost: number }> = [];
  const row = (name: string) => {
    let found = rows.find((r) => samePerson(r.name, name));
    if (!found) {
      found = { name, won: 0, lost: 0 };
      rows.push(found);
    }
    return found;
  };
  for (const bet of bets) {
    if (bet.status !== "settled") continue;
    if (bet.winner) row(bet.winner).won += 1;
    if (bet.loser) row(bet.loser).lost += 1;
  }
  return rows.sort((a, b) => b.won - a.won || a.lost - b.lost);
}

export const betKey = (bet: Pick<StoryIndexBet, "name" | "parties">) =>
  `${looseKey(bet.name)}|${bet.parties.map((p) => nameKey(p).split(" ")[0]).sort().join(",")}`;

export function walletFor(wallets: StoryWallet[], person: string | undefined): StoryWallet | undefined {
  if (!person) return undefined;
  const exact = wallets.find((w) => nameKey(w.name) === nameKey(person)) ?? wallets.find((w) => samePerson(w.name, person));
  if (exact) return exact;
  // "Mia's savings account", "Rosa's personal account": their own personal one first.
  const first = nameKey(person).split(" ")[0];
  if (!first) return undefined;
  const theirs = wallets.filter((w) => nameKey(w.name).startsWith(`${first}s `));
  return theirs.find((w) => /\b(personal|wallet|cash|spending|pocket)\b/i.test(w.name)) ?? theirs[0];
}

/**
 * Pays out settled money bets between wallets, once per bet. If the money system
 * already caught the cash changing hands in the story (a matching recent entry),
 * the bet is just marked paid so it isn't counted twice.
 */
export function payOutBets(
  money: StoryMoneyState,
  bets: StoryIndexBet[],
  apply: (state: StoryMoneyState, entry: { walletId: EntityId; amount: number; reason: string }) => StoryMoneyState,
): StoryMoneyState {
  let next = money;
  const paid = { ...(money.betsPaid ?? {}) };
  let changed = false;
  for (const bet of bets) {
    if (!bet.amount || !bet.winner) continue;
    if (bet.settleRepeat) {
      // One payout per lot reached, each with its own key.
      for (let lot = 1; lot <= (bet.settledTimes ?? 0); lot += 1) {
        const lotKey = `${betKey(bet)}#${lot}`;
        if (paid[lotKey]) continue;
        changed = true;
        const winner = walletFor(next.wallets, bet.winner);
        const loser = walletFor(next.wallets, bet.loser);
        const before = new Set(next.ledger.map((entry) => entry.id));
        if (loser) next = apply(next, { walletId: loser.id, amount: -bet.amount, reason: `${bet.name} (${lot * (bet.settlePoints ?? 0)})` });
        if (winner) next = apply(next, { walletId: winner.id, amount: bet.amount, reason: `${bet.name} (${lot * (bet.settlePoints ?? 0)})` });
        paid[lotKey] = next.ledger.filter((entry) => !before.has(entry.id)).map((entry) => entry.id);
      }
      continue;
    }
    if (bet.status !== "settled") continue;
    const key = betKey(bet);
    if (paid[key]) continue;
    const winner = walletFor(next.wallets, bet.winner);
    const loser = walletFor(next.wallets, bet.loser);
    changed = true;
    if (!winner && !loser) {
      paid[key] = [];
      continue;
    }
    const recent = next.ledger.filter((entry) => !entry.undoneAt && entry.source === "story").slice(0, 30);
    const caught = recent.some(
      (entry) => (winner && entry.walletId === winner.id && entry.amount === bet.amount) || (loser && entry.walletId === loser.id && entry.amount === -bet.amount!),
    );
    if (caught) {
      paid[key] = [];
      continue;
    }
    const before = new Set(next.ledger.map((entry) => entry.id));
    if (loser) next = apply(next, { walletId: loser.id, amount: -bet.amount, reason: `Lost a bet: ${bet.name}` });
    if (winner) next = apply(next, { walletId: winner.id, amount: bet.amount, reason: `Won a bet: ${bet.name}` });
    paid[key] = next.ledger.filter((entry) => !before.has(entry.id)).map((entry) => entry.id);
  }
  return changed ? { ...next, betsPaid: paid } : money;
}

// ── Story AI memory ────────────────────────────────────────────────────────────

const mentioned = (recent: string, names: string[]) => {
  const hay = recent.toLowerCase();
  return names.some((name) => {
    const first = nameKey(name).split(" ")[0];
    return first.length > 1 && hay.includes(first);
  });
};

export function formatSystemsForStoryAI(index: StoryIndex | null, experiments: StoryExperiments | undefined, recentText = ""): string {
  if (!index || !anyExperimentOn(experiments)) return "";
  const out: string[] = [];

  if (experiments?.bets) {
    const bets = index.bets ?? [];
    const open = bets.filter((b) => b.status === "open");
    const settled = bets.filter((b) => b.status === "settled").slice(-4);
    if (open.length || settled.length) {
      out.push("### Bets");
      for (const b of open) out.push(`- OPEN: ${b.name} (${b.parties.join(" vs ")}), stakes: ${b.stakes || "unstated"}`);
      for (const b of settled) out.push(`- Settled: ${b.name}: ${b.winner} won${b.stakes ? ` (${b.stakes})` : ""}`);
      const tally = betTally(bets);
      if (tally.length) out.push(`- Bets record: ${tally.map((r) => `${r.name} ${r.won}-${r.lost}`).join(", ")}`);
      out.push("");
    }
  }

  if (experiments?.scoreboards) {
    const boards = (index.scoreboards ?? []).filter((s) => s.scores.length || s.history.length);
    if (boards.length) {
      out.push("### Scoreboards (characters know these scores)");
      for (const s of boards) {
        const scores = [...s.scores].sort((a, b) => b.points - a.points).map((p) => `${p.name} ${p.points}`).join(", ");
        const last = s.history[s.history.length - 1];
        out.push(`- ${s.name}: ${scores || "no points yet"}${last ? `. Last: ${last}` : ""}`);
      }
      out.push("");
    }
  }

  if (experiments?.health) {
    const active = (index.health ?? []).filter((h) => h.status === "active");
    if (active.length) {
      out.push("### Health (keep consistent: don't contradict, don't forget ongoing management)");
      const people = Array.from(new Set(active.map((h) => h.person)));
      for (const person of people) {
        const mine = active.filter((h) => samePerson(h.person, person));
        const parts = mine.map((h) => {
          const last = h.readings[h.readings.length - 1];
          const bits = [h.name];
          if (h.kind !== "condition") bits.push(`(${h.kind})`);
          if (h.management) bits.push(`management: ${h.management}`);
          if (h.item) bits.push(`item: ${h.item}`);
          if (h.due) bits.push(`when: ${h.due}`);
          if (last) bits.push(`last reading ${last.value}${last.note ? `, ${last.note}` : ""}`);
          return bits.join(" ");
        });
        out.push(`- ${person}: ${parts.join("; ")}`);
      }
      out.push("");
    }
  }

  if (experiments?.phone) {
    const chats = (index.phone ?? []).filter((c) => c.messages.length);
    const ranked = [...chats].sort((a, b) => Number(mentioned(recentText, b.members)) - Number(mentioned(recentText, a.members)) || b.updatedAt.localeCompare(a.updatedAt)).slice(0, 5);
    if (ranked.length) {
      out.push("### Recent texts (PRIVATE: only that chat's members know what was said unless the story shows it being shown or passed on)");
      for (const c of ranked) {
        out.push(`- ${c.isGroup ? `Group chat "${c.name || "unnamed"}"` : "Chat"} [${c.members.join(", ")}]:`);
        for (const m of c.messages.slice(-6)) out.push(`  ${m.from}: ${m.text}`);
      }
      out.push("");
    }
  }

  return out.join("\n").trim();
}

/** The Director turn posted when Lyra sends a text from the phone drawer. */
export function phoneTurnText(from: string, chat: Pick<StoryIndexPhoneChat, "name" | "members" | "isGroup">, body: string, self = from): string {
  const others = chat.members.filter((m) => !samePerson(m, self));
  const to = chat.isGroup ? (chat.name ? `the ${chat.name} group chat (${others.join(", ")})` : `the group chat (${others.join(", ")})`) : others[0] ?? "someone";
  return `Director: *${from} texts ${to}: ("${body.trim()}")*`;
}

const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? name;

export function chatLabel(chat: Pick<StoryIndexPhoneChat, "name" | "members" | "isGroup">, viewer?: string): string {
  if (chat.isGroup && chat.name) return chat.name;
  const others = viewer ? chat.members.filter((m) => !samePerson(m, viewer)) : chat.members;
  const list = others.length ? others : chat.members;
  return list.length > 1 ? list.map(firstName).join(", ") : list.join(", ");
}

/** Texts are in the same text (same sender, same words). */
export const sameText = (a: { from: string; text: string }, b: { from: string; text: string }) => textKey(a.from, a.text) === textKey(b.from, b.text);

const TEXTING = /\b(texts?|texted|texting|messages?|messaged|messaging|group ?chat|chat thread|family thread|dms?|phone|typing|notification|speech bubble|buzz(?:es|ed|ing)?|vibrat\w*)\b/i;

/** A turn or reply that might have texts in it (most don't, and skip the AI call). */
export function mentionsTexting(text: string): boolean {
  return TEXTING.test(text);
}

/** Small prompt that pulls the texts out of one exchange, so the phone updates straight away. */
export function buildPhoneExtractionPrompt(params: {
  playerName: string;
  playerAliases?: string[];
  characterNames: string[];
  chats: StoryIndexPhoneChat[];
  turn: string;
  reply: string;
}): { system: string; user: string } {
  const { chats } = params;
  return {
    system: "You pull text messages out of a story exchange. Return strict, valid JSON only.",
    user: [
      `Player character: ${params.playerName}${params.playerAliases?.length ? ` (also called ${params.playerAliases.join(", ")}; always use ${params.playerName})` : ""}.`,
      params.characterNames.length ? `Characters: ${params.characterNames.join(", ")}.` : "",
      "",
      "### Existing chats",
      chats.length
        ? chats.map((c) => `- ID: ${c.id} | ${c.isGroup ? `Group${c.name ? ` "${c.name}"` : ""}` : "Chat"} | Members: [${c.members.join(", ")}] | Last texts: ${c.messages.slice(-3).map((m) => `${m.from}: "${m.text}"`).join(" / ") || "none"}`).join("\n")
        : "None yet.",
      "",
      "### The player's turn",
      params.turn || "(none)",
      "",
      "### The story's reply",
      params.reply,
      "",
      "### Rules",
      "- Record ONLY texts and messages sent by phone (texts, group chats, DMs), with the words as sent, one per message, in order. Not spoken dialogue, not phone calls.",
      "- A Director line like 'Jamie texts Mac: (\"…\")' is a text Jamie sent with those words.",
      "- Put each text in the chat it belongs to; use an existing chat's ID in matchedId when it matches. A reply in a group chat goes to that group chat.",
      "- Use people's names, never IDs. If nothing was texted, return an empty list.",
      "",
      'Return: { "phone": [ { "matchedId": "Existing chat ID or omit", "name": "Group chat name, or omit", "members": ["Everyone in the chat"], "isGroup": false, "messages": [{ "from": "Sender", "text": "The text as sent" }] } ] }',
    ]
      .filter((line) => line !== "")
      .join("\n"),
  };
}

/**
 * A chat's texts in story order: by the transcript message each came from; texts
 * without one stay just after the text before them.
 */
export function orderTexts<T extends { messageId?: string; text: string }>(
  messages: T[],
  position: Map<string, number>,
  /** Fallback: where in the transcript these words first appear. */
  locate?: (text: string) => number | undefined,
): T[] {
  let last = -1;
  const keyed = messages.map((message, at) => {
    const pos = (message.messageId !== undefined ? position.get(message.messageId) : undefined) ?? locate?.(message.text);
    if (pos !== undefined) last = pos;
    return { message, key: pos ?? last, at };
  });
  return keyed.sort((a, b) => a.key - b.key || a.at - b.at).map((entry) => entry.message);
}

export function chatsFor(chats: StoryIndexPhoneChat[], person: string): StoryIndexPhoneChat[] {
  return chats
    .filter((chat) => chat.members.some((m) => samePerson(m, person)))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export { samePerson };

/** Full detail for the MCP connector's get_story_index (shown when there's data). */
export function formatSystemsForConnector(index: Pick<StoryIndex, "bets" | "scoreboards" | "health" | "phone">): string[] {
  const out: string[] = [];
  const bets = index.bets ?? [];
  if (bets.length) {
    out.push("", "## Bets");
    for (const b of bets) {
      const result = b.status === "settled" ? ` [settled: ${b.winner ?? "?"} won]` : b.status === "off" ? " [called off]" : " [open]";
      out.push(`- ${b.name}${result}; between ${b.parties.join(", ") || "?"}; stakes: ${b.stakes || "?"}${b.pinned ? " (pinned)" : ""}`);
      for (const d of b.developments) out.push(`  - ${d}`);
    }
    const tally = betTally(bets);
    if (tally.length) out.push(`- Record: ${tally.map((r) => `${r.name} ${r.won} won / ${r.lost} lost`).join("; ")}`);
  }
  const boards = index.scoreboards ?? [];
  if (boards.length) {
    out.push("", "## Scoreboards");
    for (const s of boards) {
      const scores = [...s.scores].sort((a, b) => b.points - a.points).map((p) => `${p.name} ${p.points}`).join(", ");
      out.push(`### ${s.name}${s.kind === "custom" ? " (made by Lyra)" : ""}`, ...(s.rule ? [`Point for: ${s.rule}`] : []), `Scores: ${scores || "none yet"}`);
      for (const h of s.history.slice(-10)) out.push(`- ${h}`);
    }
  }
  const health = index.health ?? [];
  if (health.length) {
    out.push("", "## Health");
    const people = Array.from(new Set(health.map((h) => h.person)));
    for (const person of people) {
      out.push(`### ${person}`);
      for (const h of health.filter((r) => r.person === person)) {
        out.push(
          `- ${h.name} (${h.kind}${h.status === "resolved" ? ", resolved" : ""})${h.management ? `; management: ${h.management}` : ""}${h.item ? `; item: ${h.item}` : ""}${h.due ? `; when: ${h.due}` : ""}${h.description ? `: ${h.description}` : ""}`,
        );
        if (h.readings.length) out.push(`  - Readings: ${h.readings.slice(-8).map((r) => `${r.value}${r.note ? ` (${r.note})` : ""}`).join("; ")}`);
        for (const d of h.developments) out.push(`  - ${d}`);
      }
    }
  }
  const chats = index.phone ?? [];
  if (chats.length) {
    out.push("", "## Phone (texts; private to each chat's members)");
    for (const c of chats) {
      out.push(`### ${c.isGroup ? `Group: ${c.name || "unnamed"}` : "Chat"} — ${c.members.join(", ")}`);
      for (const m of c.messages.slice(-15)) out.push(`- ${m.from}: ${m.text}`);
    }
  }
  return out;
}

/**
 * Texts sent from the phone drawer belong to their Director turn: if the turn was
 * deleted (or never made it in), the text comes off the phone too.
 */
export function reconcileSentTexts(
  chats: StoryIndexPhoneChat[],
  playerTurns: Array<{ id: EntityId; content: string }>,
): { chats: StoryIndexPhoneChat[]; changed: boolean } {
  const turns = playerTurns.map((turn) => ({ id: turn.id, key: looseKey(turn.content) }));
  const used = new Set<string>();
  let changed = false;
  const next = chats.map((chat) => {
    let touched = false;
    const messages = chat.messages.flatMap((message) => {
      if (!message.sentByPlayer) return [message];
      const body = looseKey(message.text);
      const own = message.messageId ? turns.find((t) => t.id === message.messageId && !used.has(t.id)) : undefined;
      const turn = own ?? turns.find((t) => !used.has(t.id) && t.key.includes(body));
      if (!turn) {
        changed = touched = true;
        return [];
      }
      used.add(turn.id);
      if (message.messageId === turn.id) return [message];
      changed = touched = true;
      return [{ ...message, messageId: turn.id }];
    });
    return touched ? { ...chat, messages } : chat;
  });
  return { chats: changed ? next : chats, changed };
}

/**
 * Texts follow the transcript, like money does: a text whose message was deleted goes,
 * a text whose words were edited out of its message goes (unless they're found in
 * another message), and texts with no message yet get tied to where their words appear.
 * Texts sent from the phone are matched to their Director turn first. A text read from a
 * reply that has since been regenerated goes unless the new reply still has its words.
 */
export function reconcileTexts(
  chats: StoryIndexPhoneChat[],
  transcript: Array<{ id: EntityId; role: string; content: string; revision?: number }>,
): { chats: StoryIndexPhoneChat[]; changed: boolean } {
  const sent = reconcileSentTexts(
    chats,
    transcript.filter((m) => m.role === "user").map((m) => ({ id: m.id, content: m.content })),
  );
  const keys = new Map(transcript.map((m) => [m.id, looseKey(m.content)] as const));
  const revisions = new Map(transcript.map((m) => [m.id, m.revision ?? 0] as const));
  const ordered = transcript.map((m) => ({ id: m.id, key: keys.get(m.id)! }));
  const findWords = (body: string) => (body ? ordered.find((m) => m.key.includes(body))?.id : undefined);
  let changed = sent.changed;
  const next = sent.chats.map((chat) => {
    let touched = false;
    const messages = chat.messages.flatMap((text) => {
      if (text.sentByPlayer) return [text];
      const body = looseKey(text.text);
      if (text.messageId) {
        const source = keys.get(text.messageId);
        if (source === undefined) {
          changed = touched = true;
          return [];
        }
        const revision = revisions.get(text.messageId) ?? 0;
        if (text.messageRevision !== undefined && text.messageRevision !== revision) {
          changed = touched = true;
          return body && source.includes(body) ? [{ ...text, quoted: true, messageRevision: revision }] : [];
        }
        if (text.quoted && body && !source.includes(body)) {
          const moved = findWords(body);
          changed = touched = true;
          return moved ? [{ ...text, messageId: moved, messageRevision: revisions.get(moved) ?? 0 }] : [];
        }
        if (!text.quoted && body && source.includes(body)) {
          changed = touched = true;
          return [{ ...text, quoted: true }];
        }
        return [text];
      }
      const found = findWords(body);
      if (!found) return [text];
      changed = touched = true;
      return [{ ...text, messageId: found, quoted: true, messageRevision: revisions.get(found) ?? 0 }];
    });
    return touched ? { ...chat, messages } : chat;
  });
  // A chat left with no texts (and not one Lyra pinned) goes too.
  const kept = next.filter((chat) => chat.messages.length || chat.pinned);
  if (kept.length !== next.length) changed = true;
  return { chats: changed ? kept : chats, changed };
}

/**
 * The index without the texts read from one message: used while that message is being
 * regenerated, so the story AI doesn't see the old version's texts and write them again.
 */
export function withoutTextsFrom<T extends Pick<StoryIndex, "phone">>(index: T | null, messageId: EntityId): T | null {
  if (!index?.phone?.some((chat) => chat.messages.some((m) => m.messageId === messageId))) return index;
  return {
    ...index,
    phone: index.phone.map((chat) => ({ ...chat, messages: chat.messages.filter((m) => m.messageId !== messageId) })),
  };
}

/** Finds where a text's words first appear in the transcript (for texts with no source message). */
export function transcriptLocator(transcript: Array<{ content: string }>): (text: string) => number | undefined {
  const keys = transcript.map((m) => looseKey(m.content));
  const cache = new Map<string, number | undefined>();
  return (text) => {
    const body = looseKey(text);
    if (!body) return undefined;
    if (!cache.has(body)) {
      const at = keys.findIndex((key) => key.includes(body));
      cache.set(body, at >= 0 ? at : undefined);
    }
    return cache.get(body);
  };
}
