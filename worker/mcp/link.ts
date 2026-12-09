// The AI connection's connector link. Only the SHA-256 of the link key is stored (one
// row, so making a new link revokes the old one); the key itself is shown once.

import type { McpAccess } from "./tools";

export interface LinkDb {
	prepare(query: string): {
		bind(...values: unknown[]): { first<T>(): Promise<T | null>; run(): Promise<unknown> };
		first<T>(): Promise<T | null>;
		run(): Promise<unknown>;
	};
}

export const LINK_SCHEMA = `CREATE TABLE IF NOT EXISTS mcp_link (
	id INTEGER PRIMARY KEY CHECK (id = 1),
	key_hash TEXT NOT NULL,
	access TEXT NOT NULL,
	created_at INTEGER NOT NULL
)`;

const KEY_PATTERN = /^[A-Za-z0-9_-]{32,128}$/;

async function sha256(text: string) {
	const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
	return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function newKey() {
	const bytes = crypto.getRandomValues(new Uint8Array(32));
	return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export type LinkStatus = { enabled: boolean; access: McpAccess | null; createdAt: number | null };

export async function readLink(db: LinkDb): Promise<LinkStatus> {
	const row = await db.prepare("SELECT access, created_at FROM mcp_link WHERE id = 1").first<{ access: McpAccess; created_at: number }>();
	return row ? { enabled: true, access: row.access, createdAt: row.created_at } : { enabled: false, access: null, createdAt: null };
}

/** Makes a new link key, replacing (and so revoking) any previous one. */
export async function createLink(db: LinkDb, access: McpAccess) {
	const key = newKey();
	const createdAt = Date.now();
	await db
		.prepare(
			`INSERT INTO mcp_link (id, key_hash, access, created_at) VALUES (1, ?1, ?2, ?3)
			 ON CONFLICT (id) DO UPDATE SET key_hash = excluded.key_hash, access = excluded.access, created_at = excluded.created_at`,
		)
		.bind(await sha256(key), access, createdAt)
		.run();
	return { key, access, createdAt };
}

export async function deleteLink(db: LinkDb) {
	await db.prepare("DELETE FROM mcp_link WHERE id = 1").run();
}

/** The access a key grants, or null when it isn't the live link's key. */
export async function accessForKey(db: LinkDb, key: string): Promise<McpAccess | null> {
	if (!KEY_PATTERN.test(key)) return null;
	const row = await db.prepare("SELECT key_hash, access FROM mcp_link WHERE id = 1").first<{ key_hash: string; access: McpAccess }>();
	if (!row) return null;
	const hash = await sha256(key);
	let diff = hash.length ^ row.key_hash.length;
	for (let i = 0; i < hash.length; i += 1) diff |= hash.charCodeAt(i) ^ (row.key_hash.charCodeAt(i) || 0);
	return diff === 0 ? row.access : null;
}
