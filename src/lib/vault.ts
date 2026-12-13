import type { PlayerCharacter, Story } from "../types/models";
import type { SyncedStoreName } from "./sync/syncStores";
import { syncApi } from "./sync/syncEngine";
import { getUniverseIds } from "./universeIds";
import {
  VAULT_VERSION,
  sha256Hex,
  type VaultBundle,
  type VaultCatalogEntry,
} from "./vaultShared";

export type { VaultBundle, VaultCatalogEntry } from "./vaultShared";

type StoreRecords = Partial<Record<SyncedStoreName, Array<Record<string, unknown>>>>;

/** Characters a story brings into play: its player character and imported library characters. */
export function storyCharacterIds(story: Pick<Story, "playerCharacterId" | "importedCharacterIds">): string[] {
  return Array.from(new Set([story.playerCharacterId, ...(story.importedCharacterIds ?? [])].filter(Boolean)));
}

export function buildStoryVaultBundle(story: Story, records: StoreRecords, now = new Date().toISOString()): VaultBundle {
  const chapters = records.storyChapters?.length ?? 0;
  const messages = records.messages?.length ?? 0;
  return {
    vaultVersion: VAULT_VERSION,
    kind: "story",
    id: story.id,
    title: story.title,
    universeIds: getUniverseIds(story),
    vaultedAt: now,
    summary: [chapters ? `${chapters} chapter${chapters === 1 ? "" : "s"}` : "", `${messages} message${messages === 1 ? "" : "s"}`]
      .filter(Boolean)
      .join(" · "),
    characterIds: storyCharacterIds(story),
    records,
  };
}

export function buildCharacterVaultBundle(character: PlayerCharacter, now = new Date().toISOString()): VaultBundle {
  const summary = [character.variantTag, character.age ? `age ${character.age}` : "", character.characterConcept?.trim().slice(0, 80)]
    .filter(Boolean)
    .join(" · ");
  return {
    vaultVersion: VAULT_VERSION,
    kind: "character",
    id: character.id,
    title: character.name,
    universeIds: getUniverseIds(character),
    vaultedAt: now,
    summary: summary || "Character sheet",
    records: { playerCharacters: [character as unknown as Record<string, unknown>] },
  };
}

/**
 * Characters that can go into the Vault with these stories: used by them and by no
 * other story still in the library.
 */
export function charactersFreedByVaulting(storyIds: string[], stories: Story[]): string[] {
  const leaving = new Set(storyIds);
  const staying = stories.filter((story) => !leaving.has(story.id));
  const stillUsed = new Set(staying.flatMap(storyCharacterIds));
  return Array.from(new Set(stories.filter((story) => leaving.has(story.id)).flatMap(storyCharacterIds))).filter(
    (id) => !stillUsed.has(id),
  );
}

/** Why a character can't be vaulted on its own (a library story still uses it), if so. */
export function characterVaultBlocker(characterId: string, stories: Story[], alsoLeaving: string[] = []): string | undefined {
  const leaving = new Set(alsoLeaving);
  const users = stories.filter((story) => !leaving.has(story.id) && storyCharacterIds(story).includes(characterId));
  if (!users.length) return undefined;
  return `Still used by ${users.map((story) => `"${story.title}"`).slice(0, 3).join(", ")}${users.length > 3 ? ` and ${users.length - 3} more` : ""}. Vault those stories first, or vault it with them.`;
}

const THREE_MONTHS_MS = 1000 * 60 * 60 * 24 * 91;

/** Stories not touched in 3+ months (favourites left out). */
export function staleStories(stories: Story[], now = Date.now()): Story[] {
  return stories
    .filter((story) => !story.isFavorite && now - Date.parse(story.updatedAt) >= THREE_MONTHS_MS)
    .sort((a, b) => a.updatedAt.localeCompare(b.updatedAt));
}

/** Library character sheets no story uses. */
export function unusedCharacters(characters: PlayerCharacter[], stories: Story[]): PlayerCharacter[] {
  const used = new Set(stories.flatMap(storyCharacterIds));
  return characters.filter((character) => (character.scope ?? "library") === "library" && !used.has(character.id));
}

// ── Server calls ────────────────────────────────────────────────────────────

export async function listVault(): Promise<VaultCatalogEntry[]> {
  return (await syncApi<{ entries: VaultCatalogEntry[] }>("/api/vault")).entries;
}

/**
 * Uploads a bundle and checks that what R2 now holds is byte-for-byte what was sent.
 * Throws if not, so callers only delete their local copy after a verified upload.
 */
export async function uploadVaultBundle(bundle: VaultBundle): Promise<{ key: string; size: number }> {
  const text = JSON.stringify(bundle);
  const expected = await sha256Hex(text);
  const result = await syncApi<{ key: string; size: number; sha256: string }>(`/api/vault/item`, { method: "PUT", body: text });
  if (result.sha256 !== expected) {
    throw new Error(`The vault copy of "${bundle.title}" didn't match what was sent, so nothing was removed. Try again.`);
  }
  return { key: result.key, size: result.size };
}

export async function downloadVaultBundle(key: string): Promise<VaultBundle> {
  return syncApi<VaultBundle>(`/api/vault/item?key=${encodeURIComponent(key)}`);
}

export async function deleteVaultItem(key: string) {
  return syncApi<{ deleted: string }>(`/api/vault/item?key=${encodeURIComponent(key)}`, { method: "DELETE" });
}

export function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}
