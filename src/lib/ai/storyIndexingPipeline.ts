import { INDEXING_AUTHORITY_RULES, indexingSpeakerLabel } from "../storyText/authorAuthority";
import { currentCalendar, parseDueOn } from "../storySchedule";
import type {
  EntityId,
  PlayerCharacter,
  Story,
  StoryExperiments,
  StoryIndex,
  StoryIndexChapterSummary,
  StoryIndexCharacter,
  StoryIndexItem,
  StoryIndexKnowledge,
  StoryIndexLocation,
  StoryIndexRoom,
  StoryIndexThread,
  StoryIndexRelationship,
  StoryIndexRunningBit,
  StoryMessage,
} from "../../types/models";
import type { AIProvider } from "./types";
import { createEntityId } from "../ids";
import {
  buildSystemsPromptSections,
  deriveSystemThreads,
  mergeBets,
  mergeHealth,
  mergePhone,
  mergeScoreboards,
  parseSystemsExtraction,
  type SystemsExtraction,
} from "../storySystems";
import { classifyAIGenerationError } from "./errors";
import { getIndexingRequestConfig } from "./models";
import { escapeBareQuotes } from "./json";

/** Attempts per extraction for transient failures (timeouts, overload, rate limits). */
const MAX_EXTRACTION_ATTEMPTS = 3;

function waitBeforeRetry(attempt: number, signal?: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, Math.min(4_000, attempt * 1_000));
    const onAbort = () => {
      clearTimeout(timer);
      reject(new DOMException("Cancelled", "AbortError"));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

export interface IndexingExtractionCharacter {
  name: string;
  matchedId?: string;
  aliases?: string[];
  pronouns?: string;
  identityUpdate?: {
    name?: string;
    pronouns?: string;
  };
  description?: string;
  /** The transcript explicitly corrected a fact in the description: replace it even if shorter. */
  corrected?: boolean;
  /** Something big the story showed about who they are. Added to the description, never replacing it. */
  reveal?: string;
  /** Aliases that are no longer true (a former title the story has corrected). */
  dropAliases?: string[];
  status?: string;
  developments?: string[];
}

export interface IndexingExtractionRelationship {
  characterA: string;
  characterB: string;
  nature: string;
  state?: string;
  developments?: string[];
  nicknames?: string[];
}

export interface IndexingExtractionKnowledge {
  name: string;
  matchedId?: string;
  knownBy?: string[];
  unknownTo?: string[];
  description?: string;
  status?: "secret" | "out";
  developments?: string[];
}

export interface IndexingExtractionThread {
  name: string;
  matchedId?: string;
  kind?: string;
  due?: string;
  /** Story Schedule: a concrete day ({weekday} / {date} / {inDays}), read with parseDueOn. */
  dueOn?: unknown;
  involves?: string[];
  description?: string;
  status?: "open" | "resolved";
  developments?: string[];
}

export interface IndexingExtractionRoom {
  name: string;
  matchedId?: string;
  aliases?: string[];
  description?: string;
  owner?: string;
  moments?: string[];
  developments?: string[];
}

export interface IndexingExtractionLocation {
  name: string;
  matchedId?: string;
  aliases?: string[];
  kind?: string;
  description?: string;
  associations?: string[];
  status?: "current" | "former";
  developments?: string[];
  rooms?: IndexingExtractionRoom[];
  moments?: string[];
}

export interface IndexingExtractionItem {
  name: string;
  matchedId?: string;
  aliases?: string[];
  owner?: string;
  description?: string;
  whereabouts?: string;
  /** The existing description is wrong: replace it even if shorter. */
  corrected?: boolean;
  status?: "current" | "gone";
  developments?: string[];
}

export interface IndexingExtractionRunningBit {
  name: string;
  matchedId?: string;
  kind?: "verbal" | "situational" | "topic";
  /** Topic bits: how many times it was the punchline in these messages. */
  jokeCount?: number;
  owner?: string;
  usedBy?: string[];
  examples?: string[];
}

export interface IndexingExtractionResponse extends SystemsExtraction {
  chapterSummary?: string;
  characters?: IndexingExtractionCharacter[];
  relationships?: IndexingExtractionRelationship[];
  locations?: IndexingExtractionLocation[];
  items?: IndexingExtractionItem[];
  runningBits?: IndexingExtractionRunningBit[];
  knowledge?: IndexingExtractionKnowledge[];
  threads?: IndexingExtractionThread[];
}

export interface ProcessIndexingBatchParams {
  story: Story;
  playerCharacter: PlayerCharacter;
  chapterLabel: string;
  chapterId?: string;
  messages: StoryMessage[];
  existingIndex: StoryIndex | null;
  provider: AIProvider;
  apiKey?: string;
  model: string;
  signal?: AbortSignal;
  /** Pre-story canon (player sheet, linked sheets, universe); see buildIndexingSetupContext. */
  setupContext?: string | null;
  /** Imported and linked sheets: they start in the index like the player does. */
  setupSheets?: PlayerCharacter[];
}

/** Status for a character who's in the index from the setup but hasn't been in a scene yet. */
export const NOT_YET_APPEARED = "Not yet appeared";

/**
 * Puts the story's other sheets (imported and linked characters) into the index
 * before the indexer runs, so it sees them with IDs and matches rather than duplicates.
 */
export function seedSetupCharacters(index: StoryIndex, sheets: PlayerCharacter[], now = new Date().toISOString()): StoryIndex {
  const characters = [...index.characters];
  let changed = false;
  for (const sheet of sheets) {
    const names = [sheet.name, ...(sheet.aliases ?? [])].filter((n): n is string => Boolean(n?.trim()));
    if (characters.some((c) => c.id === sheet.id) || names.some((n) => matchExistingCharacter(n, characters))) continue;
    const about = [sheet.characterConcept, sheet.background].map((v) => v?.trim()).filter(Boolean).join(" ");
    characters.push({
      id: sheet.id,
      canonicalName: sheet.name.trim(),
      aliases: Array.from(new Set((sheet.aliases ?? []).map((a) => a.trim()).filter(Boolean))),
      ...(sheet.pronouns?.trim() ? { pronouns: sheet.pronouns.trim() } : {}),
      description: about.length > 600 ? `${about.slice(0, 597)}…` : about,
      status: NOT_YET_APPEARED,
      developments: [],
      provenance: [],
      updatedAt: now,
    });
    changed = true;
  }
  return changed ? { ...index, characters } : index;
}

/**
 * Puts the player's own character first in the index before the indexer runs, so it's
 * given them to update like everyone else instead of a blank entry being added afterwards.
 */
export function seedPlayerCharacter(index: StoryIndex, player: PlayerCharacter, now = new Date().toISOString()): StoryIndex {
  if (!player.name?.trim()) return index;
  if (index.characters.some((c) => c.id === player.id) || matchExistingCharacter(player.name, index.characters)) return index;
  const [seeded] = seedSetupCharacters({ ...index, characters: [] }, [player], now).characters;
  return seeded ? { ...index, characters: [{ ...seeded, status: "Active" }, ...index.characters] } : index;
}

export function normalizeNameKey(name: string): string {
  return name.trim().toLowerCase().replace(/['"“”‘’]/g, "").replace(/\s+/g, " ");
}

/**
 * Matches a candidate name against existing canonical characters by display name or any known alias.
 */
export function matchExistingCharacter(
  name: string,
  characters: StoryIndexCharacter[],
): StoryIndexCharacter | null {
  const key = normalizeNameKey(name);
  if (!key) return null;

  for (const char of characters) {
    if (char.id === name.trim()) {
      return char;
    }
    if (normalizeNameKey(char.canonicalName) === key) {
      return char;
    }
    for (const alias of char.aliases) {
      if (normalizeNameKey(alias) === key) {
        return char;
      }
    }
  }

  return null;
}

/**
 * Matches a candidate place name against existing locations by name, alias or ID.
 * A leading "the" is ignored, so "the brownstone" and "Brownstone" are the same place.
 */
export function matchExistingLocation(
  name: string,
  locations: StoryIndexLocation[],
): StoryIndexLocation | null {
  const key = locationKey(name);
  if (!key) return null;
  for (const location of locations) {
    if (location.id === name.trim()) return location;
    if (locationKey(location.name) === key) return location;
    if (location.aliases.some((alias) => locationKey(alias) === key)) return location;
  }
  return null;
}

/** Same name/alias matching for belongings ("the ring" == "Ring"). */
export function matchExistingItem(name: string, items: StoryIndexItem[]): StoryIndexItem | null {
  const key = locationKey(name);
  if (!key) return null;
  for (const item of items) {
    if (item.id === name.trim()) return item;
    if (locationKey(item.name) === key) return item;
    if (item.aliases.some((alias) => locationKey(alias) === key)) return item;
  }
  return null;
}

function locationKey(name: string): string {
  return normalizeNameKey(name).replace(/^the /, "");
}

function stringList(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string" && Boolean(item.trim())).map((item) => item.trim())
    : [];
}

/**
 * Builds the canonical pair key for relationship tracking (order-independent).
 */
export function buildRelationshipPairKey(idA: string, idB: string): string {
  return [idA, idB].sort().join("::");
}

export function replaceIdentityWord(text: string, from: string, to: string): string {
  if (!from.trim() || normalizeNameKey(from) === normalizeNameKey(to)) return text;
  const escaped = from.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return text.replace(new RegExp(`\\b${escaped}\\b`, "gi"), (match) => {
    if (match === match.toUpperCase()) return to.toUpperCase();
    if (match[0] === match[0]?.toUpperCase()) return to.charAt(0).toUpperCase() + to.slice(1);
    return to;
  });
}

function pronounForms(pronouns?: string): { subject?: string; object?: string; possessive?: string } {
  if (!pronouns) return {};
  const [subject, object] = pronouns.toLowerCase().split("/").map((part) => part.trim());
  const possessive =
    subject === "he" ? "his" :
    subject === "she" ? "her" :
    subject === "they" ? "their" :
    undefined;
  return { subject, object, possessive };
}

function rewriteIdentityReferences(
  text: string,
  formerNames: string[],
  oldPronouns: string | undefined,
  newName: string,
  newPronouns: string | undefined,
): string {
  let rewritten = text;
  for (const formerName of formerNames) {
    rewritten = replaceIdentityWord(rewritten, formerName, newName);
  }

  const oldForms = pronounForms(oldPronouns);
  const newForms = pronounForms(newPronouns);
  if (oldForms.subject && newForms.subject) rewritten = replaceIdentityWord(rewritten, oldForms.subject, newForms.subject);
  if (oldForms.object && newForms.object) rewritten = replaceIdentityWord(rewritten, oldForms.object, newForms.object);
  if (oldForms.possessive && newForms.possessive) rewritten = replaceIdentityWord(rewritten, oldForms.possessive, newForms.possessive);
  return rewritten;
}

function tryParseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function sanitizeAndParseJson(candidate: string): unknown {
  // Direct parse
  const direct = tryParseJson(candidate);
  if (direct) return direct;

  // Trailing commas fix before } or ]
  const withoutTrailingCommas = candidate.replace(/,\s*([}\]])/g, "$1");
  const trailingFix = tryParseJson(withoutTrailingCommas);
  if (trailingFix) return trailingFix;

  // Strip unescaped control characters (except common whitespace \n, \r, \t)
  const cleanedControls = withoutTrailingCommas.replace(/[\u0000-\u0008\u000B-\u000C\u000E-\u001F]+/g, " ");
  // Last resort: speech marks left unescaped inside a string
  return tryParseJson(cleanedControls) ?? tryParseJson(escapeBareQuotes(cleanedControls));
}

export function parseAndValidateIndexingExtraction(
  jsonText: string,
): IndexingExtractionResponse {
  let parsed: unknown = null;

  // 1. Check markdown code block first (e.g. "Here is the extraction:\n```json ... ```")
  const codeBlockMatch = jsonText.match(/\x60\x60\x60(?:json)?\s*([\s\S]*?)\s*\x60\x60\x60/i);
  if (codeBlockMatch && codeBlockMatch[1]?.trim()) {
    parsed = sanitizeAndParseJson(codeBlockMatch[1].trim());
  }

  // 2. Direct cleaned attempt
  if (!parsed) {
    const cleaned = jsonText
      .replace(/^\x60\x60\x60json\s*/i, "")
      .replace(/^\x60\x60\x60\s*/i, "")
      .replace(/\s*\x60\x60\x60$/i, "")
      .trim();
    parsed = sanitizeAndParseJson(cleaned);
  }

  // 3. Outermost brace search { ... }
  if (!parsed) {
    const firstBrace = jsonText.indexOf("{");
    const lastBrace = jsonText.lastIndexOf("}");
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      const candidate = jsonText.slice(firstBrace, lastBrace + 1);
      parsed = sanitizeAndParseJson(candidate);
    }
  }

  if (!parsed) {
    if (!jsonText.includes("{") || !jsonText.includes("}")) {
      throw new Error("Invalid model response: failed to parse structured JSON.");
    }
    throw new Error("Invalid model response: JSON substring is malformed.");
  }

  if (!parsed || typeof parsed !== "object") {
    throw new Error("Invalid extraction response: expected JSON object.");
  }

  const obj = parsed as Record<string, unknown>;
  const result: IndexingExtractionResponse = parseSystemsExtraction(obj);

  if (typeof obj.chapterSummary === "string" && obj.chapterSummary.trim()) {
    result.chapterSummary = obj.chapterSummary.trim();
  }

  if (Array.isArray(obj.characters)) {
    result.characters = obj.characters
      .filter((c): c is Record<string, unknown> => Boolean(c && typeof c === "object"))
      .map((c) => ({
        name: typeof c.name === "string" ? c.name.trim() : "",
        matchedId: typeof c.matchedId === "string" ? c.matchedId.trim() : undefined,
        aliases: Array.isArray(c.aliases)
          ? c.aliases.filter((a): a is string => typeof a === "string" && Boolean(a.trim()))
          : [],
        pronouns: typeof c.pronouns === "string" ? c.pronouns.trim() : undefined,
        identityUpdate:
          c.identityUpdate && typeof c.identityUpdate === "object"
            ? {
                name: typeof (c.identityUpdate as Record<string, unknown>).name === "string"
                  ? ((c.identityUpdate as Record<string, unknown>).name as string).trim()
                  : undefined,
                pronouns: typeof (c.identityUpdate as Record<string, unknown>).pronouns === "string"
                  ? ((c.identityUpdate as Record<string, unknown>).pronouns as string).trim()
                  : undefined,
              }
            : undefined,
        description: typeof c.description === "string" ? c.description.trim() : "",
        ...(c.corrected === true ? { corrected: true } : {}),
        ...(typeof c.reveal === "string" && c.reveal.trim() ? { reveal: c.reveal.trim() } : {}),
        ...(Array.isArray(c.dropAliases)
          ? { dropAliases: c.dropAliases.filter((a): a is string => typeof a === "string" && Boolean(a.trim())).map((a) => a.trim()) }
          : {}),
        status: typeof c.status === "string" ? c.status.trim() : "",
        developments: Array.isArray(c.developments)
          ? c.developments.filter((d): d is string => typeof d === "string" && Boolean(d.trim()))
          : [],
      }))
      .filter((c) => Boolean(c.name));
  }

  if (Array.isArray(obj.relationships)) {
    result.relationships = obj.relationships
      .filter((r): r is Record<string, unknown> => Boolean(r && typeof r === "object"))
      .map((r) => ({
        characterA: typeof r.characterA === "string" ? r.characterA.trim() : "",
        characterB: typeof r.characterB === "string" ? r.characterB.trim() : "",
        nature: typeof r.nature === "string" ? r.nature.trim() : "",
        state: typeof r.state === "string" ? r.state.trim() : "",
        developments: Array.isArray(r.developments)
          ? r.developments.filter((d): d is string => typeof d === "string" && Boolean(d.trim()))
          : [],
        nicknames: stringList(r.nicknames),
      }))
      .filter((r) => Boolean(r.characterA && r.characterB && r.nature));
  }

  if (Array.isArray(obj.locations)) {
    result.locations = obj.locations
      .filter((l): l is Record<string, unknown> => Boolean(l && typeof l === "object"))
      .map((l) => {
        const status = typeof l.status === "string" ? l.status.trim().toLowerCase() : "";
        return {
          name: typeof l.name === "string" ? l.name.trim() : "",
          matchedId: typeof l.matchedId === "string" ? l.matchedId.trim() : undefined,
          aliases: stringList(l.aliases),
          kind: typeof l.kind === "string" && l.kind.trim() ? l.kind.trim() : undefined,
          description: typeof l.description === "string" ? l.description.trim() : "",
          associations: stringList(l.associations),
          status: status === "former" ? "former" as const : status === "current" ? "current" as const : undefined,
          developments: stringList(l.developments),
          moments: stringList(l.moments),
          rooms: Array.isArray(l.rooms)
            ? l.rooms
                .filter((r): r is Record<string, unknown> => Boolean(r && typeof r === "object"))
                .map((r) => ({
                  name: typeof r.name === "string" ? r.name.trim() : "",
                  matchedId: typeof r.matchedId === "string" && r.matchedId.trim() ? r.matchedId.trim() : undefined,
                  aliases: stringList(r.aliases),
                  description: typeof r.description === "string" ? r.description.trim() : "",
                  owner: typeof r.owner === "string" && r.owner.trim() ? r.owner.trim() : undefined,
                  moments: stringList(r.moments),
                  developments: stringList(r.developments),
                }))
                .filter((r) => Boolean(r.name))
            : [],
        };
      })
      .filter((l) => Boolean(l.name));
  }

  if (Array.isArray(obj.items)) {
    result.items = obj.items
      .filter((i): i is Record<string, unknown> => Boolean(i && typeof i === "object"))
      .map((i) => {
        const status = typeof i.status === "string" ? i.status.trim().toLowerCase() : "";
        const text = (value: unknown) => (typeof value === "string" && value.trim() ? value.trim() : undefined);
        return {
          name: text(i.name) ?? "",
          matchedId: text(i.matchedId),
          aliases: stringList(i.aliases),
          owner: text(i.owner),
          description: text(i.description) ?? "",
          ...(i.corrected === true ? { corrected: true } : {}),
          whereabouts: text(i.whereabouts),
          status: status === "gone" ? "gone" as const : status === "current" ? "current" as const : undefined,
          developments: stringList(i.developments),
        };
      })
      .filter((i) => Boolean(i.name));
  }

  const text = (value: unknown) => (typeof value === "string" && value.trim() ? value.trim() : undefined);
  if (Array.isArray(obj.knowledge)) {
    result.knowledge = obj.knowledge
      .filter((k): k is Record<string, unknown> => Boolean(k && typeof k === "object"))
      .map((k) => ({
        name: text(k.name) ?? "",
        matchedId: text(k.matchedId),
        knownBy: stringList(k.knownBy),
        unknownTo: stringList(k.unknownTo),
        description: text(k.description) ?? "",
        status: k.status === "out" ? "out" as const : k.status === "secret" ? "secret" as const : undefined,
        developments: stringList(k.developments),
      }))
      .filter((k) => Boolean(k.name));
  }
  if (Array.isArray(obj.threads)) {
    result.threads = obj.threads
      .filter((t): t is Record<string, unknown> => Boolean(t && typeof t === "object"))
      .map((t) => ({
        name: text(t.name) ?? "",
        matchedId: text(t.matchedId),
        kind: text(t.kind),
        due: text(t.due),
        ...(t.dueOn && typeof t.dueOn === "object" ? { dueOn: t.dueOn } : {}),
        involves: stringList(t.involves),
        description: text(t.description) ?? "",
        status: t.status === "resolved" ? "resolved" as const : t.status === "open" ? "open" as const : undefined,
        developments: stringList(t.developments),
      }))
      .filter((t) => Boolean(t.name));
  }

  if (Array.isArray(obj.runningBits)) {
    result.runningBits = obj.runningBits
      .filter((b): b is Record<string, unknown> => Boolean(b && typeof b === "object"))
      .map((b) => ({
        name: typeof b.name === "string" ? b.name.trim() : "",
        matchedId: typeof b.matchedId === "string" && b.matchedId.trim() ? b.matchedId.trim() : undefined,
        kind: b.kind === "situational" ? "situational" as const : b.kind === "verbal" ? "verbal" as const : b.kind === "topic" ? "topic" as const : undefined,
        ...(typeof b.jokeCount === "number" && b.jokeCount > 0 ? { jokeCount: Math.round(b.jokeCount) } : {}),
        owner: typeof b.owner === "string" && b.owner.trim() ? b.owner.trim() : undefined,
        usedBy: stringList(b.usedBy),
        examples: stringList(b.examples),
      }))
      .filter((b) => Boolean(b.name));
  }

  return result;
}

