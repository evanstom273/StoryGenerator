import { tidyIdentities } from "./storyIdentity";
import { settleBetsFromScoreboards } from "./storySystems";
import type {
  StoryIndexLocation,
  StoryIndexRoom,
  IndexingCadence,
  PlayerCharacter,
  Story,
  StoryChapter,
  StoryIndex,
  StoryMessage,
} from "../types/models";
import type { StoryEngineRepository } from "./repository";
import type { AIProvider } from "./ai/types";
import { processIndexingBatch } from "./ai/storyIndexingPipeline";
import { buildIndexingSetupContext, resolveSetupSheets } from "./ai/indexingSetupContext";
import { sameText } from "./storySystems";
import { resolveIndexInheritanceParentId } from "./storyBranching";
import { sortByTimestampAsc } from "./dates";
import { createInheritedStoryIndex } from "./storyInheritance";

export function calculatePendingMessages(
  allMessages: StoryMessage[],
  index: StoryIndex | null,
): StoryMessage[] {
  const sorted = sortByTimestampAsc(allMessages);
  if (!index || !index.lastIndexedMessageId) {
    return sorted;
  }

  const lastIndexedIdx = sorted.findIndex((m) => m.id === index.lastIndexedMessageId);
  if (lastIndexedIdx < 0) {
    // If the recorded last message ID is missing (e.g. edited/removed),
    // find messages that are not recorded in any chapter summary provenance
    const indexedIds = new Set<string>();
    for (const cs of index.chapterSummaries) {
      for (const id of cs.sourceMessageIds) {
        indexedIds.add(id);
      }
    }
    return sorted.filter((m) => !indexedIds.has(m.id));
  }

  return sorted.slice(lastIndexedIdx + 1);
}

type PinnableEntry = {
  id: string;
  aliases: string[];
  developments: string[];
  provenance: string[];
  pinned?: boolean;
  whereabouts?: string;
};

/**
 * - "update": an incremental index run. Pinned entries keep Lyra's text; their Changes
 *   are the saved ones plus anything new the run found.
 * - "seed": the start of a full rebuild. Pinned entries go in with Lyra's text but no
 *   Changes, so the rebuild re-derives them instead of carrying old ones forward.
 * - "rebuild": the end of a full rebuild. Changes come only from the rebuild.
 */
export type CarryPinnedMode = "update" | "seed" | "rebuild";

/** Pinned places keep Lyra's text, but their rooms are the indexer's (pinned rooms are handled separately). */
function carryPinnedPlaces(staged: StoryIndexLocation[] | undefined, latest: StoryIndexLocation[] | undefined, mode: CarryPinnedMode) {
  const carried = carryPinned(staged, latest, mode);
  if (!carried || carried === staged) return carried;
  return carried.map((place) => {
    if (!place.pinned) return place;
    const found = (staged ?? []).find((candidate) => candidate.id === place.id);
    if (mode === "seed") return { ...place, rooms: (place.rooms ?? []).filter((room) => room.pinned), moments: [] };
    if (!found) return place;
    return { ...place, rooms: found.rooms ?? [], moments: mode === "rebuild" ? found.moments ?? [] : Array.from(new Set([...(place.moments ?? []), ...(found.moments ?? [])])) };
  });
}

function carryPinned<T extends PinnableEntry>(
  staged: T[] | undefined,
  latest: T[] | undefined,
  mode: CarryPinnedMode = "update",
): T[] | undefined {
  const pinned = (latest ?? []).filter((entry) => entry.pinned);
  if (!pinned.length) return staged;
  const merged: T[] = [...(staged ?? [])];
  for (const entry of pinned) {
    const at = merged.findIndex((candidate) => candidate.id === entry.id);
    if (mode === "seed") {
      const seeded = { ...entry, developments: [], provenance: [] };
      if (at >= 0) merged[at] = seeded;
      else merged.push(seeded);
      continue;
    }
    if (at >= 0) {
      const found = merged[at]!;
      // Keep Lyra's text, plus the indexer's newly found aliases, developments,
      // provenance and live whereabouts.
      merged[at] = {
        ...entry,
        ...(found.whereabouts ? { whereabouts: found.whereabouts } : {}),
        aliases: Array.from(new Set([...entry.aliases, ...found.aliases])),
        developments:
          mode === "rebuild" ? [...found.developments] : Array.from(new Set([...entry.developments, ...found.developments])),
        provenance: mode === "rebuild" ? [...found.provenance] : Array.from(new Set([...entry.provenance, ...found.provenance])),
      };
    } else {
      merged.push(entry);
    }
  }
  return merged;
}

