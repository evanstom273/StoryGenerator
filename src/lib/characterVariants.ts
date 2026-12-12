import type { PlayerCharacter, Story } from "../types/models";

/**
 * Helpers for telling apart many character sheets that share a name (38 Jamie
 * Peraltas): a short variant tag, an age group, when each was last used, the
 * sheets each is linked with, and grouping same-named sheets together.
 */

export type AgeGroup = "kid" | "teen" | "adult";

export const AGE_GROUP_LABELS: Record<AgeGroup, string> = {
	kid: "Kid",
	teen: "Teen",
	adult: "Adult",
};

/** Words for the young ages that sheets tend to spell out. */
const WORD_AGES: Record<string, number> = {
	one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9,
	ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15,
	sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19,
};

function ageFromText(text: string): number | undefined {
	const lower = text.toLowerCase();
	const numeric = lower.match(/\b(\d{1,2})[\s-]*(?:year|yr)s?[\s-]*old\b/);
	if (numeric) return Number(numeric[1]);
	const worded = lower.match(
		/\b(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen)[\s-]*(?:year|yr)s?[\s-]*old\b/,
	);
	if (worded) return WORD_AGES[worded[1]!];
	if (/\b(baby|infant|toddler)\b/.test(lower)) return 2;
	return undefined;
}

/** A best-effort age in years: the age field, then the tagger's guess, then the sheet's own text. */
export function resolveCharacterAge(character: PlayerCharacter): number | undefined {
	const field = (character.age ?? "").trim();
	const fieldNumber = field.match(/\d{1,3}/);
	if (fieldNumber) return Number(fieldNumber[0]);
	if (field) {
		const fromField = ageFromText(`${field} years old`) ?? ageFromText(field);
		if (fromField !== undefined) return fromField;
	}
	if (typeof character.inferredAge === "number" && Number.isFinite(character.inferredAge)) {
		return character.inferredAge;
	}
	return ageFromText(
		[character.characterConcept, character.background, character.personality].filter(Boolean).join(" "),
	);
}

export function ageGroupForAge(age: number | undefined): AgeGroup | undefined {
	if (age === undefined) return undefined;
	if (age < 13) return "kid";
	if (age < 20) return "teen";
	return "adult";
}

export function characterAgeGroup(character: PlayerCharacter): AgeGroup | undefined {
	return ageGroupForAge(resolveCharacterAge(character));
}

/** When each character was last used: the latest update of any story they play or appear in. */
export function buildLastUsedMap(
	stories: readonly Pick<Story, "playerCharacterId" | "importedCharacterIds" | "updatedAt">[],
): Map<string, number> {
	const lastUsed = new Map<string, number>();
	const bump = (id: string | undefined, time: number) => {
		if (!id) return;
		if ((lastUsed.get(id) ?? 0) < time) lastUsed.set(id, time);
	};
	for (const story of stories) {
		const time = new Date(story.updatedAt).getTime() || 0;
		bump(story.playerCharacterId, time);
		for (const id of story.importedCharacterIds ?? []) bump(id, time);
	}
	return lastUsed;
}

/** Story titles each character plays in (as the player character), newest first. */
export function buildStoryTitlesMap(
	stories: readonly Pick<Story, "title" | "playerCharacterId" | "updatedAt">[],
): Map<string, string[]> {
	const sorted = [...stories].sort(
		(a, b) => (new Date(b.updatedAt).getTime() || 0) - (new Date(a.updatedAt).getTime() || 0),
	);
	const titles = new Map<string, string[]>();
	for (const story of sorted) {
		if (!story.playerCharacterId) continue;
		const list = titles.get(story.playerCharacterId) ?? [];
		list.push(story.title);
		titles.set(story.playerCharacterId, list);
	}
	return titles;
}

/** Linked sheets in both directions, through the existing linked-character system. */
export function buildLinkedCharactersMap(
	characters: readonly PlayerCharacter[],
): Map<string, PlayerCharacter[]> {
	const byId = new Map(characters.map((character) => [character.id, character]));
	const links = new Map<string, Set<string>>();
	const add = (from: string, to: string) => {
		if (from === to || !byId.has(from) || !byId.has(to)) return;
		const set = links.get(from) ?? new Set<string>();
		set.add(to);
		links.set(from, set);
	};
	for (const character of characters) {
		for (const id of character.linkedCharacterIds ?? []) {
			add(character.id, id);
			add(id, character.id);
		}
	}
	const result = new Map<string, PlayerCharacter[]>();
	for (const [id, set] of links) {
		result.set(
			id,
			[...set].map((linkedId) => byId.get(linkedId)!).sort((a, b) => a.name.localeCompare(b.name)),
		);
	}
	return result;
}

/** "Mac Peralta · Sullivan family" when the sheet has a tag. */
export function characterDisplayLabel(character: Pick<PlayerCharacter, "name" | "variantTag">): string {
	const tag = character.variantTag?.trim();
	return tag ? `${character.name} · ${tag}` : character.name;
}

