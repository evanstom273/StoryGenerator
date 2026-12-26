import type {
  PlayerCharacter,
  StoryIndex,
  StoryIndexChapterSummary,
  StoryIndexCharacter,
  StoryIndexItem,
  StoryIndexKnowledge,
  StoryIndexLocation,
  StoryIndexThread,
  StoryIndexRelationship,
  StoryMessage,
} from "../../types/models";
import { normalizeNameKey } from "./storyIndexingPipeline";

export interface BuildDirectorIndexedMemoryParams {
  index: StoryIndex | null;
  recentMessages: StoryMessage[];
  playerCharacter: PlayerCharacter;
  maxChapterSummaries?: number;
  maxCharacters?: number;
  maxSummaryChars?: number;
  maxLocations?: number;
  maxItems?: number;
}

/**
 * Scans recent messages to find character names and aliases mentioned in the active scene.
 */
export function extractActiveCharacterIds(
  recentMessages: StoryMessage[],
  characters: StoryIndexCharacter[],
  playerCharacter: PlayerCharacter,
): Set<string> {
  const activeIds = new Set<string>();

  // Always include player character if indexed
  const pcNormalized = normalizeNameKey(playerCharacter.name);
  const pcChar = characters.find(
    (c) =>
      c.id === playerCharacter.id ||
      normalizeNameKey(c.canonicalName) === pcNormalized,
  );
  if (pcChar) {
    activeIds.add(pcChar.id);
  }

  // Look through recent message text and speakers
  const recentText = recentMessages
    .slice(-10)
    .map((m) => `${m.speakerName ?? ""} ${m.content}`)
    .join(" ")
    .toLowerCase();

  for (const char of characters) {
    if (activeIds.has(char.id)) continue;

    const canonicalLower = char.canonicalName.toLowerCase();
    if (recentText.includes(canonicalLower)) {
      activeIds.add(char.id);
      continue;
    }

    for (const alias of char.aliases) {
      if (alias.length > 2 && recentText.includes(alias.toLowerCase())) {
        activeIds.add(char.id);
        break;
      }
    }
  }

  return activeIds;
}

/**
 * Selects relevant chapter summaries:
 * - For short stories (<= 4 chapters): includes all chapters.
 * - For long stories: includes the most recent 2-3 chapters for immediate continuity,
 *   plus older chapters that feature active characters or major developments.
 */
export function selectRelevantChapterSummaries(
  summaries: StoryIndexChapterSummary[],
  activeCharacters: StoryIndexCharacter[],
  maxCount = 4,
): StoryIndexChapterSummary[] {
  if (summaries.length <= maxCount) {
    return summaries;
  }

  // Always include the latest 2 chapters for immediate continuity
  const recent = summaries.slice(-2);
  const recentIds = new Set(recent.map((s) => s.chapterId));

  // Prioritize older summaries that mention any active character name or alias
  const activeNames = activeCharacters.flatMap((c) => [
    c.canonicalName.toLowerCase(),
    ...c.aliases.map((a) => a.toLowerCase()),
  ]);

  const scoredOlder = summaries
    .slice(0, -2)
    .map((summary) => {
      const text = `${summary.chapterLabel} ${summary.summary}`.toLowerCase();
      let matchCount = 0;
      for (const name of activeNames) {
        if (text.includes(name)) matchCount += 1;
      }
      return { summary, matchCount };
    })
    .sort((a, b) => b.matchCount - a.matchCount);

  const olderSelected = scoredOlder
    .slice(0, maxCount - recent.length)
    .map((item) => item.summary);

  // Return selected summaries in chronological order
  return summaries.filter(
    (s) => recentIds.has(s.chapterId) || olderSelected.some((o) => o.chapterId === s.chapterId),
  );
}

/**
 * Formats canonical character records for Director prompt.
 */
