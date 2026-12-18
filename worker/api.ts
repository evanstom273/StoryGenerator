/**
 * StoryEngine's private APIs, both locked by the SYNC_TOKEN secret:
 *
 *   /api/sync/*     device-to-device sync of story data through D1 (SYNC_DB)
 *   /api/backups*   whole-workspace backup files in R2 (BACKUPS)
 *   /api/vault*     vaulted stories and characters in R2 (BACKUPS, under vault/), never rotated
 *   /api/audio*     audiobook chapters in R2 (BACKUPS, under audio/<storyId>/)
 *
 * With no SYNC_TOKEN set, every API answers 503 "not_configured" and stores nothing.
 */
import {
	MAX_SYNC_RECORD_BYTES,
	SYNC_PULL_LIMIT,
	SYNC_PUSH_BATCH,
	isSyncedStore,
	type SyncChange,
	type SyncPulledChange,
} from "../src/lib/sync/syncStores";
import { LINK_SCHEMA, createLink, deleteLink, readLink } from "./mcp/link";
import { REVIEW_GUIDE_SCHEMA, readReviewGuide, saveReviewGuide } from "./mcp/reviewGuide";
import {
	VAULT_CATALOG_KEY,
	VAULT_PREFIX,
	catalogEntryFor,
	isVaultBundle,
	isVaultItemKey,
	sha256Hex,
	vaultKey,
	type VaultCatalogEntry,
} from "../src/lib/vaultShared";

// Minimal shapes of the Cloudflare bindings used here (avoids a types dependency).
interface D1PreparedStatement {
	bind(...values: unknown[]): D1PreparedStatement;
	all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
	first<T = Record<string, unknown>>(): Promise<T | null>;
	run(): Promise<unknown>;
}
export interface D1Database {
	prepare(query: string): D1PreparedStatement;
	batch(statements: D1PreparedStatement[]): Promise<unknown[]>;
	exec(query: string): Promise<unknown>;
}
interface R2Object {
	key: string;
	size: number;
	uploaded: Date;
}
interface R2ObjectBody extends R2Object {
	body: ReadableStream;
	text(): Promise<string>;
}
export interface R2Bucket {
	put(key: string, value: string | ArrayBuffer | ReadableStream, options?: { httpMetadata?: { contentType?: string } }): Promise<unknown>;
	get(key: string): Promise<R2ObjectBody | null>;
	list(options?: { prefix?: string; cursor?: string; limit?: number }): Promise<{
		objects: R2Object[];
		truncated: boolean;
		cursor?: string;
	}>;
	delete(keys: string | string[]): Promise<void>;
}
export interface Fetcher {
	fetch(request: Request): Promise<Response>;
}

export interface Env {
	ASSETS: Fetcher;
	SYNC_DB?: D1Database;
	BACKUPS?: R2Bucket;
	SYNC_TOKEN?: string;
}

/** Cloud backups kept in R2; older ones are removed after each upload. */
export const KEEP_CLOUD_BACKUPS = 30;
const BACKUP_PREFIX = "backups/";

const SCHEMA = [
	`CREATE TABLE IF NOT EXISTS records (
		store TEXT NOT NULL,
		id TEXT NOT NULL,
		data TEXT,
		deleted INTEGER NOT NULL DEFAULT 0,
		updated_at INTEGER NOT NULL,
		seq INTEGER NOT NULL,
		device TEXT,
		PRIMARY KEY (store, id)
	)`,
	"CREATE INDEX IF NOT EXISTS records_seq ON records (seq)",
	// Lets the AI connection fetch one story's messages without scanning every record.
	"CREATE INDEX IF NOT EXISTS records_story ON records (store, json_extract(data, '$.storyId'))",
	LINK_SCHEMA,
	REVIEW_GUIDE_SCHEMA,
];

let schemaReady: Promise<void> | null = null;

export function ensureSchema(db: D1Database) {
	schemaReady ??= db
		.batch(SCHEMA.map((sql) => db.prepare(sql)))
		.then(() => undefined)
		.catch((error) => {
			schemaReady = null;
			throw error;
		});
	return schemaReady;
}

