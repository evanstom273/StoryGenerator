import { describe, expect, it, vi } from "vitest";
import type { PlayerCharacter } from "../../types/models";
import {
	PENDING_GENERATION_MAX_ATTEMPTS,
	PENDING_GENERATION_RETRY_MS,
	fieldsToGenerate,
	isDueForGeneration,
	runPendingCharacterGenerations,
} from "../sync/pendingCharacterGeneration";

const NOW = new Date("2026-12-11T12:00:00.000Z").getTime();
const queued = (overrides: Partial<PlayerCharacter> = {}): PlayerCharacter => ({
	id: "c1", name: "Ellie Peralta", age: "10", gender: "", species: "", pronouns: "she/her",
	characterConcept: "Jake and Amy's youngest. Collects rocks.", appearance: "", personality: "",
	background: "", goals: "", notes: "", universeId: "b99", scope: "library", createdAt: "2026-12-11T11:59:00.000Z",
	pendingGeneration: { requestedAt: "2026-12-11T11:59:00.000Z", requestedBy: "chatgpt" },
	...overrides,
});

describe("queued character generation", () => {
	it("fills the button's detail fields plus any blank identity fields, keeping filled ones", () => {
		expect(fieldsToGenerate(queued({ personality: "Fierce." }))).toEqual(["appearance", "speechStyle", "background", "notes", "gender", "species"]);
	});

	it("is due straight away, waits after a failure, and stops after too many failures", () => {
		expect(isDueForGeneration(queued(), NOW)).toBe(true);
		const failedJustNow = queued({ pendingGeneration: { requestedAt: "x", attempts: 1, lastAttemptAt: new Date(NOW - 60_000).toISOString() } });
		expect(isDueForGeneration(failedJustNow, NOW)).toBe(false);
		expect(isDueForGeneration(failedJustNow, NOW + PENDING_GENERATION_RETRY_MS)).toBe(true);
		expect(isDueForGeneration(queued({ pendingGeneration: { requestedAt: "x", attempts: PENDING_GENERATION_MAX_ATTEMPTS } }), NOW)).toBe(false);
		expect(isDueForGeneration(queued({ pendingGeneration: undefined }), NOW)).toBe(false);
	});

	it("generates with the app's generator and saves the result", async () => {
		const generate = vi.fn().mockResolvedValue({ appearance: "Gap-toothed grin." });
		const settle = vi.fn().mockResolvedValue(undefined);
		const done = await runPendingCharacterGenerations({ characters: [queued(), queued({ id: "c2", pendingGeneration: undefined })], generate, settle, now: NOW });
		expect(done).toBe(1);
		expect(generate).toHaveBeenCalledWith("b99", ["appearance", "personality", "speechStyle", "background", "notes", "gender", "species"], expect.objectContaining({ id: "c1" }));
		expect(settle).toHaveBeenCalledWith("c1", { patch: { appearance: "Gap-toothed grin." } });
	});

	it("records a failure instead of throwing", async () => {
		const settle = vi.fn().mockResolvedValue(undefined);
		await runPendingCharacterGenerations({
			characters: [queued()],
			generate: vi.fn().mockRejectedValue(new Error("Configure an AI provider in Settings before generating characters.")),
			settle,
			now: NOW,
		});
		expect(settle).toHaveBeenCalledWith("c1", { error: "Configure an AI provider in Settings before generating characters." });
	});
});
