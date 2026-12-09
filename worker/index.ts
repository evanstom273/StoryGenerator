/**
 * StoryEngine's Cloudflare Worker: serves the built app exactly as before, sends /api/*
 * to the private sync and backup APIs (./api.ts) and /mcp to the AI connection
 * (./mcp/endpoint.ts).
 *
 * Only the default export may live here: the Workers runtime treats every named
 * export of the entry module as an entry point and refuses to start otherwise.
 */
import { handleApi, type Env } from "./api";
import { handleMcpRequest } from "./mcp/endpoint";

export default {
	async fetch(request: Request, env: Env): Promise<Response> {
		const url = new URL(request.url);
		if (url.pathname.startsWith("/api/")) {
			return handleApi(request, env, url);
		}
		const mcpPath = /^\/mcp(?:\/([^/]+))?\/?$/.exec(url.pathname);
		if (mcpPath) {
			return handleMcpRequest(request, env, mcpPath[1]);
		}
		// No OAuth: connector clients that look for it should find nothing, not the app.
		if (url.pathname.startsWith("/.well-known/oauth")) {
			return new Response(JSON.stringify({ error: "Not found" }), { status: 404, headers: { "Content-Type": "application/json" } });
		}
		return env.ASSETS.fetch(request);
	},
};
