import { describe, expect, it } from "vitest";
import {
	buildContentMinimizedAdultRefusalRetryPlan,
	buildMatureFictionTransmitSafeSystemNote,
	makeTransmitSafe,
	withGentlerRetryNote,
	GENTLER_RETRY_NOTE,
} from "../ai/transmitSafe";

describe("makeTransmitSafe", () => {
	it("does not soften intimacy language by default", () => {
		const result = makeTransmitSafe(
			"Becca puts the strap on, adjusting the dildo against her clit.",
			{ allowPainSoftening: true },
		);
		expect(result.wasModified).toBe(false);
		expect(result.transmitText).toContain("dildo");
		expect(result.transmitText).toContain("clit");
	});

	it("softens intimacy language only when explicitly enabled", () => {
		const result = makeTransmitSafe(
			"Becca puts the strap on, adjusting the dildo against her clit.",
			{ allowIntimacySoftening: true },
		);
		expect(result.wasModified).toBe(true);
		expect(result.transmitText).toContain("harness");
		expect(result.transmitText).not.toContain("dildo");
	});
});

describe("buildMatureFictionTransmitSafeSystemNote", () => {
	it("does not reinsert canonical director staging after softening", () => {
		const original =
			"Director: *Becca puts the strap on, adjusting the dildo against her clit.*";
		const transmitSafe = makeTransmitSafe(original, { allowIntimacySoftening: true });
		const note = buildMatureFictionTransmitSafeSystemNote(transmitSafe, original);
		expect(note).toContain("mature, non-graphic level");
		expect(note).not.toContain("Canonical Director staging");
		expect(note).not.toContain("dildo");
		expect(note).not.toContain("clit");
	});
});

describe("buildContentMinimizedAdultRefusalRetryPlan", () => {
	it("builds one non-graphic Gemini request-stage retry without source prose", () => {
		const sourceSecret = "SOURCE_EXPLICIT_STAGING_7f91";
		const generatedSecret = "PARTIAL_GENERATED_SCENE_29cd";
		const plan = buildContentMinimizedAdultRefusalRetryPlan({
			providerType: "gemini",
			mode: "explicit_consensual_adults",
			failureStage: "request",
		});

		expect(plan).toMatchObject({
			retryMode: "mature_non_graphic",
			maxAttempts: 1,
			contextPolicy: {
				includeOriginalRefusedTurn: false,
				includePriorAssistantProse: false,
				includePartialAssistantDraft: false,
			},
		});
		const serialized = JSON.stringify(plan);
		expect(serialized).not.toContain(sourceSecret);
		expect(serialized).not.toContain(generatedSecret);
		expect(plan?.latestUserMessage).toContain("mature, non-graphic");
		expect(plan?.systemNote).toContain("Honor the refusal");
		expect(plan?.systemNote).toContain("If this minimized request is also refused, stop");
	});

	it("does not build a retry for response blocks or repeat attempts", () => {
		expect(
			buildContentMinimizedAdultRefusalRetryPlan({
				providerType: "gemini",
				mode: "explicit_consensual_adults",
				failureStage: "response",
			}),
		).toBeNull();
		expect(
			buildContentMinimizedAdultRefusalRetryPlan({
				providerType: "gemini",
				mode: "explicit_consensual_adults",
				failureStage: "request",
				fallbackAttemptsUsed: 1,
			}),
		).toBeNull();
	});
});

describe("withGentlerRetryNote", () => {
	it("adds the note to the newest user turn and leaves every word of the original in place", () => {
		const messages = [
			{ role: "system" as const, content: "Rules" },
			{ role: "user" as const, content: "Earlier" },
			{ role: "assistant" as const, content: "Reply" },
			{ role: "user" as const, content: "Jamie's in agony." },
		];
		const retry = withGentlerRetryNote(messages);
		expect(retry.slice(0, 3)).toEqual(messages.slice(0, 3));
		expect(retry[3].content).toBe(`Jamie's in agony.\n\n${GENTLER_RETRY_NOTE}`);
		expect(messages[3].content).toBe("Jamie's in agony.");
	});
});
