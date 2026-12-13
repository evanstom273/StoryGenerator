// The Vault as seen by the AI connection: vaulted stories and characters read like
// live ones (marked `vaulted: true`), but are read-only. Writes to them are refused.

import type { R2Bucket } from "../api";
import { loadVaultCatalog, readVaultBundleText } from "../api";
import type { SyncedStoreName } from "../../src/lib/sync/syncStores";
import { isVaultBundle, type VaultBundle, type VaultCatalogEntry } from "../../src/lib/vaultShared";
import type { StoryData } from "./storyData";

export class VaultedRecordError extends Error {}

export function withVault(base: StoryData, bucket: R2Bucket | undefined): StoryData {
	if (!bucket) return base;
	let catalog: Promise<VaultCatalogEntry[]> | null = null;
	const bundles = new Map<string, Promise<VaultBundle | null>>();
	const loadCatalog = () => (catalog ??= loadVaultCatalog(bucket).catch(() => []));
	const loadBundle = (entry: VaultCatalogEntry) => {
		let pending = bundles.get(entry.key);
		if (!pending) {
			pending = readVaultBundleText(bucket, entry.key)
				.then((text) => {
					if (!text) return null;
					const parsed = JSON.parse(text);
					return isVaultBundle(parsed) ? parsed : null;
				})
				.catch(() => null);
			bundles.set(entry.key, pending);
		}
		return pending;
	};
	const kindFor = (store: SyncedStoreName) => (store === "stories" ? "story" : store === "playerCharacters" ? "character" : null);

	return {
		async list<T>(store: SyncedStoreName) {
			const live = await base.list<T>(store);
			const kind = kindFor(store);
			if (!kind) return live;
			const liveIds = new Set(live.map((record) => (record as { id?: string }).id));
			const vaulted = (await loadCatalog())
				.filter((entry) => entry.kind === kind && !liveIds.has(entry.id))
				.map((entry) => ({ ...entry.record, vaulted: true }) as T);
			return [...live, ...vaulted];
		},
		async get<T>(store: SyncedStoreName, id: string) {
			const live = await base.get<T>(store, id);
			if (live) return live;
			const entries = await loadCatalog();
			const kind = kindFor(store);
			if (kind) {
				const entry = entries.find((candidate) => candidate.kind === kind && candidate.id === id);
				return entry ? ({ ...entry.record, vaulted: true } as T) : null;
			}
			// Story-owned records (its index, state…) are looked up by story id.
			const story = entries.find((candidate) => candidate.kind === "story" && candidate.id === id);
			if (!story) return null;
			const bundle = await loadBundle(story);
			const record = bundle?.records[store]?.find((candidate) => candidate.id === id || candidate.storyId === id);
			return (record as T | undefined) ?? null;
		},
		async storyMessages<T>(storyId: string) {
			const live = await base.storyMessages<T>(storyId);
			if (live.length) return live;
			const story = (await loadCatalog()).find((entry) => entry.kind === "story" && entry.id === storyId);
			if (!story) return live;
			const bundle = await loadBundle(story);
			return ((bundle?.records.messages ?? []) as T[]).filter((message) => (message as { storyId?: string }).storyId === storyId);
		},
		async put(store: SyncedStoreName, id: string, record: object) {
			const vaulted = (await loadCatalog()).find((entry) => entry.id === id);
			if (vaulted) {
				throw new VaultedRecordError(
					`"${vaulted.title}" is in the Vault, which is read-only. Restore it in StoryEngine (Vault page) before changing it.`,
				);
			}
			await base.put(store, id, record);
		},
	};
}
