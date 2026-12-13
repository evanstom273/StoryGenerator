import type { EntityId, StoryIndex } from "../types/models";

/**
 * Creates the derived-memory baseline for a sequel.
 *
 * Historical chapter summaries keep their original story provenance. Character
 * and relationship records are copied as the sequel's starting continuity
 * state, while indexing progress is reset because the sequel has its own
 * transcript and message IDs.
 */
export function createInheritedStoryIndex(params: {
  parentIndex: StoryIndex;
  parentStoryId: EntityId;
  parentStoryTitle: string;
  childStoryId: EntityId;
  inheritedAt?: string;
}): StoryIndex {
  const { parentIndex, parentStoryId, parentStoryTitle, childStoryId } = params;
  const inheritedAt = params.inheritedAt ?? new Date().toISOString();

  return {
    id: `story-index:${childStoryId}`,
    storyId: childStoryId,
    chapterSummaries: parentIndex.chapterSummaries.map((summary) => ({
      ...summary,
      originStoryId: summary.originStoryId ?? parentStoryId,
      originStoryTitle: summary.originStoryTitle ?? parentStoryTitle,
      sourceMessageIds: [...summary.sourceMessageIds],
    })),
    characters: parentIndex.characters.map((character) => ({
      ...character,
      aliases: [...character.aliases],
      developments: [...character.developments],
      provenance: [...character.provenance],
    })),
    relationships: parentIndex.relationships.map((relationship) => ({
      ...relationship,
      ...(relationship.nicknames ? { nicknames: [...relationship.nicknames] } : {}),
      developments: [...relationship.developments],
      provenance: [...relationship.provenance],
    })),
    locations: (parentIndex.locations ?? []).map((location) => ({
      ...location,
      aliases: [...location.aliases],
      associations: [...location.associations],
      developments: [...location.developments],
      provenance: [...location.provenance],
    })),
    items: (parentIndex.items ?? []).map((item) => ({
      ...item,
      aliases: [...item.aliases],
      developments: [...item.developments],
      provenance: [...item.provenance],
    })),
    runningBits: (parentIndex.runningBits ?? []).map((bit) => ({
      ...bit,
      aliases: [...bit.aliases],
      spreadTo: [...bit.spreadTo],
      developments: [...bit.developments],
      provenance: [...bit.provenance],
    })),
    knowledge: (parentIndex.knowledge ?? []).map((fact) => ({
      ...fact,
      aliases: [...fact.aliases],
      knownBy: [...fact.knownBy],
      unknownTo: [...fact.unknownTo],
      developments: [...fact.developments],
      provenance: [...fact.provenance],
    })),
    threads: (parentIndex.threads ?? []).map((thread) => ({
      ...thread,
      aliases: [...thread.aliases],
      involves: [...thread.involves],
      developments: [...thread.developments],
      provenance: [...thread.provenance],
    })),
    indexedMessageCount: 0,
    inheritedFromStoryId: parentStoryId,
    inheritedAt,
    updatedAt: inheritedAt,
  };
}
