import { describe, expect, it } from "vitest";
import type { StoryMessage } from "../../types/models";
import {
	buildDeletedStoryMessage,
	describeDeletedMessageSpeaker,
	isDeletedMessageExpired,
	partitionDeletedMessages,
} from "../messageBin";

const message: StoryMessage = {
	id: "m7",
	storyId: "story-1",
	role: "user",
	content: 'Jamie: "It means you\'re gonna be a big sister."',
	timestamp: "2026-12-05T10:00:00.000Z",
	speakerName: "Jamie",
	speakerType: "player",
};

const day = 24 * 60 * 60 * 1000;
const now = new Date("2026-12-05T12:00:00.000Z").getTime();
const ago = (ms: number) => new Date(now - ms).toISOString();

describe("message bin", () => {
	it("keeps the whole original message, under its own id and story", () => {
		const record = buildDeletedStoryMessage(message, ago(0));
		expect(record).toEqual({ id: "m7", storyId: "story-1", deletedAt: ago(0), message });
	});

	it("expires records after 30 days, and unreadable dates", () => {
		expect(isDeletedMessageExpired({ deletedAt: ago(29 * day) }, now)).toBe(false);
		expect(isDeletedMessageExpired({ deletedAt: ago(31 * day) }, now)).toBe(true);
		expect(isDeletedMessageExpired({ deletedAt: "not a date" }, now)).toBe(true);
	});

	it("lists restorable records most recently deleted first", () => {
		const records = [
			buildDeletedStoryMessage({ ...message, id: "old" }, ago(40 * day)),
			buildDeletedStoryMessage({ ...message, id: "earlier" }, ago(2 * day)),
			buildDeletedStoryMessage({ ...message, id: "latest" }, ago(60_000)),
		];
		const { kept, expired } = partitionDeletedMessages(records, now);
		expect(kept.map((record) => record.id)).toEqual(["latest", "earlier"]);
		expect(expired.map((record) => record.id)).toEqual(["old"]);
	});

	it("labels who a deleted message belonged to", () => {
		expect(describeDeletedMessageSpeaker(message)).toBe("Jamie");
		expect(describeDeletedMessageSpeaker({ ...message, speakerName: undefined, speakerType: "director" })).toBe("Director");
		expect(describeDeletedMessageSpeaker({ ...message, speakerName: undefined, speakerType: undefined })).toBe("Your turn");
		expect(describeDeletedMessageSpeaker({ ...message, role: "assistant", speakerName: undefined })).toBe("Story");
	});
});
