import { afterEach, describe, expect, it, vi } from "vitest";
import { handleApi, type Env, type R2Bucket } from "../../../worker/api";
import type { StoryData } from "../../../worker/mcp/storyData";
import { withVault } from "../../../worker/mcp/vaultData";
import { createStoryEngineTools } from "../../../worker/mcp/tools";
import {
  buildCharacterVaultBundle,
  buildStoryVaultBundle,
  characterVaultBlocker,
  uploadVaultBundle,
  charactersFreedByVaulting,
  staleStories,
  unusedCharacters,
} from "../vault";
import { VAULT_CATALOG_KEY, sha256Hex, vaultKey } from "../vaultShared";
import type { PlayerCharacter, Story, StoryMessage } from "../../types/models";

const NOW = "2026-12-13T12:00:00.000Z";

const character = (id: string, name: string): PlayerCharacter => ({
  id, name, age: "15", gender: "", species: "", pronouns: "", appearance: "", personality: "", background: "", goals: "", notes: "",
  universeId: "b99", scope: "library", createdAt: NOW,
});
const story = (id: string, title: string, playerCharacterId: string, extra: Partial<Story> = {}): Story => ({
  id, title, universeId: "b99", playerCharacterId, currentSummary: "", createdAt: NOW, updatedAt: NOW, ...extra,
});

function fakeBucket() {
  const objects = new Map<string, string>();
  const bucket: R2Bucket = {
    async put(key, value) {
      objects.set(key, value);
    },
    async get(key) {
      const text = objects.get(key);
      return text === undefined ? null : { key, size: text.length, uploaded: new Date(NOW), text: async () => text };
    },
    async list(options) {
      const keys = [...objects.keys()].filter((key) => key.startsWith(options?.prefix ?? "")).sort();
      return { objects: keys.map((key) => ({ key, size: objects.get(key)!.length, uploaded: new Date(NOW) })), truncated: false };
    },
    async delete(keys) {
      for (const key of Array.isArray(keys) ? keys : [keys]) objects.delete(key);
    },
  };
  return { bucket, objects };
}

function api(bucket: R2Bucket, path: string, init: RequestInit = {}) {
  const request = new Request(`https://story.example${path}`, { ...init, headers: { authorization: "Bearer key" } });
  return handleApi(request, { ASSETS: { fetch: async () => new Response("") }, SYNC_TOKEN: "key", BACKUPS: bucket } as Env, new URL(request.url));
}

const skipped = story("s1", "Skipped a Grade", "jamie", { importedCharacterIds: ["mac"] });
const bundle = buildStoryVaultBundle(
  skipped,
  {
    stories: [skipped as unknown as Record<string, unknown>],
    messages: [{ id: "m1", storyId: "s1", role: "assistant", content: 'Mac: "Hey."', timestamp: NOW }],
    storyChapters: [{ id: "c1", storyId: "s1", label: "Chapter I" }],
    storyIndexes: [{ storyId: "s1", chapterSummaries: [], characters: [], relationships: [], indexedMessageCount: 1, updatedAt: NOW }],
  },
  NOW,
);

