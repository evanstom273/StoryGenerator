import { isCloudSyncEnabled } from "./sync/syncConfig";
import { SYNCED_STORES, isSyncedStore, type SyncChange, type SyncedStoreName } from "./sync/syncStores";

const DATABASE_NAME = "story-engine-db";
const DATABASE_VERSION = 16;

export type StoreName =
  | "universes"
  | "playerCharacters"
  | "stories"
  | "messages"
  | "deletedMessages"
  | "syncOutbox"
  | "storyMetaMessages"
  | "metaChatConversations"
  | "metaChatThreads"
  | "storyChapters"
  | "aiSettings"
  | "storyAiConfigs"
  | "universeImports"
  | "storySummaries"
  | "storyStates"
  | "backgroundJobs"
  | "storyUiStates"
  | "developerBugs"
  | "developerFeatureRequests"
  | "developerTestingNotes"
  | "autoBackups"
  | "geminiTtsCache"
  | "mediaLibrary"
  | "storyIndexes"
  | "setupTemplates";

let databasePromise: Promise<IDBDatabase> | null = null;

function ensureIndexedDb() {
  if (typeof indexedDB === "undefined") {
    throw new Error("IndexedDB is not available in this browser.");
  }
}

export function openStoryEngineDatabase() {
  ensureIndexedDb();

  if (databasePromise) {
    return databasePromise;
  }

  databasePromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
    let failed = false;

    request.onupgradeneeded = (event) => {
      const database = request.result;
      const transaction = request.transaction;
      const oldVersion = event.oldVersion;
      const newVersion = event.newVersion ?? DATABASE_VERSION;

      if (!transaction) {
        throw new Error("IndexedDB upgrade transaction was not available.");
      }

      const ensureStore = <T extends StoreName>(
        storeName: T,
        options: IDBObjectStoreParameters,
      ) => {
        if (!database.objectStoreNames.contains(storeName)) {
          return database.createObjectStore(storeName, options);
        }
        return transaction.objectStore(storeName);
      };

      const ensureIndex = (
        store: IDBObjectStore,
        indexName: string,
        keyPath: string | string[],
        options: IDBIndexParameters,
      ) => {
        if (store.indexNames.contains(indexName)) {
          return;
        }
        store.createIndex(indexName, keyPath, options);
      };

      ensureStore("universes", { keyPath: "id" });

      const playerCharacters = ensureStore("playerCharacters", {
        keyPath: "id",
      });
      ensureIndex(playerCharacters, "universeId", "universeId", {
        unique: false,
      });
      ensureIndex(playerCharacters, "universeIds", "universeIds", {
        unique: false,
        multiEntry: true,
      });

      const stories = ensureStore("stories", { keyPath: "id" });
      ensureIndex(stories, "universeId", "universeId", { unique: false });
      ensureIndex(stories, "universeIds", "universeIds", {
        unique: false,
        multiEntry: true,
      });
      ensureIndex(stories, "playerCharacterId", "playerCharacterId", {
        unique: false,
      });

      const messages = ensureStore("messages", { keyPath: "id" });
      ensureIndex(messages, "storyId", "storyId", { unique: false });

      ensureStore("metaChatConversations", { keyPath: "id" });
      ensureStore("metaChatThreads", { keyPath: "id" });
      const storyMetaMessages = ensureStore("storyMetaMessages", {
        keyPath: "id",
      });
      ensureIndex(storyMetaMessages, "storyId", "storyId", { unique: false });

      const storyChapters = ensureStore("storyChapters", { keyPath: "id" });
      ensureIndex(storyChapters, "storyId", "storyId", { unique: false });

      ensureStore("aiSettings", { keyPath: "id" });

      const storyAiConfigs = ensureStore("storyAiConfigs", { keyPath: "id" });
      ensureIndex(storyAiConfigs, "storyId", "storyId", { unique: false });

      const universeImports = ensureStore("universeImports", { keyPath: "id" });
      ensureIndex(universeImports, "universeId", "universeId", {
        unique: false,
      });

      const storySummaries = ensureStore("storySummaries", { keyPath: "id" });
      ensureIndex(storySummaries, "storyId", "storyId", { unique: false });

      const storyStates = ensureStore("storyStates", { keyPath: "id" });
      ensureIndex(storyStates, "storyId", "storyId", { unique: false });

      const backgroundJobs = ensureStore("backgroundJobs", { keyPath: "id" });
      ensureIndex(backgroundJobs, "storyId", "storyId", { unique: false });
      ensureIndex(backgroundJobs, "status", "status", { unique: false });

      const storyUiStates = ensureStore("storyUiStates", { keyPath: "id" });
      ensureIndex(storyUiStates, "storyId", "storyId", { unique: true });

      ensureStore("developerBugs", { keyPath: "id" });
      ensureStore("developerFeatureRequests", { keyPath: "id" });
      ensureStore("developerTestingNotes", { keyPath: "id" });

      ensureStore("syncOutbox", { keyPath: "key" });

      const deletedMessages = ensureStore("deletedMessages", { keyPath: "id" });
      ensureIndex(deletedMessages, "storyId", "storyId", { unique: false });

      const autoBackups = ensureStore("autoBackups", { keyPath: "id" });
      ensureIndex(autoBackups, "createdAt", "createdAt", { unique: false });

      const geminiTtsCache = ensureStore("geminiTtsCache", { keyPath: "id" });
      ensureIndex(geminiTtsCache, "createdAtMs", "createdAtMs", {
        unique: false,
      });

      const mediaLibrary = ensureStore("mediaLibrary", { keyPath: "id" });
      ensureIndex(mediaLibrary, "libraryKey", "libraryKey", { unique: true });
      ensureIndex(mediaLibrary, "category", "category", { unique: false });
      ensureIndex(mediaLibrary, "storyId", "storyId", { unique: false });
      ensureIndex(mediaLibrary, "createdAtMs", "createdAtMs", {
        unique: false,
      });

      ensureStore("storyIndexes", { keyPath: "storyId" });
      ensureStore("setupTemplates", { keyPath: "id" });

      const runMigrations = (fromVersion: number, toVersion: number) => {
        if (fromVersion < 2 && toVersion >= 2) {
          return;
        }

        if (fromVersion < 3 && toVersion >= 3) {
          return;
        }

        if (fromVersion < 4 && toVersion >= 4) {
          return;
        }

        if (fromVersion < 5 && toVersion >= 5) {
          return;
        }

        if (fromVersion < 6 && toVersion >= 6) {
          return;
        }

        if (fromVersion < 7 && toVersion >= 7) {
          const migrateUniverseIds = (
            storeName: "playerCharacters" | "stories",
          ) => {
            const store = transaction.objectStore(storeName);
            const request = store.openCursor();

            request.onsuccess = () => {
              const cursor = request.result;
              if (!cursor) {
                return;
              }

              const record = cursor.value as {
                universeId?: string;
                universeIds?: string[];
              };

              if (!record.universeIds?.length && record.universeId?.trim()) {
                cursor.update({
                  ...record,
                  universeIds: [record.universeId.trim()],
                });
              }

              cursor.continue();
            };
          };

          migrateUniverseIds("playerCharacters");
          migrateUniverseIds("stories");
        }

        if (fromVersion < 8 && toVersion >= 8) {
          return;
        }

        if (fromVersion < 9 && toVersion >= 9) {
          return;
        }

        if (fromVersion < 10 && toVersion >= 10) {
          return;
        }

        if (fromVersion < 11 && toVersion >= 11) {
          ensureStore("storyIndexes", { keyPath: "storyId" });
        }
      };

      runMigrations(oldVersion, newVersion);
    };

    request.onsuccess = () => {
      const database = request.result;
      if (failed) {
        database.close();
        return;
      }
      database.onversionchange = () => {
        database.close();
        databasePromise = null;
      };
      resolve(database);
    };
    request.onblocked = () => {
      failed = true;
      databasePromise = null;
      reject(
        new Error(
          "Close other StoryEngine tabs, then reload to finish the storage upgrade.",
        ),
      );
    };
    request.onerror = () => {
      failed = true;
      databasePromise = null;
      reject(request.error ?? new Error("Unable to open IndexedDB."));
    };
  });

  return databasePromise;
}

