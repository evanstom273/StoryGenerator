// StoryEngine as an MCP server: Streamable HTTP with plain JSON replies, no SSE and no
// stored sessions. Each POST is one JSON-RPC message (or a batch from older clients) and
// is answered straight away. Ported from custom-dots, which ChatGPT already connects to.

export const PROTOCOL_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
export const SERVER_INFO = { name: "storyengine", title: "StoryEngine", version: "1.0.0" };

export interface ToolAnnotations {
	title?: string;
	readOnlyHint?: boolean;
	destructiveHint?: boolean;
	idempotentHint?: boolean;
	openWorldHint?: boolean;
}

export interface ToolListing {
	name: string;
	title: string;
	description: string;
	inputSchema: Record<string, unknown>;
	annotations: ToolAnnotations;
}

export interface ToolAnswer {
	text: string;
	isError?: boolean;
}

export interface McpDispatch {
	instructions: string;
	tools(): ToolListing[];
	/** Null: there is no such tool. */
	call(name: string, args: Record<string, unknown>): Promise<ToolAnswer | null>;
}

export interface HttpReply {
	status: number;
	body: string | null;
	headers: Record<string, string>;
}

interface RpcMessage {
	jsonrpc?: unknown;
	id?: unknown;
	method?: unknown;
	params?: unknown;
}

const JSON_HEADERS = { "Content-Type": "application/json" };

function rpcError(id: unknown, code: number, message: string) {
	return { jsonrpc: "2.0", id: id ?? null, error: { code, message } };
}

function negotiate(requested: unknown): string {
	return typeof requested === "string" && PROTOCOL_VERSIONS.includes(requested) ? requested : PROTOCOL_VERSIONS[0]!;
}

async function answer(msg: RpcMessage, dispatch: McpDispatch): Promise<unknown | null> {
	const isRequest = msg.id !== undefined && msg.id !== null;
	if (msg.jsonrpc !== "2.0" || typeof msg.method !== "string") {
		if (!isRequest && msg.method === undefined) return null;
		return rpcError(msg.id, -32600, "Invalid request.");
	}
	// Notifications (initialized, cancelled) need no answer.
	if (!isRequest) return null;
	const params = (msg.params && typeof msg.params === "object" ? msg.params : {}) as Record<string, unknown>;
	const ok = (result: unknown) => ({ jsonrpc: "2.0", id: msg.id, result });

	switch (msg.method) {
		case "initialize":
			return ok({
				protocolVersion: negotiate(params.protocolVersion),
				capabilities: { tools: { listChanged: false } },
				serverInfo: SERVER_INFO,
				instructions: dispatch.instructions,
			});
		case "ping":
			return ok({});
		case "tools/list":
			return ok({ tools: dispatch.tools() });
		case "tools/call": {
			const name = typeof params.name === "string" ? params.name : "";
			const args = (params.arguments && typeof params.arguments === "object" && !Array.isArray(params.arguments)
				? params.arguments
				: {}) as Record<string, unknown>;
			let result: ToolAnswer | null;
			try {
				result = await dispatch.call(name, args);
			} catch (error) {
				result = { text: error instanceof Error ? error.message : "Something went wrong.", isError: true };
			}
			if (!result) return rpcError(msg.id, -32602, `Unknown tool: ${name || "(none)"}.`);
			return ok({ content: [{ type: "text", text: result.text }], ...(result.isError ? { isError: true } : {}) });
		}
		case "resources/list":
			return ok({ resources: [] });
		case "resources/templates/list":
			return ok({ resourceTemplates: [] });
		case "prompts/list":
			return ok({ prompts: [] });
		default:
			return rpcError(msg.id, -32601, `Method not found: ${msg.method}.`);
	}
}

/** One POST to the MCP endpoint. */
export async function handleMcpPost(body: string, dispatch: McpDispatch): Promise<HttpReply> {
	let parsed: unknown;
	try {
		parsed = JSON.parse(body);
	} catch {
		return { status: 400, body: JSON.stringify(rpcError(null, -32700, "Parse error.")), headers: JSON_HEADERS };
	}
	if (Array.isArray(parsed)) {
		if (parsed.length === 0) return { status: 400, body: JSON.stringify(rpcError(null, -32600, "Empty batch.")), headers: JSON_HEADERS };
		const out: unknown[] = [];
		for (const message of parsed.slice(0, 50)) {
			const reply = await answer((message ?? {}) as RpcMessage, dispatch);
			if (reply) out.push(reply);
		}
		return out.length ? { status: 200, body: JSON.stringify(out), headers: JSON_HEADERS } : { status: 202, body: null, headers: {} };
	}
	if (!parsed || typeof parsed !== "object") {
		return { status: 400, body: JSON.stringify(rpcError(null, -32600, "Invalid request.")), headers: JSON_HEADERS };
	}
	const reply = await answer(parsed as RpcMessage, dispatch);
	return reply ? { status: 200, body: JSON.stringify(reply), headers: JSON_HEADERS } : { status: 202, body: null, headers: {} };
}