function json(body: unknown, status = 200) {
	return new Response(JSON.stringify(body), {
		status,
		headers: { "content-type": "application/json", "cache-control": "no-store" },
	});
}

/** Compares secrets without leaking how many leading characters matched. */
export function tokensMatch(provided: string, expected: string) {
	const a = new TextEncoder().encode(provided);
	const b = new TextEncoder().encode(expected);
	let diff = a.length ^ b.length;
	for (let i = 0; i < Math.max(a.length, b.length); i += 1) {
		diff |= (a[i] ?? 0) ^ (b[i] ?? 0);
	}
	return diff === 0;
}

function authorize(request: Request, env: Env): Response | null {
	const expected = env.SYNC_TOKEN?.trim();
	if (!expected) {
		return json({ error: "not_configured", message: "Cloud sync is not set up on the server yet." }, 503);
	}
	const header = request.headers.get("authorization") ?? "";
	const provided = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
	if (!provided || !tokensMatch(provided, expected)) {
		return json({ error: "unauthorized", message: "That sync key is not right." }, 401);
	}
	return null;
}

async function handlePush(request: Request, env: Env, db: D1Database) {
	const body = (await request.json().catch(() => null)) as { deviceId?: string; changes?: SyncChange[] } | null;
	const changes = Array.isArray(body?.changes) ? body.changes : null;
	if (!changes || changes.length > SYNC_PUSH_BATCH) {
		return json({ error: "bad_request", message: `Send between 0 and ${SYNC_PUSH_BATCH} changes.` }, 400);
	}
	const device = typeof body?.deviceId === "string" ? body.deviceId.slice(0, 64) : null;
	const rejected: Array<{ store: string; id: string; reason: string }> = [];
	const statements: D1PreparedStatement[] = [];

	for (const change of changes) {
		if (!change || !isSyncedStore(String(change.store)) || typeof change.id !== "string" || !change.id) {
			rejected.push({ store: String(change?.store), id: String(change?.id), reason: "invalid" });
			continue;
		}
		const data = change.data === null ? null : JSON.stringify(change.data);
		if (data !== null && data.length > MAX_SYNC_RECORD_BYTES) {
			rejected.push({ store: change.store, id: change.id, reason: "too_large" });
			continue;
		}
		const updatedAt = Number.isFinite(change.updatedAt) ? Math.trunc(change.updatedAt) : 0;
		// Last write wins: an older change never overwrites a newer one. Each accepted
		// change gets the next sequence number, which is what devices pull by.
		statements.push(
			db
				.prepare(
					`INSERT INTO records (store, id, data, deleted, updated_at, seq, device)
					 VALUES (?1, ?2, ?3, ?4, ?5, (SELECT COALESCE(MAX(seq), 0) + 1 FROM records), ?6)
					 ON CONFLICT (store, id) DO UPDATE SET
					   data = excluded.data, deleted = excluded.deleted, updated_at = excluded.updated_at,
					   seq = excluded.seq, device = excluded.device
					 WHERE excluded.updated_at >= records.updated_at`,
				)
				.bind(change.store, change.id, data, data === null ? 1 : 0, updatedAt, device),
		);
	}

	if (statements.length) {
		await db.batch(statements);
	}
	return json({ accepted: statements.length, rejected });
}

async function handlePull(url: URL, db: D1Database) {
	const since = Math.max(0, Number(url.searchParams.get("since")) || 0);
	const limit = Math.min(SYNC_PULL_LIMIT, Math.max(1, Number(url.searchParams.get("limit")) || SYNC_PULL_LIMIT));
	const { results } = await db
		.prepare("SELECT store, id, data, deleted, updated_at, seq, device FROM records WHERE seq > ?1 ORDER BY seq LIMIT ?2")
		.bind(since, limit)
		.all<{ store: string; id: string; data: string | null; deleted: number; updated_at: number; seq: number; device: string | null }>();

	const changes: SyncPulledChange[] = [];
	for (const row of results) {
		if (!isSyncedStore(row.store)) continue;
		changes.push({
			store: row.store,
			id: row.id,
			data: row.deleted || row.data === null ? null : (JSON.parse(row.data) as Record<string, unknown>),
			updatedAt: row.updated_at,
			seq: row.seq,
			device: row.device,
		});
	}
	const nextSince = results.length ? results[results.length - 1]!.seq : since;
	return json({ changes, nextSince, hasMore: results.length === limit });
}

