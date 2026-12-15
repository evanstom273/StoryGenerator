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


/** Where a pronoun can't be about her: a new clause (comma, "and", ";", who/whom/which/that) starts between. */
const CLAUSE_BREAK = /,(?=\s)|;|\band\b|\b(who|whom|whose|which|that)\b/i;

interface NameMark {
  at: number;
  end: number;
  mine: boolean;
  /** "Lyra's": the name is a possessive, not the person doing something. */
  possessive: boolean;
}

function nameMarks(sentence: string, theirNames: string[], otherNames: string[]): NameMark[] {
  const escape = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const marks: NameMark[] = [];
  const names = [...theirNames.map((n) => ({ n, mine: true })), ...otherNames.map((n) => ({ n, mine: false }))].filter((x) => x.n.trim());
  for (const { n, mine } of names) {
    const re = new RegExp(`\\b${escape(n)}\\b`, "gi");
    let m: RegExpExecArray | null;
    while ((m = re.exec(sentence))) {
      const end = m.index + m[0].length;
      marks.push({ at: m.index, end, mine, possessive: /^['’]s\b/.test(sentence.slice(end)) });
    }
  }
  return marks;
}

/** Runs fn over each sentence, keeping the spaces between them exactly as they were. */
function eachSentence(text: string, fn: (sentence: string) => string): string {
  return text
    .split(/((?<=[.!?])\s+)/)
    .map((sentence) => (sentence.trim() ? fn(sentence) : sentence))
    .join("");
}

const matchCase = (word: string, replacement: string) =>
  word[0] === word[0]!.toUpperCase() ? replacement.charAt(0).toUpperCase() + replacement.slice(1) : replacement;

/**
 * Swaps someone's old pronouns (he/him/his) for she/her where the grammar says they're about her:
 * - "his" right after her name in the same clause: "letting Lyra sleep in after her late-night session";
 * - "him"/"he" right after "Lyra's" in the same clause: "processed Lyra's allowance without waking her".
 * Never across a new clause (comma, "and", who/whom/which/that), never "himself" (that's whoever the
 * clause is about), and never "him" after her name as the one doing something ("which Lyra uses
 * alongside him" is someone else).
 */
export function fixPronounsNear(text: string, theirNames: string[], otherNames: string[], from: "he" | "she", to: "he" | "she"): string {
  // "her" is both object and possessive, so she -> he can't tell him from his: only he -> she is swapped.
  if (from !== "he" || to !== "she") return text;
  return eachSentence(text, (sentence) => {
    const marks = nameMarks(sentence, theirNames, otherNames);
    if (!marks.some((mark) => mark.mine)) return sentence;
    return sentence.replace(/\b(he|him|his)\b/gi, (word, _w, offset: number) => {
      const before = marks.filter((mark) => mark.at < offset).sort((a, b) => b.at - a.at)[0];
      if (!before?.mine || CLAUSE_BREAK.test(sentence.slice(before.end, offset))) return word;
      const lower = word.toLowerCase();
      if (lower === "his") return matchCase(word, "her");
      if (!before.possessive) return word;
      return matchCase(word, lower === "he" ? "she" : "her");
    });
  });
}

/**
 * Puts back he/him/himself where an earlier, looser sweep (4.21.7) made them "she/her/herself" even
 * though the grammar rules her out. ownerHe: the person the text is about (or the room's owner) is he.
 */
export function repairLooseSwaps(text: string, theirNames: string[], otherNames: string[]): string {
  return eachSentence(text, (sentence) => {
    const marks = nameMarks(sentence, theirNames, otherNames);
    if (!marks.some((mark) => mark.mine)) return sentence;
    return sentence.replace(/\b(herself|she|her)\b/gi, (word, _w, offset: number) => {
      const before = marks.filter((mark) => mark.at < offset).sort((a, b) => b.at - a.at)[0];
      if (!before?.mine) return word;
      const lower = word.toLowerCase();
      const between = sentence.slice(before.end, offset);
      // "Came up to Lyra's bedroom, caught herself": a reflexive is about the one doing it, not Lyra's.
      if (lower === "herself" && before.possessive) return matchCase(word, "himself");
      // "…Lyra Diaz, whom she encourages": the relative clause is about the main subject.
      if (lower === "she" && /\b(who|whom)\s*$/i.test(between)) return matchCase(word, "he");
      // "…which Lyra regularly uses alongside her.": her as the one using it, so "her" is someone else.
      if (lower === "her" && !before.possessive && /\b(which|that|who|whom)\s+$/i.test(sentence.slice(Math.max(0, before.at - 12), before.at))) {
        const after = sentence.slice(offset + word.length);
        if (/^\s*([.,;!?]|$)/.test(after)) return matchCase(word, "him");
      }
      return word;
    });
  });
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
  const doneFor = (change: IdentityChange) => tidied[change.characterId] ?? "";
  const broad = changes.filter((change) => change.oldPronouns && !doneFor(change).startsWith(change.newName));
  // Indexes swept by 4.21.7's looser rule get a one-off repair where the grammar rules her out.
  const repair = changes.filter((change) => change.oldPronouns === "he" && doneFor(change) === change.newName);
  const nameList = (id: EntityId) => {
    const character = index.characters.find((c) => c.id === id);
    return character ? [character.canonicalName, firstWord(character.canonicalName)] : [];
  };
  const others = (id: EntityId) =>
    index.characters.filter((c) => c.id !== id).flatMap((c) => [c.canonicalName, firstWord(c.canonicalName), ...c.aliases]);
  const heIds = new Set(index.characters.filter((c) => pronounSet(c.pronouns) === "he").map((c) => c.id));
  /** ownerIsHe: the entry (or room) the text belongs to is about someone who's he/him. */
  const rename = (text: string, ownerIsHe = false) => {
    let out = renameIn(text, changes);
    if (ownerIsHe) {
      for (const change of repair) out = repairLooseSwaps(out, nameList(change.characterId), others(change.characterId));
    }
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
    const ownerIsHe = heIds.has(character.id);
    const mapped = mapStrings({ description: character.description, status: character.status, developments: character.developments }, (text) => rename(text, ownerIsHe));
    const aliases = renamedIds.has(character.id) ? character.aliases : mapStrings(character.aliases, rename);
    if (mapped.description === character.description && mapped.status === character.status && mapped.developments === character.developments && aliases === character.aliases) {
      return character;
    }
    changed = true;
    return { ...character, ...mapped, aliases };
  });
  if (changed) next.characters = characters;
  const ownerIsHeByName = (owner: unknown) =>
    typeof owner === "string" && index.characters.some((c) => heIds.has(c.id) && normalizeNameKey(c.canonicalName) === normalizeNameKey(owner));
  for (const key of SWEPT) {
    const value = index[key];
    if (!value) continue;
    // Rooms and belongings are written about their owner; everything else gets no repair.
    const mapped =
      key === "locations" && repair.length
        ? (value as NonNullable<StoryIndex["locations"]>).map((place) => {
            const shell = { ...place, rooms: undefined };
            const base = mapStrings(shell, (text) => rename(text));
            const rooms = place.rooms?.map((room) => mapStrings(room, (text) => rename(text, ownerIsHeByName(room.owner))));
            const changedRooms = rooms?.some((room, at) => room !== place.rooms![at]);
            if (base === shell && !changedRooms) return place;
            const { rooms: _drop, ...rest } = base;
            return { ...place, ...rest, ...(place.rooms ? { rooms: changedRooms ? rooms : place.rooms } : {}) };
          })
        : key === "items" && repair.length
          ? (value as NonNullable<StoryIndex["items"]>).map((item) => mapStrings(item, (text) => rename(text, ownerIsHeByName(item.owner))))
          : mapStrings(value, (text) => rename(text));
    if (mapped !== value) {
      next[key] = mapped;
      changed = true;
    }
  }
  if (broad.length || repair.length) {
    // "|2": swept (or repaired) with the stricter rule, so neither runs again.
    next.identityTidied = { ...tidied, ...Object.fromEntries([...broad, ...repair].map((change) => [change.characterId, `${change.newName}|2`])) };
    changed = true;
  }
  return changed ? (next as unknown as T) : index;
}

/** Derives and applies in one go. */
export function tidyIdentities<T extends StoryIndex>(index: T, sheets: Array<Pick<PlayerCharacter, "id" | "name"> & { pronouns?: string }>): T {
  return applyIdentityChanges(index, deriveIdentityChanges(index, sheets));
}
