/**
 * The Vault: stories and character sheets moved out of the device into R2, one file
 * each, never rotated (unlike cloud backups). Shared by the app and the Worker, so
 * keep it dependency-free apart from types.
 */
import type { SyncedStoreName } from "./sync/syncStores";

export const VAULT_PREFIX = "vault/";
export const VAULT_CATALOG_KEY = "vault/catalog.json";
export const VAULT_VERSION = 1;

export type VaultKind = "story" | "character";

/** Every record of one story (or one character sheet), grouped by the store it lives in. */
export interface VaultBundle {
  vaultVersion: typeof VAULT_VERSION;
  kind: VaultKind;
  /** The story's or character's id. */
  id: string;
  title: string;
  universeIds: string[];
  vaultedAt: string;
  /** One line for the list: "4 chapters · 64 messages" or a character's tag. */
  summary: string;
  /** For a story: its player character and imported characters (so a restore can bring them back). */
  characterIds?: string[];
  records: Partial<Record<SyncedStoreName, Array<Record<string, unknown>>>>;
}

/** What the Vault page (and the AI connection) lists, without loading every bundle. */
export interface VaultCatalogEntry {
  key: string;
  kind: VaultKind;
  id: string;
  title: string;
  universeIds: string[];
  vaultedAt: string;
  summary: string;
  size: number;
  characterIds?: string[];
  /** The story or character record itself, for search and the AI connection. */
  record: Record<string, unknown>;
}

export function vaultKey(kind: VaultKind, id: string) {
  return `${VAULT_PREFIX}${kind}/${encodeURIComponent(id)}.json`;
}

export function isVaultItemKey(key: string) {
  return /^vault\/(story|character)\/[^/]+\.json$/.test(key) && !key.includes("..");
}

/** The main record of a bundle: the story, or the character sheet. */
export function bundleMainRecord(bundle: VaultBundle): Record<string, unknown> | undefined {
  const store: SyncedStoreName = bundle.kind === "story" ? "stories" : "playerCharacters";
  return bundle.records[store]?.find((record) => record.id === bundle.id);
}

export function isVaultBundle(value: unknown): value is VaultBundle {
  const bundle = value as Partial<VaultBundle> | null;
  return Boolean(
    bundle &&
      bundle.vaultVersion === VAULT_VERSION &&
      (bundle.kind === "story" || bundle.kind === "character") &&
      typeof bundle.id === "string" &&
      bundle.id &&
      bundle.records &&
      typeof bundle.records === "object" &&
      bundleMainRecord(bundle as VaultBundle),
  );
}

export function catalogEntryFor(bundle: VaultBundle, size: number): VaultCatalogEntry {
  return {
    key: vaultKey(bundle.kind, bundle.id),
    kind: bundle.kind,
    id: bundle.id,
    title: bundle.title,
    universeIds: bundle.universeIds,
    vaultedAt: bundle.vaultedAt,
    summary: bundle.summary,
    size,
    ...(bundle.characterIds?.length ? { characterIds: bundle.characterIds } : {}),
    record: bundleMainRecord(bundle) ?? {},
  };
}

export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