function backupKey(now: Date) {
	return `${BACKUP_PREFIX}${now.toISOString().replace(/[:.]/g, "-")}.json`;
}

async function listBackups(bucket: R2Bucket) {
	const objects: R2Object[] = [];
	let cursor: string | undefined;
	do {
		const page = await bucket.list({ prefix: BACKUP_PREFIX, cursor, limit: 1000 });
		objects.push(...page.objects);
		cursor = page.truncated ? page.cursor : undefined;
	} while (cursor);
	return objects.sort((a, b) => b.key.localeCompare(a.key));
}

// ── Vault ───────────────────────────────────────────────────────────────────
// One file per vaulted story/character, plus vault/catalog.json so listing doesn't
// need every file. The catalog is rebuilt from the files whenever they disagree.

async function listVaultKeys(bucket: R2Bucket) {
	const keys: Array<{ key: string; size: number }> = [];
	let cursor: string | undefined;
	do {
		const page = await bucket.list({ prefix: VAULT_PREFIX, cursor, limit: 1000 });
		for (const object of page.objects) if (isVaultItemKey(object.key)) keys.push({ key: object.key, size: object.size });
		cursor = page.truncated ? page.cursor : undefined;
	} while (cursor);
	return keys;
}

async function readCatalog(bucket: R2Bucket): Promise<VaultCatalogEntry[]> {
	const object = await bucket.get(VAULT_CATALOG_KEY);
	if (!object) return [];
	try {
		const parsed = JSON.parse(await object.text()) as { entries?: VaultCatalogEntry[] };
		return Array.isArray(parsed.entries) ? parsed.entries : [];
	} catch {
		return [];
	}
}

async function writeCatalog(bucket: R2Bucket, entries: VaultCatalogEntry[]) {
	await bucket.put(VAULT_CATALOG_KEY, JSON.stringify({ entries }), { httpMetadata: { contentType: "application/json" } });
}

/** The catalog, made to match the files actually in the bucket. */
export async function loadVaultCatalog(bucket: R2Bucket): Promise<VaultCatalogEntry[]> {
	const [catalog, files] = await Promise.all([readCatalog(bucket), listVaultKeys(bucket)]);
	const fileKeys = new Set(files.map((file) => file.key));
	let entries = catalog.filter((entry) => fileKeys.has(entry.key));
	let changed = entries.length !== catalog.length;
	const known = new Set(entries.map((entry) => entry.key));
	for (const file of files) {
		if (known.has(file.key)) continue;
		const object = await bucket.get(file.key);
		if (!object) continue;
		try {
			const bundle = JSON.parse(await object.text());
			if (isVaultBundle(bundle)) {
				entries.push(catalogEntryFor(bundle, file.size));
				changed = true;
			}
		} catch {
			// A damaged file stays in the bucket but isn't listed.
		}
	}
	entries = entries.sort((a, b) => b.vaultedAt.localeCompare(a.vaultedAt));
	if (changed) await writeCatalog(bucket, entries);
	return entries;
}

export async function readVaultBundleText(bucket: R2Bucket, key: string) {
	if (!isVaultItemKey(key)) return null;
	const object = await bucket.get(key);
	return object ? object.text() : null;
}