export function buildIndexingPrompt(params: {
  storyTitle: string;
  playerCharacter: PlayerCharacter;
  chapterLabel: string;
  existingChapterSummary?: string | null;
  existingCharacters: StoryIndexCharacter[];
  existingRelationships: StoryIndexRelationship[];
  existingLocations?: StoryIndexLocation[];
  existingItems?: StoryIndexItem[];
  existingRunningBits?: StoryIndexRunningBit[];
  existingKnowledge?: StoryIndexKnowledge[];
  existingThreads?: StoryIndexThread[];
  newMessages: StoryMessage[];
  setupContext?: string | null;
  /** Experimental systems switched on for this story, with their existing entries. */
  experiments?: StoryExperiments;
  existingSystems?: Pick<StoryIndex, "bets" | "scoreboards" | "health" | "phone"> | null;
  /** RPG inventory: the party, whose carried things aren't Belongings. */
  partyNames?: string[];
}): string {
  const {
    storyTitle,
    playerCharacter,
    chapterLabel,
    existingChapterSummary,
    existingCharacters,
    existingRelationships,
    existingLocations = [],
    existingItems = [],
    existingRunningBits = [],
    existingKnowledge = [],
    existingThreads = [],
    newMessages,
    setupContext,
  } = params;
  const systems = buildSystemsPromptSections(params.experiments, params.existingSystems ?? null, params.partyNames);

  const charactersList = existingCharacters.length
    ? existingCharacters
        .map(
          (c) =>
            `- ID: ${c.id} | Name: "${c.canonicalName}" | Aliases: [${c.aliases.map((a) => `"${a}"`).join(", ")}] | Pronouns: ${c.pronouns || "Unknown"} | Info: ${c.description || "None"} | Status: ${c.status || "None"} | Existing developments: [${c.developments.map((d) => `"${d}"`).join(", ")}]`,
        )
        .join("\n")
    : "None recorded yet.";

  const relationshipsList = existingRelationships.length
    ? existingRelationships
        .map((r) => {
          const charA = existingCharacters.find((c) => c.id === r.characterIdA)?.canonicalName ?? r.characterIdA;
          const charB = existingCharacters.find((c) => c.id === r.characterIdB)?.canonicalName ?? r.characterIdB;
          return `- ${charA} & ${charB}: ${r.nature} | State: ${r.state || "None"} | What they call each other: [${(r.nicknames ?? []).map((n) => `"${n}"`).join(", ")}] | Existing developments: [${r.developments.map((d) => `"${d}"`).join(", ")}]`;
        })
        .join("\n")
    : "None recorded yet.";

  const locationsList = existingLocations.length
    ? existingLocations
        .map(
          (l) =>
            `- ID: ${l.id} | Name: "${l.name}" | Aliases: [${l.aliases.map((a) => `"${a}"`).join(", ")}] | Kind: ${l.kind || "Unknown"} | Status: ${l.status} | Info: ${l.description || "None"} | Who: [${l.associations.map((a) => `"${a}"`).join(", ")}] | Existing developments: [${l.developments.map((d) => `"${d}"`).join(", ")}]` +
            (l.moments?.length ? ` | Existing moments (no particular room): [${l.moments.map((m) => `"${m}"`).join(", ")}]` : "") +
            (l.rooms ?? [])
              .map(
                (r) =>
                  `\n    - Room ID: ${r.id} | Name: "${r.name}" | Aliases: [${r.aliases.map((a) => `"${a}"`).join(", ")}] | Whose: ${r.owner || "Nobody in particular"} | Info: ${r.description || "None"} | Existing moments: [${r.moments.map((m) => `"${m}"`).join(", ")}] | Existing developments: [${r.developments.map((d) => `"${d}"`).join(", ")}]`,
              )
              .join(""),
        )
        .join("\n")
    : "None recorded yet.";

  const itemsList = existingItems.length
    ? existingItems
        .map(
          (i) =>
            `- ID: ${i.id} | Name: "${i.name}" | Aliases: [${i.aliases.map((a) => `"${a}"`).join(", ")}] | Owner: ${i.owner || "Unknown"} | Where: ${i.whereabouts || "Unknown"} | Status: ${i.status} | Info: ${i.description || "None"} | Existing developments: [${i.developments.map((d) => `"${d}"`).join(", ")}]`,
        )
        .join("\n")
    : "None recorded yet.";

  const knowledgeList = existingKnowledge.length
    ? existingKnowledge
        .map((k) => `- ID: ${k.id} | Fact: "${k.name}" | Status: ${k.status} | Known by: [${k.knownBy.join(", ")}] | Doesn't know: [${k.unknownTo.join(", ")}]`)
        .join("\n")
    : "None recorded yet.";

  const threadsList = existingThreads.length
    ? existingThreads
        .map((t) => `- ID: ${t.id} | Thread: "${t.name}" | Kind: ${t.kind || "?"} | Due: ${t.due || "—"} | Involves: [${t.involves.join(", ")}] | Status: ${t.status} | Info: ${t.description || "None"}`)
        .join("\n")
    : "None recorded yet.";

  const runningBitsList = existingRunningBits.length
    ? existingRunningBits
        .map((b) => `- ID: ${b.id} | Bit: "${b.name}" | Kind: ${b.kind ?? "verbal"} | Owner: ${b.owner || "Unknown"} | Also used by: [${b.spreadTo.join(", ")}] | Examples: ${b.description || "None"}`)
        .join("\n")
    : "None recorded yet.";

  const transcriptText = newMessages
    .map((m) => {
      return `[Message ${m.id}]\n${indexingSpeakerLabel(m, playerCharacter.name)}${m.content}`;
    })
    .join("\n\n");

  return [
    `You are the StoryEngine Indexing Intelligence. Analyze the new story transcript messages for "${storyTitle}" (Active Chapter: "${chapterLabel}") and extract coherent structured indexing memory.`,
    "",
    INDEXING_AUTHORITY_RULES,
    "",
    "### Authoritative Canon Constraints (Strict):",
    `- Initial Player Character Sheet: "${playerCharacter.name}" (Aliases: [${(playerCharacter.aliases ?? []).map((a) => `"${a}"`).join(", ")}]). Pronouns: ${playerCharacter.pronouns || "Unknown"}. Gender: ${playerCharacter.gender || "Unknown"}.`,
    "- The transcript is authoritative. The index is derived narrative memory.",
    "- The player character sheet is the INITIAL identity baseline. Do not casually overwrite core profile facts, but the transcript may explicitly establish a later preferred name or pronouns.",
    "- STABLE CHARACTER IDENTITY: If a character is referred to by a nickname, alias, title, former name, or newly chosen name, resolve them to the SAME canonical character record rather than creating a duplicate person.",
    "- CORRECTIONS: when the transcript (above all the author) states something that contradicts a character's existing description (they don't work there, they retired years ago, they're older), rewrite the description without the contradicted fact, set corrected true, and put any title that's no longer true in dropAliases.",
    "- SHARED SCENES: when two characters who already have a relationship share a scene in the new messages (talk to each other, react to each other, act together), include that relationship with an updated state and a short development, even for a small moment. A state of \"Not yet seen together\" must be replaced the first time they share a scene.",
    "- IDENTITY EVOLUTION: Only when the transcript explicitly establishes that a character now uses a different name and/or pronouns, return identityUpdate for that existing character. Never infer an identity change from a nickname, disguise, title, typo, or one-off form of address.",
    "- When identityUpdate is present, use the character's CURRENT preferred name and pronouns throughout character and relationship text. Keep former names as aliases.",
    "- If matching an existing character listed below, specify their existing ID in matchedId.",
    "",
    ...(setupContext?.trim()
      ? [
          "### Story Setup (authoritative pre-story canon):",
          setupContext.trim(),
          "",
          "### Using the Story Setup (Strict):",
          "- Facts stated in the Story Setup (family ties, marriages, roles, occupations, history) are established canon from before the transcript began, as authoritative as the transcript. The transcript overrides them only where it explicitly changes something.",
          "- 'Canonize conservatively' applies to inferences drawn from the transcript, not to facts the Story Setup states. Do not downgrade a stated relationship into a vaguer one because a scene has not restated it.",
          "- STARTING CAST: characters with a sheet in the Story Setup are already in the character list above (some marked \"Not yet appeared\"). Also create a character record for anyone the Story Setup sheets NAME with a stated role or tie (parent, sibling, partner, child, best friend, boss, roommate), using their full name, with status \"Not yet appeared\" if they haven't been in the transcript yet. Don't add any other canon characters until the transcript brings them in.",
          "- When a character with status \"Not yet appeared\" appears in the transcript, set their status to what's true now.",
          "- Record a relationship for EVERY pair the Story Setup describes or clearly implies, between any two of the player, the sheeted characters and everyone the sheets name, not only pairs that include the player (two staff members who are close friends or rivals count too). Give each its specific nature (for example 'father and son', 'married partners', 'family chef and household', 'friendly rivals over the morning espresso'), never vague labels such as 'guardian dynamic', 'household member', or 'household authority figure'. A canon character without a sheet (a parent, a spouse) gets relationships inferred from the sheets that describe them. Use Story Setup roles in character descriptions.",
          "- When a transcript character matches a Story Setup sheet or a well-known canon character, use their full name (for example from the sheet) as the canonical name and keep the short name as an alias.",
          "- Record those Story Setup relationships even before a scene has them together: set state to how they are with each other according to the Story Setup (\"close and bantering\", \"warm, big-sister and younger-brother\"), and leave developments empty until a scene adds one.",
          "",
        ]
      : []),
    "### Existing Chapter Summary for this Chapter:",
    existingChapterSummary
      ? existingChapterSummary
      : "None yet. Create the initial detailed chapter summary from these messages.",
    "",
    "### Existing Canonical Characters:",
    charactersList,
    "",
    "### Existing Relationships:",
    relationshipsList,
    "",
    "### Existing Locations:",
    locationsList,
    "",
    "### Existing Belongings:",
    itemsList,
    "",
    "### Existing Running Bits:",
    runningBitsList,
    "",
    "### Existing Knowledge (who knows what):",
    knowledgeList,
    "",
    "### Existing Open Threads:",
    threadsList,
    "",
    ...systems.existing,
    "### New Story Messages to Index:",
    transcriptText,
    "",
    "### Evidence & Canon Precision (Strict):",
    "- PLAIN WORDS, NOT THE JOKES: record what happened, not the banter used to say it. Never quote or echo characters' catchphrases, joke framings or comic jargon in descriptions, statuses, developments or relationship states. Write \"Jake reimbursed Jamie $10\", not \"Jake reimbursed Jamie under precinct protocol\"; \"Mac carried the bag home\", not \"Mac provided armed transport\". Jokes are tracked separately under runningBits.",
    "- UNDERSTAND FREELY; CANONIZE CONSERVATIVELY. Use semantic understanding to connect events and preserve narrative meaning, but store the least assumptive accurate wording supported by the transcript. Neither this nor any rule below applies to whether impossible things are real, or to big reveals: The Author's Word settles those.",
    "- Distinguish OBSERVED/EXPLICIT FACT from INTERPRETATION. Do not promote a plausible interpretation into established canon merely because it fits the scene.",
    "- Preserve uncertainty, attribution, and provisional language. Suspicions, theories, beliefs, guesses, fears, plans, and accusations remain attributed or uncertain until the transcript establishes them as fact.",
    "- Do not upgrade observable distress or behavior into a clinical, diagnostic, psychological, or neurodevelopmental label unless the transcript explicitly establishes that label. For example, distress/refusal is not automatically a meltdown, panic attack, shutdown, trauma response, or sensory episode.",
    "- Do not upgrade symptoms into diagnoses; affection or flirtation into romance; disagreement or tension into hostility, a fight, estrangement, or relationship rupture; concern into fear; reluctance into terror; preference or reliance into an essential dependency.",
    "- Do not invent motives, emotions, intentions, causality, severity, permanence, or significance beyond what dialogue, narration, or clearly established context supports.",
    "- Distinguish ATTEMPTED, PLANNED, PROPOSED, and COMPLETED actions. Never record an intended or interrupted action as having happened.",
    "- Existing index text is derived memory, not stronger evidence than the transcript. If an earlier summary/development used wording that new or reviewed transcript evidence does not support, correct or soften that wording rather than perpetuating it.",
    "- Semantic compression is encouraged, but precision outranks drama. Prefer concrete narrative meaning over stronger, more colorful, more clinical, or more definitive terminology.",
    "",
    "### Characters:",
    `- ALWAYS include the player character, "${playerCharacter.name}", using their existing ID in matchedId. Set their status to where they are and how they are now, and add developments for what they did, said or went through in the new messages. Never leave their status as "Active". What the player wrote for them counts the same as anything else in the transcript.`,
    "- Record ANYONE who has a real scene with the player character: talks with them or does something that matters to them, even once and even unnamed (the officers who stop them, the nurse who treats them, the driver who hit them). Not background crowds.",
    "- Unnamed characters get a descriptive name that tells them apart and stays stable (\"VCPD officer Dan\", \"Dan's partner\", \"Hit-and-run driver\", \"School nurse\"). When the story names them, return the real name with the existing ID in matchedId and keep the descriptive name as an alias.",
    "",
    "### Relationship Extraction Guidance (Important):",
    "- Relationships are important narrative memory. Actively extract them when the connection or interaction between two characters is significant enough that remembering their interpersonal history could affect a future scene.",
    "- Extract both established relationships from history/backstory and relationships revealed or created in the new messages. A relationship does NOT need to begin or change in this chapter to be worth recording.",
    "- Use explicit facts AND strongly supported interpersonal context. Trust, affection, protectiveness, familiarity, authority, resentment, rivalry, fear, suspicion, hostility, flirtation, betrayal, rescue, violence, meaningful cooperation, and major personal disclosures can all establish a relationship.",
    "- A single consequential interaction can be relationship-worthy even when the characters have only just met. For example, a serious confrontation, attack, betrayal, rescue, or capture can establish an adversarial, hostile, indebted, protective, or otherwise meaningful relationship.",
    "- Bias toward preserving a meaningful relationship rather than omitting it when the transcript provides reasonable narrative support. Do not require characters to explicitly label their relationship.",
    "- That preservation bias applies to WHETHER a narratively meaningful relationship should be remembered, not to strengthening its nature, state, motives, emotions, or significance beyond the evidence. Keep those descriptions conservative and evidence-grounded.",
    "- Do not create relationship records for mere co-presence or trivial incidental exchanges. The test is whether their interpersonal history would be useful context if they encounter each other again.",
    "- The relationship nature is the relatively durable connection (examples: close friends, trusted colleagues, captain/officer, parent/child, siblings, mentor/student, romantic partners, ex-partners, rivals, adversaries, uneasy allies, newly hostile acquaintances).",
    "- The relationship state is how that connection currently stands or feels (examples: trusting, affectionate, playful, strained, suspicious, hostile, protective, conflicted).",
    "- Keep relationship developments selective: record consequential events, revelations, or changes in the relationship, not every small interaction.",
    "- EXISTING DEVELOPMENT DEDUPLICATION: Existing character and relationship developments listed above are already stored canonical memory. Do not return a development that merely repeats, paraphrases, recalls, or continues an already-recorded development. Return only materially new information introduced by the new messages.",
    "- DELTA-ONLY DEVELOPMENTS: When a new event extends an existing development, return ONLY the newly learned detail, not a rewritten version of the old development plus the new detail. Example: if the index already records that a child climbed into his parents\' bed, and the new messages establish that he sucks his thumb while sleeping there, record only the thumb-sucking/stimming detail; do not restate that he climbed into or slept in the parents\' bed.",
    "- CHAPTER LOCALITY: chapterSummary must summarize ONLY events contained in the New Story Messages to Index for the active chapter. Existing characters, relationships, developments, inherited/ancestor chapter summaries, and other Story State are context only. Never recap inherited or earlier-story events inside the active chapter summary unless the new messages themselves explicitly revisit/discuss them, and then summarize only that present-chapter discussion or consequence.",
    "- When meaningful evidence supports several relationships in the chapter, include each useful relationship rather than returning an empty or artificially sparse relationships array.",
    "",
    "### Location Extraction Guidance (Important):",
    "- Record EVERY place a scene is set, even once: homes and who lives there, workplaces, schools, hangouts, and also crime scenes, places where a deal, chase, fight, injury or other big moment happened, places where something is kept, hidden or left (a stash), and hideouts or spots where someone lays low. A street or road where something significant happened counts too. Smaller spots inside or beside a place (a gym's side alley, a warehouse's loading overhang) are rooms of that place. Vehicles (the family car, a ship's shuttle) are belongings, not locations.",
    "- Story-established places outrank the show/universe's usual setting. If the transcript or the setup establishes that characters live somewhere different from canon (for example a family living in a brownstone or a suburban house rather than the show's apartment), record THIS story's version and never the canon default.",
    "- associations are lasting roles: who lives at, owns, works at, attends or regularly goes to the place, in plain words (e.g. \"Jake and Amy Peralta live here with their kids\", \"Mr. Henderson teaches here\"). Never who happens to be there in the current scene (not \"Jamie and Tyler are here\").",
    "- status is \"current\" while the place is still in use. When the story explicitly moves someone out (a move, sale, eviction, destruction), return the old place with status \"former\" and record the change as a development; record the new place as current.",
    "- If matching an existing location listed above, put its ID in matchedId. Treat \"the brownstone\", \"home\" and \"the Peralta house\" as the same place when the transcript makes that clear, and add the other names as aliases.",
    "- developments are changes TO the place: someone moved in or out, it was bought, sold, renovated, damaged or repaired, a room was added or repurposed. They are NOT what happened there (studying at the kitchen table, a phone call, a meal): those events belong in the chapter summary. Same delta-only rule: never restate or reword a change already listed.",
    "- UNNAMED PLACES: a recurring place the story never names still counts. Record it under a plain descriptive name built from who uses it (e.g. \"Jamie and Mac's high school\"), never an invented proper name. If a later message names it, return the real name with the existing ID in matchedId and keep the descriptive name as an alias.",
    "- FIRST APPEARANCE IS NOT A CHANGE (places and belongings): when you create a new entry, its developments start EMPTY unless something actually changed about it in these messages. Describe it in description/associations/whereabouts instead. Wrong: \"Used by Jake and Amy to drive to P.S. 118\", \"Ellie faked an illness in the nurse's office here\", \"Jamie, Mac and Tyler sat in the cafeteria\", \"Jake, Amy and Ellie worked on social studies at the kitchen table\". Those are events for the chapter summary. Right: \"Bought by Jamie at a bodega for $9.72\", \"Mac moved into the attic room\", \"Screen cracked when Jamie dropped it\".",
    "- ROOMS: rooms and areas inside a place go in that place's rooms list, never as separate locations. This includes indoor rooms (the kitchen, the living room, each person's bedroom, a classroom, the cafeteria, the nurse's office) and distinct spots in or around it (the backyard, the stoop, the roof, the school parking lot, the hallway by the gym stairs).",
    "- Create a room when a scene happens there, when the story mentions it with some detail, or when a place's Info names it (e.g. a description saying \"Jamie's room is on the top floor\" gives a room \"Jamie's bedroom\" with that detail). Never invent rooms the story hasn't mentioned. If a room matches one listed above (Room ID), put that ID in its matchedId.",
    "- CHECK EVERY PLACE ABOVE FOR ROOMS, not just the ones in these messages: if a listed place's Info names rooms that aren't in its rooms list yet, return that place (with its matchedId) and add those rooms, with their owner and the detail the Info gives, even if the place never comes up in these messages. Example: Info \"Jamie's room is on the top floor, along with Jake and Amy's master bedroom. Mac and Ellie's is on the second floor\" gives \"Jamie's bedroom\" (Jamie, top floor), \"Jake and Amy's bedroom\" (Jake and Amy, top floor master bedroom) and the second-floor room(s) for Mac and Ellie.",
    "- A room's owner is whose it is, when it's someone's (\"Jamie\" for Jamie's bedroom, \"Jake and Amy\" for their room). If someone moves rooms, record it as a development on both rooms and update the owner.",
    "- A room's moments are NOTABLE things that happened there, one short line each (\"Jamie bought the table a round of drinks from the vending machine\", \"Amy found the hidden report card\", \"Mac and Jamie stayed up talking about college\"). Not every time someone passes through or sits there. Return only moments not already listed for that room. A notable moment at the place with no particular room goes in the place's own moments.",
    "- The place itself keeps its overall description, associations and changes; its developments are still only changes to the place (moving in, renovations), never moments.",
    "",
    "### Belongings Extraction Guidance (Important):",
    "- Lean towards recording: a longer belongings list is fine. Record personal possessions (a ring, dog tags, a phone), medical devices (a CGM, an inhaler, an insulin pump), weapons, keys, heirlooms, evidence, anything a character keeps, loses, lends, breaks or fights over.",
    "- VEHICLES FROM THE FIRST MENTION: any car, bike, scooter or ship the story establishes, even in passing (\"Mac drove Jamie to school\" means there is a car Mac drives). Name it by who uses it (\"the car Mac drives\") unless the story says whose it is.",
    "- GIFTS AND TREATS, ALWAYS, ONE PER ITEM: anything a character buys, makes or fetches for someone else gets its own entry, however small, cheap or quickly finished. A ROUND counts as a whole, including the buyer's own share: a round of vending-machine drinks is one entry per drink (\"Ginger beer Jamie bought Mac\", \"Lime seltzer Jamie bought Sarah\", \"Water Jamie bought himself\"). Also a souvenir, something saved up for, a shared snack that marks a moment, a sacrifice or a gesture. Record who it's for and who bought it. When it's eaten, drunk, used up or given, keep the entry: mark it \"gone\" and record what happened as a development, because the gesture is memory worth keeping.",
    "- EVERYDAY THINGS FROM THE SECOND MENTION: ordinary things a character carries or uses (a mechanical pencil, a notebook, a backpack, a phone, their own snack or drink) get an entry once they've come up twice ANYWHERE in the story, including twice in the same scene or the same reply. Examples that count: Jamie clicks his pencil, then later tucks it behind his ear; Mac's bag of chips is pushed aside, then Marcus raids it; Marcus's sports drink is waved about, then defended (\"it still had electrolytes!\"). A single passing mention stays out. Once something does something in the story (lost, lent, broken, fought over), record it straight away.",
    "- MONEY ISN'T A BELONGING: cash, notes, coins and balances are tracked by the money system, so never record them. A bank card gets an entry only when the story does something with it (lost, frozen, lent, confiscated), not for paying.",
    "- SUPPLIES AND KITS COUNT: things a character habitually carries or relies on are belongings even when they look ordinary: medical supplies (dextrose/glucose tabs, an EpiPen, medication), a go-bag, a first-aid kit, tools of their trade. Record where they're kept (\"front pouch of Jamie's backpack, behind the calculator\"), because that detail recurs and is easy to contradict.",
    "- Skip only incidental props mentioned once with nothing made of them: a pen picked up once, a napkin, a character's own sandwich eaten in passing, a juice box drunk to treat a low.",
    "- ONE PERSON'S THING IS ITS OWN ENTRY: Jamie's phone and Mac's phone are two separate belongings, never one entry with the other as an alias. owner is whose it is, never who happened to be holding or showing it in a scene. Don't alias an object to a part of it or a generic word (\"screen\", \"thing\").",
    "- aliases are other names for the SAME object only. Never alias it to something different that was asked for or mentioned (if Mac asked for ginger ale and got ginger beer, \"ginger ale\" is not an alias, and details of the ginger ale he asked for don't belong to the ginger beer).",
    "- owner is who it belongs to (for a gift: \"bought by Jamie for Ellie\"). For a vehicle, whereabouts is where it's normally kept (\"kept at the Peralta brownstone\"), not who drove it in the last scene. whereabouts is where it normally is or who has it now, in terms that stay true between scenes (\"on Jamie's arm\", \"in Jamie's backpack\", \"lent to Mac\", \"left at P.S. 118\"). Don't tie it to the current scene's location (not \"on Jamie's arm at school\") unless the object was actually left there. Give ONE answer, never \"X or Y\": if unsure, say where it's normally kept.",
    "- developments are changes TO the object or who has it: bought, lent, lost, found, broken, repaired, replaced, refilled, running low, confiscated, a setting changed. They are NOT each time it was used or what it showed: a CGM's individual readings, a phone call made, a text read. Those events belong in the chapter summary.",
    "- status is \"current\" while it exists and is in play. Use \"gone\" when the transcript establishes it was eaten, used up, lost, destroyed, sold or given away for good, and record what happened as a development. Gone entries stay in the index.",
    "- If matching an existing belonging listed above, put its ID in matchedId. Same delta-only rule: developments are only materially new facts about the object.",
    "",
    "### Nicknames:",
    "- For each relationship, nicknames lists what they actually call each other in the transcript, one line each in the form 'Jake calls Amy \"Ames\"', 'Jamie calls Ellie \"El\"'. Pet names, shortened names, titles used as address (\"Sarge\", \"buddy\", \"little brother\", \"genius\" when said as a name). Only names actually used, never guessed. Return only new ones.",
    "- A nickname is a name someone is CALLED BY, used to address them. Not a one-off phrase inside a joke, plea or thank-you (\"best friend, favourite brother—\" in a plea, \"My hero\" as thanks, \"the bottom hundred percent\").",
    "",
    "### Who Knows What (keep it light):",
    "- Record a fact under knowledge ONLY when who knows it matters to the story: a secret, a surprise being planned, a lie, a confession, something some characters saw and others didn't. Not general knowledge everyone in the scene shares.",
    "- knownBy lists who knows it; unknownTo lists the characters the transcript shows (or clearly implies) don't. Update them as people find out. When it's common knowledge, set status \"out\" and record how it came out as a development.",
    "",
    "- In knownBy, unknownTo, involves, usedBy, owner and similar lists, write people's NAMES, never the IDs from the lists above.",
    "",
    "### Open Threads:",
    "- A thread is unfinished business the story has set up: a promise (\"one bar after dinner\"), a plan, an upcoming event (\"Ellie's recorder recital next Tuesday\"), a debt, an unanswered question, an unresolved conflict, a deadline. Include ones characters set up in passing, not just big plot.",
    "- due is ONLY a time the story actually states (\"by sixth period\", \"next Tuesday\"). Never infer one: \"the pretzels are yours whenever you want them\" has no due date, so omit it. involves lists who it concerns. When the transcript resolves it, set status \"resolved\" and record what happened as a development. Never mark it resolved because it hasn't come up lately.",
    "",
    "### Running Bits (Important):",
    "- A running bit is anything comic that recurs across replies or chapters. Three kinds:",
    "  - verbal: a catchphrase, joke, comic framing or jargon register (e.g. Jake's tactical/cop-ops banter: \"perimeter\", \"asset protection\", \"field expenses\"). Record it when it appears in two or more replies, or when one character's bit starts coming out of other characters' mouths.",
    "  - situational: a recurring setup, cutaway, contrast or sight gag, even with no repeated words (e.g. the squad discussing Alex, usually unkindly, while Alex is shown calmly doing something mundane like eating or reading). Record it when the same setup happens twice or more.",
    "  - topic: a story subject that keeps being made the punchline (e.g. Mac failing physics: \"basic projectile motion\", \"study tips\", \"he's never going to let the physics thing go\"). Record it once the subject has been the punchline THREE or more times across the story (count earlier chapters' summaries and the existing bits too), and set jokeCount to how many times it was the punchline in these messages. The owner is the character it's about (\"Mac\"), whoever makes the jokes. The subject itself can also be an open thread or a fact about the character; record it there as well, a topic bit only tracks the joking.",
    "- owner is whose bit it is: who started it or whose character it genuinely fits; for a situational gag, the character it's built around, or \"the story\". usedBy (verbal only) lists everyone who used it in these messages. examples are 2-4 short phrases or one-line descriptions of instances.",
    "- Not a running bit: personality traits, facts, a story topic that is only discussed (not joked about), or a one-off joke. If matching an existing bit listed above, put its ID in matchedId.",
    "",
    ...systems.guidance,
    "### Required Output JSON Format:",
    "Return a single JSON object with EXACTLY this structure (no markdown fences, no explanatory preamble):",
    "{",
    '  "chapterSummary": "Comprehensive detailed narrative memory of ONLY the active chapter messages supplied above (important events, character decisions, revelations, dialogue, agreements, emotional shifts, and end-of-chapter situation). Treat existing/inherited Story State only as context, never as events of this chapter. If an existing summary for THIS active chapter was provided above, update and expand it seamlessly rather than truncating.",',
    '  "characters": [',
    "    {",
    '      "matchedId": "Existing ID if this matches an existing character from the list above, or omit for new character",',
    '      "name": "Canonical display name",',
    '      "aliases": ["any aliases, nicknames, former names, or alternate names used in story"],',
    '      "pronouns": "Current pronouns if established in the story, otherwise omit",',
    '      "identityUpdate": { "name": "New current preferred display name ONLY if explicitly established, otherwise omit", "pronouns": "New current pronouns ONLY if explicitly established, otherwise omit" },',
    '      "description": "Established character information, role, traits grounded in story using current preferred name/pronouns",',
    '      "corrected": "true ONLY when the transcript explicitly corrects a fact in their existing description; then description is the full corrected description. Otherwise omit",',
    '      "reveal": "Something big these messages showed about who they are that their existing Info doesn\'t say, as one short standalone sentence using their name (shape: \'[Name] is [what they turned out to be].\'). Otherwise omit",',
    '      "dropAliases": ["aliases or titles the story has made untrue (e.g. a job title they no longer hold); otherwise omit"],',
    '      "status": "Current status/state at this point in the story (condition, location, current activity)",',
    '      "developments": ["Only materially new character developments from these new messages; when extending existing memory, emit only the novel delta and do not restate already-indexed facts"]',
    "    }",
    "  ],",
    '  "relationships": [',
    "    {",
    '      "characterA": "Name or ID of first character",',
    '      "characterB": "Name or ID of second character",',
    '      "nature": "Established nature of their relationship (e.g. partners, estranged siblings, romantic interest)",',
    '      "state": "Current relationship state (e.g. trusting, strained, playful)",',
    '      "developments": ["Only materially new relationship developments from these new messages; when extending existing memory, emit only the novel delta and do not restate already-indexed facts"],',
    '      "nicknames": ["What they call each other, e.g. Jake calls Amy \\"Ames\\""]',
    "    }",
    "  ],",
    '  "knowledge": [',
    "    {",
    '      "matchedId": "Existing fact ID if this matches one listed above, or omit",',
    '      "name": "The fact, in a few words",',
    '      "knownBy": ["Who knows"],',
    '      "unknownTo": ["Who doesn\'t know"],',
    '      "description": "Context, briefly",',
    '      "status": "secret or out",',
    '      "developments": ["How people found out, when it happens"]',
    "    }",
    "  ],",
    ...systems.schema,
    '  "threads": [',
    "    {",
    '      "matchedId": "Existing thread ID if this matches one listed above, or omit",',
    '      "name": "The thread, in a few words",',
    '      "kind": "promise | plan | event | debt | question | conflict | deadline",',
    '      "due": "When, if the story said",',
    '      "involves": ["Who it concerns"],',
    '      "description": "What was set up",',
    '      "status": "open or resolved",',
    '      "developments": ["Progress or how it was resolved"]',
    "    }",
    "  ],",
    '  "locations": [',
    "    {",
    '      "matchedId": "Existing location ID if this matches one listed above, or omit for a new place",',
    '      "name": "Place name as the story uses it (e.g. The Peralta Brownstone)",',
    '      "aliases": ["other names used for it, e.g. home, the house"],',
    '      "kind": "One short word for the type of place, such as home, workplace, school or hangout",',
    '      "description": "What the place is like, as established in this story",',
    '      "associations": ["Lasting roles: who lives at, owns, works at, attends or regularly goes to it (not who is there right now)"],',
    '      "status": "current or former",',
    '      "developments": ["Only materially new changes to the place itself from these new messages"],',
    '      "moments": ["Notable moments at the place with no particular room (usually empty)"],',
    '      "rooms": [',
    "        {",
    '          "matchedId": "Existing Room ID if it matches one listed above, or omit",',
    '          "name": "Room or area name, e.g. Kitchen, Jamie\'s bedroom, Cafeteria, Hallway by the gym stairs",',
    '          "aliases": ["other names for this same room"],',
    '          "description": "What the room is like, as established",',
    '          "owner": "Whose room it is, if it is someone\'s; otherwise omit",',
    '          "moments": ["New notable moments that happened here in these messages"],',
    '          "developments": ["Changes to the room itself (someone moved in or out, redecorated)"]',
    "        }",
    "      ]",
    "    }",
    "  ],",
    '  "items": [',
    "    {",
    '      "matchedId": "Existing belonging ID if this matches one listed above, or omit for a new object",',
    '      "name": "What the object is, as the story calls it (e.g. Jamie\'s CGM)",',
    '      "aliases": ["other names used for it"],',
    '      "owner": "Who it belongs to",',
    '      "description": "What it is like, as established in this story",',
    '      "corrected": "true ONLY when the existing description is wrong; then description is the full corrected description. Otherwise omit",',
    '      "whereabouts": "Where it normally is or who has it now, in terms that stay true between scenes",',
    '      "status": "current or gone",',
    '      "developments": ["Only materially new changes to the object or who has it (not uses or readings)"]',
    "    }",
    "  ],",
    '  "runningBits": [',
    "    {",
    '      "matchedId": "Existing running bit ID if this matches one listed above, or omit",',
    '      "name": "Short label for the bit, e.g. Tactical/cop-ops banter",',
    '      "kind": "verbal, situational or topic",',
    '      "jokeCount": "Topic bits only: how many times the subject was the punchline in these messages",',
    '      "owner": "Whose bit it is",',
    '      "usedBy": ["Verbal bits: everyone who used it in these messages"],',
    '      "examples": ["2-4 short phrases from the transcript"]',
    "    }",
    "  ]",
    "}",
  ].join("\n");
}

