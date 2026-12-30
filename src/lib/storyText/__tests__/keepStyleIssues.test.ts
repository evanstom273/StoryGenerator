import { describe, expect, it } from "vitest";
import { validateAssistantTranscriptForSave } from "../transcriptSanitizer";

const check = (text: string, latestUserMessage = '*I drop onto the sofa.* "He took my bike."') =>
	validateAssistantTranscriptForSave({
		text,
		latestUserMessage,
		playerName: "Theo Marsh", playerSceneName: "Theo", playerPronouns: "he/him", playerAliases: [],
		allowDirectedPlayerControl: false,
		hiddenDialoguePattern: /\b(you're saying|you said)\b/i,
		repairSpeakerAttribution: false,
		repairTranscript: false,
		keepStyleIssues: true,
	});

describe("a good reply is kept first time", () => {
	it.each([
		["someone says 'you said'", 'Nora: *She puts the kettle down and comes round the counter.* "You said he took it. Who, love?"'],
		["narration mentions the player in a second paragraph", 'Narrator: *The kitchen goes quiet and nobody moves.*\n\n*Theo sits very still on the sofa.*\n\nNora: "Okay. Tell me."'],
		["an action paragraph has no name on it", 'Narrator: *The room goes quiet around Theo and nobody moves.*\n\n*She reaches for the lamp.*\n\nNora: "Okay. Tell me."'],
	])("%s", (_name, reply) => {
		expect(check(reply).diagnostic).toBe("");
	});

	it("echoes a full turn", () => {
		const turn = "*I push open the kitchen door, drop my muddy backpack beside the fridge and collapse into the nearest chair.*";
		expect(check("Narrator: *The kitchen door is pushed open, a muddy backpack drops beside the fridge and Theo collapses into the nearest chair.*", turn).valid).toBe(true);
	});

	it("still rejects a broken reply", () => {
		expect(check('Nora: "Okay."').stage).toBe("insubstantial");
		expect(check('Nora: *She sits down slowly on the arm of the sofa.* "Who did?"\n\nTheo: *He shrugs.* "Some kid from the park."').stage).toBe("ownership");
		expect(check('Narrator: *The kitchen goes quiet and nobody moves.*\n\n"Who took it?"\n\n"Tell us what happened, from the start."').valid).toBe(false);
	});
});
