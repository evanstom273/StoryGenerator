import type { EntityId, PlayerCharacter, StoryIndex } from "../types/models";
import { normalizeNameKey, replaceIdentityWord } from "./ai/storyIndexingPipeline";

/**
 * When the story establishes that someone now goes by a new name, the index rewrites their own
 * entry at once. This sweeps the rest of the index (belongings, places and rooms, other people's
 * entries, relationships, threads, secrets, systems) so the old name doesn't linger there. No AI:
 * a renamed character is spotted by their index entry keeping their sheet's id under a new name.
 * Only names change here; pronouns are left alone outside the person's own entry, because a "his"
 * in a sentence about someone else isn't theirs. Chapter summaries are history and stay as written.
 */

export interface IdentityChange {
  characterId: EntityId;
  /** Longest first ("Jamie Diaz" before "Jamie"). */
  formerNames: string[];
  newName: string;
  /** Set when their pronouns changed between he and she ("He/him" -> "She/her"). */
  oldPronouns?: string;
  newPronouns?: string;
}

const firstWord = (name: string) => name.trim().split(/\s+/)[0] ?? "";

/** "He/him" -> "he", "She/her" -> "she"; anything else isn't swapped (they/them changes verbs too). */
function pronounSet(pronouns: string | undefined): "he" | "she" | undefined {
  const first = pronouns?.trim().toLowerCase().split(/[\/\s]/)[0];
  return first === "he" || first === "she" ? first : undefined;
}

const PRONOUNS = {
  he: { subject: "he", object: "him", possessive: "his", reflexive: "himself" },
  she: { subject: "she", object: "her", possessive: "her", reflexive: "herself" },
} as const;

/**
 * Swaps someone's old pronouns for their new ones, but only where the nearest name before the
 * pronoun in the same sentence is theirs: "processed Lyra's allowance without waking him" becomes
 * "her", while "Jason finished his coffee" is left alone.
 */
export function fixPronounsNear(text: string, theirNames: string[], otherNames: string[], from: "he" | "she", to: "he" | "she"): string {
  const old = PRONOUNS[from];
  const next = PRONOUNS[to];
  // "her" is both object and possessive, so she -> he can't tell him from his: only he -> she is swapped.
  if (from !== "he") return text;
  const swap: Record<string, string> = { [old.subject]: next.subject, [old.object]: next.object, [old.possessive]: next.possessive, [old.reflexive]: next.reflexive };
  const escape = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const names = [...theirNames.map((n) => ({ n, mine: true })), ...otherNames.map((n) => ({ n, mine: false }))].filter((x) => x.n.trim());
  // Split keeping the spaces between sentences, so untouched text comes back exactly as it was.
  return text
    .split(/((?<=[.!?])\s+)/)
    .map((sentence) => {
      if (!sentence.trim()) return sentence;
      const marks: Array<{ at: number; end: number; mine: boolean }> = [];
      for (const { n, mine } of names) {
        const re = new RegExp(`\\b${escape(n)}\\b`, "gi");
        let m: RegExpExecArray | null;
        while ((m = re.exec(sentence))) marks.push({ at: m.index, end: m.index + m[0].length, mine });
      }
      if (!marks.some((mark) => mark.mine)) return sentence;
      return sentence.replace(/\b(he|him|his|himself)\b/gi, (word, _w, offset: number) => {
        const before = marks.filter((mark) => mark.at < offset).sort((a, b) => b.at - a.at)[0];
        if (!before?.mine) return word;
        // "…sent Lyra her allowance and finished his coffee": after "and" or ";" it's usually the
        // sentence's subject again, not her, so leave it.
        if (/\band\b|;/i.test(sentence.slice(before.end, offset))) return word;
        const replacement = swap[word.toLowerCase()] ?? word;
        return word[0] === word[0]!.toUpperCase() ? replacement.charAt(0).toUpperCase() + replacement.slice(1) : replacement;
      });
    })
    .join("");
}

export function deriveIdentityChanges(
  index: Pick<StoryIndex, "characters">,
  sheets: Array<Pick<PlayerCharacter, "id" | "name"> & { pronouns?: string }>,
): IdentityChange[] {
  const changes: IdentityChange[] = [];
  for (const sheet of sheets) {
    const character = index.characters.find((c) => c.id === sheet.id);
    if (!character || !sheet.name?.trim()) continue;
    if (normalizeNameKey(sheet.name) === normalizeNameKey(character.canonicalName)) continue;
    const candidates = [sheet.name.trim()];
    if (normalizeNameKey(firstWord(sheet.name)) !== normalizeNameKey(firstWord(character.canonicalName))) candidates.push(firstWord(sheet.name));
    // A name someone else in the story currently goes by isn't this person's old name to replace.
    const formerNames = candidates.filter(
      (name) =>
        !index.characters.some(
          (other) =>
            other.id !== character.id &&
            (normalizeNameKey(other.canonicalName) === normalizeNameKey(name) ||
              normalizeNameKey(firstWord(other.canonicalName)) === normalizeNameKey(name) ||
              other.aliases.some((alias) => normalizeNameKey(alias) === normalizeNameKey(name))),
        ),
    );
    if (!formerNames.length) continue;
    const oldPronouns = pronounSet((sheet as { pronouns?: string }).pronouns);
    const newPronouns = pronounSet(character.pronouns);
    changes.push({
      characterId: character.id,
      formerNames: formerNames.sort((a, b) => b.length - a.length),
      // The full old name becomes the full new name; a bare first name becomes the new first name.
      newName: character.canonicalName,
      ...(oldPronouns && newPronouns && oldPronouns !== newPronouns ? { oldPronouns, newPronouns } : {}),
    });
  }
  return changes;
}

