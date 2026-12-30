import { describe, expect, it } from "vitest";
import type { StoryExportBundle, StoryMessage } from "../../types/models";
import { buildScreenplay, listScreenplayChapters, serializeScreenplayFountain } from "../screenplay";
import { serializeScreenplayPdf } from "../screenplayPdf";
import { firstToThirdPerson, resolvePronouns } from "../screenplayText";

let clock = 0;
function message(role: StoryMessage["role"], content: string, extra: Partial<StoryMessage> = {}): StoryMessage {
	clock += 1;
	return { id: `m${clock}`, storyId: "s", role, content, timestamp: `2026-01-01T00:00:00.${String(clock).padStart(3, "0")}Z`, ...extra };
}
const director = (content: string) => message("user", content, { speakerName: "Director", speakerType: "director" });
const player = (content: string) => message("user", content, { speakerName: "Sam", speakerType: "player" });
const scene = (content: string) => message("assistant", content, { speakerType: "canon" });

function bundle(messages: StoryMessage[]): StoryExportBundle {
	const now = "2026-01-01T00:00:00.000Z";
	return {
		exportedAt: now,
		story: { id: "s", title: "The Bakery", universeId: "u", playerCharacterId: "p", createdAt: now, updatedAt: now },
		universe: { id: "u", name: "Harlow Street", description: "", wikiUrl: "", createdAt: now, updatedAt: now },
		playerCharacter: { id: "p", name: "Sam", age: "15", gender: "Male", species: "Human", pronouns: "he/him", appearance: "", personality: "", background: "", goals: "", notes: "", createdAt: now, updatedAt: now },
		messages,
		storyIndex: {
			storyId: "s", chapterSummaries: [], relationships: [], indexedMessageCount: 0, updatedAt: now,
			characters: [{ id: "c1", canonicalName: "Nora Harlow", aliases: ["Nora"], pronouns: "she/her", description: "", status: "", developments: [], provenance: [], updatedAt: now }],
			locations: [{
				id: "l1", name: "Harlow House", aliases: ["home"], kind: "home", description: "", associations: [], status: "current", developments: [], provenance: [], updatedAt: now,
				rooms: ["Kitchen", "Rear Patio", "Sam's Bedroom", "Nora's Bedroom"].map((name) => ({ id: name, name, aliases: [], description: "", moments: [], developments: [], provenance: [], updatedAt: now })),
			}],
		},
	} as StoryExportBundle;
}

const story = () => bundle([
	message("user", "*Chapter I.*"),
	director("*It's a quiet morning. Nora is in the kitchen. SECRETNOTE.*"),
	message("user", "Nora stole the recipe.", { speakerName: "Secret", speakerType: "author", authorDirective: { kind: "secret" } }),
	scene('Narrator: *The oven ticks by the patio doors.*\n\nNora: *She waves.* "You\'re up," *she says.* "Sit. It\'s *warm*." *She pulls the tray out, burns her thumb, and pretends in front of everybody that she did not.*'),
	player('*I sit by her and grab a roll.* "Morning, Mum."'),
	message("system", "Money: something"),
	player("*The whole day passes. It's now 7pm.*"),
	scene("Narrator: *The shop is dark.*"),
	message("user", "*End of Chapter I.*"),
	message("user", "*Chapter I.*"),
	scene('Nora: "Again."'),
	message("user", "*The End.*"),
]);