export async function getAllFromStore<RecordType>(storeName: StoreName) {
  const database = await openStoryEngineDatabase();

  return new Promise<RecordType[]>((resolve, reject) => {
    const transaction = database.transaction(storeName, "readonly");
    const request = transaction.objectStore(storeName).getAll();

    request.onsuccess = () => resolve((request.result as RecordType[]) ?? []);
    request.onerror = () =>
      reject(request.error ?? new Error(`Unable to read ${storeName}.`));
  });
}

export async function getFromStore<RecordType>(
  storeName: StoreName,
  id: string,
) {
  const database = await openStoryEngineDatabase();

  return new Promise<RecordType | null>((resolve, reject) => {
    const transaction = database.transaction(storeName, "readonly");
    const request = transaction.objectStore(storeName).get(id);

    request.onsuccess = () => resolve((request.result as RecordType) ?? null);
    request.onerror = () =>
      reject(request.error ?? new Error(`Unable to read ${storeName}.`));
  });
}

export async function putInStore<RecordType extends { id: string }>(
  storeName: StoreName,
  value: RecordType,
) {
  const database = await openStoryEngineDatabase();

  return new Promise<RecordType>((resolve, reject) => {
    const { transaction, track } = openWriteTransaction(database, storeName);
    transaction.objectStore(storeName).put(value);
    track(recordKey(storeName, value));

    transaction.oncomplete = () => {
      notifySyncDirty(track);
      resolve(value);
    };
    transaction.onerror = () =>
      reject(transaction.error ?? new Error(`Unable to save ${storeName}.`));
  });
}

