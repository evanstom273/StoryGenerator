import { describe, expect, it } from "vitest";
import { buildCharacterGeneratorSystemPrompt } from "../ai/characterGenerator";
import { formatAntiCanonSprawlGuidance } from "../playerCharacterPrompt";
import type { Universe } from "../../types/models";

const universe = { id: "u", name: "Brooklyn 99", description: "" } as Universe;

describe("character sheet guides", () => {
	it("explains every written box when a whole sheet is generated", () => {
		const prompt = buildCharacterGeneratorSystemPrompt({ universe, characterConcept: "A tracker." });
		for (const field of ["appearance", "personality", "speechStyle", "background", "notes"]) {
			expect(prompt).toContain(`\n${field}: `);
		}
		// Finished example sentences ended up word for word on new sheets.
		expect(prompt).not.toMatch(/Example/);
	});

	it("lets the concept pick the subjects, for a whole sheet and for one box", () => {
		for (const fields of [undefined, ["personality"], ["notes"], ["background"]] as const) {
			const prompt = buildCharacterGeneratorSystemPrompt({ universe, characterConcept: "Kind.", fields: fields ? [...fields] : undefined });
			expect(prompt).toContain("never bring in a subject it doesn't");
			expect(prompt).toContain("is about them, not this character");
			// The old guides asked for these outright.
			for (const old of ["Fill them with new facts", "inspires the sheet", "at least two specific events", "3-5 sentences of small", "what they'd rather be doing", "always have on them"]) {
				expect(prompt, old).not.toContain(old);
			}
		}
	});

	it("asks for depth about who they are, not the concept read back", () => {
		const prompt = buildCharacterGeneratorSystemPrompt({ universe, characterConcept: "Kind.", fields: ["personality"] });
		expect(prompt).toContain("Never just repeat the concept's adjectives");
		expect(prompt).toContain("at least one flaw that grows out of a strength");
		expect(prompt).not.toContain("Shorter is better");
	});

	it("only asks for original hooks when inventing a concept, not a sheet", () => {
		expect(formatAntiCanonSprawlGuidance(false)).toContain("Prefer original hooks");
		expect(formatAntiCanonSprawlGuidance(false, false, { forSheet: true })).not.toContain("original hooks");
		expect(formatAntiCanonSprawlGuidance(false, false, { forSheet: true })).toContain("Do not name-drop");
	});

	it("only explains the box being regenerated", () => {
		const prompt = buildCharacterGeneratorSystemPrompt({ universe, fields: ["background"] });
		expect(prompt).toContain("\nbackground: ");
		expect(prompt).not.toContain("\nnotes: ");
		expect(buildCharacterGeneratorSystemPrompt({ universe, fields: ["age"] })).not.toContain("What belongs in each box");
	});
});
