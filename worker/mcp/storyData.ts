// Read/write access to StoryEngine's synced records in D1 (the `records` table that
// cloud sync fills), behind a small interface so the tools can be tested without D1.

import type { SyncedStoreName } from "../../src/lib/sync/syncStores";

export interface StoryData {
	list<T>(store: SyncedStoreName): Promise<T[]>;
	get<T>(store: SyncedStoreName, id: string): Promise<T | null>;
	/** Every live message of one story, unsorted. */
	storyMessages<T>(storyId: string): Promise<T[]>;
	/** Writes a record as a change from "chatgpt"; devices pick it up on their next sync. */
	put(store: SyncedStoreName, id: string, record: object): Promise<void>;
}

interface D1PreparedStatement {
	bind(...values: unknown[]): D1PreparedStatement;
	all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
	first<T = Record<string, unknown>>(): Promise<T | null>;
	run(): Promise<unknown>;
}
export interface D1Like {
	prepare(query: string): D1PreparedStatement;
}

function parse<T>(rows: Array<{ data: string | null }>): T[] {
	return rows.flatMap((row) => (row.data ? [JSON.parse(row.data) as T] : []));
}

export function d1StoryData(db: D1Like): StoryData {
	return {
		async list<T>(store: SyncedStoreName) {
			const { results } = await db
				.prepare("SELECT data FROM records WHERE store = ?1 AND deleted = 0")
				.bind(store)
				.all<{ data: string | null }>();
			return parse<T>(results);
		},
		async get<T>(store: SyncedStoreName, id: string) {
			const row = await db
				.prepare("SELECT data FROM records WHERE store = ?1 AND id = ?2 AND deleted = 0")
				.bind(store, id)
				.first<{ data: string | null }>();
			return row?.data ? (JSON.parse(row.data) as T) : null;
		},
		async storyMessages<T>(storyId: string) {
			const { results } = await db
				.prepare(
					"SELECT data FROM records WHERE store = 'messages' AND deleted = 0 AND json_extract(data, '$.storyId') = ?1",
				)
				.bind(storyId)
				.all<{ data: string | null }>();
			return parse<T>(results);
		},
		async put(store: SyncedStoreName, id: string, record: object) {
			await db
				.prepare(
					`INSERT INTO records (store, id, data, deleted, updated_at, seq, device)
					 VALUES (?1, ?2, ?3, 0, ?4, (SELECT COALESCE(MAX(seq), 0) + 1 FROM records), 'chatgpt')
					 ON CONFLICT (store, id) DO UPDATE SET
					   data = excluded.data, deleted = 0, updated_at = excluded.updated_at,
					   seq = excluded.seq, device = excluded.device`,
				)
				.bind(store, id, JSON.stringify(record), Date.now())
				.run();
		},
	};
}
