import { describe, expect, it } from "vitest";
import type { PlayerCharacter, Story } from "../../types/models";
import { filterCharactersBySearch } from "../characterSearch";
import { buildMatchSnippet, scoreFieldGroups, searchLibrary, DEFAULT_LIBRARY_SEARCH_FILTERS } from "../librarySearch";

const NOW = "2026-12-05T00:00:00.000Z";
const OPENING = "Jake and Amy's son. Kind, laid-back, funny and extremely smart. Extremely close with Mac.";

function jamie(id: string, extra: string, overrides: Partial<PlayerCharacter> = {}): PlayerCharacter {
	return {
		id,
		name: "Jamie Peralta",
		age: "16",
		gender: "Male",
		species: "Human",
		pronouns: "he/him",
		characterConcept: `${OPENING} ${extra}`,
		appearance: "",
		personality: "",
		background: "",
		goals: "",
		notes: "",
		universeId: "b99",
		scope: "library",
		createdAt: NOW,
		...overrides,
	};
}

const marine = jamie("marine", "Serves as a marine and is stationed overseas.");
const wizard = jamie("wizard", "Sorted into Hufflepuff at Hogwarts.", { universeIds: ["b99", "hp"] });
const singer = jamie("singer", "Sings in Tyler's band and has epilepsy.");
const characters = [marine, wizard, singer];
const stories = [{ title: "Hashtag Sweet Sixteen", playerCharacterId: "singer" }];

describe("word-by-word matching", () => {
	it("needs every word, in any field and any order", () => {
		expect(filterCharactersBySearch(characters, "jamie marine").map((c) => c.id)).toEqual(["marine"]);
		expect(filterCharactersBySearch(characters, "hogwarts peralta").map((c) => c.id)).toEqual(["wizard"]);
		expect(filterCharactersBySearch(characters, "jamie dragon")).toEqual([]);
	});

	it("matches the titles of stories the character plays in", () => {
		expect(filterCharactersBySearch(characters, "jamie sweet sixteen", stories).map((c) => c.id)).toEqual(["singer"]);
	});

	it("keeps everything, in order, for an empty search", () => {
		expect(filterCharactersBySearch(characters, "  ")).toEqual(characters);
	});

	it("gives a whole-phrase match a bonus over scattered words", () => {
		const phrase = scoreFieldGroups("sweet sixteen", [{ values: ["Hashtag Sweet Sixteen"], weight: 10 }]);
		const scattered = scoreFieldGroups("sweet sixteen", [{ values: ["Candles for sixteen, sweet tea"], weight: 10 }]);
		expect(phrase).toBeGreaterThan(scattered);
	});
});

describe("match snippets", () => {
	it("shows the text around the distinguishing word, not the shared opening", () => {
		const snippet = buildMatchSnippet("jamie marine", [marine.characterConcept], marine.name, 20);
		expect(snippet).toBe("…Serves as a marine and is stationed overseas.");
	});

	it("returns nothing when only the name matched", () => {
		expect(buildMatchSnippet("jamie peralta", [marine.characterConcept], marine.name)).toBeNull();
	});
});

describe("library search for look-alike characters", () => {
	const context = {
		universes: [
			{ id: "b99", name: "Brooklyn 99", createdAt: NOW },
			{ id: "hp", name: "Wizarding World", createdAt: NOW },
		],
		playerCharacters: characters,
		stories: [
			{ id: "s1", title: "Hashtag Sweet Sixteen", universeId: "b99", playerCharacterId: "singer", createdAt: NOW, updatedAt: NOW },
		] as Story[],
		getUniverseById: (id: string) => ({ b99: { name: "Brooklyn 99" }, hp: { name: "Wizarding World" } })[id] as never,
		getPlayerCharacterById: (id: string) => characters.find((c) => c.id === id),
		getMessagesForStory: () => [],
		getChaptersForStory: () => [],
	};

	function search(query: string) {
		return searchLibrary({ ...DEFAULT_LIBRARY_SEARCH_FILTERS, contentType: "character", query }, context as never);
	}

	it("narrows to the right Jamie and shows what matched", () => {
		const results = search("jamie epilepsy");
		expect(results.map((result) => result.id)).toEqual(["singer"]);
		expect(results[0]!.meta).toContain("epilepsy");
		expect(results[0]!.meta).toContain("In: Hashtag Sweet Sixteen");
	});

	it("still lists every Jamie for the name alone", () => {
		expect(search("jamie peralta")).toHaveLength(3);
	});
});
