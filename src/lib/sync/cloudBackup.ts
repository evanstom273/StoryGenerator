import type { StoryEngineBackup } from "../../types/models";
import { isCloudSyncEnabled } from "./syncConfig";
import { syncApi } from "./syncEngine";

export type CloudBackupSummary = { key: string; size: number; uploaded: string };

/** A backup safe to store online: AI settings (and the API keys in them) stay on the device. */
export function stripSecretsFromBackup(backup: StoryEngineBackup): StoryEngineBackup {
	const data = { ...(backup.data as Record<string, unknown>) };
	delete data.aiSettings;
	return { ...backup, data: data as StoryEngineBackup["data"] };
}

export async function uploadCloudBackup(backup: StoryEngineBackup) {
	return syncApi<{ key: string; size: number }>("/api/backups", {
		method: "PUT",
		body: JSON.stringify(stripSecretsFromBackup(backup)),
	});
}

/** Uploads alongside the scheduled local backup when cloud sync is on; never throws. */
export async function uploadCloudBackupIfEnabled(backup: StoryEngineBackup) {
	if (!isCloudSyncEnabled()) return false;
	try {
		await uploadCloudBackup(backup);
		return true;
	} catch {
		return false;
	}
}

export async function listCloudBackups() {
	return (await syncApi<{ backups: CloudBackupSummary[] }>("/api/backups")).backups;
}

export async function downloadCloudBackup(key: string) {
	return syncApi<StoryEngineBackup>(`/api/backups/${encodeURIComponent(key)}`);
}