export async function putManyInStore<RecordType extends { id: string }>(
  storeName: StoreName,
  values: RecordType[],
) {
  if (!values.length) {
    return;
  }

  const database = await openStoryEngineDatabase();

  await new Promise<void>((resolve, reject) => {
    const { transaction, track } = openWriteTransaction(database, storeName);
    const store = transaction.objectStore(storeName);

    for (const value of values) {
      store.put(value);
      track(recordKey(storeName, value));
    }

    transaction.oncomplete = () => {
      notifySyncDirty(track);
      resolve();
    };
    transaction.onerror = () =>
      reject(transaction.error ?? new Error(`Unable to save ${storeName}.`));
  });
}

export async function deleteFromStore(storeName: StoreName, id: string) {
  const database = await openStoryEngineDatabase();

  return new Promise<void>((resolve, reject) => {
    const { transaction, track } = openWriteTransaction(database, storeName);
    transaction.objectStore(storeName).delete(id);
    track(id);

    transaction.oncomplete = () => {
      notifySyncDirty(track);
      resolve();
    };
    transaction.onerror = () =>
      reject(transaction.error ?? new Error(`Unable to delete ${storeName}.`));
  });
}

export async function getAllByIndex<RecordType>(
  storeName: StoreName,
  indexName: string,
  value: string,
) {
  const database = await openStoryEngineDatabase();

  return new Promise<RecordType[]>((resolve, reject) => {
    const transaction = database.transaction(storeName, "readonly");
    const index = transaction.objectStore(storeName).index(indexName);
    const request = index.getAll(value);

    request.onsuccess = () => resolve((request.result as RecordType[]) ?? []);
    request.onerror = () =>
      reject(request.error ?? new Error(`Unable to read ${storeName}.`));
  });
}