export function formatIndexedCharactersForDirector(
  characters: StoryIndexCharacter[],
): string {
  if (!characters.length) return "";

  return characters
    .map((c) => {
      const aliasesPart = c.aliases.length
        ? ` (Aliases: ${c.aliases.join(", ")})`
        : "";
      const pronounsPart = c.pronouns ? `\n  - Current Pronouns: ${c.pronouns}` : "";
      const statusPart = c.status ? `\n  - Current Status: ${c.status}` : "";
      const descPart = c.description ? `\n  - Background: ${c.description}` : "";
      const devPart = c.developments.length
        ? `\n  - Developments:\n${c.developments.map((d) => `    * ${d}`).join("\n")}`
        : "";
      return `* ${c.canonicalName}${aliasesPart}:${pronounsPart}${statusPart}${descPart}${devPart}`;
    })
    .join("\n\n");
}

/**
 * Formats canonical relationships for Director prompt.
 */
export function formatIndexedRelationshipsForDirector(
  relationships: StoryIndexRelationship[],
  characterMap: Map<string, StoryIndexCharacter>,
): string {
  if (!relationships.length) return "";

  return relationships
    .map((r) => {
      const nameA = characterMap.get(r.characterIdA)?.canonicalName ?? r.characterIdA;
      const nameB = characterMap.get(r.characterIdB)?.canonicalName ?? r.characterIdB;
      const statePart = r.state ? ` [State: ${r.state}]` : "";
      const namesPart = r.nicknames?.length ? `\n  - What they call each other: ${r.nicknames.join("; ")}` : "";
      const devPart = r.developments.length
        ? `\n  - Developments: ${r.developments.join("; ")}`
        : "";
      return `* ${nameA} & ${nameB}: ${r.nature}${statePart}${namesPart}${devPart}`;
    })
    .join("\n");
}

/**
 * Picks the places worth sending: every current place up to the cap (ones mentioned in
 * the recent scene first), then a few former ones so a move isn't quietly undone.
 */
export function selectRelevantLocations(
  locations: StoryIndexLocation[],
  recentMessages: StoryMessage[],
  maxLocations = 12,
): StoryIndexLocation[] {
  if (!locations.length) return [];
  const recentText = recentMessages
    .slice(-10)
    .map((m) => m.content)
    .join(" ")
    .toLowerCase();
  const mentioned = (l: StoryIndexLocation) =>
    [l.name, ...l.aliases].some((n) => n.trim().length > 2 && recentText.includes(n.trim().toLowerCase()));
  const rank = (l: StoryIndexLocation) => (l.pinned ? 0 : 2) + (mentioned(l) ? 0 : 1);
  const current = locations.filter((l) => l.status !== "former").sort((a, b) => rank(a) - rank(b));
  const former = locations.filter((l) => l.status === "former").sort((a, b) => rank(a) - rank(b));
  const selectedCurrent = current.slice(0, maxLocations);
  const formerCap = Math.min(4, Math.max(0, maxLocations - selectedCurrent.length) + 2);
  return [...selectedCurrent, ...former.slice(0, formerCap)];
}

/**
 * Formats story-established places for the Director prompt.
 */
