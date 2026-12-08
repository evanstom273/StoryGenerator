import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import {
	applyRemoteSyncChanges,
	clearStore,
	deleteAllByIndex,
	deleteFromStore,
	getFromStore,
	putInStore,
	readSyncOutbox,
	removeSyncOutboxEntries,
	seedSyncOutbox,
} from "../idb";
import { setCloudSyncSettings } from "../sync/syncConfig";
import { stripSecretsFromBackup } from "../sync/cloudBackup";

const memory = new Map<string, string>();
globalThis.localStorage = {
	getItem: (key: string) => memory.get(key) ?? null,
	setItem: (key: string, value: string) => void memory.set(key, value),
	removeItem: (key: string) => void memory.delete(key),
	clear: () => memory.clear(),
	key: () => null,
	length: 0,
} as Storage;

const message = (id: string, content = "Hello", timestamp = "2026-12-01T10:00:00.000Z") => ({
	id,
	storyId: "story-1",
	role: "user",
	content,
	timestamp,
});

async function outboxKeys() {
	return (await readSyncOutbox(1000)).map(({ change }) => `${change.store}:${change.id}:${change.data ? "put" : "del"}`).sort();
}

beforeEach(async () => {
	setCloudSyncSettings({ enabled: false });
	await clearStore("messages");
	await clearStore("stories");
	await clearStore("syncOutbox");
	await clearStore("aiSettings");
});

describe("sync change tracking", () => {
	it("records nothing while sync is off", async () => {
		await putInStore("messages", message("m1"));
		expect(await outboxKeys()).toEqual([]);
	});

	it("queues puts, deletes, index deletes and clears while sync is on", async () => {
		setCloudSyncSettings({ enabled: true, token: "secret" });
		await putInStore("messages", message("m1"));
		await putInStore("messages", message("m2"));
		await putInStore("messages", { ...message("m3"), storyId: "story-2" });
		await deleteFromStore("messages", "m1");
		await deleteAllByIndex("messages", "storyId", "story-2");
		expect(await outboxKeys()).toEqual(["messages:m1:del", "messages:m2:put", "messages:m3:del"]);

		await clearStore("messages");
		expect(await outboxKeys()).toEqual(["messages:m1:del", "messages:m2:del", "messages:m3:del"]);
	});

	it("never queues stores that stay on the device", async () => {
		setCloudSyncSettings({ enabled: true, token: "secret" });
		await putInStore("aiSettings", { id: "ai-settings", apiKeys: { gemini: "key" } } as never);
		expect(await outboxKeys()).toEqual([]);
	});

	it("applies other devices' changes without queueing them again", async () => {
		setCloudSyncSettings({ enabled: true, token: "secret" });
		const applied = await applyRemoteSyncChanges([
			{ store: "messages", id: "r1", data: message("r1", "From the phone"), updatedAt: Date.now() },
		]);
		expect(applied).toBe(1);
		expect((await getFromStore<{ content: string }>("messages", "r1"))?.content).toBe("From the phone");
		expect(await outboxKeys()).toEqual([]);
	});

	it("keeps a newer local edit over an older remote one, and takes a newer remote one", async () => {
		setCloudSyncSettings({ enabled: true, token: "secret" });
		await putInStore("messages", message("m1", "Local edit"));
		const [{ entry }] = await readSyncOutbox(10);

		expect(await applyRemoteSyncChanges([{ store: "messages", id: "m1", data: message("m1", "Old remote"), updatedAt: entry!.at - 1000 }])).toBe(0);
		expect((await getFromStore<{ content: string }>("messages", "m1"))?.content).toBe("Local edit");

		expect(await applyRemoteSyncChanges([{ store: "messages", id: "m1", data: message("m1", "New remote"), updatedAt: entry!.at + 1000 }])).toBe(1);
		expect((await getFromStore<{ content: string }>("messages", "m1"))?.content).toBe("New remote");
		expect(await outboxKeys()).toEqual([]);
	});

	it("only clears uploaded entries that did not change again mid-upload", async () => {
		setCloudSyncSettings({ enabled: true, token: "secret" });
		await putInStore("messages", message("m1"));
		const batch = await readSyncOutbox(10);
		await new Promise((resolve) => setTimeout(resolve, 5));
		await putInStore("messages", message("m1", "Edited during upload"));
		await removeSyncOutboxEntries(batch.map((item) => item.entry));
		expect(await outboxKeys()).toEqual(["messages:m1:put"]);
	});

	it("seeds existing records with their own timestamps, not the current time", async () => {
		await putInStore("messages", message("old", "Written last week", "2026-11-28T09:00:00.000Z"));
		setCloudSyncSettings({ enabled: true, token: "secret" });
		expect(await seedSyncOutbox()).toBe(1);
		const [{ change }] = await readSyncOutbox(10);
		expect(change.updatedAt).toBe(new Date("2026-11-28T09:00:00.000Z").getTime());
	});
});

describe("cloud backups", () => {
	it("never include AI settings or API keys", () => {
		const backup = {
			backupVersion: 1,
			exportedAt: "2026-12-08T00:00:00.000Z",
			data: { stories: [], aiSettings: { apiKeys: { gemini: "secret" } } },
		} as never;
		const stripped = stripSecretsFromBackup(backup) as { data: Record<string, unknown> };
		expect(stripped.data).not.toHaveProperty("aiSettings");
		expect(JSON.stringify(stripped)).not.toContain("secret");
	});
});