export type CharacterNameGroup = {
	key: string;
	name: string;
	characters: PlayerCharacter[];
	lastUsed: number;
};

export function normalizeCharacterName(name: string): string {
	return name.trim().replace(/\s+/g, " ").toLocaleLowerCase();
}

export type CharacterSortMode = "recent" | "created" | "alpha";

function createdTime(character: PlayerCharacter): number {
	return new Date(character.createdAt).getTime() || 0;
}

/**
 * Groups sheets with the same name. Within a group, and between groups, the most
 * recently used come first (by default), falling back to the newest sheet.
 */
export function groupCharactersByName(
	characters: readonly PlayerCharacter[],
	lastUsed: ReadonlyMap<string, number>,
	sort: CharacterSortMode = "recent",
): CharacterNameGroup[] {
	const memberScore = (character: PlayerCharacter) =>
		sort === "recent" ? Math.max(lastUsed.get(character.id) ?? 0, 0) : 0;
	const compareMembers = (a: PlayerCharacter, b: PlayerCharacter) =>
		memberScore(b) - memberScore(a) || createdTime(b) - createdTime(a);

	const groups = new Map<string, CharacterNameGroup>();
	for (const character of characters) {
		const key = normalizeCharacterName(character.name) || character.id;
		const group = groups.get(key) ?? { key, name: character.name.trim() || "Unnamed", characters: [], lastUsed: 0 };
		group.characters.push(character);
		groups.set(key, group);
	}
	const list = [...groups.values()];
	for (const group of list) {
		group.characters.sort(compareMembers);
		group.lastUsed = Math.max(0, ...group.characters.map((character) => lastUsed.get(character.id) ?? 0));
	}
	const newest = (group: CharacterNameGroup) => Math.max(...group.characters.map(createdTime));
	list.sort((a, b) => {
		if (sort === "alpha") return a.name.localeCompare(b.name);
		if (sort === "recent") {
			const byUse = b.lastUsed - a.lastUsed;
			if (byUse) return byUse;
		}
		return newest(b) - newest(a) || a.name.localeCompare(b.name);
	});
	return list;
}

// ---------------------------------------------------------------------------
// Tagging
// ---------------------------------------------------------------------------

/** Fields the tag is written from; a change to any of them refreshes an AI tag. */
function tagSourceText(character: PlayerCharacter): string {
	return [
		character.name,
		character.age,
		character.gender,
		character.species,
		character.characterConcept,
		character.personality,
		character.background,
		character.notes,
		...(character.knownTies ?? []),
	]
		.map((value) => (value ?? "").trim())
		.join("␞");
}

/** A short, stable fingerprint of the sheet text (FNV-1a). */
export function characterTagSourceHash(character: PlayerCharacter): string {
	const text = tagSourceText(character);
	let hash = 0x811c9dc5;
	for (let index = 0; index < text.length; index += 1) {
		hash ^= text.charCodeAt(index);
		hash = Math.imul(hash, 0x01000193);
	}
	return (hash >>> 0).toString(36);
}

/** Whether a sheet should get a fresh AI tag. Tags you wrote yourself are never replaced. */
export function characterNeedsVariantTag(character: PlayerCharacter): boolean {
	if ((character.scope ?? "library") !== "library") return false;
	if (character.pendingGeneration) return false;
	if (character.variantTagSource === "user") return false;
	if (!character.name.trim()) return false;
	if (!character.variantTag?.trim()) return true;
	return character.variantTagHash !== characterTagSourceHash(character);
}

export const VARIANT_TAG_MAX_LENGTH = 40;
export const VARIANT_TAG_BATCH_SIZE = 12;

/**
 * Batches for the tagger: same-named sheets go together so the AI can see what
 * makes each one different, split into chunks of at most `size`.
 */
export function buildVariantTagBatches(
	characters: readonly PlayerCharacter[],
	size = VARIANT_TAG_BATCH_SIZE,
): PlayerCharacter[][] {
	const groups = groupCharactersByName(characters, new Map(), "alpha");
	const batches: PlayerCharacter[][] = [];
	let singles: PlayerCharacter[] = [];
	for (const group of groups) {
		if (group.characters.length === 1) {
			singles.push(group.characters[0]!);
			if (singles.length >= size) {
				batches.push(singles);
				singles = [];
			}
			continue;
		}
		for (let index = 0; index < group.characters.length; index += size) {
			batches.push(group.characters.slice(index, index + size));
		}
	}
	if (singles.length) batches.push(singles);
	return batches;
}

function clip(value: string | undefined, max: number): string {
	const text = (value ?? "").replace(/\s+/g, " ").trim();
	return text.length > max ? `${text.slice(0, max)}…` : text;
}