async function handleVault(request: Request, url: URL, bucket: R2Bucket) {
	if (url.pathname === "/api/vault" && request.method === "GET") {
		return json({ entries: await loadVaultCatalog(bucket) });
	}
	if (url.pathname !== "/api/vault/item") return json({ error: "not_found" }, 404);
	const key = url.searchParams.get("key") ?? "";

	if (request.method === "PUT") {
		const text = await request.text();
		let bundle: unknown;
		try {
			bundle = JSON.parse(text);
		} catch {
			bundle = null;
		}
		if (!isVaultBundle(bundle)) return json({ error: "bad_request", message: "That is not a StoryEngine vault file." }, 400);
		const expectedKey = vaultKey(bundle.kind, bundle.id);
		await bucket.put(expectedKey, text, { httpMetadata: { contentType: "application/json" } });
		// Read it back and hash what R2 actually holds, so the app only deletes its
		// local copy once the vault copy is known to be complete.
		const stored = await bucket.get(expectedKey);
		const storedText = stored ? await stored.text() : "";
		const entries = (await readCatalog(bucket)).filter((entry) => entry.key !== expectedKey);
		entries.unshift(catalogEntryFor(bundle, storedText.length));
		await writeCatalog(bucket, entries);
		return json({ key: expectedKey, size: storedText.length, sha256: await sha256Hex(storedText) });
	}
	if (!isVaultItemKey(key)) return json({ error: "not_found" }, 404);
	if (request.method === "GET") {
		const text = await readVaultBundleText(bucket, key);
		if (text === null) return json({ error: "not_found" }, 404);
		return new Response(text, { headers: { "content-type": "application/json", "cache-control": "no-store" } });
	}
	if (request.method === "DELETE") {
		await bucket.delete(key);
		await writeCatalog(bucket, (await readCatalog(bucket)).filter((entry) => entry.key !== key));
		return json({ deleted: key });
	}
	return json({ error: "not_found" }, 404);
}

const AUDIO_PREFIX = "audio/";
const AUDIO_MAX_BYTES = 90 * 1024 * 1024;
const AUDIO_KEY = /^audio\/[A-Za-z0-9_-]{1,120}\/[A-Za-z0-9_.-]{1,200}\.(webm|wav|mp3|json)$/;
const AUDIO_TYPES: Record<string, string> = { webm: "audio/webm", wav: "audio/wav", mp3: "audio/mpeg", json: "application/json" };

/**
 * Audiobook chapters: audio files and their small JSON manifests, kept per
 * story under audio/<storyId>/. Never rotated; the app deletes them.
 */
async function handleAudio(request: Request, url: URL, bucket: R2Bucket) {
	if (url.pathname === "/api/audio" && request.method === "GET") {
		const storyId = url.searchParams.get("storyId") ?? "";
		if (!/^[A-Za-z0-9_-]{1,120}$/.test(storyId)) return json({ error: "bad_request" }, 400);
		const objects: R2Object[] = [];
		let cursor: string | undefined;
		do {
			const page = await bucket.list({ prefix: `${AUDIO_PREFIX}${storyId}/`, cursor, limit: 1000 });
			objects.push(...page.objects);
			cursor = page.truncated ? page.cursor : undefined;
		} while (cursor);
		return json({ objects: objects.map((object) => ({ key: object.key, size: object.size, uploaded: object.uploaded.toISOString() })) });
	}
	if (url.pathname !== "/api/audio/item") return json({ error: "not_found" }, 404);
	const key = url.searchParams.get("key") ?? "";
	const match = AUDIO_KEY.exec(key);
	if (!match) return json({ error: "bad_request", message: "That isn't an audiobook file." }, 400);
	const contentType = AUDIO_TYPES[match[1]!]!;
	if (request.method === "PUT") {
		const length = Number(request.headers.get("content-length") ?? 0);
		if (length > AUDIO_MAX_BYTES) return json({ error: "too_large", message: "That chapter's audio is too big to store." }, 413);
		const body = await request.arrayBuffer();
		if (!body.byteLength || body.byteLength > AUDIO_MAX_BYTES) return json({ error: "bad_request", message: "Empty or too large." }, 400);
		await bucket.put(key, body, { httpMetadata: { contentType } });
		return json({ key, size: body.byteLength });
	}
	if (request.method === "GET") {
		const object = await bucket.get(key);
		if (!object) return json({ error: "not_found" }, 404);
		return new Response(object.body, { headers: { "content-type": contentType, "cache-control": "no-store" } });
	}
	if (request.method === "DELETE") {
		await bucket.delete(key);
		return json({ deleted: key });
	}
	return json({ error: "not_found" }, 404);
}

async function handleBackupUpload(request: Request, bucket: R2Bucket) {
	const text = await request.text();
	try {
		const parsed = JSON.parse(text) as { backupVersion?: unknown };
		if (Number(parsed?.backupVersion) !== 1) throw new Error("version");
	} catch {
		return json({ error: "bad_request", message: "That is not a StoryEngine backup." }, 400);
	}
	const key = backupKey(new Date());
	await bucket.put(key, text, { httpMetadata: { contentType: "application/json" } });
	const stale = (await listBackups(bucket)).slice(KEEP_CLOUD_BACKUPS).map((object) => object.key);
	if (stale.length) await bucket.delete(stale);
	return json({ key, size: text.length });
}