export async function deleteAllByIndex(
  storeName: StoreName,
  indexName: string,
  value: string,
) {
  const database = await openStoryEngineDatabase();

  return new Promise<void>((resolve, reject) => {
    const { transaction, track } = openWriteTransaction(database, storeName);
    const index = transaction.objectStore(storeName).index(indexName);
    const request = index.openCursor(IDBKeyRange.only(value));

    request.onsuccess = () => {
      const cursor = request.result;

      if (!cursor) {
        return;
      }

      track(String(cursor.primaryKey));
      cursor.delete();
      cursor.continue();
    };

    transaction.oncomplete = () => {
      notifySyncDirty(track);
      resolve();
    };
    transaction.onerror = () =>
      reject(transaction.error ?? new Error(`Unable to clear ${storeName}.`));
  });
}

export async function clearStore(storeName: StoreName) {
  const database = await openStoryEngineDatabase();

  return new Promise<void>((resolve, reject) => {
    const { transaction, track } = openWriteTransaction(database, storeName);
    const store = transaction.objectStore(storeName);
    if (track.active) {
      // Record every key first so the clear reaches other devices as deletes.
      const keys = store.getAllKeys();
      keys.onsuccess = () => {
        for (const key of keys.result) track(String(key));
        store.clear();
      };
    } else {
      store.clear();
    }

    transaction.oncomplete = () => {
      notifySyncDirty(track);
      resolve();
    };
    transaction.onerror = () =>
      reject(transaction.error ?? new Error(`Unable to clear ${storeName}.`));
  });
}

// ---------------------------------------------------------------------------
// Cloud sync support. While sync is on, every write to a synced store also
// records the changed key in syncOutbox, in the same transaction, so a change
// can never be saved without being queued for upload.

export type SyncOutboxEntry = { key: string; store: SyncedStoreName; id: string; at: number };

type Tracker = ((id: string | undefined) => void) & { active: boolean; count: number };

function outboxKey(store: string, id: string) {
  return `${store}\u0000${id}`;
}

function recordKey(storeName: StoreName, value: unknown) {
  if (!isSyncedStore(storeName)) return undefined;
  const key = (value as Record<string, unknown> | null)?.[SYNCED_STORES[storeName]];
  return typeof key === "string" ? key : undefined;
}

function openWriteTransaction(database: IDBDatabase, storeName: StoreName) {
  const active = isSyncedStore(storeName) && isCloudSyncEnabled();
  const transaction = database.transaction(active ? [storeName, "syncOutbox"] : storeName, "readwrite");
  const outbox = active ? transaction.objectStore("syncOutbox") : null;
  const at = Date.now();
  const track = ((id: string | undefined) => {
    if (!outbox || !id) return;
    outbox.put({ key: outboxKey(storeName, id), store: storeName as SyncedStoreName, id, at } satisfies SyncOutboxEntry);
    track.count += 1;
  }) as Tracker;
  track.active = active;
  track.count = 0;
  return { transaction, track };
}

function notifySyncDirty(track: Tracker) {
  if (track.count > 0 && typeof window !== "undefined") {
    window.dispatchEvent(new Event(SYNC_DIRTY_EVENT));
  }
}

/** Fired after local changes are queued for upload. */
export const SYNC_DIRTY_EVENT = "story-engine:sync-dirty";

function requestToPromise<T>(request: IDBRequest<T>) {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("IndexedDB request failed."));
  });
}

function transactionDone(transaction: IDBTransaction) {
  return new Promise<void>((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = transaction.onerror = () =>
      reject(transaction.error ?? new Error("IndexedDB transaction failed."));
  });
}

