import type { StoryIndexRelationship } from "../types/models";

const key = (value: string) => value.trim().toLowerCase();

/**
 * Saving the nickname list from Story State. What Lyra adds is remembered as
 * hers (kept through rebuilds); what she deletes is remembered as removed (the
 * indexer won't add it back).
 */
export function applyNicknameEdit(relationship: StoryIndexRelationship, next: string[]): StoryIndexRelationship {
  const before = relationship.nicknames ?? [];
  const added = next.filter((name) => !before.some((old) => key(old) === key(name)));
  const removed = before.filter((old) => !next.some((name) => key(name) === key(old)));
  const manual = [...(relationship.manualNicknames ?? []), ...added].filter(
    (name, index, list) => next.some((kept) => key(kept) === key(name)) && list.findIndex((other) => key(other) === key(name)) === index,
  );
  const removedNicknames = [...(relationship.removedNicknames ?? []), ...removed].filter(
    (name, index, list) => !next.some((kept) => key(kept) === key(name)) && list.findIndex((other) => key(other) === key(name)) === index,
  );
  const { manualNicknames: _manual, removedNicknames: _removed, ...rest } = relationship;
  return {
    ...rest,
    nicknames: next,
    ...(manual.length ? { manualNicknames: manual } : {}),
    ...(removedNicknames.length ? { removedNicknames } : {}),
  };
}
