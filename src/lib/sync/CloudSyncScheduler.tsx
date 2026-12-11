import { useEffect, useRef } from "react";
import { useStoryEngine } from "../../app/providers/StoryEngineProvider";
import type { PlayerCharacter } from "../../types/models";
import { SYNC_DIRTY_EVENT, getAllFromStore } from "../idb";
import { runPendingCharacterGenerations } from "./pendingCharacterGeneration";
import { isCloudSyncEnabled } from "./syncConfig";
import { SYNC_COMPLETE_EVENT, runCloudSync, type SyncRunResult } from "./syncEngine";

/** Fired whenever a sync pass finishes or fails, so Settings can refresh its status. */
export const SYNC_STATUS_EVENT = "story-engine:sync-status";
const INTERVAL_MS = 60_000;
const AFTER_CHANGE_MS = 4_000;

/**
 * Runs cloud sync in the background while the app is open: at start-up, a few
 * seconds after local changes, every minute while visible, and when the device
 * comes back online or the tab is reopened. After each pass it also generates any
 * character sheets queued through the AI connection. Renders nothing.
 */
export function CloudSyncScheduler() {
	const { refreshLibrary, generatePlayerCharacterDraft, settlePendingCharacterGeneration } = useStoryEngine();
	// Read through refs: these change identity with app data, and the schedule must be
	// set up once, not on every re-render.
	const refreshRef = useRef(refreshLibrary);
	refreshRef.current = refreshLibrary;
	const generationRef = useRef({ generate: generatePlayerCharacterDraft, settle: settlePendingCharacterGeneration });
	generationRef.current = { generate: generatePlayerCharacterDraft, settle: settlePendingCharacterGeneration };

	useEffect(() => {
		let disposed = false;
		let changeTimer: number | undefined;

		const sync = () => {
			if (disposed || !isCloudSyncEnabled() || (typeof navigator !== "undefined" && navigator.onLine === false)) return;
			void runCloudSync()
				.catch(() => undefined)
				.finally(() => window.dispatchEvent(new Event(SYNC_STATUS_EVENT)));
		};

		// After every pass, however it was started (including Settings' Sync now).
		const onSyncComplete = (event: Event) => {
			const result = (event as CustomEvent<SyncRunResult>).detail;
			void (async () => {
				// Other devices' changes are in IndexedDB now; show them.
				if (result?.pulled > 0 && !disposed) await refreshRef.current();
				// Character sheets an outside AI queued through the AI connection.
				if (!disposed) {
					const characters = await getAllFromStore<PlayerCharacter>("playerCharacters");
					await runPendingCharacterGenerations({ characters, ...generationRef.current });
				}
			})().catch(() => undefined);
		};

		const onLocalChange = () => {
			window.clearTimeout(changeTimer);
			changeTimer = window.setTimeout(sync, AFTER_CHANGE_MS);
		};
		const onVisible = () => {
			if (document.visibilityState === "visible") sync();
		};

		sync();
		const interval = window.setInterval(() => {
			if (document.visibilityState === "visible") sync();
		}, INTERVAL_MS);
		window.addEventListener(SYNC_COMPLETE_EVENT, onSyncComplete);
		window.addEventListener(SYNC_DIRTY_EVENT, onLocalChange);
		window.addEventListener("online", sync);
		document.addEventListener("visibilitychange", onVisible);
		return () => {
			disposed = true;
			window.clearTimeout(changeTimer);
			window.clearInterval(interval);
			window.removeEventListener(SYNC_COMPLETE_EVENT, onSyncComplete);
			window.removeEventListener(SYNC_DIRTY_EVENT, onLocalChange);
			window.removeEventListener("online", sync);
			document.removeEventListener("visibilitychange", onVisible);
		};
	}, []);

	return null;
}