describe("the Vault", () => {
  it("stores a vault file, verifies it, and lists it", async () => {
    const { bucket, objects } = fakeBucket();
    const text = JSON.stringify(bundle);
    const put = await api(bucket, "/api/vault/item", { method: "PUT", body: text });
    const result = (await put.json()) as { key: string; sha256: string };
    expect(result.key).toBe(vaultKey("story", "s1"));
    expect(result.sha256).toBe(await sha256Hex(text));
    expect(objects.has(VAULT_CATALOG_KEY)).toBe(true);

    const list = (await (await api(bucket, "/api/vault")).json()) as { entries: Array<{ title: string; summary: string; characterIds: string[] }> };
    expect(list.entries).toHaveLength(1);
    expect(list.entries[0]).toMatchObject({ title: "Skipped a Grade", summary: "1 chapter · 1 message", characterIds: ["jamie", "mac"] });

    const fetched = await (await api(bucket, `/api/vault/item?key=${encodeURIComponent(result.key)}`)).text();
    expect(fetched).toBe(text);
  });

  it("never touches cloud backups' rotation and rebuilds a lost catalog from the files", async () => {
    const { bucket, objects } = fakeBucket();
    await api(bucket, "/api/vault/item", { method: "PUT", body: JSON.stringify(bundle) });
    await api(bucket, "/api/vault/item", { method: "PUT", body: JSON.stringify(buildCharacterVaultBundle(character("mac", "Mac Peralta"), NOW)) });
    objects.delete(VAULT_CATALOG_KEY);
    const list = (await (await api(bucket, "/api/vault")).json()) as { entries: Array<{ id: string }> };
    expect(list.entries.map((entry) => entry.id).sort()).toEqual(["mac", "s1"]);
  });

  it("rejects things that aren't vault files, and deletes for good", async () => {
    const { bucket } = fakeBucket();
    expect((await api(bucket, "/api/vault/item", { method: "PUT", body: '{"hello":1}' })).status).toBe(400);
    await api(bucket, "/api/vault/item", { method: "PUT", body: JSON.stringify(bundle) });
    await api(bucket, `/api/vault/item?key=${encodeURIComponent(vaultKey("story", "s1"))}`, { method: "DELETE" });
    const list = (await (await api(bucket, "/api/vault")).json()) as { entries: unknown[] };
    expect(list.entries).toEqual([]);
    expect((await api(bucket, "/api/vault/item?key=backups%2Fx.json")).status).toBe(404);
  });

  it("lets the AI connection read vaulted stories but not change them", async () => {
    const { bucket } = fakeBucket();
    await api(bucket, "/api/vault/item", { method: "PUT", body: JSON.stringify(bundle) });
    await api(bucket, "/api/vault/item", { method: "PUT", body: JSON.stringify(buildCharacterVaultBundle(character("mac", "Mac Peralta"), NOW)) });
    const empty: StoryData = {
      list: async () => [],
      get: async () => null,
      storyMessages: async () => [],
      put: async () => undefined,
    };
    const data = withVault(empty, bucket);
    const stories = await data.list<Story & { vaulted?: boolean }>("stories");
    expect(stories).toMatchObject([{ id: "s1", title: "Skipped a Grade", vaulted: true }]);
    expect((await data.storyMessages<StoryMessage>("s1")).map((m) => m.id)).toEqual(["m1"]);
    expect(await data.get("storyIndexes", "s1")).toMatchObject({ storyId: "s1" });
    await expect(data.put("playerCharacters", "mac", { id: "mac" })).rejects.toThrow(/in the Vault, which is read-only/);

    const tools = createStoryEngineTools({ data, access: "read", designDocument: "" });
    const listed = await tools.call("list_stories", { include_archived: true });
    expect(listed.text).toContain("in the Vault (read-only)");
    const hidden = await tools.call("list_stories", {});
    expect(hidden.text).not.toContain("Skipped a Grade");
  });

  it("only offers characters no other library story uses", () => {
    const stories = [skipped, story("s2", "Other", "mac")];
    expect(charactersFreedByVaulting(["s1"], stories)).toEqual(["jamie"]);
    expect(charactersFreedByVaulting(["s1", "s2"], stories).sort()).toEqual(["jamie", "mac"]);
    expect(characterVaultBlocker("mac", stories)).toContain('"Skipped a Grade"');
    expect(characterVaultBlocker("mac", stories, ["s1", "s2"])).toBeUndefined();
  });

  it("suggests stale stories (not favourites) and unused sheets", () => {
    const old = "2026-08-01T00:00:00.000Z";
    const stories = [story("a", "Old", "x", { updatedAt: old }), story("b", "Old fave", "x", { updatedAt: old, isFavorite: true }), story("c", "Fresh", "x")];
    expect(staleStories(stories, Date.parse(NOW)).map((s) => s.id)).toEqual(["a"]);
    expect(unusedCharacters([character("x", "X"), character("y", "Y")], stories).map((c) => c.id)).toEqual(["y"]);
  });

  describe("upload verification", () => {
    afterEach(() => vi.unstubAllGlobals());

    it("refuses an upload whose stored copy doesn't match what was sent", async () => {
      vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ key: "vault/story/s1.json", size: 1, sha256: "not-the-same" }), { status: 200 }));
      await expect(uploadVaultBundle(bundle)).rejects.toThrow(/didn't match what was sent, so nothing was removed/);
    });

    it("accepts it when the hashes match", async () => {
      const expected = await sha256Hex(JSON.stringify(bundle));
      vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ key: "vault/story/s1.json", size: 10, sha256: expected }), { status: 200 }));
      await expect(uploadVaultBundle(bundle)).resolves.toEqual({ key: "vault/story/s1.json", size: 10 });
    });
  });
});