export function buildVariantTagPrompt(
	batch: readonly PlayerCharacter[],
	universeNames: ReadonlyMap<string, string>,
	/** Tags already used by other same-named sheets, so new ones don't repeat them. */
	takenTags: readonly string[] = [],
) {
	const system = [
		"You label character sheets so the user can tell apart many versions of the same character.",
		"For each sheet, write a tag of 1 to 4 words (at most 32 characters) saying what makes THIS version different from other sheets with the same name: a condition, a secret identity, a job, a family situation or the premise.",
		"Examples: \"Cystic fibrosis\", \"Secretly Spider-Man\", \"Marine\", \"Single dad to Lyra\", \"Deaf, signs\", \"Autistic, non-verbal\", \"Stepson, Sullivan family\", \"Jamie Bennett's cousin\".",
		"Do not repeat the character's name, do not include their age (it is shown separately), and do not use generic traits like kind, funny or smart, because nearly every sheet has them.",
		"If a sheet has nothing distinctive, use its family role, e.g. \"Eldest of three\" or \"Only daughter\".",
		"Also give your best estimate of the character's age in years as a number, or null if the sheet gives no clue.",
		"Reply with JSON only: {\"tags\":[{\"id\":\"<sheet id>\",\"tag\":\"<tag>\",\"age\":<number or null>}]} with one entry per sheet.",
	].join("\n");

	const sheets = batch
		.map((character) =>
			[
				`id: ${character.id}`,
				`name: ${character.name}`,
				character.age?.trim() ? `age: ${character.age.trim()}` : "",
				`universe: ${universeNames.get(character.universeId) ?? "Unknown"}`,
				character.characterConcept?.trim() ? `concept: ${clip(character.characterConcept, 600)}` : "",
				character.background?.trim() ? `background: ${clip(character.background, 500)}` : "",
				character.notes?.trim() ? `notes: ${clip(character.notes, 300)}` : "",
				character.knownTies?.length ? `ties: ${clip(character.knownTies.join("; "), 200)}` : "",
			]
				.filter(Boolean)
				.join("\n"),
		)
		.join("\n\n---\n\n");

	const sameName = batch.length > 1 && new Set(batch.map((character) => normalizeCharacterName(character.name))).size === 1;
	const user = [
		sameName
			? `These ${batch.length} sheets all share the name "${batch[0]!.name.trim()}". Give each a tag that sets it apart from the others.`
			: "Tag each of these sheets.",
		takenTags.length
			? `Other sheets with this name are already tagged: ${takenTags.map((tag) => `"${tag}"`).join(", ")}. Don't reuse those tags.`
			: "",
		"",
		sheets,
	]
		.filter((line, index) => line || index > 1)
		.join("\n");

	return { system, user };
}

export type ParsedVariantTag = { tag: string; age?: number };

/** Reads the tagger's JSON; ignores ids that were not asked for and tags that are empty. */
export function parseVariantTagResponse(
	text: string,
	expectedIds: readonly string[],
): Map<string, ParsedVariantTag> {
	const result = new Map<string, ParsedVariantTag>();
	const start = text.indexOf("{");
	const end = text.lastIndexOf("}");
	if (start < 0 || end <= start) return result;
	let parsed: unknown;
	try {
		parsed = JSON.parse(text.slice(start, end + 1));
	} catch {
		return result;
	}
	const entries = (parsed as { tags?: unknown })?.tags;
	if (!Array.isArray(entries)) return result;
	const expected = new Set(expectedIds);
	for (const entry of entries) {
		if (!entry || typeof entry !== "object") continue;
		const { id, tag, age } = entry as { id?: unknown; tag?: unknown; age?: unknown };
		if (typeof id !== "string" || !expected.has(id) || typeof tag !== "string") continue;
		const cleaned = tag.replace(/^["'\s]+|["'\s.]+$/g, "").replace(/\s+/g, " ").slice(0, VARIANT_TAG_MAX_LENGTH).trim();
		if (!cleaned) continue;
		const ageNumber = typeof age === "number" ? age : typeof age === "string" ? Number(age) : NaN;
		result.set(id, {
			tag: cleaned,
			...(Number.isFinite(ageNumber) && ageNumber >= 0 && ageNumber < 200 ? { age: Math.round(ageNumber) } : {}),
		});
	}
	return result;
}

/** What a tag edit on the sheet form does to the stored tag fields. */
export function applyVariantTagEdit(
	edited: string,
	current: Pick<PlayerCharacter, "variantTag" | "variantTagSource" | "variantTagHash">,
): Pick<PlayerCharacter, "variantTag" | "variantTagSource" | "variantTagHash"> {
	const next = edited.replace(/\s+/g, " ").trim().slice(0, VARIANT_TAG_MAX_LENGTH);
	if (next === (current.variantTag ?? "").trim()) {
		return {
			variantTag: current.variantTag,
			variantTagSource: current.variantTagSource,
			variantTagHash: current.variantTagHash,
		};
	}
	// Clearing the tag hands it back to StoryEngine to write again.
	if (!next) return { variantTag: undefined, variantTagSource: undefined, variantTagHash: undefined };
	return { variantTag: next, variantTagSource: "user", variantTagHash: undefined };
}
