import { describe, expect, it } from "vitest";
import { buildCharacterGeneratorSystemPrompt } from "../ai/characterGenerator";
import type { Universe } from "../../types/models";

const universe = { id: "u", name: "Brooklyn 99", description: "" } as Universe;

describe("character sheet guides", () => {
	it("explains every written box when a whole sheet is generated", () => {
		const prompt = buildCharacterGeneratorSystemPrompt({ universe, characterConcept: "A tracker." });
		for (const field of ["appearance", "personality", "speechStyle", "background", "notes"]) {
			expect(prompt).toContain(`\n${field}: `);
		}
		expect(prompt).toContain("never a tragedy the concept doesn't mention");
		// Finished example sentences ended up word for word on new sheets.
		expect(prompt).not.toMatch(/Example/);
	});

	it("only explains the box being regenerated", () => {
		const prompt = buildCharacterGeneratorSystemPrompt({ universe, fields: ["background"] });
		expect(prompt).toContain("\nbackground: ");
		expect(prompt).not.toContain("\nnotes: 3-5");
		expect(buildCharacterGeneratorSystemPrompt({ universe, fields: ["age"] })).not.toContain("What a good answer looks like");
	});
});
