import { describe, expect, it } from "vitest";
import { handleMcpPost } from "../../../worker/mcp/rpc";
import type { StoryData } from "../../../worker/mcp/storyData";
import { createStoryEngineTools, splitChapters } from "../../../worker/mcp/tools";
import { APP_VERSION } from "../../app/versioning/version";
import type { PlayerCharacter, Story, StoryIndex, StoryMessage, Universe } from "../../types/models";

const NOW = "2026-12-06T16:00:00.000Z";

const universe: Universe = {
	id: "b99", name: "Brooklyn 99", description: "Precinct comedy", wikiUrl: "", mode: "referenced",
	importedLore: [], importedCharacters: [], importedLocations: [], importedRelationships: [], createdAt: NOW,
};
const sheet = (id: string, concept: string): PlayerCharacter => ({
	id, name: "Jamie Peralta", age: "15", gender: "Male", species: "Human", pronouns: "he/him",
	characterConcept: concept, appearance: "", personality: "", background: "", goals: "", notes: "",
	universeId: "b99", scope: "library", createdAt: NOW,
});
const marine = sheet("jp-marine", "Jake and Amy's son. Serves as a marine.");
const singer = sheet("jp-singer", "Jake and Amy's son. Sings in Tyler's band.");
const story: Story = {
	id: "s1", title: "A Measure of Instinct", universeId: "b99", playerCharacterId: "jp-singer",
	currentSummary: "", createdAt: NOW, updatedAt: NOW,
};
const msg = (id: string, minute: number, extra: Partial<StoryMessage>): StoryMessage => ({
	id, storyId: "s1", role: "user", content: "", timestamp: `2026-12-06T16:${String(minute).padStart(2, "0")}:00.000Z`, ...extra,
});
const messages: StoryMessage[] = [
	msg("m1", 0, { role: "system", content: "Chapter I.", chapterBoundary: { kind: "start", label: "Chapter I" } }),
	msg("m2", 1, { speakerType: "director", content: "Director: *Breakfast at the Peraltas.*" }),
	msg("m3", 2, { role: "assistant", content: 'Jake: "Waffles!"' }),
	msg("m4", 3, { role: "system", content: "Chapter II.", chapterBoundary: { kind: "start", label: "Chapter II" } }),
	msg("m5", 4, { speakerType: "player", speakerName: "Jamie", content: 'Jamie: "Want me to stop?"' }),
	msg("m6", 5, { role: "assistant", content: 'Alara: "Not made of glass."', editedAt: NOW }),
];
const index: StoryIndex = {
	storyId: "s1", indexedMessageCount: 6, updatedAt: NOW,
	chapterSummaries: [{ chapterId: "c1", chapterLabel: "Chapter I", summary: "Breakfast chaos.", sourceMessageIds: [], lastIndexedMessageId: "m3", updatedAt: NOW }],
	characters: [{ id: "jake", canonicalName: "Jake Peralta", aliases: ["Dad"], description: "Detective", status: "Hungry", developments: ["Made waffles"], provenance: [], updatedAt: NOW }],
	relationships: [],
};

function memoryData() {
	const stores: Record<string, Map<string, unknown>> = {
		universes: new Map([[universe.id, universe]]),
		playerCharacters: new Map([[marine.id, marine], [singer.id, singer]]),
		stories: new Map([[story.id, story]]),
		messages: new Map(messages.map((m) => [m.id, m])),
		storyIndexes: new Map([[index.storyId, index]]),
	};
	const writes: Array<{ store: string; id: string }> = [];
	const data: StoryData = {
		list: async <T,>(store: string) => [...(stores[store]?.values() ?? [])] as T[],
		get: async <T,>(store: string, id: string) => (stores[store]?.get(id) as T) ?? null,
		storyMessages: async <T,>(storyId: string) => [...stores.messages!.values()].filter((m) => (m as StoryMessage).storyId === storyId) as T[],
		put: async (store, id, record) => {
			(stores[store] ??= new Map()).set(id, record);
			writes.push({ store, id });
		},
	};
	return { data, writes, stores };
}

const DOC = "# StoryEngine design\nIntro\n## Story Index\nIndex details here.\n## Auto-backup\nBackups.";

async function call(access: "read" | "edit", name: string, args: Record<string, unknown> = {}, data = memoryData().data) {
	const tools = createStoryEngineTools({ data, access, designDocument: DOC });
	return (await tools.call(name, args))!;
}

