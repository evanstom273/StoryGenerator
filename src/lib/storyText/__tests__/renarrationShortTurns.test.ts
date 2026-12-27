import { describe, expect, it } from "vitest";
import { MAX_RENARRATION_ATTEMPTS, shouldSkipSceneStateCheck } from "../streamValidationPolicy";
import { detectSceneStateRenarration, validateAssistantTranscriptForSave } from "../transcriptSanitizer";

const triggered = (latestUserMessage: string, assistantText: string) => detectSceneStateRenarration({ latestUserMessage, assistantText }).triggered;

describe("answering a short turn isn't repeating it", () => {
	// All real replies that were thrown away, ten in a row, for one "We... we go home...".
	const replies = [
		'Allison: *Her palm moves from the mattress to rest against the side of his cheek.* "Yeah, baby. We\'re going home right now."',
		'Robert: *He bends closer over the metal rail.* "Yeah, mate. We\'re going straight home. No more tests, no more doctors today."',
		'Allison: *Her hand immediately shifts, her palm smoothing softly over his knuckles.* "Yes, baby. We\'re going home right now."',
	];

	it.each(replies)("keeps %s", (reply) => {
		expect(triggered('"We... we go home..."', reply)).toBe(false);
		const result = validateAssistantTranscriptForSave({
			text: `${reply}\n\nRobert: "Coats, then the car."`,
			latestUserMessage: '"We... we go home..."',
			playerName: "Jamie Chase", playerSceneName: "Jamie", playerPronouns: "he/him", playerAliases: [],
			allowDirectedPlayerControl: false,
			hiddenDialoguePattern: /\b(you\'re saying|you said)\b/i,
		});
		expect(result.diagnostic).toBe("");
		expect(result.valid).toBe(true);
	});

	it("handles other short turns and short openings", () => {
		expect(triggered('"Mom?"', 'Amy: *She turns.* "Mom\'s here, sweetheart. What is it?"')).toBe(false);
		expect(triggered('*I hear Dad snort next to me, then hear Mom chuckle.* "What shape are they?"', 'Jake: *He snorts.*')).toBe(false);
	});

	it("still catches a real repeat of a full turn", () => {
		expect(triggered(
			"*I push open the kitchen door, drop my muddy backpack beside the fridge and collapse into the nearest chair.*",
			"Narrator: *The kitchen door is pushed open, a muddy backpack drops beside the fridge and Jamie collapses into the nearest chair.*",
		)).toBe(true);
	});

	it("can only cost a couple of attempts, never the turn", () => {
		expect(shouldSkipSceneStateCheck(1)).toBe(false);
		expect(shouldSkipSceneStateCheck(MAX_RENARRATION_ATTEMPTS)).toBe(false);
		expect(shouldSkipSceneStateCheck(MAX_RENARRATION_ATTEMPTS + 1)).toBe(true);
		expect(shouldSkipSceneStateCheck(1, true)).toBe(true);
	});
});
