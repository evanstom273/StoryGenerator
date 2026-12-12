import type { PlayerCharacter } from "../types/models";
import {
	buildVariantTagBatches,
	characterNeedsVariantTag,
	characterTagSourceHash,
	normalizeCharacterName,
	type ParsedVariantTag,
} from "./characterVariants";

/** Stop for this run after this many failed batches in a row (no AI key, offline, quota). */
const MAX_CONSECUTIVE_FAILURES = 2;

let running = false;

export type VariantTaggingResult = { tagged: number; failedBatches: number; skipped: boolean };

/**
 * Tags every library sheet that has no tag yet, or whose sheet changed since its AI
 * tag was written. Same-named sheets are sent together so the tags tell them apart.
 * Only one run at a time.
 */
export async function runVariantTagging(options: {
	characters: readonly PlayerCharacter[];
	generate: (batch: PlayerCharacter[], takenTags: string[]) => Promise<Map<string, ParsedVariantTag>>;
	save: (results: Array<{ id: string; tag: string; age?: number; sourceHash: string }>) => Promise<number>;
	isCancelled?: () => boolean;
}): Promise<VariantTaggingResult> {
	if (running) return { tagged: 0, failedBatches: 0, skipped: true };
	running = true;
	let tagged = 0;
	let failedBatches = 0;
	let consecutiveFailures = 0;
	try {
		const needing = options.characters.filter(characterNeedsVariantTag);
		for (const batch of buildVariantTagBatches(needing)) {
			if (options.isCancelled?.()) break;
			const batchIds = new Set(batch.map((character) => character.id));
			const names = new Set(batch.map((character) => normalizeCharacterName(character.name)));
			const takenTags = names.size === 1
				? options.characters
						.filter(
							(character) =>
								!batchIds.has(character.id) &&
								names.has(normalizeCharacterName(character.name)) &&
								character.variantTag?.trim(),
						)
						.map((character) => character.variantTag!.trim())
						.slice(0, 40)
				: [];
			const hashes = new Map(batch.map((character) => [character.id, characterTagSourceHash(character)]));
			try {
				const tags = await options.generate(batch, takenTags);
				const results = [...tags].map(([id, value]) => ({
					id,
					tag: value.tag,
					...(value.age !== undefined ? { age: value.age } : {}),
					sourceHash: hashes.get(id)!,
				}));
				tagged += results.length ? await options.save(results) : 0;
				consecutiveFailures = 0;
			} catch {
				failedBatches += 1;
				consecutiveFailures += 1;
				if (consecutiveFailures >= MAX_CONSECUTIVE_FAILURES) break;
			}
		}
	} finally {
		running = false;
	}
	return { tagged, failedBatches, skipped: false };
}