/** Queued local changes with the record each one should upload (null when deleted). */
export async function readSyncOutbox(limit: number): Promise<Array<{ entry: SyncOutboxEntry; change: SyncChange }>> {
  const database = await openStoryEngineDatabase();
  const entries = (await requestToPromise(
    database.transaction("syncOutbox", "readonly").objectStore("syncOutbox").getAll(undefined, limit),
  )) as SyncOutboxEntry[];
  if (!entries.length) return [];
  const stores = [...new Set(entries.map((entry) => entry.store))];
  const transaction = database.transaction(stores, "readonly");
  const records = await Promise.all(
    entries.map((entry) => requestToPromise(transaction.objectStore(entry.store).get(entry.id))),
  );
  return entries.map((entry, index) => ({
    entry,
    change: {
      store: entry.store,
      id: entry.id,
      data: (records[index] as Record<string, unknown> | undefined) ?? null,
      updatedAt: entry.at,
    },
  }));
}

/** Drops uploaded entries, unless the record changed again while uploading. */
export async function removeSyncOutboxEntries(entries: SyncOutboxEntry[]) {
  if (!entries.length) return;
  const database = await openStoryEngineDatabase();
  const transaction = database.transaction("syncOutbox", "readwrite");
  const outbox = transaction.objectStore("syncOutbox");
  for (const entry of entries) {
    const request = outbox.get(entry.key);
    request.onsuccess = () => {
      if ((request.result as SyncOutboxEntry | undefined)?.at === entry.at) outbox.delete(entry.key);
    };
  }
  await transactionDone(transaction);
}

export async function countSyncOutbox() {
  const database = await openStoryEngineDatabase();
  return requestToPromise(database.transaction("syncOutbox", "readonly").objectStore("syncOutbox").count());
}

/**
 * Applies changes from other devices without queueing them for upload again. A
 * local change still waiting to upload wins when it is newer (last write wins).
 * Returns how many records changed.
 */
export async function applyRemoteSyncChanges(changes: SyncChange[]) {
  if (!changes.length) return 0;
  const database = await openStoryEngineDatabase();
  const stores = [...new Set(changes.map((change) => change.store))];
  const transaction = database.transaction([...stores, "syncOutbox"], "readwrite");
  const outbox = transaction.objectStore("syncOutbox");
  let applied = 0;
  for (const change of changes) {
    const key = outboxKey(change.store, change.id);
    const pending = outbox.get(key);
    pending.onsuccess = () => {
      const local = pending.result as SyncOutboxEntry | undefined;
      if (local && local.at > change.updatedAt) return;
      if (local) outbox.delete(key);
      const store = transaction.objectStore(change.store);
      if (change.data) store.put(change.data);
      else store.delete(change.id);
      applied += 1;
    };
  }
  await transactionDone(transaction);
  return applied;
}

function recordTimestamp(record: Record<string, unknown>) {
  for (const field of ["updatedAt", "editedAt", "regeneratedAt", "deletedAt", "timestamp", "createdAt", "importedAt", "generatedAt"]) {
    const value = record[field];
    if (typeof value === "string") {
      const time = new Date(value).getTime();
      if (Number.isFinite(time)) return time;
    }
  }
  return 0;
}

/**
 * Queues every existing synced record for upload, stamped with the record's own
 * time rather than now, so older copies never overwrite newer ones from another
 * device. Used once when sync is turned on.
 */
export async function seedSyncOutbox() {
  const database = await openStoryEngineDatabase();
  const stores = Object.keys(SYNCED_STORES) as SyncedStoreName[];
  const transaction = database.transaction([...stores, "syncOutbox"], "readwrite");
  const outbox = transaction.objectStore("syncOutbox");
  let queued = 0;
  for (const storeName of stores) {
    const request = transaction.objectStore(storeName).getAll();
    request.onsuccess = () => {
      for (const record of request.result as Array<Record<string, unknown>>) {
        const id = record[SYNCED_STORES[storeName]];
        if (typeof id !== "string") continue;
        const key = outboxKey(storeName, id);
        const existing = outbox.get(key);
        existing.onsuccess = () => {
          if (existing.result) return;
          outbox.put({ key, store: storeName, id, at: recordTimestamp(record) } satisfies SyncOutboxEntry);
          queued += 1;
        };
      }
    };
  }
  await transactionDone(transaction);
  return queued;
}
