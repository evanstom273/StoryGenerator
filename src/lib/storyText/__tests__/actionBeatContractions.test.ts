import { describe, expect, it } from "vitest";
import { normalizeCharacterActionBeatsInTranscript } from "../playerSceneName";
import { repairAssistantTranscript } from "../transcriptRepairPipeline";
import { buildPlayerTranscriptIdentityFromArgs } from "../playerTranscriptIdentity";

const normalize = (text: string, opts?: Parameters<typeof normalizeCharacterActionBeatsInTranscript>[1]) =>
	normalizeCharacterActionBeatsInTranscript(text, opts);

const CONTRACTIONS = ["doesn't", "didn't", "won't", "can't", "isn't", "wasn't", "hasn't", "wouldn't"];

describe("action beats never gain a stray 's' after a contraction", () => {
	it("keeps the reported Rosa line intact", () => {
		const source =
			"Rosa: *She doesn't break her stride, but her hand reaches back, catching the sleeve of his jacket with a single firm tug.*";
		expect(normalize(source)).toBe(source);
	});

	for (const word of CONTRACTIONS) {
		it(`leaves "${word}" alone with an authored subject`, () => {
			for (const subject of ["He", "She", "They"]) {
				const source = `Rosa: *${subject} ${word} look up from the file.*`;
				expect(normalize(source)).toBe(source);
			}
		});

		it(`leaves "${word}" alone when the pronoun is corrected`, () => {
			const out = normalize(`Rosa: *He ${word} look up.*`, { characterGenders: { rosa: "female" } });
			expect(out).toBe(`Rosa: *She ${word} look up.*`);
			expect(out).not.toMatch(/n'ts/);
		});

		it(`leaves a curly-apostrophe "${word.replace("'", "’")}" alone`, () => {
			const source = `Rosa: *She ${word.replace("'", "’")} look up.*`;
			expect(normalize(source)).toBe(source);
		});
	}

	it("leaves modals and adverbs alone", () => {
		for (const word of ["would", "could", "should", "can", "will", "must", "never", "just", "also", "then", "still", "always"]) {
			const source = `Rosa: *She ${word} turn to face him.*`;
			expect(normalize(source)).toBe(source);
		}
	});

	it("still conjugates genuine bare verbs", () => {
		expect(normalize("Rosa: *walks to the door.*", { characterGenders: { rosa: "female" } })).toBe(
			"Rosa: *She walks to the door.*",
		);
	});

	it("does not touch quoted dialogue", () => {
		const source = `Rosa: *She nods.* "He doesn't care."`;
		expect(normalize(source)).toBe(source);
	});

	it("survives the full assistant repair pipeline and chunked streaming assembly", () => {
		const identity = buildPlayerTranscriptIdentityFromArgs({
			playerName: "Becca",
			playerSceneName: "Becca",
			playerPronouns: "she/her",
			characterGenders: { rosa: "female", becca: "female" },
		});
		const full =
			"Rosa: *She doesn't break her stride, but her hand reaches back, catching the sleeve of his jacket.*";
		// Split inside "doesn't" at every position; plain concatenation must be lossless.
		for (let i = 1; i < full.length; i++) {
			const assembled = [full.slice(0, i), full.slice(i)].join("");
			const repaired = repairAssistantTranscript(assembled, { identity });
			expect(repaired).not.toMatch(/n['’]ts/);
			expect(repaired).toContain("She doesn't break her stride");
		}
	});
});