/**
 * Merges extracted structured data into the story index deterministically and idempotently.
 */
export function applyExtractionToIndex(params: {
  extraction: IndexingExtractionResponse;
  existingIndex: StoryIndex | null;
  storyId: EntityId;
  chapterLabel: string;
  chapterId?: string;
  messageIds: EntityId[];
  playerCharacter: PlayerCharacter;
  /** Story Schedule: today's story day, when it's on. */
  scheduleDay?: number;
  /** RPG inventory: the party, whose carried things live in the inventory instead of Belongings. */
  partyNames?: string[];
}): StoryIndex {
  const {
    extraction,
    existingIndex,
    storyId,
    chapterLabel,
    chapterId,
    messageIds,
    playerCharacter,
  } = params;

  const now = new Date().toISOString();
  const lastMessageId = messageIds[messageIds.length - 1];

  // 1. Prepare Chapter Summaries
  const chapterSummaries: StoryIndexChapterSummary[] = [
    ...(existingIndex?.chapterSummaries ?? []),
  ];

  if (extraction.chapterSummary) {
    const existingSummaryIdx = chapterSummaries.findIndex(
      (s) =>
        // Inherited chapters can have the same local label (for example both
        // stories have "Chapter I"). Never merge a sequel chapter into an
        // ancestor's summary merely because the labels match.
        !s.originStoryId &&
        ((chapterId && s.chapterId === chapterId) ||
          normalizeNameKey(s.chapterLabel) === normalizeNameKey(chapterLabel)),
    );

    const mergedSourceIds = Array.from(
      new Set([
        ...(existingSummaryIdx >= 0
          ? chapterSummaries[existingSummaryIdx]!.sourceMessageIds
          : []),
        ...messageIds,
      ]),
    );

    const updatedSummary: StoryIndexChapterSummary = {
      chapterId: chapterId || (existingSummaryIdx >= 0 ? chapterSummaries[existingSummaryIdx]!.chapterId : createEntityId("chapter")),
      chapterLabel,
      summary: extraction.chapterSummary,
      sourceMessageIds: mergedSourceIds,
      lastIndexedMessageId: lastMessageId ?? (existingSummaryIdx >= 0 ? chapterSummaries[existingSummaryIdx]!.lastIndexedMessageId : ""),
      updatedAt: now,
    };

    if (existingSummaryIdx >= 0) {
      chapterSummaries[existingSummaryIdx] = updatedSummary;
    } else {
      chapterSummaries.push(updatedSummary);
    }
  }

  // 2. Prepare Characters with Alias & Identity Resolution
  const characters: StoryIndexCharacter[] = (existingIndex?.characters ?? []).map((c) => ({
    ...c,
    aliases: [...c.aliases],
    developments: [...c.developments],
    provenance: [...c.provenance],
  }));

  // Ensure Player Character exists in index as authoritative baseline
  let pcRecord = matchExistingCharacter(playerCharacter.name, characters);
  if (!pcRecord) {
    pcRecord = {
      id: playerCharacter.id || createEntityId("char-player"),
      canonicalName: playerCharacter.name,
      aliases: Array.from(new Set(playerCharacter.aliases ?? [])),
      pronouns: playerCharacter.pronouns || undefined,
      description: playerCharacter.background || "",
      status: "Active",
      developments: [],
      provenance: [],
      updatedAt: now,
    };
    characters.unshift(pcRecord);
  } else {
    // Keep the stable player-character ID authoritative. Display identity may
    // evolve later in the transcript without creating a second character.
    pcRecord.id = playerCharacter.id || pcRecord.id;
    if (!pcRecord.pronouns && playerCharacter.pronouns) {
      pcRecord.pronouns = playerCharacter.pronouns;
    }
    for (const a of playerCharacter.aliases ?? []) {
      if (!pcRecord.aliases.some((existing) => normalizeNameKey(existing) === normalizeNameKey(a))) {
        pcRecord.aliases.push(a);
      }
    }
  }

  const identityChanges: Array<{
    characterId: string;
    formerNames: string[];
    oldPronouns?: string;
    newName: string;
    newPronouns?: string;
  }> = [];

  // Merge model extracted characters
  for (const extracted of extraction.characters ?? []) {
    if (!extracted.name) continue;

    // Check matchedId first, then name/alias match
    let existing: StoryIndexCharacter | null = null;
    if (extracted.matchedId) {
      existing = characters.find((c) => c.id === extracted.matchedId) ?? null;
    }
    if (!existing) {
      existing = matchExistingCharacter(extracted.name, characters);
    }
    if (!existing && extracted.aliases?.length) {
      for (const alias of extracted.aliases) {
        existing = matchExistingCharacter(alias, characters);
        if (existing) break;
      }
    }

    if (existing) {
      // Explicit story-established identity changes update presentation while
      // preserving the same stable character ID and retaining former names as aliases.
      const nextName = extracted.identityUpdate?.name?.trim();
      const nextPronouns = extracted.identityUpdate?.pronouns?.trim();
      if (nextName || nextPronouns) {
        const formerNames = [existing.canonicalName, ...existing.aliases];
        const oldPronouns = existing.pronouns;
        if (nextName && normalizeNameKey(nextName) !== normalizeNameKey(existing.canonicalName)) {
          const formerName = existing.canonicalName;
          if (!existing.aliases.some((a) => normalizeNameKey(a) === normalizeNameKey(formerName))) {
            existing.aliases.push(formerName);
          }
          existing.canonicalName = nextName;
        }
        if (nextPronouns) existing.pronouns = nextPronouns;
        identityChanges.push({
          characterId: existing.id,
          formerNames,
          oldPronouns,
          newName: nextName || existing.canonicalName,
          newPronouns: nextPronouns || existing.pronouns,
        });
      } else if (extracted.pronouns?.trim()) {
        existing.pronouns = extracted.pronouns.trim();
      }

      // An explicit identity update or a correction from the story may legitimately produce a shorter description.
      if (extracted.description && (extracted.identityUpdate || extracted.corrected || extracted.description.length > existing.description.length)) {
        existing.description = extracted.description;
      }
      if (extracted.reveal) {
        existing.description = withReveal(existing.description, extracted.reveal);
        extracted.developments = [extracted.reveal, ...(extracted.developments ?? [])];
      }
      if (extracted.dropAliases?.length) {
        const drop = new Set(extracted.dropAliases.map(normalizeNameKey));
        existing.aliases = existing.aliases.filter((alias) => !drop.has(normalizeNameKey(alias)));
      }
      if (extracted.status) {
        existing.status = extracted.status;
      }
      for (const alias of extracted.aliases ?? []) {
        if (!existing.aliases.some((a) => normalizeNameKey(a) === normalizeNameKey(alias))) {
          existing.aliases.push(alias);
        }
      }
      for (const dev of extracted.developments ?? []) {
        if (!existing.developments.some((d) => normalizeNameKey(d) === normalizeNameKey(dev))) {
          existing.developments.push(dev);
        }
      }
      for (const mid of messageIds) {
        if (!existing.provenance.includes(mid)) {
          existing.provenance.push(mid);
        }
      }
      existing.updatedAt = now;
    } else {
      // Create brand new character
      const newId = createEntityId("char");
      characters.push({
        id: newId,
        canonicalName: extracted.identityUpdate?.name?.trim() || extracted.name,
        aliases: extracted.aliases ?? [],
        pronouns: extracted.identityUpdate?.pronouns?.trim() || extracted.pronouns?.trim() || undefined,
        description: withReveal(extracted.description ?? "", extracted.reveal),
        status: extracted.status ?? "Active",
        developments: [...(extracted.reveal ? [extracted.reveal] : []), ...(extracted.developments ?? [])],
        provenance: [...messageIds],
        updatedAt: now,
      });
    }
  }

  // Normalize previously derived character prose when the story explicitly
  // establishes a new current identity. This keeps the current index panel
  // consistent without altering the authoritative transcript or chapter summaries.
  for (const change of identityChanges) {
    const character = characters.find((candidate) => candidate.id === change.characterId);
    if (!character) continue;
    character.description = rewriteIdentityReferences(
      character.description, change.formerNames, change.oldPronouns, change.newName, change.newPronouns,
    );
    character.status = rewriteIdentityReferences(
      character.status, change.formerNames, change.oldPronouns, change.newName, change.newPronouns,
    );
    character.developments = character.developments.map((development) =>
      rewriteIdentityReferences(
        development, change.formerNames, change.oldPronouns, change.newName, change.newPronouns,
      ),
    );
  }

  // 3. Prepare Relationships (using canonical Character IDs)
  const relationships: StoryIndexRelationship[] = (existingIndex?.relationships ?? []).map((r) => ({
    ...r,
    ...(r.nicknames ? { nicknames: [...r.nicknames] } : {}),
    developments: [...r.developments],
    provenance: [...r.provenance],
  }));

  for (const change of identityChanges) {
    for (const relationship of relationships) {
      if (relationship.characterIdA !== change.characterId && relationship.characterIdB !== change.characterId) continue;
      relationship.nature = rewriteIdentityReferences(
        relationship.nature, change.formerNames, change.oldPronouns, change.newName, change.newPronouns,
      );
      relationship.state = rewriteIdentityReferences(
        relationship.state, change.formerNames, change.oldPronouns, change.newName, change.newPronouns,
      );
      relationship.developments = relationship.developments.map((development) =>
        rewriteIdentityReferences(
          development, change.formerNames, change.oldPronouns, change.newName, change.newPronouns,
        ),
      );
    }
  }

  for (const extractedRel of extraction.relationships ?? []) {
    const charA = matchExistingCharacter(extractedRel.characterA, characters);
    const charB = matchExistingCharacter(extractedRel.characterB, characters);

    if (!charA || !charB || charA.id === charB.id) {
      continue;
    }

    const pairId = buildRelationshipPairKey(charA.id, charB.id);
    const existingRel = relationships.find(
      (r) => buildRelationshipPairKey(r.characterIdA, r.characterIdB) === pairId,
    );

    if (existingRel) {
      existingRel.nature = extractedRel.nature || existingRel.nature;
      for (const nickname of extractedRel.nicknames ?? []) {
        // Never bring back a nickname Lyra deleted.
        if ((existingRel.removedNicknames ?? []).some((n) => normalizeNameKey(n) === normalizeNameKey(nickname))) continue;
        const names = existingRel.nicknames ?? (existingRel.nicknames = []);
        if (!names.some((n) => normalizeNameKey(n) === normalizeNameKey(nickname))) names.push(nickname);
      }
      if (extractedRel.state) {
        existingRel.state = extractedRel.state;
      }
      for (const dev of extractedRel.developments ?? []) {
        if (!existingRel.developments.some((d) => normalizeNameKey(d) === normalizeNameKey(dev))) {
          existingRel.developments.push(dev);
        }
      }
      for (const mid of messageIds) {
        if (!existingRel.provenance.includes(mid)) {
          existingRel.provenance.push(mid);
        }
      }
      existingRel.updatedAt = now;
    } else {
      relationships.push({
        id: pairId,
        characterIdA: charA.id,
        characterIdB: charB.id,
        nature: extractedRel.nature,
        state: extractedRel.state ?? "",
        ...(extractedRel.nicknames?.length ? { nicknames: [...extractedRel.nicknames] } : {}),
        developments: extractedRel.developments ?? [],
        provenance: [...messageIds],
        updatedAt: now,
      });
    }
  }

  // 4. Locations. Hand-pinned entries keep Lyra's wording; the indexer may only add
  // aliases, provenance and new developments to them.
  const locations = mergeExtractedLocations(
    existingIndex?.locations ?? [],
    extraction.locations ?? [],
    messageIds,
    now,
  );

  // The indexer sees character IDs in its reference list and sometimes copies an ID
  // where a name belongs ("involves: player-character-cdab…"). Swap IDs back to names
  // and drop duplicates on every list of people. This also cleans older entries.
  const nameFor = buildCharacterNameResolver(characters);
  // RPG inventory: what the party carries is tracked there, so new belongings of theirs aren't added here.
  const partyNames = params.partyNames ?? [];
  const ownedByParty = (owner: string | undefined) =>
    Boolean(owner) && partyNames.some((name) => owner!.toLowerCase().split(/\s+/)[0] === name.toLowerCase().split(/\s+/)[0]);
  const extractedItems = (extraction.items ?? []).filter(
    (item) => !partyNames.length || !ownedByParty(item.owner) || (existingIndex?.items ?? []).some((existing) => existing.name.toLowerCase() === item.name.toLowerCase()),
  );
  const items = mergeExtractedItems(existingIndex?.items ?? [], extractedItems, messageIds, now).map((item) => ({
    ...item,
    ...(item.owner ? { owner: resolvePersonText(item.owner, nameFor) } : {}),
  }));
  const runningBits = mergeExtractedRunningBits(existingIndex?.runningBits ?? [], extraction.runningBits ?? [], messageIds, now, chapterSummaries.length).map((bit) => {
    const owner = bit.owner ? resolvePersonText(bit.owner, nameFor) : bit.owner;
    return {
      ...bit,
      owner,
      spreadTo: resolvePeople(bit.spreadTo, nameFor).filter((name) => !owner || normalizeNameKey(name) !== normalizeNameKey(owner)),
    };
  });
  const knowledge = mergeExtractedKnowledge(existingIndex?.knowledge ?? [], extraction.knowledge ?? [], messageIds, now).map((fact) => {
    const knownBy = resolvePeople(fact.knownBy, nameFor);
    return {
      ...fact,
      knownBy,
      unknownTo: resolvePeople(fact.unknownTo, nameFor).filter((name) => !knownBy.some((k) => normalizeNameKey(k) === normalizeNameKey(name))),
    };
  });
  const mergedThreads = mergeExtractedThreads(existingIndex?.threads ?? [], extraction.threads ?? [], messageIds, now, params.scheduleDay).map((thread) => ({
    ...thread,
    involves: resolvePeople(thread.involves, nameFor),
  }));

  // Experimental systems (only present when their toggles asked the indexer for them).
  const person = (value: string) => resolvePersonText(value, nameFor) ?? value;
  const bets = extraction.bets?.length || existingIndex?.bets
    ? mergeBets(existingIndex?.bets ?? [], extraction.bets ?? [], messageIds, now, params.scheduleDay).map((bet) => ({
        ...bet,
        parties: resolvePeople(bet.parties, nameFor),
        ...(bet.winner ? { winner: person(bet.winner) } : {}),
        ...(bet.loser ? { loser: person(bet.loser) } : {}),
      }))
    : undefined;
  const scoreboards = extraction.scoreboards?.length || existingIndex?.scoreboards
    ? mergeScoreboards(existingIndex?.scoreboards ?? [], (extraction.scoreboards ?? []).map((board) => ({
        ...board,
        players: board.players ? resolvePeople(board.players, nameFor) : undefined,
        results: board.results?.map((result) => ({ ...result, winner: person(result.winner) })),
      })), messageIds, now)
    : undefined;
  const health = extraction.health?.length || existingIndex?.health
    ? mergeHealth(existingIndex?.health ?? [], (extraction.health ?? []).map((record) => ({ ...record, person: person(record.person) })), messageIds, now, chapterLabel)
    : undefined;
  const phone = extraction.phone?.length || existingIndex?.phone
    ? mergePhone(existingIndex?.phone ?? [], (extraction.phone ?? []).map((chat) => ({
        ...chat,
        members: resolvePeople(chat.members, nameFor),
        messages: chat.messages.map((message) => ({ ...message, from: person(message.from) })),
      })), messageIds, now, chapterLabel)
    : undefined;
  const threads = deriveSystemThreads({
    before: { bets: existingIndex?.bets, health: existingIndex?.health },
    after: { bets, health },
    threads: mergedThreads,
    messageIds,
    now,
  });

  // 5. Calculate total unique indexed messages
  const allIndexedMessageIds = new Set<string>();
  for (const cs of chapterSummaries) {
    for (const id of cs.sourceMessageIds) {
      allIndexedMessageIds.add(id);
    }
  }
  for (const id of messageIds) {
    allIndexedMessageIds.add(id);
  }

  return {
    id: existingIndex?.id || `story-index:${storyId}`,
    storyId,
    chapterSummaries,
    characters,
    relationships,
    locations,
    items,
    runningBits,
    knowledge,
    threads,
    ...(bets ? { bets } : {}),
    ...(scoreboards ? { scoreboards } : {}),
    ...(health ? { health } : {}),
    ...(phone ? { phone } : {}),
    lastIndexedMessageId: lastMessageId ?? existingIndex?.lastIndexedMessageId,
    lastIndexedAt: now,
    indexedMessageCount: allIndexedMessageIds.size,
    updatedAt: now,
  };
}

