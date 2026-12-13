import type {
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
import { buildIndexingSetupContext } from "./ai/indexingSetupContext";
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

/**
 * Places and belongings Lyra pinned or edited by hand outrank anything the indexer
 * produced. Re-applies the latest saved pinned entries onto an index built from an
 * older snapshot, so a background index run (or full rebuild) never undoes a manual edit.
 */
export function carryPinnedLocations(
  staged: StoryIndex,
  latest: StoryIndex | null,
  mode: CarryPinnedMode = "update",
): StoryIndex {
  const locations = carryPinned(staged.locations, latest?.locations, mode);
  const items = carryPinned(staged.items, latest?.items, mode);
  const runningBits = carryPinned(staged.runningBits, latest?.runningBits, mode);
  const knowledge = carryPinned(staged.knowledge, latest?.knowledge, mode);
  const threads = carryPinned(staged.threads, latest?.threads, mode);
  if (
    locations === staged.locations &&
    items === staged.items &&
    runningBits === staged.runningBits &&
    knowledge === staged.knowledge &&
    threads === staged.threads
  ) {
    return staged;
  }
  return {
    ...staged,
    ...(locations ? { locations } : {}),
    ...(items ? { items } : {}),
    ...(runningBits ? { runningBits } : {}),
    ...(knowledge ? { knowledge } : {}),
    ...(threads ? { threads } : {}),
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
  return buildIndexingSetupContext({ story, playerCharacter, allCharacters, universe });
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
  const setupContext = await loadIndexingSetupContext(repository, story, playerCharacter);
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
    });

    processedCount += 1;
    onProgress?.(processedCount, groups.length);
  }

  // Persist only after every pending chapter batch succeeds. A failed batch
  // leaves the previously saved index untouched.
  const latestIndex = await repository.getStoryIndex(storyId);
  return repository.saveStoryIndex(carryPinnedLocations(currentIndex, latestIndex));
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
  const setupContext = await loadIndexingSetupContext(repository, story, playerCharacter);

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
    });

    processedCount += 1;
    onProgress?.(processedCount, groups.length);
  }

  // Atomically replace previous index with clean rebuilt index
  const latestIndex = await repository.getStoryIndex(storyId);
  return repository.saveStoryIndex(carryPinnedLocations(stagingIndex, latestIndex, "rebuild"));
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