const placeKey = (value: string) => value.toLowerCase().replace(/^the\s+/, "").replace(/[^a-z0-9]+/g, " ").trim();

/** Pinned rooms inside places, carried the same way as pinned places (see carryPinned). */
function carryRooms(staged: StoryIndexRoom[] | undefined, latest: StoryIndexRoom[] | undefined, mode: CarryPinnedMode): StoryIndexRoom[] | undefined {
  const pinned = (latest ?? []).filter((room) => room.pinned);
  if (!pinned.length) return staged;
  const merged = [...(staged ?? [])];
  for (const room of pinned) {
    const at = merged.findIndex((candidate) => candidate.id === room.id || placeKey(candidate.name) === placeKey(room.name));
    if (mode === "seed") {
      const seeded = { ...room, moments: [], developments: [], provenance: [] };
      if (at >= 0) merged[at] = seeded;
      else merged.push(seeded);
      continue;
    }
    if (at < 0) {
      merged.push(room);
      continue;
    }
    const found = merged[at]!;
    const union = (a: string[], b: string[]) => Array.from(new Set([...a, ...b]));
    merged[at] = {
      ...room,
      aliases: union(room.aliases, found.aliases),
      moments: mode === "rebuild" ? [...found.moments] : union(room.moments, found.moments),
      developments: mode === "rebuild" ? [...found.developments] : union(room.developments, found.developments),
      provenance: mode === "rebuild" ? [...found.provenance] : union(room.provenance, found.provenance),
    };
  }
  return merged;
}

/** Applies Lyra's pinned rooms (in any place, pinned or not) onto the staged places. */
function carryPinnedRooms(staged: StoryIndexLocation[] | undefined, latest: StoryIndexLocation[] | undefined, mode: CarryPinnedMode) {
  const withPinnedRooms = (latest ?? []).filter((place) => place.rooms?.some((room) => room.pinned));
  if (!withPinnedRooms.length) return staged;
  const places = [...(staged ?? [])];
  for (const place of withPinnedRooms) {
    const at = places.findIndex((candidate) => candidate.id === place.id || placeKey(candidate.name) === placeKey(place.name));
    if (at >= 0) {
      places[at] = { ...places[at]!, rooms: carryRooms(places[at]!.rooms, place.rooms, mode) };
    } else {
      // Keep the place as a home for the pinned rooms; the rebuild fills in the rest.
      places.push({ ...place, developments: [], provenance: [], moments: [], rooms: carryRooms([], place.rooms, mode) });
    }
  }
  return places;
}

/** Nicknames Lyra added by hand, put back onto the same pair of characters after a rebuild. */
function carryManualNicknames(staged: StoryIndex, latest: StoryIndex | null): StoryIndex["relationships"] {
  const wanted = (latest?.relationships ?? []).filter((rel) => rel.manualNicknames?.length || rel.removedNicknames?.length);
  if (!wanted.length || !latest) return staged.relationships;
  const nameOf = (index: StoryIndex, id: string) => index.characters.find((character) => character.id === id)?.canonicalName ?? "";
  const idFor = (name: string) => staged.characters.find((character) => character.canonicalName.toLowerCase() === name.toLowerCase())?.id;
  const relationships = staged.relationships.map((rel) => ({ ...rel }));
  const key = (value: string) => value.trim().toLowerCase();
  for (const rel of wanted) {
    const a = nameOf(latest, rel.characterIdA);
    const b = nameOf(latest, rel.characterIdB);
    const idA = idFor(a);
    const idB = idFor(b);
    if (!idA || !idB) continue;
    let target = relationships.find(
      (candidate) => (candidate.characterIdA === idA && candidate.characterIdB === idB) || (candidate.characterIdA === idB && candidate.characterIdB === idA),
    );
    if (!target) {
      target = { id: rel.id, characterIdA: idA, characterIdB: idB, nature: rel.nature, state: rel.state, developments: [], provenance: [], updatedAt: rel.updatedAt };
      relationships.push(target);
    }
    const removed = rel.removedNicknames ?? [];
    const manual = rel.manualNicknames ?? [];
    const current = (target.nicknames ?? []).filter((name) => !removed.some((gone) => key(gone) === key(name)));
    target.nicknames = [...manual, ...current.filter((name) => !manual.some((mine) => key(mine) === key(name)))];
    if (manual.length) target.manualNicknames = [...manual];
    if (removed.length) target.removedNicknames = [...removed];
  }
  return relationships;
}