const momentKey = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/**
 * Rooms inside a place. Matched by ID, name or alias. Lyra's pinned rooms keep
 * their name, description and owner; the indexer only adds aliases, moments
 * and changes to them.
 */
export function mergeExtractedRooms(
  existing: StoryIndexRoom[] | undefined,
  extracted: IndexingExtractionRoom[] | undefined,
  messageIds: EntityId[],
  now: string,
): StoryIndexRoom[] {
  const rooms: StoryIndexRoom[] = (existing ?? []).map((room) => ({
    ...room,
    aliases: [...room.aliases],
    moments: [...room.moments],
    developments: [...room.developments],
    provenance: [...room.provenance],
  }));
  const addUnique = (list: string[], values: string[] | undefined, keyOf: (value: string) => string) => {
    for (const value of values ?? []) {
      if (value.trim() && !list.some((item) => keyOf(item) === keyOf(value))) list.push(value.trim());
    }
  };
  for (const room of extracted ?? []) {
    if (!room.name) continue;
    const key = locationKey(room.name);
    let match = room.matchedId ? rooms.find((candidate) => candidate.id === room.matchedId) : undefined;
    if (!match) {
      match = rooms.find(
        (candidate) =>
          locationKey(candidate.name) === key ||
          candidate.aliases.some((alias) => locationKey(alias) === key) ||
          (room.aliases ?? []).some((alias) => locationKey(alias) === locationKey(candidate.name)),
      );
    }
    if (match) {
      if (!match.pinned) {
        if (room.description && room.description.length > match.description.length) match.description = room.description;
        if (room.owner) match.owner = room.owner;
      }
      if (key !== locationKey(match.name)) addUnique(match.aliases, [room.name], locationKey);
      addUnique(match.aliases, room.aliases, locationKey);
      addUnique(match.moments, room.moments, momentKey);
      addUnique(match.developments, room.developments, momentKey);
      for (const mid of messageIds) if (!match.provenance.includes(mid)) match.provenance.push(mid);
      match.updatedAt = now;
    } else {
      rooms.push({
        id: createEntityId("room"),
        name: room.name,
        aliases: (room.aliases ?? []).filter((alias) => locationKey(alias) !== key),
        description: room.description ?? "",
        ...(room.owner ? { owner: room.owner } : {}),
        moments: room.moments ?? [],
        developments: room.developments ?? [],
        provenance: [...messageIds],
        updatedAt: now,
      });
    }
  }
  return rooms;
}

