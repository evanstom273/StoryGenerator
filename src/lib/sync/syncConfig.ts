/**
 * Per-device cloud sync settings, kept in localStorage (never synced themselves).
 * The sync key is the same SYNC_TOKEN secret set on the Cloudflare Worker.
 */
const ENABLED_KEY = "story-engine:sync:enabled";
const TOKEN_KEY = "story-engine:sync:token";
const DEVICE_KEY = "story-engine:sync:deviceId";
const CURSOR_KEY = "story-engine:sync:cursor";
const SEEDED_KEY = "story-engine:sync:seeded";
const LAST_SYNC_KEY = "story-engine:sync:lastSyncAt";
const LAST_ERROR_KEY = "story-engine:sync:lastError";

function read(key: string) {
	try {
		return localStorage.getItem(key);
	} catch {
		return null;
	}
}

function write(key: string, value: string | null) {
	try {
		if (value === null) localStorage.removeItem(key);
		else localStorage.setItem(key, value);
	} catch {}
}

export function isCloudSyncEnabled() {
	return read(ENABLED_KEY) === "1" && Boolean(readSyncToken());
}

export function readSyncToken() {
	return read(TOKEN_KEY)?.trim() ?? "";
}

/** Turns sync on with a key, or off (keeping the key) when enabled is false. */
export function setCloudSyncSettings(settings: { enabled: boolean; token?: string }) {
	if (settings.token !== undefined) write(TOKEN_KEY, settings.token.trim() || null);
	write(ENABLED_KEY, settings.enabled ? "1" : null);
	if (!settings.enabled) {
		// The next enable re-uploads everything and re-reads the server from the start.
		write(SEEDED_KEY, null);
		write(CURSOR_KEY, null);
	}
}

export function getSyncDeviceId() {
	let id = read(DEVICE_KEY);
	if (!id) {
		id = `device-${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36)}`;
		write(DEVICE_KEY, id);
	}
	return id;
}

export function readSyncCursor() {
	return Number(read(CURSOR_KEY)) || 0;
}

export function writeSyncCursor(cursor: number) {
	write(CURSOR_KEY, String(cursor));
}

/** Whether this device has queued all its existing data for upload since sync was turned on. */
export function isSyncSeeded() {
	return read(SEEDED_KEY) === "1";
}

export function markSyncSeeded() {
	write(SEEDED_KEY, "1");
}

export function recordSyncResult(error: string | null) {
	if (error) {
		write(LAST_ERROR_KEY, error);
		return;
	}
	write(LAST_ERROR_KEY, null);
	write(LAST_SYNC_KEY, String(Date.now()));
}

export function readSyncStatus() {
	return {
		enabled: isCloudSyncEnabled(),
		hasToken: Boolean(readSyncToken()),
		lastSyncAt: Number(read(LAST_SYNC_KEY)) || null,
		lastError: read(LAST_ERROR_KEY),
	};
}