/**
 * Places and belongings Lyra pinned or edited by hand outrank anything the indexer
 * produced. Re-applies the latest saved pinned entries onto an index built from an
 * older snapshot, so a background index run (or full rebuild) never undoes a manual edit.
 */
/**
 * Pinned entries whose live fields come from the story (scores, readings, texts,
 * a bet's result): Lyra's wording is kept, the indexer's live state is laid over it.
 * A rebuild recounts live state from the transcript, so seeding clears it.
 */
function carryPinnedLive<T extends PinnableEntry>(
  staged: T[] | undefined,
  latest: T[] | undefined,
  mode: CarryPinnedMode,
  live: Array<keyof T>,
  clear: (entry: T) => Partial<T> = () => ({}),
): T[] | undefined {
  const carried = carryPinned(staged, latest, mode);
  if (!carried || carried === staged) return carried;
  return carried.map((entry) => {
    if (!entry.pinned) return entry;
    if (mode === "seed") return { ...entry, ...clear(entry) };
    const found = (staged ?? []).find((candidate) => candidate.id === entry.id);
    if (!found) return entry;
    const overlay: Partial<T> = {};
    for (const key of live) if (found[key] !== undefined) overlay[key] = found[key];
    return { ...entry, ...overlay };
  });
}

/**
 * Texts that landed while an index run was going (sent from the phone drawer, or
 * picked up live from a reply) keep their place.
 */
function carrySentTexts(staged: StoryIndex["phone"], latest: StoryIndex["phone"]): StoryIndex["phone"] {
  if (!latest?.length) return staged;
  const chats = (staged ?? []).map((chat) => ({ ...chat, messages: [...chat.messages] }));
  let changed = false;
  for (const chat of latest) {
    const target = chats.find((candidate) => candidate.id === chat.id);
    if (!target) {
      chats.push(chat);
      changed = true;
      continue;
    }
    for (const message of chat.messages) {
      if (!target.messages.some((m) => m.id === message.id || sameText(m, message))) {
        target.messages.push(message);
        changed = true;
      }
    }
  }
  return changed ? chats : staged;
}

/**
 * Places with their room layout locked: on a full rebuild every room is carried as if
 * pinned (wording kept, moments re-derived), and the rebuild can't add or drop rooms.
 * Normal updates treat them like any other place.
 */
function carryLockedRooms(staged: StoryIndexLocation[] | undefined, latest: StoryIndexLocation[] | undefined, mode: CarryPinnedMode) {
  const locked = mode === "update" ? [] : (latest ?? []).filter((place) => place.roomsLocked && place.rooms?.length);
  const asPinned = locked.length
    ? (latest ?? []).map((place) => (place.roomsLocked ? { ...place, rooms: (place.rooms ?? []).map((room) => ({ ...room, pinned: true })) } : place))
    : latest;
  const carried = carryPinnedRooms(carryPinnedPlaces(staged, asPinned, mode), asPinned, mode);
  if (!locked.length || !carried) return carried;
  return carried.map((place) => {
    const lock = locked.find((candidate) => candidate.id === place.id || placeKey(candidate.name) === placeKey(place.name));
    if (!lock) return place;
    const original = lock.rooms ?? [];
    const same = (a: StoryIndexRoom, b: StoryIndexRoom) => a.id === b.id || placeKey(a.name) === placeKey(b.name);
    const rooms = (place.rooms ?? [])
      .filter((room) => original.some((o) => same(o, room)))
      .map((room) => {
        const was = original.find((o) => same(o, room))!;
        const next = { ...room };
        if (was.pinned) next.pinned = true;
        else delete next.pinned;
        return next;
      });
    return { ...place, roomsLocked: true, rooms };
  });
}