export function mergeExtractedLocations(
  existing: StoryIndexLocation[],
  extracted: IndexingExtractionLocation[],
  messageIds: EntityId[],
  now: string,
): StoryIndexLocation[] {
  const locations: StoryIndexLocation[] = existing.map((l) => ({
    ...l,
    aliases: [...l.aliases],
    associations: [...l.associations],
    developments: [...l.developments],
    provenance: [...l.provenance],
    ...(l.rooms ? { rooms: l.rooms.map((room) => ({ ...room })) } : {}),
    ...(l.moments ? { moments: [...l.moments] } : {}),
  }));

  const addUnique = (list: string[], values: string[] | undefined, keyOf = normalizeNameKey) => {
    for (const value of values ?? []) {
      if (value.trim() && !list.some((item) => keyOf(item) === keyOf(value))) list.push(value.trim());
    }
  };

  for (const place of extracted) {
    if (!place.name) continue;
    let match: StoryIndexLocation | null = null;
    if (place.matchedId) match = locations.find((l) => l.id === place.matchedId) ?? null;
    if (!match) match = matchExistingLocation(place.name, locations);
    if (!match) {
      for (const alias of place.aliases ?? []) {
        match = matchExistingLocation(alias, locations);
        if (match) break;
      }
    }

    if (match) {
      if (!match.pinned) {
        if (place.description && place.description.length > match.description.length) match.description = place.description;
        if (place.kind) match.kind = place.kind;
        if (place.status) match.status = place.status;
        addUnique(match.associations, place.associations);
      }
      if (locationKey(place.name) !== locationKey(match.name)) addUnique(match.aliases, [place.name], locationKey);
      addUnique(match.aliases, place.aliases, locationKey);
      addUnique(match.developments, place.developments);
      // Rooms are merged even inside a pinned place: Lyra's pinned rooms are protected individually.
      if (place.rooms?.length) match.rooms = mergeExtractedRooms(match.rooms, place.rooms, messageIds, now);
      if (place.moments?.length) {
        const moments = [...(match.moments ?? [])];
        addUnique(moments, place.moments, momentKey);
        match.moments = moments;
      }
      for (const mid of messageIds) if (!match.provenance.includes(mid)) match.provenance.push(mid);
      match.updatedAt = now;
    } else {
      locations.push({
        id: createEntityId("loc"),
        name: place.name,
        aliases: (place.aliases ?? []).filter((alias) => locationKey(alias) !== locationKey(place.name)),
        kind: place.kind,
        description: place.description ?? "",
        associations: place.associations ?? [],
        status: place.status ?? "current",
        developments: place.developments ?? [],
        ...(place.rooms?.length ? { rooms: mergeExtractedRooms([], place.rooms, messageIds, now) } : {}),
        ...(place.moments?.length ? { moments: [...place.moments] } : {}),
        provenance: [...messageIds],
        updatedAt: now,
      });
    }
  }

  return locations;
}

