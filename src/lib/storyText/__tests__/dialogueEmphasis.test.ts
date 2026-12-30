import { describe, expect, it } from "vitest";
import { stripDialogueEmphasis } from "../dialogueEmphasis";
import { parseActionSegments } from "../parseActionSegments";

describe("stripDialogueEmphasis", () => {
	it.each([
		['Jake: "It lost to a guy in a *Die Hard* apron."', 'Jake: "It lost to a guy in a Die Hard apron."'],
		['Ellie: "Does the food just *appear*? *Who* does the dishes?"', 'Ellie: "Does the food just appear? Who does the dishes?"'],
		['Amy: *She looks up.* "A **castle**?" *She sits.*', 'Amy: *She looks up.* "A castle?" *She sits.*'],
		["Mac: “That is *so* unfair.”", "Mac: “That is so unfair.”"],
		['Jake: "I *cannot believe you', 'Jake: "I *cannot believe you'],
		['Jake: "I *cannot* believe', 'Jake: "I cannot believe'],
		['"*This* is it. *Never!*"', '"This is it. Never!"'],
	])("cleans %s", (input, expected) => {
		expect(stripDialogueEmphasis(input)).toBe(expected);
	});

	it.each([
		'Jake: *He stops with the syrup upside down.* "Better than Hogwarts." *The syrup is still going.*',
		'Narrator: *It reads "U R GROUNDED", the last two letters sliding.*',
		'Jake: "Fine. *He sighs.* Go on, then."',
		'Jake: "Fine. *sighs* Go on, then."',
		'Mac: "Hang on. *Mac drops his fork.* What?"',
		"*I point my wand at Dad.* \"Silencio.\"",
		'Amy: "I never closed this. *She puts the cup down and looks at him.*',
	])("leaves actions alone: %s", (input) => {
		expect(stripDialogueEmphasis(input)).toBe(input);
	});

	it("shows emphasised words as ordinary speech", () => {
		expect(parseActionSegments('*He grins.* "A *castle*?"')).toEqual([
			{ type: "action", text: "He grins." },
			{ type: "text", text: ' "A castle?"' },
		]);
	});
});
