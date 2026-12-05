import type { DeletedStoryMessage, StoryMessage } from "../types/models";

/** Deleted messages stay restorable for this long. */
export const DELETED_MESSAGE_RETENTION_DAYS = 30;
const RETENTION_MS = DELETED_MESSAGE_RETENTION_DAYS * 24 * 60 * 60 * 1000;

export function buildDeletedStoryMessage(message: StoryMessage, deletedAt: string): DeletedStoryMessage {
	return { id: message.id, storyId: message.storyId, deletedAt, message };
}

export function isDeletedMessageExpired(record: Pick<DeletedStoryMessage, "deletedAt">, now = Date.now()) {
	const deletedAt = new Date(record.deletedAt).getTime();
	return !Number.isFinite(deletedAt) || now - deletedAt > RETENTION_MS;
}

/** Splits the bin into records still restorable (newest deletion first) and expired ones. */
export function partitionDeletedMessages(records: readonly DeletedStoryMessage[], now = Date.now()) {
	const kept: DeletedStoryMessage[] = [];
	const expired: DeletedStoryMessage[] = [];
	for (const record of records) {
		(isDeletedMessageExpired(record, now) ? expired : kept).push(record);
	}
	kept.sort((left, right) => right.deletedAt.localeCompare(left.deletedAt));
	return { kept, expired };
}

/** Who a deleted message belonged to, for the bin list. */
export function describeDeletedMessageSpeaker(message: StoryMessage) {
	if (message.speakerName?.trim()) return message.speakerName.trim();
	if (message.speakerType === "director") return "Director";
	if (message.role === "user") return "Your turn";
	if (message.role === "system") return "System";
	return "Story";
}