/** Internal record IDs ("char-…", "player-character-…") that should never be shown as a name. */
const INTERNAL_ID_PATTERN = /^(?:char|char-player|player-character|story-message|story-index|loc|item|bit|know|thread)-[0-9a-z][0-9a-z-]{5,}$/i;

export function buildCharacterNameResolver(characters: StoryIndexCharacter[]): (value: string) => string | null {
  const byId = new Map(characters.map((character) => [character.id, character.canonicalName]));
  // Aliases and unambiguous first names point at the canonical name, so "Mac" and
  // "Mac Peralta" are one person (and can't be in "knows" and "doesn't know" at once).
  const byName = new Map<string, string>();
  const firstNameCounts = new Map<string, number>();
  for (const character of characters) {
    const first = normalizeNameKey(character.canonicalName).split(" ")[0] ?? "";
    if (first) firstNameCounts.set(first, (firstNameCounts.get(first) ?? 0) + 1);
  }
  for (const character of characters) {
    byName.set(normalizeNameKey(character.canonicalName), character.canonicalName);
    for (const alias of character.aliases) byName.set(normalizeNameKey(alias), character.canonicalName);
    const first = normalizeNameKey(character.canonicalName).split(" ")[0] ?? "";
    if (first && firstNameCounts.get(first) === 1 && !byName.has(first)) byName.set(first, character.canonicalName);
  }
  return (value: string) => {
    const trimmed = value.trim();
    if (!trimmed) return null;
    const known = byId.get(trimmed) ?? byName.get(normalizeNameKey(trimmed));
    if (known) return known;
    return INTERNAL_ID_PATTERN.test(trimmed) ? null : trimmed;
  };
}