describe("screenplay", () => {
	it("writes scenes, cues, directions and lines", () => {
		const text = serializeScreenplayFountain(buildScreenplay(story()));
		expect(text).toContain("INT. HARLOW HOUSE - KITCHEN - MORNING");
		expect(text).toContain("NORA\n(waves)\nYou're up. Sit. It's warm.");
		expect(text).toContain("Nora pulls the tray out");
		expect(text).toContain("SAM\n(sits by her and grabs a roll)\nMorning, Mum.");
		expect(text).toContain("INT. HARLOW HOUSE - EVENING");
		expect(text).toContain("> THE END <");
		expect(text).toContain("Cast: Nora, Sam");
		expect(text).not.toContain("*");
	});

	it("leaves out notes, secrets and system entries", () => {
		const text = serializeScreenplayFountain(buildScreenplay(story()));
		for (const hidden of ["SECRETNOTE", "stole the recipe", "Money:", "whole day passes"]) expect(text).not.toContain(hidden);
	});

	it("keeps two chapters with the same number apart", () => {
		expect(listScreenplayChapters(story()).map((chapter) => chapter.label)).toEqual(["Chapter I", "Chapter I"]);
		const second = buildScreenplay(story(), { chapterIndex: 1 });
		expect(second.elements.filter((element) => element.type === "dialogue").map((element) => element.text)).toEqual(["Again."]);
	});

	it("turns the player's own actions into third person", () => {
		const he = resolvePronouns("he/him");
		expect(firstToThirdPerson("I hide the letter behind me. I'm shaking, my hands cold.", "Sam", he)).toBe("Sam hides the letter behind him. He is shaking, his hands cold.");
		expect(firstToThirdPerson("I hug Mum, then grab a glass, and wait.", "Sam", he)).toBe("Sam hugs Mum, then grabs a glass, and waits.");
		expect(firstToThirdPerson('I read it. It says "I love you, my son".', "Sam", he)).toBe('Sam reads it. It says "I love you, my son".');
		expect(firstToThirdPerson("I walked in. I sit.", "Alex", resolvePronouns("they/them"))).toBe("Alex walked in. They sit.");
		expect(firstToThirdPerson("I can't stop. I try to sit and talk.", "Sam", he)).toBe("Sam can't stop. He tries to sit and talk.");
	});

	const script = (...messages: StoryMessage[]) => {
		const input = bundle([message("user", "*Chapter I.*"), director("*Morning. Nora is in the kitchen.*"), ...messages.map((item) => message(item.role, item.content, { speakerName: item.speakerName, speakerType: item.speakerType }))]);
		input.storyIndex!.characters[0]!.aliases.push("Mum");
		return serializeScreenplayFountain(buildScreenplay(input));
	};

	it("cuts to somebody in another room, and marks a voice from there as off screen", () => {
		const text = script(
			scene("Narrator: *Upstairs, Sam is flat out, one arm hanging off the bed. Downstairs, Nora butters toast.*"),
			player('"Is there jam?" *I call down, laughing.*'),
			scene('Nora: "There might be."'),
			player('*I come downstairs and sit.* "Morning."'),
		);
		expect(text.match(/^INT\..*$/gm)).toEqual(["INT. HARLOW HOUSE - KITCHEN - MORNING", "INT. HARLOW HOUSE - SAM'S BEDROOM - MORNING", "INT. HARLOW HOUSE - KITCHEN - MORNING"]);
		expect(text).toContain("SAM (O.S.)\n");
		expect(text).toMatch(/SAM\n(?:\(.*\)\n)?Morning\./);
	});

	it("follows the player into another room, but not when they only lift their head", () => {
		const text = script(scene('Nora: "Post\'s here."'), player('*I lift my head to look into the bedroom.* "Really?"'), player("*I walk out to the rear patio.*"), player('"Found it."'));
		expect(text.match(/^(?:INT|EXT)\..*$/gm)).toEqual(["INT. HARLOW HOUSE - KITCHEN - MORNING", "EXT. HARLOW HOUSE - REAR PATIO - MORNING"]);
	});

	it("names parents in directions but not in speech", () => {
		const text = script(scene('Nora: "Bye."'), player('*I sit down and watch Mum leave.* "Bye, Mum."'));
		expect(text).toMatch(/watch(?:es)? Nora leave/);
		expect(text).toContain("Bye, Mum.");
	});

	it("only shows an action once when the reply plays it out", () => {
		const played = script(player('"I am a genius." *Nora snorts.*'), scene('Nora: *She snorts into her tea.* "Are you."'));
		expect(played.match(/snorts/g)).toHaveLength(1);
		const kept = script(player('"I am a genius." *Nora snorts.*'), scene('Nora: "Are you."'));
		expect(kept).toContain("Nora snorts.");
	});

	it("makes a PDF", () => {
		const bytes = new Uint8Array(serializeScreenplayPdf(buildScreenplay(story())));
		expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe("%PDF-");
	});
});