export function carryPinnedLocations(
  staged: StoryIndex,
  latest: StoryIndex | null,
  mode: CarryPinnedMode = "update",
): StoryIndex {
  const locations = carryLockedRooms(staged.locations, latest?.locations, mode);
  const items = carryPinned(staged.items, latest?.items, mode);
  const runningBits = carryPinned(staged.runningBits, latest?.runningBits, mode);
  const knowledge = carryPinned(staged.knowledge, latest?.knowledge, mode);
  const threads = carryPinned(staged.threads, latest?.threads, mode);
  const relationships = carryManualNicknames(staged, latest);
  const bets = carryPinnedLive(staged.bets, latest?.bets, mode, ["status", "winner", "loser", "parties"]);
  const scoreboards = carryPinnedLive(staged.scoreboards, latest?.scoreboards, mode, ["scores", "history"], (board) => ({
    history: [],
    scores: board.scores.map((score) => ({ ...score, points: 0 })),
  }));
  const health = carryPinnedLive(staged.health, latest?.health, mode, ["readings", "status", "due"], () => ({ readings: [] }));
  const phoneCarried = carryPinnedLive(staged.phone, latest?.phone, mode, ["messages", "members"], () => ({ messages: [] }));
  const phone = mode === "update" ? carrySentTexts(phoneCarried, latest?.phone) : phoneCarried;
  if (
    relationships === staged.relationships &&
    locations === staged.locations &&
    items === staged.items &&
    runningBits === staged.runningBits &&
    knowledge === staged.knowledge &&
    threads === staged.threads &&
    bets === staged.bets &&
    scoreboards === staged.scoreboards &&
    health === staged.health &&
    phone === staged.phone
  ) {
    return staged;
  }
  return {
    ...staged,
    relationships,
    ...(locations ? { locations } : {}),
    ...(items ? { items } : {}),
    ...(runningBits ? { runningBits } : {}),
    ...(knowledge ? { knowledge } : {}),
    ...(threads ? { threads } : {}),
    ...(bets ? { bets } : {}),
    ...(scoreboards ? { scoreboards } : {}),
    ...(health ? { health } : {}),
    ...(phone ? { phone } : {}),
  };
}

export function shouldTriggerAutomaticIndexing(
  cadence: IndexingCadence = "every_5_messages",
  pendingCount: number,
  completedChapter = false,
): boolean {
  if (pendingCount <= 0) return false;

  switch (cadence) {
    case "every_message":
      return pendingCount >= 1;
    case "every_5_messages":
      return pendingCount >= 5;
    case "every_10_messages":
      return pendingCount >= 10;
    case "every_15_messages":
      return pendingCount >= 15;
    case "every_20_messages":
      return pendingCount >= 20;
    case "every_chapter":
      return completedChapter && pendingCount > 0;
    default:
      return pendingCount >= 5;
  }
}

export interface ChapterMessageGroup {
  chapterLabel: string;
  chapterId?: string;
  messages: StoryMessage[];
}

/**
 * Groups messages by the chapter they belong to based on existing chapter boundaries and markers.
 */