describe("AI connection tools", () => {
	it("lists only read tools for Look only, all marked read-only", () => {
		const read = createStoryEngineTools({ data: memoryData().data, access: "read", designDocument: DOC }).tools();
		expect(read.map((t) => t.name)).not.toContain("create_character");
		expect(read.every((t) => t.annotations.readOnlyHint === true)).toBe(true);
		const edit = createStoryEngineTools({ data: memoryData().data, access: "edit", designDocument: DOC }).tools();
		expect(edit.find((t) => t.name === "create_character")?.annotations.readOnlyHint).toBe(false);
	});

	it("finds the right Jamie with word-by-word search", async () => {
		const result = await call("read", "search", { query: "jamie marine", type: "characters" });
		expect(result.text).toContain("jp-marine");
		expect(result.text).not.toContain("jp-singer");
	});

	it("lists a story's chapters", async () => {
		const result = await call("read", "get_story", { story: "A Measure of Instinct" });
		expect(result.text).toContain("1. Chapter I: 3 entries");
		expect(result.text).toContain("2. Chapter II: 3 entries");
	});

	it("reads the latest chapter and marks who wrote each entry", async () => {
		const result = await call("read", "read_chapter", { story: "s1" });
		expect(result.text).toContain("Chapter II (chapter 2 of 2)");
		expect(result.text).toContain("YOU — Jamie\nJamie: \"Want me to stop?\"");
		expect(result.text).toContain("STORYENGINE (edited by you)");
		const first = await call("read", "read_chapter", { story: "s1", chapter: "I" });
		expect(first.text).toContain("YOU — Director");
		expect(first.text).toContain("] STORYENGINE\nJake");
	});

	it("asks which sheet when a name is ambiguous, and gives the sheet by id", async () => {
		const ambiguous = await call("read", "get_character", { character: "Jamie Peralta" });
		expect(ambiguous.isError).toBe(true);
		expect(ambiguous.text).toContain("jp-marine");
		expect(ambiguous.text).toContain("jp-singer");
		const sheetText = (await call("read", "get_character", { character: "jp-singer" })).text;
		expect(sheetText).toContain("Sings in Tyler's band");
		expect(sheetText).toContain("Player character in: A Measure of Instinct");
	});

	it("gives the story index", async () => {
		const result = await call("read", "get_story_index", { story: "s1" });
		expect(result.text).toContain("Breakfast chaos.");
		expect(result.text).toContain("### Jake Peralta (also Dad)");
	});

	it("refuses writes on a Look only link, and creates and updates sheets with edit access", async () => {
		const memory = memoryData();
		expect((await call("read", "create_character", { universe: "Brooklyn 99", name: "Rosa" }, memory.data)).isError).toBe(true);
		const created = await call("edit", "create_character", { universe: "Brooklyn 99", name: "Ellie Peralta", age: "10" }, memory.data);
		expect(created.text).toContain("Created.");
		expect(memory.writes).toHaveLength(1);
		const id = memory.writes[0]!.id;
		expect((memory.stores.playerCharacters!.get(id) as PlayerCharacter).age).toBe("10");
		const updated = await call("edit", "update_character", { id, personality: "Loves rocks." }, memory.data);
		expect(updated.text).toContain("Updated personality");
		expect((memory.stores.playerCharacters!.get(id) as PlayerCharacter).personality).toBe("Loves rocks.");
	});

	it("queues a character for StoryEngine to generate from a concept", async () => {
		const memory = memoryData();
		expect((await call("read", "generate_character", { universe: "b99", name: "Ellie", concept: "Rock collector." }, memory.data)).isError).toBe(true);
		const queuedResult = await call("edit", "generate_character", { universe: "Brooklyn 99", name: "Ellie Peralta", concept: "Jake and Amy's youngest. Collects rocks.", pronouns: "she/her" }, memory.data);
		expect(queuedResult.text).toContain("Queued \"Ellie Peralta\"");
		const id = memory.writes[0]!.id;
		const stored = memory.stores.playerCharacters!.get(id) as PlayerCharacter;
		expect(stored.characterConcept).toBe("Jake and Amy's youngest. Collects rocks.");
		expect(stored.pronouns).toBe("she/her");
		expect(stored.pendingGeneration?.requestedBy).toBe("chatgpt");
		const sheetText = (await call("read", "get_character", { character: id }, memory.data)).text;
		expect(sheetText).toContain("Generation status: queued.");
	});

	it("serves the changelog and design document sections", async () => {
		expect((await call("read", "get_changelog")).text).toContain(`Current version: ${APP_VERSION}`);
		const section = (await call("read", "get_design_document", { section: "story index" })).text;
		expect(section).toBe("## Story Index\nIndex details here.");
	});

	it("splits a story without chapter markers into one chapter", () => {
		expect(splitChapters([messages[1]!, messages[2]!]).map((c) => c.label)).toEqual(["Whole story"]);
	});
});

