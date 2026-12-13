import type { PlayerCharacter, PlayerCharacterDraft } from "../../types/models";

/** The fields Generate character details fills, plus identity fields when left blank. */
const DETAIL_FIELDS = ["appearance", "personality", "speechStyle", "background", "notes"] as const;
const IDENTITY_FIELDS = ["age", "gender", "pronouns", "species"] as const;

/** After a failed attempt, wait this long before trying again. */
export const PENDING_GENERATION_RETRY_MS = 10 * 60 * 1000;
/** Give up retrying automatically after this many failures (the sheet shows the error). */
export const PENDING_GENERATION_MAX_ATTEMPTS = 5;

/** The empty fields a queued generation should fill; filled ones are kept, as with the button. */
export function fieldsToGenerate(character: PlayerCharacter): Array<keyof PlayerCharacterDraft> {
	return [...DETAIL_FIELDS, ...IDENTITY_FIELDS].filter((field) => !(character[field] ?? "").trim());
}

/** Whether a queued sheet should be generated now. */
export function isDueForGeneration(character: PlayerCharacter, now = Date.now()) {
	const pending = character.pendingGeneration;
	if (!pending || (character.scope ?? "library") !== "library") return false;
	const attempts = pending.attempts ?? 0;
	if (attempts >= PENDING_GENERATION_MAX_ATTEMPTS) return false;
	const last = pending.lastAttemptAt ? new Date(pending.lastAttemptAt).getTime() : 0;
	return !attempts || now - last >= PENDING_GENERATION_RETRY_MS;
}

const inProgress = new Set<string>();

/**
 * Generates every queued sheet that is due, one at a time, with the app's own
 * character generator, and saves each result (or failure). Returns how many finished.
 */
export async function runPendingCharacterGenerations(options: {
	characters: PlayerCharacter[];
	generate: (universeId: string, fields: Array<keyof PlayerCharacterDraft>, existing: PlayerCharacter) => Promise<Partial<PlayerCharacterDraft>>;
	settle: (id: string, outcome: { patch: Partial<PlayerCharacterDraft> } | { error: string }) => Promise<void>;
	now?: number;
}) {
	let finished = 0;
	for (const character of options.characters) {
		if (!isDueForGeneration(character, options.now) || inProgress.has(character.id)) continue;
		inProgress.add(character.id);
		try {
			const fields = fieldsToGenerate(character);
			const patch = fields.length ? await options.generate(character.universeId, fields, character) : {};
			await options.settle(character.id, { patch });
			finished += 1;
		} catch (error) {
			await options.settle(character.id, { error: error instanceof Error ? error.message : "Generation failed." }).catch(() => undefined);
		} finally {
			inProgress.delete(character.id);
		}
	}
	return finished;
}