export function groupMessagesByChapter(
  messages: StoryMessage[],
  chapters: StoryChapter[],
  allMessages: StoryMessage[] = messages,
): ChapterMessageGroup[] {
  if (!messages.length) return [];

  const sortedAllMessages = sortByTimestampAsc(allMessages);
  const pendingIds = new Set(messages.map((message) => message.id));
  const sortedChapters = [...chapters].sort((a, b) => a.endsAtIndex - b.endsAtIndex);
  const groups: ChapterMessageGroup[] = [];
  let currentChapterIdx = 0;
  let explicitChapterLabel: string | undefined;
  let explicitChapterId: string | undefined;

  const findPersistedChapterByLabel = (label: string) =>
    sortedChapters.find(
      (chapter) => chapter.label.trim().toLowerCase() === label.trim().toLowerCase(),
    );

  // Transcript start markers are authoritative for chapter membership. Persisted
  // StoryChapter records provide stable IDs/labels when they agree, but stale
  // endsAtMessageId metadata must never pull prose across an explicit chapter start.
  for (const message of sortedAllMessages) {
    if (message.chapterBoundary?.kind === "start") {
      explicitChapterLabel = message.chapterBoundary.label;
      explicitChapterId = findPersistedChapterByLabel(explicitChapterLabel)?.id;
    }

    const persistedChapter = sortedChapters[currentChapterIdx];
    const chapterLabel =
      explicitChapterLabel || persistedChapter?.label || `Chapter ${currentChapterIdx + 1}`;
    const chapterId =
      explicitChapterLabel !== undefined ? explicitChapterId : persistedChapter?.id;

    if (pendingIds.has(message.id)) {
      const lastGroup = groups[groups.length - 1];
      if (
        !lastGroup ||
        lastGroup.chapterLabel !== chapterLabel ||
        lastGroup.chapterId !== chapterId
      ) {
        groups.push({ chapterLabel, chapterId, messages: [] });
      }
      groups[groups.length - 1]!.messages.push(message);
    }

    if (
      currentChapterIdx < sortedChapters.length &&
      sortedChapters[currentChapterIdx]!.endsAtMessageId === message.id
    ) {
      currentChapterIdx += 1;
      // Do not clear an explicit transcript chapter here. Its next start marker,
      // not potentially stale persisted metadata, decides when membership changes.
    }
  }

  return groups;
}

export interface IndexManagerUpdateParams {
  storyId: string;
  repository: StoryEngineRepository;
  playerCharacter: PlayerCharacter;
  story: Story;
  provider: AIProvider;
  apiKey?: string;
  model: string;
  signal?: AbortSignal;
  onProgress?: (processedChapters: number, totalChapters: number) => void;
}

async function loadIndexingSetupContext(
  repository: StoryEngineRepository,
  story: Story,
  playerCharacter: PlayerCharacter,
) {
  const [allCharacters, universe] = await Promise.all([
    repository.listPlayerCharacters(),
    repository.getUniverse(story.universeId),
  ]);
  return {
    context: buildIndexingSetupContext({ story, playerCharacter, allCharacters, universe }),
    sheets: resolveSetupSheets({ story, playerCharacter, allCharacters }),
  };
}

/**
 * Updates the story index to the current position by indexing all pending messages.
 * Idempotent and atomic.
 */
export async function updateStoryIndexToCurrent(
  params: IndexManagerUpdateParams,
): Promise<StoryIndex> {
  const {
    storyId,
    repository,
    playerCharacter,
    story,
    provider,
    apiKey,
    model,
    signal,
    onProgress,
  } = params;

  const [allMessages, existingChapters, existingIndex] = await Promise.all([
    repository.listStoryMessages(storyId),
    repository.listStoryChapters(storyId),
    repository.getStoryIndex(storyId),
  ]);

  const pendingMessages = calculatePendingMessages(allMessages, existingIndex);
  if (!pendingMessages.length) {
    return (
      existingIndex ?? {
        id: `story-index:${storyId}`,
        storyId,
        chapterSummaries: [],
        characters: [],
        relationships: [],
        indexedMessageCount: 0,
        updatedAt: new Date().toISOString(),
      }
    );
  }

  const groups = groupMessagesByChapter(pendingMessages, existingChapters, allMessages);
  const { context: setupContext, sheets: setupSheets } = await loadIndexingSetupContext(repository, story, playerCharacter);
  let currentIndex: StoryIndex = existingIndex ?? {
    id: `story-index:${storyId}`,
    storyId,
    chapterSummaries: [],
    characters: [],
    relationships: [],
    indexedMessageCount: 0,
    updatedAt: new Date().toISOString(),
  };

  let processedCount = 0;
  for (const group of groups) {
    if (signal?.aborted) {
      throw new Error("Indexing operation cancelled.");
    }

    currentIndex = await processIndexingBatch({
      story,
      playerCharacter,
      chapterLabel: group.chapterLabel,
      chapterId: group.chapterId,
      messages: group.messages,
      existingIndex: currentIndex,
      provider,
      apiKey,
      model,
      signal,
      setupContext,
      setupSheets,
    });

    processedCount += 1;
    onProgress?.(processedCount, groups.length);
  }

  // Persist only after every pending chapter batch succeeds. A failed batch
  // leaves the previously saved index untouched.
  const latestIndex = await repository.getStoryIndex(storyId);
  // Someone renamed in the story is renamed across the whole index, not just their own entry.
  return repository.saveStoryIndex(
    settleBetsFromScoreboards(tidyIdentities(carryPinnedLocations(currentIndex, latestIndex), [playerCharacter, ...(setupSheets ?? [])])),
  );
}

