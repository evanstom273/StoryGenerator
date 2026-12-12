import { useEffect, useRef } from "react";
import { useStoryEngine } from "../app/providers/StoryEngineProvider";
import type { PlayerCharacter } from "../types/models";
import { getAllFromStore } from "./idb";
import { characterNeedsVariantTag } from "./characterVariants";
import { runVariantTagging } from "./characterVariantTagger";
import { SYNC_COMPLETE_EVENT } from "./sync/syncEngine";

const START_DELAY_MS = 8_000;
const AFTER_CHANGE_MS = 15_000;
/** After a run that failed (no key, offline, quota), wait before trying again. */
const FAILURE_BACKOFF_MS = 10 * 60_000;

/**
 * Writes short variant tags ("Cystic fibrosis", "Secretly Spider-Man") for library
 * sheets in the background: shortly after start-up, after each sync pass, and a
 * little while after sheets change. Renders nothing.
 */
export function CharacterTagScheduler() {
	const { playerCharacters, generateCharacterVariantTags, saveCharacterVariantTags } = useStoryEngine();
	const actionsRef = useRef({ generate: generateCharacterVariantTags, save: saveCharacterVariantTags });
	actionsRef.current = { generate: generateCharacterVariantTags, save: saveCharacterVariantTags };
	const backoffUntilRef = useRef(0);
	const disposedRef = useRef(false);

	const runRef = useRef(async () => {
		if (disposedRef.current || Date.now() < backoffUntilRef.current) return;
		if (typeof navigator !== "undefined" && navigator.onLine === false) return;
		const characters = await getAllFromStore<PlayerCharacter>("playerCharacters");
		if (!characters.some(characterNeedsVariantTag)) return;
		const result = await runVariantTagging({
			characters,
			generate: (batch, takenTags) => actionsRef.current.generate(batch, takenTags),
			save: (results) => actionsRef.current.save(results),
			isCancelled: () => disposedRef.current,
		});
		if (result.failedBatches && !result.tagged) backoffUntilRef.current = Date.now() + FAILURE_BACKOFF_MS;
	});

	useEffect(() => {
		disposedRef.current = false;
		const run = () => void runRef.current().catch(() => undefined);
		const startTimer = window.setTimeout(run, START_DELAY_MS);
		window.addEventListener(SYNC_COMPLETE_EVENT, run);
		return () => {
			disposedRef.current = true;
			window.clearTimeout(startTimer);
			window.removeEventListener(SYNC_COMPLETE_EVENT, run);
		};
	}, []);

	// Sheets created or edited on this device.
	const needsTagging = playerCharacters.some(characterNeedsVariantTag);
	useEffect(() => {
		if (!needsTagging) return;
		const timer = window.setTimeout(() => void runRef.current().catch(() => undefined), AFTER_CHANGE_MS);
		return () => window.clearTimeout(timer);
	}, [needsTagging, playerCharacters]);

	return null;
}