describe("MCP protocol", () => {
	const dispatch = () => createStoryEngineTools({ data: memoryData().data, access: "read", designDocument: DOC });

	it("initialises with instructions and lists tools", async () => {
		const init = JSON.parse((await handleMcpPost(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18" } }), dispatch())).body!);
		expect(init.result.protocolVersion).toBe("2025-06-18");
		expect(init.result.instructions).toContain("YOU are Lyra's own turns");
		const list = JSON.parse((await handleMcpPost(JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list" }), dispatch())).body!);
		expect(list.result.tools.length).toBeGreaterThan(8);
	});

	it("answers tool calls and acknowledges notifications without a body", async () => {
		const result = JSON.parse((await handleMcpPost(JSON.stringify({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "list_universes", arguments: {} } }), dispatch())).body!);
		expect(result.result.content[0].text).toContain("Brooklyn 99 (id b99)");
		const note = await handleMcpPost(JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }), dispatch());
		expect(note.status).toBe(202);
	});
});

describe("AI connection: systems, reviews and new stories", () => {
	it("reports a story without systems plainly, and shows money, schedule, party and heat when on", async () => {
		const plain = await call("read", "get_story_systems", { story: "s1" });
		expect(plain.text).toContain("doesn't use money");

		const { data, stores } = memoryData();
		const created = await call("edit", "create_story", {
			title: "Bay Ridge",
			universe: "Brooklyn 99",
			player_character: "jp-singer",
			setup: {
				money: { currencySymbol: "$", wallets: [{ name: "Jamie Peralta", balance: 1200, isPlayer: true }], recurring: [{ wallet: "Jamie Peralta", label: "Allowance", amount: 40, schedule: { kind: "weekly", weekday: "Friday" } }], prices: [] },
				start: { weekday: "Monday" },
				rpg: { template: "modern", party: [{ name: "Jamie Peralta", attributes: { Wits: 2 }, resources: { health: 100 }, inventory: [{ name: "Phone" }] }] },
			},
		}, data);
		const id = /id (story-[^)]+)\)/.exec(created.text)![1]!;
		const systems = (await call("read", "get_story_systems", { story: id }, data)).text;
		expect(systems).toContain("$1,200");
		expect(systems).toContain("Allowance");
		expect(systems).toContain("Today in the story: Monday");
		expect(systems).toContain("Wits +2");
		expect(systems).toContain("Phone");
		expect((stores.stories!.get(id) as Story).experiments).toMatchObject({ schedule: true, sheet: true, resources: true, inventory: true });
	});

	it("sends the review guide with per-chapter turns and edited replies", async () => {
		const tools = createStoryEngineTools({ data: memoryData().data, access: "read", designDocument: DOC, reviewGuide: async () => "MY GUIDE" });
		const review = (await tools.call("review_story", { story: "s1", chapter: "II" }))!;
		expect(review.text.startsWith("MY GUIDE")).toBe(true);
		expect(review.text).toContain("1. Chapter I: 1 turn · 0 edited responses");
		expect(review.text).toContain("2. Chapter II: 1 turn · 1 edited response");
		expect(review.text).toContain("full review of chapter 2");
		const fallback = (await call("read", "review_story", { story: "s1" })).text;
		expect(fallback).toContain("Scores and rankings");
	});

	it("creates a story with its first chapter and pinned setup, and only with edit access", async () => {
		const denied = await call("read", "create_story", { title: "X", universe: "b99", player_character: "jp-singer" });
		expect(denied.isError).toBe(true);

		const { data, stores, writes } = memoryData();
		const result = await call("edit", "create_story", {
			title: "Bay Ridge",
			universe: "b99",
			player_character: "jp-singer",
			characters: ["jp-marine"],
			opening: "Jamie's first day at the new school.",
			setup: { locations: [{ name: "The Peralta house", kind: "home", description: "Three floors", associations: [], rooms: [{ name: "Jamie's room", description: "Guitars", owner: "Jamie" }] }], items: [{ name: "Jamie's guitar", owner: "Jamie", description: "Red Fender" }] },
		}, data);
		expect(result.isError).toBeFalsy();
		expect(result.text).toContain("Pinned places: The Peralta house (Jamie's room)");
		const story = [...stores.stories!.values()].find((s) => (s as Story).title === "Bay Ridge") as Story;
		expect(story).toMatchObject({ playerCharacterId: "jp-singer", importedCharacterIds: ["jp-marine"], currentSummary: "Jamie's first day at the new school.", universeIds: ["b99"] });
		expect(story.universePackSnapshot?.universe.id).toBe("b99");
		expect(story.money).toBeUndefined();
		const index = stores.storyIndexes!.get(story.id) as StoryIndex;
		expect(index.locations?.[0]).toMatchObject({ name: "The Peralta house", pinned: true });
		expect(index.items?.[0]).toMatchObject({ name: "Jamie's guitar", pinned: true });
		const marker = [...stores.messages!.values()].find((m) => (m as StoryMessage).storyId === story.id) as StoryMessage;
		expect(marker).toMatchObject({ role: "system", content: "Chapter I.", chapterBoundary: { kind: "start", label: "Chapter I" } });
		expect(writes.map((w) => w.store)).toEqual(["stories", "storyIndexes", "messages"]);
	});

	it("asks which sheet when the player character's name is ambiguous", async () => {
		const result = await call("edit", "create_story", { title: "X", universe: "b99", player_character: "Jamie Peralta" });
		expect(result.isError).toBe(true);
		expect(result.text).toContain("jp-marine");
	});
});