/**
 * Fully rebuilds the complete index from message 0 using a staging buffer.
 * Replaces the existing index only on complete success.
 */
export async function rebuildFullStoryIndex(
  params: IndexManagerUpdateParams,
): Promise<StoryIndex> {
  const {
    storyId,
    repository,
    playerCharacter,
    story,
    provider,
    apiKey,
    model,
    signal,
    onProgress,
  } = params;

  // Branches are copies, not sequels: they inherit only what their original inherited.
  const inheritanceParentId = await resolveIndexInheritanceParentId(story, (id) => repository.getStory(id));
  const [allMessages, existingChapters, parentIndex, parentStory, previousIndex] = await Promise.all([
    repository.listStoryMessages(storyId),
    repository.listStoryChapters(storyId),
    inheritanceParentId ? repository.getStoryIndex(inheritanceParentId) : Promise.resolve(null),
    inheritanceParentId ? repository.getStory(inheritanceParentId) : Promise.resolve(null),
    repository.getStoryIndex(storyId),
  ]);

  // Hand-pinned places are Lyra's, not derived memory: a rebuild starts with them so
  // the indexer matches against them instead of inventing duplicates.
  const freshIndex = (): StoryIndex =>
    carryPinnedLocations(baseIndex(), previousIndex, "seed");

  const baseIndex = (): StoryIndex =>
    parentIndex && inheritanceParentId
      ? createInheritedStoryIndex({
          parentIndex,
          parentStoryId: inheritanceParentId,
          parentStoryTitle: parentStory?.title ?? "Previous Story",
          childStoryId: storyId,
        })
      : {
          id: `story-index:${storyId}`,
          storyId,
          chapterSummaries: [],
          characters: [],
          relationships: [],
          indexedMessageCount: 0,
          updatedAt: new Date().toISOString(),
        };

  if (!allMessages.length) {
    return repository.saveStoryIndex(freshIndex());
  }

  const groups = groupMessagesByChapter(allMessages, existingChapters);
  const { context: setupContext, sheets: setupSheets } = await loadIndexingSetupContext(repository, story, playerCharacter);

  // A sequel rebuild starts from its parent's index, then reconstructs only
  // this story's contribution. Standalone stories still start completely clean.
  let stagingIndex: StoryIndex = freshIndex();

  let processedCount = 0;
  for (const group of groups) {
    if (signal?.aborted) {
      throw new Error("Re-index operation cancelled.");
    }

    stagingIndex = await processIndexingBatch({
      story,
      playerCharacter,
      chapterLabel: group.chapterLabel,
      chapterId: group.chapterId,
      messages: group.messages,
      existingIndex: stagingIndex,
      provider,
      apiKey,
      model,
      signal,
      setupContext,
      setupSheets,
    });

    processedCount += 1;
    onProgress?.(processedCount, groups.length);
  }

  // Atomically replace previous index with clean rebuilt index
  const latestIndex = await repository.getStoryIndex(storyId);
  return repository.saveStoryIndex(
    settleBetsFromScoreboards(tidyIdentities(carryPinnedLocations(stagingIndex, latestIndex, "rebuild"), [playerCharacter, ...(setupSheets ?? [])])),
  );
}

/**
 * Removes the story's derived indexing data and resets its indexing progress.
 * Does not modify transcript, chapters, or author data.
 */
export async function clearStoryIndex(params: {
  storyId: string;
  repository: StoryEngineRepository;
}): Promise<void> {
  await params.repository.deleteStoryIndex(params.storyId);
}