/** Keys that hold ids, quotes or bookkeeping, not prose. */
const SKIP_KEYS = new Set(["id", "provenance", "updatedAt", "messageId", "matchedId", "characterIdA", "characterIdB", "at", "text", "chapterId", "lastIndexedMessageId"]);

function renameIn(text: string, changes: IdentityChange[]): string {
  let out = text;
  for (const change of changes) {
    const newFirst = firstWord(change.newName);
    for (const former of change.formerNames) {
      const isFull = former.includes(" ");
      out = replaceIdentityWord(out, former, isFull ? change.newName : newFirst);
    }
  }
  return out;
}

function mapStrings<T>(value: T, fn: (text: string) => string): T {
  if (typeof value === "string") return fn(value) as unknown as T;
  if (Array.isArray(value)) {
    let changed = false;
    const next = value.map((item) => {
      const mapped = mapStrings(item, fn);
      if (mapped !== item) changed = true;
      return mapped;
    });
    return (changed ? next : value) as unknown as T;
  }
  if (value && typeof value === "object") {
    let changed = false;
    const next: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
      const mapped = SKIP_KEYS.has(key) ? item : mapStrings(item, fn);
      if (mapped !== item) changed = true;
      next[key] = mapped;
    }
    if (!changed) return value;
    // A renamed alias that now matches the name (or another alias) is dropped.
    if (typeof next.name === "string" && Array.isArray(next.aliases)) {
      const seen = new Set([normalizeNameKey(next.name)]);
      next.aliases = (next.aliases as string[]).filter((alias) => {
        const key = normalizeNameKey(alias);
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
    }
    return next as T;
  }
  return value;
}

const SWEPT: Array<keyof StoryIndex> = ["relationships", "locations", "items", "runningBits", "knowledge", "threads", "bets", "scoreboards", "health", "phone"];

/** Applies renames across the index. Returns the same object when nothing changed. */
export function applyIdentityChanges<T extends StoryIndex>(index: T, changes: IdentityChange[]): T {
  if (!changes.length) return index;
  const tidied = index.identityTidied ?? {};
  // Pronouns get one full pass per renamed person; after that, only sentences that still had the old name.
  const broad = changes.filter((change) => change.oldPronouns && tidied[change.characterId] !== change.newName);
  const nameList = (id: EntityId) => {
    const character = index.characters.find((c) => c.id === id);
    return character ? [character.canonicalName, firstWord(character.canonicalName)] : [];
  };
  const others = (id: EntityId) =>
    index.characters.filter((c) => c.id !== id).flatMap((c) => [c.canonicalName, firstWord(c.canonicalName), ...c.aliases]);
  const rename = (text: string) => {
    let out = renameIn(text, changes);
    for (const change of changes) {
      if (!change.oldPronouns || !change.newPronouns) continue;
      if (out === text && !broad.includes(change)) continue;
      out = fixPronounsNear(out, nameList(change.characterId), others(change.characterId), change.oldPronouns as "he" | "she", change.newPronouns as "he" | "she");
    }
    return out;
  };
  const renamedIds = new Set(changes.map((c) => c.characterId));
  let changed = false;
  const next = { ...index } as unknown as Record<string, unknown>;
  // Characters: everyone's prose, but the renamed person keeps their old names as aliases (for matching).
  const characters = index.characters.map((character) => {
    const mapped = mapStrings({ description: character.description, status: character.status, developments: character.developments }, rename);
    const aliases = renamedIds.has(character.id) ? character.aliases : mapStrings(character.aliases, rename);
    if (mapped.description === character.description && mapped.status === character.status && mapped.developments === character.developments && aliases === character.aliases) {
      return character;
    }
    changed = true;
    return { ...character, ...mapped, aliases };
  });
  if (changed) next.characters = characters;
  for (const key of SWEPT) {
    const value = index[key];
    if (!value) continue;
    const mapped = mapStrings(value, rename);
    if (mapped !== value) {
      next[key] = mapped;
      changed = true;
    }
  }
  if (broad.length) {
    next.identityTidied = { ...tidied, ...Object.fromEntries(broad.map((change) => [change.characterId, change.newName])) };
    changed = true;
  }
  return changed ? (next as unknown as T) : index;
}

/** Derives and applies in one go. */
export function tidyIdentities<T extends StoryIndex>(index: T, sheets: Array<Pick<PlayerCharacter, "id" | "name"> & { pronouns?: string }>): T {
  return applyIdentityChanges(index, deriveIdentityChanges(index, sheets));
}