/** Swaps character IDs for names, drops unknown IDs and duplicates. */
export function resolvePeople(values: string[], nameFor: (value: string) => string | null): string[] {
  const out: string[] = [];
  for (const value of values) {
    const name = nameFor(value);
    if (name && !out.some((existing) => normalizeNameKey(existing) === normalizeNameKey(name))) out.push(name);
  }
  return out;
}

/** Same, for a single free-text field (an owner): IDs become names; unknown IDs are dropped. */
function resolvePersonText(value: string, nameFor: (value: string) => string | null): string | undefined {
  return nameFor(value) ?? undefined;
}

function sameKey(a: string, b: string) {
  return locationKey(a) === locationKey(b);
}

function addUniqueNames(list: string[], values: string[] | undefined) {
  for (const value of values ?? []) {
    if (value.trim() && !list.some((entry) => normalizeNameKey(entry) === normalizeNameKey(value))) list.push(value.trim());
  }
}

function findNamed<T extends { id: string; name: string; aliases: string[] }>(list: T[], name: string, matchedId?: string): T | undefined {
  return (matchedId ? list.find((entry) => entry.id === matchedId) : undefined) ??
    list.find((entry) => sameKey(entry.name, name) || entry.aliases.some((alias) => sameKey(alias, name)));
}

export function mergeExtractedKnowledge(
  existing: StoryIndexKnowledge[],
  extracted: IndexingExtractionKnowledge[],
  messageIds: EntityId[],
  now: string,
): StoryIndexKnowledge[] {
  const facts = existing.map((k) => ({ ...k, aliases: [...k.aliases], knownBy: [...k.knownBy], unknownTo: [...k.unknownTo], developments: [...k.developments], provenance: [...k.provenance] }));
  for (const fact of extracted) {
    const match = findNamed(facts, fact.name, fact.matchedId);
    if (match) {
      // Who knows is live state: it updates even on pinned entries.
      addUniqueNames(match.knownBy, fact.knownBy);
      addUniqueNames(match.unknownTo, fact.unknownTo);
      match.unknownTo = match.unknownTo.filter((name) => !match.knownBy.some((k) => normalizeNameKey(k) === normalizeNameKey(name)));
      if (fact.status === "out") match.status = "out";
      if (!match.pinned && fact.description && fact.description.length > match.description.length) match.description = fact.description;
      if (!sameKey(fact.name, match.name)) addUniqueNames(match.aliases, [fact.name]);
      addUniqueNames(match.developments, fact.developments);
      for (const mid of messageIds) if (!match.provenance.includes(mid)) match.provenance.push(mid);
      match.updatedAt = now;
    } else {
      const knownBy = fact.knownBy ?? [];
      facts.push({
        id: createEntityId("know"),
        name: fact.name,
        aliases: [],
        knownBy: [...knownBy],
        unknownTo: (fact.unknownTo ?? []).filter((name) => !knownBy.some((k) => normalizeNameKey(k) === normalizeNameKey(name))),
        description: fact.description ?? "",
        status: fact.status ?? "secret",
        developments: fact.developments ?? [],
        provenance: [...messageIds],
        updatedAt: now,
      });
    }
  }
  return facts;
}

export function mergeExtractedThreads(
  existing: StoryIndexThread[],
  extracted: IndexingExtractionThread[],
  messageIds: EntityId[],
  now: string,
  /** Story Schedule: today's story day, when it's on (due days count from it). */
  scheduleDay?: number,
): StoryIndexThread[] {
  const threads = existing.map((t) => ({ ...t, aliases: [...t.aliases], involves: [...t.involves], developments: [...t.developments], provenance: [...t.provenance] }));
  for (const thread of extracted) {
    const dueOn = scheduleDay === undefined ? undefined : parseDueOn(thread.dueOn, scheduleDay);
    const match = findNamed(threads, thread.name, thread.matchedId);
    if (match) {
      addUniqueNames(match.involves, thread.involves);
      // Resolution is live state (it happened in the story), so it applies to pinned threads too.
      if (thread.status === "resolved") match.status = "resolved";
      if (!match.pinned) {
        if (thread.due) match.due = thread.due;
        // A day once set stays (it was counted from the day it was said); a new one only fills a gap.
        if (dueOn && !match.dueOn) match.dueOn = dueOn;
        if (thread.kind && !match.kind) match.kind = thread.kind;
        if (thread.description && thread.description.length > match.description.length) match.description = thread.description;
      }
      if (!sameKey(thread.name, match.name)) addUniqueNames(match.aliases, [thread.name]);
      addUniqueNames(match.developments, thread.developments);
      for (const mid of messageIds) if (!match.provenance.includes(mid)) match.provenance.push(mid);
      match.updatedAt = now;
    } else {
      threads.push({
        id: createEntityId("thread"),
        name: thread.name,
        aliases: [],
        kind: thread.kind,
        due: thread.due,
        ...(dueOn ? { dueOn } : {}),
        involves: thread.involves ?? [],
        description: thread.description ?? "",
        status: thread.status ?? "open",
        developments: thread.developments ?? [],
        provenance: [...messageIds],
        updatedAt: now,
      });
    }
  }
  return threads;
}

/** A rest set by StoryEngine (not by Lyra) ends after this many chapters, so a good bit isn't buried for good. */
export const RUNNING_BIT_REST_CHAPTERS = 2;
/** A topic becomes a resting bit once it's been the punchline this many times. */
export const TOPIC_BIT_JOKES = 3;

