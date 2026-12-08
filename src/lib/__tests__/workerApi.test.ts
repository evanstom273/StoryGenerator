import { describe, expect, it } from "vitest";
import { handleApi, tokensMatch, type Env } from "../../../worker/api";

const assets = { fetch: async () => new Response("app") };

function call(env: Partial<Env>, path: string, token?: string) {
	const request = new Request(`https://story.example${path}`, {
		headers: token ? { authorization: `Bearer ${token}` } : {},
	});
	return handleApi(request, { ASSETS: assets, ...env } as Env, new URL(request.url));
}

describe("StoryEngine Worker API lock", () => {
	it("refuses everything until SYNC_TOKEN is set on the Worker", async () => {
		const response = await call({}, "/api/sync/status", "anything");
		expect(response.status).toBe(503);
		expect(await response.json()).toMatchObject({ error: "not_configured" });
	});

	it("refuses a missing or wrong sync key", async () => {
		expect((await call({ SYNC_TOKEN: "right" }, "/api/sync/status")).status).toBe(401);
		expect((await call({ SYNC_TOKEN: "right" }, "/api/backups", "wrong")).status).toBe(401);
	});

	it("accepts the right key and reports which stores are connected", async () => {
		const response = await call({ SYNC_TOKEN: "right" }, "/api/sync/status", "right");
		expect(await response.json()).toEqual({ ok: true, sync: false, backups: false });
	});

	it("compares keys exactly", () => {
		expect(tokensMatch("abc", "abc")).toBe(true);
		expect(tokensMatch("abc", "abd")).toBe(false);
		expect(tokensMatch("abc", "abcd")).toBe(false);
		expect(tokensMatch("", "abc")).toBe(false);
	});
});