export async function handleApi(request: Request, env: Env, url: URL): Promise<Response> {
	const denied = authorize(request, env);
	if (denied) return denied;

	try {
		if (url.pathname === "/api/sync/status" && request.method === "GET") {
			return json({ ok: true, sync: Boolean(env.SYNC_DB), backups: Boolean(env.BACKUPS) });
		}

		if (url.pathname === "/api/mcp-link") {
			if (!env.SYNC_DB) return json({ error: "not_configured", message: "The sync database is not connected." }, 503);
			await ensureSchema(env.SYNC_DB);
			if (request.method === "GET") return json(await readLink(env.SYNC_DB));
			if (request.method === "DELETE") {
				await deleteLink(env.SYNC_DB);
				return json({ enabled: false, access: null, createdAt: null });
			}
			if (request.method === "POST") {
				const body = (await request.json().catch(() => null)) as { access?: unknown } | null;
				const access = body?.access === "edit" ? "edit" : "read";
				return json(await createLink(env.SYNC_DB, access));
			}
		}

		if (url.pathname === "/api/review-guide") {
			if (!env.SYNC_DB) return json({ error: "not_configured", message: "The sync database is not connected." }, 503);
			await ensureSchema(env.SYNC_DB);
			if (request.method === "GET") return json(await readReviewGuide(env.SYNC_DB));
			if (request.method === "PUT") {
				const body = (await request.json().catch(() => null)) as { text?: unknown } | null;
				return json(await saveReviewGuide(env.SYNC_DB, typeof body?.text === "string" ? body.text : ""));
			}
		}

		if (url.pathname.startsWith("/api/sync/")) {
			if (!env.SYNC_DB) return json({ error: "not_configured", message: "The sync database is not connected." }, 503);
			await ensureSchema(env.SYNC_DB);
			if (url.pathname === "/api/sync/push" && request.method === "POST") return await handlePush(request, env, env.SYNC_DB);
			if (url.pathname === "/api/sync/pull" && request.method === "GET") return await handlePull(url, env.SYNC_DB);
		}

		if (url.pathname === "/api/vault" || url.pathname.startsWith("/api/vault/")) {
			if (!env.BACKUPS) return json({ error: "not_configured", message: "The cloud storage bucket is not connected." }, 503);
			return await handleVault(request, url, env.BACKUPS);
		}

		if (url.pathname === "/api/audio" || url.pathname.startsWith("/api/audio/")) {
			if (!env.BACKUPS) return json({ error: "not_configured", message: "The cloud storage bucket is not connected." }, 503);
			return await handleAudio(request, url, env.BACKUPS);
		}

		if (url.pathname === "/api/backups" || url.pathname.startsWith("/api/backups/")) {
			if (!env.BACKUPS) return json({ error: "not_configured", message: "The backup bucket is not connected." }, 503);
			if (url.pathname === "/api/backups" && request.method === "GET") {
				const backups = await listBackups(env.BACKUPS);
				return json({
					backups: backups.map((object) => ({ key: object.key, size: object.size, uploaded: object.uploaded.toISOString() })),
				});
			}
			if (url.pathname === "/api/backups" && request.method === "PUT") return await handleBackupUpload(request, env.BACKUPS);
			if (request.method === "GET") {
				const key = decodeURIComponent(url.pathname.slice("/api/backups/".length));
				if (!key.startsWith(BACKUP_PREFIX) || key.includes("..")) return json({ error: "not_found" }, 404);
				const object = await env.BACKUPS.get(key);
				if (!object) return json({ error: "not_found" }, 404);
				return new Response(await object.text(), {
					headers: { "content-type": "application/json", "cache-control": "no-store" },
				});
			}
		}

		return json({ error: "not_found" }, 404);
	} catch (error) {
		return json({ error: "server_error", message: error instanceof Error ? error.message : "Unexpected error." }, 500);
	}
}