export function mergeExtractedRunningBits(
  existing: StoryIndexRunningBit[],
  extracted: IndexingExtractionRunningBit[],
  messageIds: EntityId[],
  now: string,
  /** Chapters indexed so far, for timing automatic rests. */
  chapterCount = 0,
): StoryIndexRunningBit[] {
  const bits: StoryIndexRunningBit[] = existing.map((b) => ({
    ...b,
    aliases: [...b.aliases],
    spreadTo: [...b.spreadTo],
    developments: [...b.developments],
    provenance: [...b.provenance],
  }));
  const sameName = (a: string, b: string) => normalizeNameKey(a) === normalizeNameKey(b);
  const quote = (examples: string[]) => examples.map((e) => `"${e.replace(/^["“]|["”]$/g, "")}"`);

  for (const bit of extracted) {
    let match = bit.matchedId ? bits.find((b) => b.id === bit.matchedId) : undefined;
    if (!match) match = bits.find((b) => sameName(b.name, bit.name) || b.aliases.some((a) => sameName(a, bit.name)));
    const owner = bit.owner?.trim();
    const kind = match?.kind ?? bit.kind ?? "verbal";
    // A situational gag involves several people by design; "spreading" only means
    // something for verbal bits (a catchphrase coming out of other characters' mouths).
    const users = kind === "verbal" ? (bit.usedBy ?? []).filter((name) => !owner || !sameName(name, owner)) : [];
    if (match) {
      // Whose bit it is doesn't flip just because someone else used it more this chapter.
      if (!match.owner && owner) match.owner = owner;
      if (!match.kind && bit.kind) match.kind = bit.kind;
      const spreadBefore = match.spreadTo.length;
      for (const name of users) {
        if (!(match.owner && sameName(name, match.owner)) && !match.spreadTo.some((s) => sameName(s, name))) match.spreadTo.push(name);
      }
      // Lyra's own choice (hand edits pin the entry) is never overridden. Otherwise a
      // noted verbal bit that starts spreading gets rested, and so does a topic that's
      // being made the punchline again after its last rest ended.
      const resting = match.status === "noted" || match.status === "retired";
      const spreading = match.spreadTo.length > spreadBefore;
      const overworkedTopic = kind === "topic" && (bit.jokeCount ?? 0) >= TOPIC_BIT_JOKES;
      if (!match.pinned && resting && (spreading || overworkedTopic)) {
        match.status = "rest";
        match.restedAtChapter = chapterCount;
      }
      if (!match.pinned && bit.examples?.length) {
        const situational = kind === "situational";
        const previous = match.description ? match.description.split(situational ? /;\s*/ : /,\s*(?=")/) : [];
        const merged = Array.from(new Set([...(situational ? bit.examples : quote(bit.examples)), ...previous]));
        match.description = merged.slice(0, situational ? 4 : 5).join(situational ? "; " : ", ");
      }
      if (!sameName(bit.name, match.name) && !match.aliases.some((a) => sameName(a, bit.name))) match.aliases.push(bit.name);
      for (const mid of messageIds) if (!match.provenance.includes(mid)) match.provenance.push(mid);
      match.updatedAt = now;
    } else {
      bits.push({
        id: createEntityId("bit"),
        name: bit.name,
        aliases: [],
        owner,
        kind,
        spreadTo: Array.from(new Set(users)),
        description: (kind === "situational" ? bit.examples ?? [] : quote(bit.examples ?? [])).slice(0, 4).join(kind === "situational" ? "; " : ", "),
        // A verbal bit that's already spreading is rested automatically, and so is a topic
        // (it's only recorded once it's been the punchline three times). Everything else
        // waits for Lyra to choose keep or rest.
        status: users.length || kind === "topic" ? "rest" : "noted",
        ...(users.length || kind === "topic" ? { restedAtChapter: chapterCount } : {}),
        developments: [],
        provenance: [...messageIds],
        updatedAt: now,
      });
    }
  }
  // Automatic rests end after two chapters (Lyra's pinned choices stay as she set them).
  for (const bit of bits) {
    if (bit.pinned || (bit.status !== "rest" && bit.status !== "active")) continue;
    if (bit.restedAtChapter === undefined) {
      bit.restedAtChapter = chapterCount;
    } else if (chapterCount - bit.restedAtChapter >= RUNNING_BIT_REST_CHAPTERS) {
      bit.status = "noted";
      delete bit.restedAtChapter;
      bit.developments.push(`Rest ended after ${RUNNING_BIT_REST_CHAPTERS} chapters`);
      bit.updatedAt = now;
    }
  }
  return bits;
}

/** Puts a reveal at the front of a description, keeping everything already there. */
export function withReveal(description: string, reveal?: string): string {
  const fact = reveal?.trim();
  if (!fact || normalizeNameKey(description).includes(normalizeNameKey(fact))) return description;
  return [/[.!?]$/.test(fact) ? fact : `${fact}.`, description.trim()].filter(Boolean).join(" ");
}

export function mergeExtractedItems(
  existing: StoryIndexItem[],
  extracted: IndexingExtractionItem[],
  messageIds: EntityId[],
  now: string,
): StoryIndexItem[] {
  const items: StoryIndexItem[] = existing.map((i) => ({
    ...i,
    aliases: [...i.aliases],
    developments: [...i.developments],
    provenance: [...i.provenance],
  }));
  const addUnique = (list: string[], values: string[] | undefined, keyOf = normalizeNameKey) => {
    for (const value of values ?? []) {
      if (value.trim() && !list.some((entry) => keyOf(entry) === keyOf(value))) list.push(value.trim());
    }
  };

  for (const thing of extracted) {
    if (!thing.name) continue;
    let match: StoryIndexItem | null = null;
    if (thing.matchedId) match = items.find((i) => i.id === thing.matchedId) ?? null;
    if (!match) match = matchExistingItem(thing.name, items);
    if (!match) {
      for (const alias of thing.aliases ?? []) {
        match = matchExistingItem(alias, items);
        if (match) break;
      }
    }

    if (match) {
      if (!match.pinned) {
        if (thing.description && (thing.corrected || thing.description.length > match.description.length)) match.description = thing.description;
        if (thing.owner) match.owner = thing.owner;
        if (thing.status) match.status = thing.status;
      }
      // Whereabouts is live state (who has it now), so it updates even on pinned entries.
      if (thing.whereabouts) match.whereabouts = thing.whereabouts;
      if (locationKey(thing.name) !== locationKey(match.name)) addUnique(match.aliases, [thing.name], locationKey);
      addUnique(match.aliases, thing.aliases, locationKey);
      addUnique(match.developments, thing.developments);
      for (const mid of messageIds) if (!match.provenance.includes(mid)) match.provenance.push(mid);
      match.updatedAt = now;
    } else {
      items.push({
        id: createEntityId("item"),
        name: thing.name,
        aliases: (thing.aliases ?? []).filter((alias) => locationKey(alias) !== locationKey(thing.name)),
        owner: thing.owner,
        description: thing.description ?? "",
        whereabouts: thing.whereabouts,
        status: thing.status ?? "current",
        developments: thing.developments ?? [],
        provenance: [...messageIds],
        updatedAt: now,
      });
    }
  }
  return items;
}

/**
 * Orchestrates a single coherent extraction call through the provider and updates the index.
 */
const INDEXING_IDLE_TIMEOUT_MS = 180_000;

export async function processIndexingBatch(
  params: ProcessIndexingBatchParams,
): Promise<StoryIndex> {
  const {
    story,
    playerCharacter,
    chapterLabel,
    chapterId,
    messages,
    provider,
    apiKey,
    model,
    signal,
  } = params;

  const startingIndex: StoryIndex = params.existingIndex ?? {
    id: `story-index:${story.id}`,
    storyId: story.id,
    chapterSummaries: [],
    characters: [],
    relationships: [],
    indexedMessageCount: 0,
    updatedAt: new Date().toISOString(),
  };
  const existingIndex = seedPlayerCharacter(seedSetupCharacters(startingIndex, params.setupSheets ?? []), playerCharacter);

  if (!messages.length) return existingIndex;

  const existingSummary = existingIndex?.chapterSummaries.find(
    (s) =>
      // Inherited chapter summaries are historical continuity, not the mutable
      // summary for a same-labelled chapter in the current sequel.
      !s.originStoryId &&
      ((chapterId && s.chapterId === chapterId) ||
        normalizeNameKey(s.chapterLabel) === normalizeNameKey(chapterLabel)),
  )?.summary;

  const prompt = buildIndexingPrompt({
    storyTitle: story.title,
    playerCharacter,
    chapterLabel,
    existingChapterSummary: existingSummary,
    existingCharacters: existingIndex?.characters ?? [],
    existingRelationships: existingIndex?.relationships ?? [],
    existingLocations: existingIndex?.locations ?? [],
    existingItems: existingIndex?.items ?? [],
    existingRunningBits: existingIndex?.runningBits ?? [],
    existingKnowledge: existingIndex?.knowledge ?? [],
    existingThreads: existingIndex?.threads ?? [],
    newMessages: messages,
    setupContext: params.setupContext,
    experiments: story.experiments,
    existingSystems: existingIndex,
    partyNames: story.experiments?.inventory && story.rpg ? story.rpg.party.map((member) => member.name) : undefined,
  });

  // Extraction is the heaviest request in the app: use the model's indexing time and
  // output limits instead of the provider's 45 s default, and retry transient failures.
  const requestConfig = getIndexingRequestConfig(model);
  const maxAttempts = Math.min(requestConfig.maxAttempts, MAX_EXTRACTION_ATTEMPTS);

  const requestExtraction = (repairInstruction?: string) =>
    provider.generateResponse({
      apiKey: apiKey || "",
      model,
      messages: [
        {
          role: "system",
          content:
            "You are a narrative indexing engine. Return strict, valid JSON matching the requested extraction schema.",
        },
        {
          role: "user",
          content: repairInstruction
            ? `${prompt}\n\n### JSON Repair Retry\n${repairInstruction}`
            : prompt,
        },
      ],
      temperature: repairInstruction ? 0 : 0.2,
      maxTokens: requestConfig.maxTokens,
      timeoutMs: requestConfig.timeoutMs,
      // Nothing arrives while the model thinks, so allow a long silence before giving up.
      idleTimeoutMs: INDEXING_IDLE_TIMEOUT_MS,
      jsonMode: true,
      // On the retry, Claude spends less of its allowance thinking and more on the answer.
      ...(repairInstruction && model.startsWith("claude-") ? { thinking: { thinkingLevel: "low" as const } } : {}),
      signal,
    });

  const generateExtractionResponse = async (repairInstruction?: string) => {
    for (let attempt = 1; ; attempt += 1) {
      try {
        return await requestExtraction(repairInstruction);
      } catch (error) {
        if (signal?.aborted || attempt >= maxAttempts || !classifyAIGenerationError(error).retryable) {
          throw error;
        }
        await waitBeforeRetry(attempt, signal);
      }
    }
  };

  let response = await generateExtractionResponse();
  let extraction: IndexingExtractionResponse;
  try {
    extraction = parseAndValidateIndexingExtraction(response.content);
  } catch (error) {
    if (signal?.aborted) throw error;

    // A model can occasionally return truncated or malformed JSON even when
    // explicitly instructed otherwise. Retry once with a stricter repair
    // instruction instead of failing the whole indexing operation immediately.
    response = await generateExtractionResponse(
      "Your previous response was not valid parseable JSON. Regenerate the extraction from the transcript above as ONE complete, concise JSON object only. Preserve the important chapter facts and meaningful relationships, but keep descriptions and development lists compact enough to finish the entire object. Do not use markdown fences, commentary, or trailing text. Ensure every string is escaped and every object/array is fully closed.",
    );
    try {
      extraction = parseAndValidateIndexingExtraction(response.content);
    } catch (retryError) {
      if (response.truncated) {
        throw new Error("The index ran out of room before it finished, twice. Your saved index is unchanged.");
      }
      throw retryError;
    }
  }

  return applyExtractionToIndex({
    extraction,
    existingIndex,
    storyId: story.id,
    chapterLabel,
    chapterId,
    messageIds: messages.map((m) => m.id),
    playerCharacter,
    scheduleDay: story.experiments?.schedule && story.schedule ? currentCalendar(story.schedule).day : undefined,
    partyNames: story.experiments?.inventory && story.rpg ? story.rpg.party.map((member) => member.name) : undefined,
  });
}
