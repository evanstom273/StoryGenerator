import { describe, expect, it } from "vitest";
import { buildStoryChatContext } from "../ai/contextBuilder";
import type { PlayerCharacter, Story, Universe } from "../../types/models";

const NOW = "2026-01-01T00:00:00.000Z";
const universe: Universe = {
	id: "u1",
	name: "Brooklyn 99",
	description: "A precinct comedy.",
	wikiUrl: "",
	importedLore: [],
	importedCharacters: [],
	importedLocations: [],
	importedRelationships: [],
	createdAt: NOW,
};
const playerCharacter: PlayerCharacter = {
	id: "pc-jamie",
	name: "Jamie Diaz",
	aliases: [],
	age: "15",
	gender: "Male",
	species: "Human",
	pronouns: "he/him",
	appearance: "",
	personality: "Warm, curious.",
	background: "Raised by his parents, Jason and Rosa.",
	goals: "",
	notes: "",
	universeId: "u1",
	createdAt: NOW,
};
const story = (adultContentMode: Story["adultContentMode"]): Story => ({
	id: "s1",
	title: "The Upstate Diaz",
	universeId: "u1",
	playerCharacterId: "pc-jamie",
	currentSummary: "",
	adultContentMode,
	createdAt: NOW,
	updatedAt: NOW,
});

function build(providerType: "gemini" | "anthropic", mode: Story["adultContentMode"]) {
	return buildStoryChatContext({
		universe,
		story: story(mode),
		playerCharacter,
		imports: [],
		recentMessages: [],
		latestUserMessage: "I head downstairs for breakfast.",
		providerType,
	});
}

/** The only allowed differences: Claude is told to keep the story's voice where Gemini is told not to copy itself. */
const LENGTH_LINES = /^(?:Length: you judge it|Scene depth:|Light interaction:|Major scene:|Standard scene:).*\n?/gm;
const withoutVoiceRules = (messages: ReturnType<typeof build>) =>
	messages.map((m) => ({
		...m,
		content: m.content
			.replace(LENGTH_LINES, "")
			.replace(/\n{2,}/g, "\n")
			.replace(/^- (?:This story already has a narrative voice|Earlier replies and story memory record).*$/m, "[voice]")
			.replace(/^- Let conversation sound like conversation.*$/m, "[conversation]")
			.replace(/^Choose who reacts from context: .*$/m, "[who reacts]")
			.replace(/^Writing reminder: .*$/m, "[reminder]"),
	}));

describe("Claude and Gemini receive the same story prompt", () => {
	it("lets Claude judge the length of a reply instead of giving it a target", () => {
		const inRoom = (providerType: "gemini" | "anthropic", latestUserMessage: string) =>
			buildStoryChatContext({ universe, story: story("standard"), playerCharacter, imports: [], recentMessages: [], latestUserMessage, providerType }).map((m) => m.content).join("\n");
		const claude = inRoom("anthropic", '"Urgh..."');
		expect(claude).toContain("Length: you judge it");
		expect(claude).toContain("roughly 30-120 words");
		expect(claude).toContain("A groan, a word or a small gesture usually needs only one or two people");
		expect(claude).toContain("never length");
		expect(claude).not.toMatch(/Target length: \d+-\d+ words/);
		expect(claude).not.toContain("narration as full");
		const gemini = inRoom("gemini", '"Urgh..."');
		expect(gemini).toMatch(/Target length: \d+-\d+ words/);
		expect(gemini).not.toContain("Length: you judge it");
	});

	it("lets Claude's characters cope their own way and stay silent", () => {
		const claude = build("anthropic", "standard").map((m) => m.content).join("\n");
		const gemini = build("gemini", "standard").map((m) => m.content).join("\n");
		expect(claude).toContain("make a joke that is truly theirs");
		expect(claude).toContain("usually one person shows it while the others hold steady");
		expect(claude).not.toContain("what this costs them");
		expect(claude).not.toContain("do not reach for jokes");
		expect(claude).toContain("The rest can stay silent this time");
		expect(claude).not.toContain("comic characters still react");
		expect(gemini).toContain("comic characters still react");
		expect(gemini).not.toContain("a joke that is truly theirs");
	});

	it("asks Claude to carry on the story's voice, and leaves Gemini's prompt alone", () => {
		const claude = build("anthropic", "standard").map((m) => m.content).join("\n");
		const gemini = build("gemini", "standard").map((m) => m.content).join("\n");
		expect(claude).toContain("Carry it on as the same author");
		expect(claude).toContain("a shaken person does not snap back to banter");
		expect(claude).not.toContain("not a style to copy");
		expect(claude).not.toContain("without imitating previous phrasing");
		expect(claude).toContain("in fewer, fuller turns");
		expect(claude).toContain("not a ping-pong of one-line replies");
		expect(claude).not.toContain("short answers, plain questions");
		expect(gemini).toContain("short answers, plain questions");
		expect(gemini).not.toContain("fuller turns");
		expect(gemini).toContain("not a style to copy");
		expect(gemini).toContain("without imitating previous phrasing");
		expect(gemini).not.toContain("Carry it on as the same author");
	});

	it.each(["standard", "mature_non_graphic"] as const)("is otherwise identical in %s mode", (mode) => {
		expect(withoutVoiceRules(build("anthropic", mode))).toEqual(withoutVoiceRules(build("gemini", mode)));
	});

	it("differs only in the provider capability line in explicit mode", () => {
		const gemini = withoutVoiceRules(build("gemini", "explicit_consensual_adults")).map((message) => message.content).join("\n");
		const claude = withoutVoiceRules(build("anthropic", "explicit_consensual_adults")).map((message) => message.content).join("\n");
		const geminiLines = gemini.split("\n");
		const claudeLines = claude.split("\n");
		const differing = geminiLines.filter((line, index) => line !== claudeLines[index]);
		expect(geminiLines).toHaveLength(claudeLines.length);
		expect(differing.length).toBeGreaterThan(0);
		expect(differing.every((line) => /provider capability/i.test(line))).toBe(true);
	});
});
