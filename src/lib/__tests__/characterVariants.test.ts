import { describe, expect, it, vi } from "vitest";
import type { PlayerCharacter, Story } from "../../types/models";
import {
	applyVariantTagEdit,
	buildLastUsedMap,
	buildLinkedCharactersMap,
	buildVariantTagBatches,
	buildVariantTagPrompt,
	characterAgeGroup,
	characterDisplayLabel,
	characterNeedsVariantTag,
	characterTagSourceHash,
	groupCharactersByName,
	parseVariantTagResponse,
	resolveCharacterAge,
} from "../characterVariants";
import { runVariantTagging } from "../characterVariantTagger";
import { updateCharacterRecord } from "../libraryRecords";

let counter = 0;
function sheet(overrides: Partial<PlayerCharacter> = {}): PlayerCharacter {
	counter += 1;
	return {
		id: `pc-${counter}`,
		name: "Jamie Peralta",
		age: "",
		gender: "Male",
		species: "Human",
		pronouns: "he/him",
		appearance: "",
		personality: "",
		background: "",
		goals: "",
		notes: "",
		universeId: "b99",
		scope: "library",
		createdAt: `2026-01-${String((counter % 28) + 1).padStart(2, "0")}T00:00:00.000Z`,
		...overrides,
	};
}

function story(overrides: Partial<Story>): Story {
	return {
		id: `story-${Math.random()}`,
		title: "A story",
		universeId: "b99",
		playerCharacterId: "",
		updatedAt: "2026-01-01T00:00:00.000Z",
		...overrides,
	} as Story;
}

describe("ages", () => {
	it("reads the age field, then the tagger's guess, then the sheet text", () => {
		expect(resolveCharacterAge(sheet({ age: "15" }))).toBe(15);
		expect(resolveCharacterAge(sheet({ age: "Mid-30s" }))).toBe(30);
		expect(resolveCharacterAge(sheet({ inferredAge: 7 }))).toBe(7);
		expect(resolveCharacterAge(sheet({ characterConcept: "Jake and Amy's 15-year-old son." }))).toBe(15);
		expect(resolveCharacterAge(sheet({ characterConcept: "Seven-year-old daughter of Jake." }))).toBe(7);
		expect(resolveCharacterAge(sheet({ characterConcept: "A toddler at Sunshine Orphanage." }))).toBe(2);
		expect(resolveCharacterAge(sheet({ characterConcept: "Kind and funny." }))).toBeUndefined();
	});

	it("puts characters into kid, teen and adult groups", () => {
		expect(characterAgeGroup(sheet({ age: "7" }))).toBe("kid");
		expect(characterAgeGroup(sheet({ age: "15" }))).toBe("teen");
		expect(characterAgeGroup(sheet({ age: "28" }))).toBe("adult");
		expect(characterAgeGroup(sheet())).toBeUndefined();
	});
});

describe("grouping and sorting", () => {
	it("collapses same names and puts the most recently used first", () => {
		const old = sheet({ id: "old" });
		const recent = sheet({ id: "recent" });
		const mac = sheet({ id: "mac", name: "Mac Peralta" });
		const lastUsed = buildLastUsedMap([
			story({ playerCharacterId: "old", updatedAt: "2026-01-01T00:00:00.000Z" }),
			story({ playerCharacterId: "recent", updatedAt: "2026-06-01T00:00:00.000Z" }),
			story({ playerCharacterId: "x", importedCharacterIds: ["mac"], updatedAt: "2026-03-01T00:00:00.000Z" }),
		]);
		const groups = groupCharactersByName([old, mac, recent], lastUsed);
		expect(groups.map((group) => group.name)).toEqual(["Jamie Peralta", "Mac Peralta"]);
		expect(groups[0]!.characters.map((character) => character.id)).toEqual(["recent", "old"]);
	});

	it("treats names case- and space-insensitively", () => {
		const groups = groupCharactersByName([sheet({ name: "Ellie  Peralta" }), sheet({ name: "ellie peralta" })], new Map());
		expect(groups).toHaveLength(1);
	});
});

describe("links", () => {
	it("shows links in both directions through the linked-character system", () => {
		const jamie = sheet({ id: "jamie", name: "Jamie Sullivan", linkedCharacterIds: ["mac", "missing"] });
		const mac = sheet({ id: "mac", name: "Mac Peralta", variantTag: "Sullivan family" });
		const map = buildLinkedCharactersMap([jamie, mac]);
		expect(map.get("jamie")?.map((character) => character.id)).toEqual(["mac"]);
		expect(map.get("mac")?.map((character) => character.id)).toEqual(["jamie"]);
		expect(characterDisplayLabel(mac)).toBe("Mac Peralta · Sullivan family");
	});
});

