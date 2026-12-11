import {
	applyRemoteSyncChanges,
	countSyncOutbox,
	readSyncOutbox,
	removeSyncOutboxEntries,
	seedSyncOutbox,
} from "../idb";
import {
	getSyncDeviceId,
	isCloudSyncEnabled,
	isSyncSeeded,
	markSyncSeeded,
	readSyncCursor,
	readSyncToken,
	recordSyncResult,
	writeSyncCursor,
} from "./syncConfig";
import { SYNC_PULL_LIMIT, SYNC_PUSH_BATCH, type SyncChange, type SyncPulledChange } from "./syncStores";

export class SyncRequestError extends Error {
	constructor(
		message: string,
		readonly status: number,
		readonly code?: string,
	) {
		super(message);
	}
}

/** Calls a private StoryEngine API with the sync key. */
export async function syncApi<T>(path: string, init: RequestInit = {}, token = readSyncToken()): Promise<T> {
	const response = await fetch(path, {
		...init,
		headers: { ...(init.headers ?? {}), authorization: `Bearer ${token}`, "content-type": "application/json" },
	});
	const text = await response.text();
	let body: any = null;
	try {
		body = text ? JSON.parse(text) : null;
	} catch {
		body = null;
	}
	if (!response.ok) {
		const message =
			body?.message ??
			(response.status === 404 ? "Cloud sync isn't available on this version of the app yet." : `Request failed (${response.status}).`);
		throw new SyncRequestError(message, response.status, body?.error);
	}
	return (body ?? (text as unknown)) as T;
}

export type SyncRunResult = { pulled: number; pushed: number; rejected: number };

/** Fired on window after every successful sync pass, with the SyncRunResult as detail. */
export const SYNC_COMPLETE_EVENT = "story-engine:sync-complete";

async function pullAll(deviceId: string) {
	let cursor = readSyncCursor();
	let pulled = 0;
	for (;;) {
		const page = await syncApi<{ changes: SyncPulledChange[]; nextSince: number; hasMore: boolean }>(
			`/api/sync/pull?since=${cursor}&limit=${SYNC_PULL_LIMIT}`,
		);
		// This device's own uploads come back too; they are already applied here.
		const fromElsewhere: SyncChange[] = page.changes
			.filter((change) => change.device !== deviceId)
			.map(({ store, id, data, updatedAt }) => ({ store, id, data, updatedAt }));
		pulled += await applyRemoteSyncChanges(fromElsewhere);
		cursor = page.nextSince;
		writeSyncCursor(cursor);
		if (!page.hasMore) return pulled;
	}
}

async function pushAll(deviceId: string) {
	let pushed = 0;
	let rejected = 0;
	// Bounded so a stuck record can't loop forever; the next run carries on.
	for (let round = 0; round < 200; round += 1) {
		const batch = await readSyncOutbox(SYNC_PUSH_BATCH);
		if (!batch.length) break;
		const result = await syncApi<{ accepted: number; rejected: Array<{ store: string; id: string; reason: string }> }>(
			"/api/sync/push",
			{ method: "POST", body: JSON.stringify({ deviceId, changes: batch.map((item) => item.change) }) },
		);
		// Rejected records (too large or invalid) can never succeed, so stop retrying them.
		await removeSyncOutboxEntries(batch.map((item) => item.entry));
		pushed += result.accepted;
		rejected += result.rejected.length;
		if (batch.length < SYNC_PUSH_BATCH) break;
	}
	return { pushed, rejected };
}

let running: Promise<SyncRunResult> | null = null;
let queued = false;

/**
 * One full sync pass: pull other devices' changes, then upload this device's queue.
 * The first pass after turning sync on queues everything already here beforehand.
 * Concurrent calls share the running pass and schedule one more afterwards.
 */
export function runCloudSync(): Promise<SyncRunResult> {
	if (running) {
		queued = true;
		return running;
	}
	running = (async () => {
		try {
			if (!isCloudSyncEnabled()) return { pulled: 0, pushed: 0, rejected: 0 };
			const deviceId = getSyncDeviceId();
			// Queue everything already on this device before pulling, stamped with each
			// record's own time, so pulling can't overwrite edits newer than the cloud's.
			if (!isSyncSeeded()) {
				await seedSyncOutbox();
				markSyncSeeded();
			}
			const pulled = await pullAll(deviceId);
			const { pushed, rejected } = await pushAll(deviceId);
			recordSyncResult(null);
			const result = { pulled, pushed, rejected };
			if (typeof window !== "undefined") {
				window.dispatchEvent(new CustomEvent<SyncRunResult>(SYNC_COMPLETE_EVENT, { detail: result }));
			}
			return result;
		} catch (error) {
			recordSyncResult(error instanceof Error ? error.message : "Sync failed.");
			throw error;
		} finally {
			running = null;
		}
	})();
	const current = running;
	void current
		.catch(() => undefined)
		.then(() => {
			if (queued) {
				queued = false;
				void runCloudSync().catch(() => undefined);
			}
		});
	return current;
}

export async function pendingUploadCount() {
	return countSyncOutbox();
}
