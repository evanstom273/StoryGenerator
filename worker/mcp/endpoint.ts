// The AI connection endpoint: /mcp/<link key>, or /mcp with "Authorization: Bearer <key>".
// No OAuth: the key in the connector link is the credential, as in custom-dots.

import { ensureSchema, type Env } from "../api";
import designDocument from "./designDocument";
import { accessForKey } from "./link";
import { handleMcpPost } from "./rpc";
import { d1StoryData } from "./storyData";
import { createStoryEngineTools } from "./tools";
import { withVault } from "./vaultData";
import { readReviewGuide } from "./reviewGuide";

const MAX_BODY = 1024 * 1024;

const CORS: Record<string, string> = {
	"Access-Control-Allow-Origin": "*",
	"Access-Control-Allow-Methods": "POST, GET, DELETE, OPTIONS",
	"Access-Control-Allow-Headers": "Content-Type, Accept, Authorization, Mcp-Session-Id, MCP-Protocol-Version, Last-Event-ID",
	"Access-Control-Expose-Headers": "Mcp-Session-Id, MCP-Protocol-Version",
};

function reply(body: unknown, status: number, extra: Record<string, string> = {}) {
	return new Response(JSON.stringify(body), {
		status,
		headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...CORS, ...extra },
	});
}

export async function handleMcpRequest(request: Request, env: Env, pathKey: string | undefined): Promise<Response> {
	if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
	if (!env.SYNC_DB) return reply({ error: "StoryEngine's sync database isn't connected." }, 503);
	await ensureSchema(env.SYNC_DB);

	const header = request.headers.get("Authorization") ?? "";
	const key = pathKey ?? (header.startsWith("Bearer ") ? header.slice(7).trim() : "");
	const access = key ? await accessForKey(env.SYNC_DB, key) : null;
	if (!access) {
		return reply({ error: "Missing or old StoryEngine connector link. Copy it again from StoryEngine: Settings → Data → AI connection." }, 404);
	}
	if (request.method !== "POST") {
		return reply({ jsonrpc: "2.0", id: null, error: { code: -32000, message: "Method not allowed." } }, 405, { Allow: "POST" });
	}
	if (Number(request.headers.get("Content-Length") ?? 0) > MAX_BODY) return reply({ error: "Too big." }, 413);
	const body = await request.text();
	if (body.length > MAX_BODY) return reply({ error: "Too big." }, 413);

	const dispatch = createStoryEngineTools({
		data: withVault(d1StoryData(env.SYNC_DB), env.BACKUPS),
		access,
		designDocument,
		reviewGuide: async () => (await readReviewGuide(env.SYNC_DB!)).text,
	});
	const result = await handleMcpPost(body, dispatch);
	return new Response(result.body, { status: result.status, headers: { "Cache-Control": "no-store", ...CORS, ...result.headers } });
}
