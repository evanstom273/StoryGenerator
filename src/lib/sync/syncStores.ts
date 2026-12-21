/**
 * Local stores that sync between devices through Cloudflare D1, and the field each
 * one is keyed by. Shared by the app and the Worker, so keep it dependency-free.
 *
 * Deliberately NOT synced: aiSettings (API keys stay on each device), background
 * jobs, auto-backups, per-device UI state, developer notes, and MetaChat threads.
 */
export const SYNCED_STORES = {
	universes: "id",
	playerCharacters: "id",
	stories: "id",
	messages: "id",
	deletedMessages: "id",
	storyChapters: "id",
	storySummaries: "id",
	storyStates: "id",
	storyAiConfigs: "id",
	universeImports: "id",
	storyIndexes: "storyId",
	setupTemplates: "id",
} as const;

export type SyncedStoreName = keyof typeof SYNCED_STORES;

export function isSyncedStore(name: string): name is SyncedStoreName {
	return Object.prototype.hasOwnProperty.call(SYNCED_STORES, name);
}

/** One record change sent to or received from the server. `data` is null for a delete. */
export type SyncChange = {
	store: SyncedStoreName;
	id: string;
	data: Record<string, unknown> | null;
	/** When the change was made on its device (ms since epoch); later wins. */
	updatedAt: number;
};

export type SyncPulledChange = SyncChange & { seq: number; device: string | null };

/** D1 stores one record per row; keep each well under its 2 MB value limit. */
export const MAX_SYNC_RECORD_BYTES = 1_800_000;
export const SYNC_PUSH_BATCH = 100;
export const SYNC_PULL_LIMIT = 500;