describe("tagging", () => {
	it("needs a tag when missing or when the sheet changed, but never replaces your own", () => {
		const untagged = sheet({ characterConcept: "Has cystic fibrosis." });
		expect(characterNeedsVariantTag(untagged)).toBe(true);
		const tagged = { ...untagged, variantTag: "Cystic fibrosis", variantTagSource: "ai" as const, variantTagHash: characterTagSourceHash(untagged) };
		expect(characterNeedsVariantTag(tagged)).toBe(false);
		expect(characterNeedsVariantTag({ ...tagged, background: "Now a marine." })).toBe(true);
		expect(characterNeedsVariantTag({ ...tagged, background: "Now a marine.", variantTagSource: "user" })).toBe(false);
		expect(characterNeedsVariantTag(sheet({ scope: "story" }))).toBe(false);
		expect(characterNeedsVariantTag(sheet({ pendingGeneration: { requestedAt: "x" } }))).toBe(false);
	});

	it("batches same-named sheets together", () => {
		const jamies = Array.from({ length: 14 }, () => sheet());
		const others = [sheet({ name: "Waffle" }), sheet({ name: "Silas Thorne" })];
		const batches = buildVariantTagBatches([...others, ...jamies], 12);
		expect(batches.map((batch) => batch.length)).toEqual([12, 2, 2]);
		expect(new Set(batches[0]!.map((character) => character.name))).toEqual(new Set(["Jamie Peralta"]));
	});

	it("asks for tags that set same-named sheets apart, avoiding ones already used", () => {
		const prompt = buildVariantTagPrompt(
			[sheet({ id: "a", characterConcept: "Has CF." }), sheet({ id: "b", characterConcept: "Secretly Spider-Man." })],
			new Map([["b99", "Brooklyn 99"]]),
			["Marine"],
		);
		expect(prompt.user).toContain('These 2 sheets all share the name "Jamie Peralta"');
		expect(prompt.user).toContain('"Marine"');
		expect(prompt.user).toContain("concept: Secretly Spider-Man.");
		expect(prompt.system).toContain("do not include their age");
	});

	it("parses the reply and ignores ids it wasn't asked about", () => {
		const parsed = parseVariantTagResponse(
			'```json\n{"tags":[{"id":"a","tag":"Cystic fibrosis.","age":16},{"id":"b","tag":" Secretly Spider-Man ","age":null},{"id":"zzz","tag":"x"},{"id":"c","tag":""}]}\n```',
			["a", "b", "c"],
		);
		expect(parsed.get("a")).toEqual({ tag: "Cystic fibrosis", age: 16 });
		expect(parsed.get("b")).toEqual({ tag: "Secretly Spider-Man" });
		expect(parsed.has("zzz")).toBe(false);
		expect(parsed.has("c")).toBe(false);
		expect(parseVariantTagResponse("not json", ["a"]).size).toBe(0);
	});

	it("runs batches, saves results with the sheet fingerprint, and stops after repeated failures", async () => {
		const a = sheet({ id: "ta", name: "Ellie Peralta" });
		const b = sheet({ id: "tb", name: "Ellie Peralta", variantTag: "Sullivan family", variantTagSource: "user" });
		const generate = vi.fn(async (batch: PlayerCharacter[], taken: string[]) => {
			expect(taken).toEqual(["Sullivan family"]);
			return new Map(batch.map((character) => [character.id, { tag: "Only daughter", age: 7 }]));
		});
		const save = vi.fn(async (results: unknown[]) => results.length);
		const result = await runVariantTagging({ characters: [a, b], generate, save });
		expect(result).toEqual({ tagged: 1, failedBatches: 0, skipped: false });
		expect(save).toHaveBeenCalledWith([{ id: "ta", tag: "Only daughter", age: 7, sourceHash: characterTagSourceHash(a) }]);

		const many = Array.from({ length: 30 }, (_, index) => sheet({ name: `Person ${index}` }));
		const failing = vi.fn(async () => {
			throw new Error("No API key");
		});
		const failed = await runVariantTagging({ characters: many, generate: failing, save });
		expect(failed.failedBatches).toBe(2);
		expect(failing).toHaveBeenCalledTimes(2);
	});
});

describe("editing the tag on the sheet", () => {
	it("marks a typed tag as yours, and clearing it hands it back to StoryEngine", () => {
		const current = { variantTag: "Marine", variantTagSource: "ai" as const, variantTagHash: "h" };
		expect(applyVariantTagEdit("Marine", current)).toEqual(current);
		expect(applyVariantTagEdit("  Ex-marine  ", current)).toEqual({ variantTag: "Ex-marine", variantTagSource: "user", variantTagHash: undefined });
		expect(applyVariantTagEdit("", current)).toEqual({ variantTag: undefined, variantTagSource: undefined, variantTagHash: undefined });
	});

	it("keeps an AI tag through ordinary edits that don't touch the tag", () => {
		const current = sheet({ variantTag: "Marine", variantTagSource: "ai", variantTagHash: "h" });
		const next = updateCharacterRecord({ ...current, background: "Changed." }, current);
		expect(next.variantTag).toBe("Marine");
		expect(next.variantTagSource).toBe("ai");
	});
});
