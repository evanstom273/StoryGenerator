import { describe, expect, it } from "vitest";
import {
	countPresentNonPlayerSpeakers,
	formatResolvedParticipationPrompt,
	RECENT_PRESENCE_REPLY_WINDOW,
	resolveSceneParticipants,
} from "../index";
import { getSceneWordTarget, inferSceneDepth, latestAssistantContent } from "../../ai/sceneSizing";

const PLAYER = { canonicalName: "Silas Thorne", aliases: ["Silas Thorne", "Silas"] };

const reply = (content: string) => ({ role: "assistant" as const, content });
const turn = (content: string) => ({ role: "user" as const, content });

// Shaped like "Peekaboo!": Charles speaks in the first reply, then the model drops him.
const peekabooMessages = [
	turn("*Jake, Amy, Rosa, Terry, Charles and Holt are all there, laughing.*"),
	reply(
		[
			'Jake: "It was a tactical manoeuvre!"',
			'Amy: "You landed on a pigeon."',
			'Charles: "And yet, remarkably graceful!"',
			'Terry: "Terry knows agility."',
			'Rosa: "The pigeon stared into your soul."',
			'Holt: "Indeed."',
		].join("\n\n"),
	),
	turn("*The lights go out.*"),
	reply(['Amy: "What was that?"', 'Jake: "Got you."', 'Terry: "Did a breaker blow?"'].join("\n\n")),
	turn("*White Rabbit plays over the speakers.*"),
	reply(['Jake: "No, no, no."', 'Rosa: "You know who used that song."', 'Holt: "Weapons ready."'].join("\n\n")),
	turn('"Ah, ze ninety-nine..."'),
	reply(['Jake: "Thorne."', 'Rosa: "He faked it."', 'Amy: "Lines are dead."', 'Holt: "Identify yourself."'].join("\n\n")),
];

describe("quiet cast presence", () => {
	it("keeps a character who went quiet in the scene instead of dropping them after one reply", () => {
		const participants = resolveSceneParticipants({
			playerIdentity: PLAYER,
			recentMessages: peekabooMessages,
			latestUserMessage: '"I am... Magic, eh?"',
		});
		const charles = participants.find((participant) => participant.canonicalName === "Charles");
		expect(charles).toMatchObject({
			active: true,
			activityEvidence: ["recent_scene_presence"],
			repliesSinceLastSpoke: 3,
		});
		const jake = participants.find((participant) => participant.canonicalName === "Jake");
		expect(jake).toMatchObject({ activityEvidence: ["recent_speaker_block"], repliesSinceLastSpoke: 0 });
		const terry = participants.find((participant) => participant.canonicalName === "Terry");
		expect(terry?.repliesSinceLastSpoke).toBe(2);
		expect(countPresentNonPlayerSpeakers(participants, PLAYER.canonicalName)).toBe(6);
	});

	it("quietly reminds the model who is still present, without asking for a roll call", () => {
		const participants = resolveSceneParticipants({
			playerIdentity: PLAYER,
			recentMessages: peekabooMessages,
		});
		const prompt = formatResolvedParticipationPrompt(participants, PLAYER, false);
		expect(prompt).toContain("Still present but quiet lately: Charles (quiet for 3 replies), Terry (quiet for 2 replies).");
		expect(prompt).toContain("not a quota");
		expect(prompt).not.toMatch(/Jake \(quiet/);
	});

	it("lets characters fall out of the scene once they are beyond the memory window", () => {
		const fillers = Array.from({ length: RECENT_PRESENCE_REPLY_WINDOW }, () => [
			turn("*Time passes.*"),
			reply('Jake: "Still here."'),
		]).flat();
		const participants = resolveSceneParticipants({
			playerIdentity: PLAYER,
			recentMessages: [...peekabooMessages, ...fillers],
		});
		expect(participants.find((participant) => participant.canonicalName === "Charles")).toBeUndefined();
	});

	it("does not rename an imported character from an older reply's short label", () => {
		const participants = resolveSceneParticipants({
			playerIdentity: PLAYER,
			importedCharacters: [{ name: "Charles Boyle", aliases: ["Charles", "Boyle"] }],
			recentMessages: peekabooMessages,
		});
		const charles = participants.find((participant) => participant.aliases.includes("Boyle"));
		expect(charles?.canonicalName).toBe("Charles Boyle");
		expect(charles?.active).toBe(true);
	});
});

describe("scene sizing for a full cast", () => {
	it("does not treat a short question as a light moment when the room is full", () => {
		expect(inferSceneDepth('*I laugh.* "I am... Magic, eh?"')).toBe("light");
		expect(inferSceneDepth('*I laugh.* "I am... Magic, eh?"', { presentCastCount: 6 })).toBe("standard");
		expect(inferSceneDepth('"You okay?"', { presentCastCount: 2 })).toBe("light");
	});

	it("keeps a tense scene tense when the player's own line is short", () => {
		expect(
			inferSceneDepth('"Did you miss me?"', {
				recentSceneText: 'Rosa: *She draws her sidearm.* "You know who used that song."',
				presentCastCount: 6,
			}),
		).toBe("major");
	});

	it("gives bigger casts more room", () => {
		expect(getSceneWordTarget("standard")).toEqual({ minWords: 150, maxWords: 500 });
		expect(getSceneWordTarget("standard", 3)).toEqual({ minWords: 150, maxWords: 500 });
		expect(getSceneWordTarget("standard", 6)).toEqual({ minWords: 240, maxWords: 800 });
		expect(getSceneWordTarget("light", 20)).toEqual({ minWords: 200, maxWords: 700 });
	});

	it("reads the newest generated reply", () => {
		expect(latestAssistantContent(peekabooMessages)).toContain("Identify yourself");
		expect(latestAssistantContent([turn("hi")])).toBe("");
	});
});