export function formatIndexedLocationsForDirector(locations: StoryIndexLocation[], recentText = ""): string {
  if (!locations.length) return "";
  const text = recentText.toLowerCase();
  const named = (names: string[]) => names.some((n) => n.trim().length > 2 && text.includes(n.trim().toLowerCase()));
  return locations
    .map((l) => {
      const label = [l.kind, l.status === "former" ? "FORMER — no longer in use" : ""].filter(Boolean).join(", ");
      const aliasesPart = l.aliases.length ? ` (also: ${l.aliases.join(", ")})` : "";
      const lines = [`* ${l.name}${aliasesPart}${label ? ` [${label}]` : ""}`];
      if (l.associations.length) lines.push(`  - Who: ${l.associations.join("; ")}`);
      if (l.description) lines.push(`  - ${l.description}`);
      if (l.developments.length) lines.push(`  - Changes: ${l.developments.join("; ")}`);
      const rooms = l.rooms ?? [];
      if (rooms.length) {
        lines.push(`  - Rooms and areas:`);
        for (const room of rooms) {
          // Moments only for rooms the scene is in or mentions, to keep the prompt short.
          const here = named([room.name, ...room.aliases]);
          const detail = [room.description, here && room.moments.length ? `happened here: ${room.moments.slice(-3).join("; ")}` : ""].filter(Boolean).join("; ");
          lines.push(`    · ${room.name}${room.owner ? ` (${room.owner}'s)` : ""}${detail ? `: ${detail}` : ""}`);
        }
      }
      if (l.moments?.length && named([l.name, ...l.aliases])) lines.push(`  - Happened here: ${l.moments.slice(-3).join("; ")}`);
      return lines.join("\n");
    })
    .join("\n");
}

/**
 * Picks belongings worth sending: pinned ones, ones mentioned in the recent scene, and
 * ones owned or held by characters active in the scene. "Gone" items only when the
 * scene mentions them, so a lost phone isn't quietly back in someone's pocket.
 */
export function selectRelevantItems(
  items: StoryIndexItem[],
  recentMessages: StoryMessage[],
  activeNames: string[],
  maxItems = 12,
): StoryIndexItem[] {
  if (!items.length) return [];
  const recentText = recentMessages
    .slice(-10)
    .map((m) => `${m.speakerName ?? ""} ${m.content}`)
    .join(" ")
    .toLowerCase();
  const names = activeNames.map((n) => n.trim().toLowerCase()).filter((n) => n.length > 2);
  const firstNames = names.map((n) => n.split(/\s+/)[0]!).filter((n) => n.length > 2);
  const mentioned = (i: StoryIndexItem) =>
    [i.name, ...i.aliases].some((n) => n.trim().length > 2 && recentText.includes(n.trim().toLowerCase()));
  const belongsToActive = (i: StoryIndexItem) => {
    const text = `${i.owner ?? ""} ${i.whereabouts ?? ""} ${i.name}`.toLowerCase();
    return [...names, ...firstNames].some((n) => text.includes(n));
  };
  const score = (i: StoryIndexItem) => (i.pinned ? 4 : 0) + (mentioned(i) ? 3 : 0) + (belongsToActive(i) ? 2 : 0);
  const current = items
    .filter((i) => i.status !== "gone" && (i.pinned || mentioned(i) || belongsToActive(i)))
    .sort((a, b) => score(b) - score(a))
    .slice(0, maxItems);
  const gone = items.filter((i) => i.status === "gone" && mentioned(i)).slice(0, 3);
  return [...current, ...gone];
}

export function formatIndexedItemsForDirector(items: StoryIndexItem[]): string {
  if (!items.length) return "";
  return items
    .map((i) => {
      const aliasesPart = i.aliases.length ? ` (also: ${i.aliases.join(", ")})` : "";
      const head = `* ${i.name}${aliasesPart}${i.status === "gone" ? " [GONE — no longer available]" : ""}`;
      const lines = [head];
      const facts = [i.owner ? `belongs to ${i.owner}` : "", i.whereabouts ? `now: ${i.whereabouts}` : ""].filter(Boolean);
      if (facts.length) lines.push(`  - ${facts.join("; ")}`);
      if (i.description) lines.push(`  - ${i.description}`);
      if (i.developments.length) lines.push(`  - Changes: ${i.developments.join("; ")}`);
      return lines.join("\n");
    })
    .join("\n");
}

function mentionsAny(text: string, names: string[]): boolean {
  const lower = text.toLowerCase();
  return names.some((name) => name.length > 2 && lower.includes(name));
}

function activeNameKeys(activeNames: string[]): string[] {
  const names = activeNames.map((n) => n.trim().toLowerCase()).filter((n) => n.length > 2);
  return Array.from(new Set([...names, ...names.map((n) => n.split(/\s+/)[0]!).filter((n) => n.length > 2)]));
}

/** Secrets that matter to whoever's in the scene (or are pinned / just mentioned). Common knowledge is skipped. */
export function selectRelevantKnowledge(
  facts: StoryIndexKnowledge[],
  recentMessages: StoryMessage[],
  activeNames: string[],
  max = 8,
): StoryIndexKnowledge[] {
  const names = activeNameKeys(activeNames);
  const recentText = recentMessages.slice(-10).map((m) => m.content).join(" ").toLowerCase();
  const score = (fact: StoryIndexKnowledge) =>
    (fact.pinned ? 4 : 0) +
    (mentionsAny(`${fact.knownBy.join(" ")} ${fact.unknownTo.join(" ")}`, names) ? 2 : 0) +
    ([fact.name, ...fact.aliases].some((n) => n.length > 3 && recentText.includes(n.toLowerCase())) ? 1 : 0);
  return facts
    .filter((fact) => fact.status !== "out" && score(fact) > 0)
    .sort((a, b) => score(b) - score(a))
    .slice(0, max);
}

export function formatKnowledgeForDirector(facts: StoryIndexKnowledge[]): string {
  return facts
    .map((fact) => {
      const parts = [
        fact.knownBy.length ? `known by ${fact.knownBy.join(", ")}` : "",
        fact.unknownTo.length ? `NOT known by ${fact.unknownTo.join(", ")}` : "",
      ].filter(Boolean);
      return `* ${fact.name}${parts.length ? `: ${parts.join("; ")}` : ""}${fact.description ? `\n  - ${fact.description}` : ""}`;
    })
    .join("\n");
}

/** Open threads for whoever's in the scene, pinned ones, or ones just mentioned. */
export function selectRelevantThreads(
  threads: StoryIndexThread[],
  recentMessages: StoryMessage[],
  activeNames: string[],
  max = 8,
): StoryIndexThread[] {
  const names = activeNameKeys(activeNames);
  const recentText = recentMessages.slice(-10).map((m) => m.content).join(" ").toLowerCase();
  const score = (thread: StoryIndexThread) =>
    (thread.pinned ? 4 : 0) +
    ([thread.name, ...thread.aliases].some((n) => n.length > 3 && recentText.includes(n.toLowerCase())) ? 3 : 0) +
    (mentionsAny(thread.involves.join(" "), names) ? 2 : 0);
  return threads
    .filter((thread) => thread.status !== "resolved" && score(thread) > 0)
    .sort((a, b) => score(b) - score(a))
    .slice(0, max);
}

export function formatThreadsForDirector(threads: StoryIndexThread[]): string {
  return threads
    .map((thread) => {
      const tags = [thread.kind, thread.due ? `due ${thread.due}` : ""].filter(Boolean).join(", ");
      const involves = thread.involves.length ? ` (${thread.involves.join(", ")})` : "";
      return `* ${thread.name}${tags ? ` [${tags}]` : ""}${involves}${thread.description ? `\n  - ${thread.description}` : ""}`;
    })
    .join("\n");
}

/**
 * Formats chapter summaries for Director prompt.
 */
export function formatChapterSummariesForDirector(
  summaries: StoryIndexChapterSummary[],
  maxSummaryChars = 2000,
): string {
  if (!summaries.length) return "";

  return summaries
    .map((s) => {
      const truncated =
        s.summary.length > maxSummaryChars
          ? `${s.summary.slice(0, maxSummaryChars).trim()}…`
          : s.summary;
      const label = s.originStoryTitle ? `${s.originStoryTitle} · ${s.chapterLabel}` : s.chapterLabel;
      return `### ${label}\n${truncated}`;
    })
    .join("\n\n");
}

/**
 * Builds the complete formatted "Indexed Story Memory" block for injection into Director context.
 */
export function buildDirectorIndexedMemory(
  params: BuildDirectorIndexedMemoryParams,
): string | null {
  const {
    index,
    recentMessages,
    playerCharacter,
    maxChapterSummaries = 4,
    maxCharacters = 8,
    maxSummaryChars = 2500,
    maxLocations = 12,
    maxItems = 12,
  } = params;

  if (!index) return null;

  const allCharacters = index.characters ?? [];
  const allRelationships = index.relationships ?? [];
  const allChapterSummaries = index.chapterSummaries ?? [];
  const allLocations = index.locations ?? [];
  const allItems = index.items ?? [];
  const allKnowledge = index.knowledge ?? [];
  const allThreads = index.threads ?? [];

  if (
    !allCharacters.length &&
    !allRelationships.length &&
    !allChapterSummaries.length &&
    !allLocations.length &&
    !allItems.length &&
    !allKnowledge.length &&
    !allThreads.length
  ) {
    return null;
  }

  // 1. Resolve relevant characters
  const activeIds = extractActiveCharacterIds(recentMessages, allCharacters, playerCharacter);
  let relevantCharacters: StoryIndexCharacter[] = [];

  if (allCharacters.length <= maxCharacters) {
    relevantCharacters = allCharacters;
  } else {
    // Active characters first, then others up to maxCharacters
    const activeList = allCharacters.filter((c) => activeIds.has(c.id));
    const inactiveList = allCharacters.filter((c) => !activeIds.has(c.id));
    relevantCharacters = [...activeList, ...inactiveList].slice(0, maxCharacters);
  }

  const charMap = new Map(allCharacters.map((c) => [c.id, c]));
  const relevantCharIds = new Set(relevantCharacters.map((c) => c.id));

  // 2. Resolve relationships involving relevant characters
  const relevantRelationships = allRelationships.filter(
    (r) => relevantCharIds.has(r.characterIdA) || relevantCharIds.has(r.characterIdB),
  );

  // 3. Resolve chapter summaries
  const relevantSummaries = selectRelevantChapterSummaries(
    allChapterSummaries,
    relevantCharacters,
    maxChapterSummaries,
  );

  // 4. Assemble sections. Places go first: they are the facts most often lost to
  // show canon once the scene that established them scrolls out of the transcript.
  const sections: string[] = [];

  const relevantLocations = selectRelevantLocations(allLocations, recentMessages, maxLocations);
  if (relevantLocations.length) {
    sections.push(
      `#### Established Places (this story's version; overrides the show's usual settings)\n${formatIndexedLocationsForDirector(relevantLocations, recentMessages.slice(-10).map((m) => m.content).join(" "))}`,
    );
  }

  const activeNames = allCharacters
    .filter((c) => activeIds.has(c.id))
    .flatMap((c) => [c.canonicalName, ...c.aliases]);
  if (!activeNames.length) activeNames.push(playerCharacter.name);
  const relevantItems = selectRelevantItems(allItems, recentMessages, activeNames, maxItems);
  if (relevantItems.length) {
    sections.push(
      `#### Belongings (who has what right now; don't produce an item someone no longer has)\n${formatIndexedItemsForDirector(relevantItems)}`,
    );
  }

  const relevantKnowledge = selectRelevantKnowledge(allKnowledge, recentMessages, activeNames);
  if (relevantKnowledge.length) {
    sections.push(
      `#### Who Knows What (characters only act on what they know; nobody "just knows" a secret)\n${formatKnowledgeForDirector(relevantKnowledge)}`,
    );
  }

  const relevantThreads = selectRelevantThreads(allThreads, recentMessages, activeNames);
  if (relevantThreads.length) {
    sections.push(
      `#### Open Threads (set up but not finished; keep them consistent and don't resolve one unless this scene does. One the author has settled is closed, even if it's still listed. Don't force them in)\n${formatThreadsForDirector(relevantThreads)}`,
    );
  }

  if (relevantSummaries.length) {
    sections.push(
      `#### Detailed Chapter Summaries (Narrative History)\n${formatChapterSummariesForDirector(relevantSummaries, maxSummaryChars)}`,
    );
  }

  if (relevantCharacters.length) {
    sections.push(
      `#### Canonical Characters & Current Status\n${formatIndexedCharactersForDirector(relevantCharacters)}`,
    );
  }

  if (relevantRelationships.length) {
    sections.push(
      `#### Character Relationships\n${formatIndexedRelationshipsForDirector(relevantRelationships, charMap)}`,
    );
  }

  if (!sections.length) return null;

  return sections.join("\n\n");
}
