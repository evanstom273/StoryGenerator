import { useCallback, useEffect, useState } from "react";
import { useStoryEngine } from "../../app/providers/StoryEngineProvider";
import { formatDateTime } from "../../lib/dates";
import {
	downloadCloudBackup,
	listCloudBackups,
	uploadCloudBackup,
	type CloudBackupSummary,
} from "../../lib/sync/cloudBackup";
import { SYNC_STATUS_EVENT } from "../../lib/sync/CloudSyncScheduler";
import { readSyncStatus, readSyncToken, setCloudSyncSettings } from "../../lib/sync/syncConfig";
import { pendingUploadCount, runCloudSync, syncApi, SyncRequestError } from "../../lib/sync/syncEngine";
import { TextInput } from "../forms/Fields";
import { Button } from "../ui/Button";
import { Panel } from "../ui/Panel";
import { AiConnectionSection } from "./AiConnectionSection";

function describeError(error: unknown) {
	if (error instanceof SyncRequestError && error.code === "not_configured") {
		return "Cloud sync isn't switched on in Cloudflare yet: the Worker needs its SYNC_TOKEN secret (see the setup notes).";
	}
	return error instanceof Error ? error.message : "Something went wrong.";
}

function formatSize(bytes: number) {
	return bytes > 1_000_000 ? `${(bytes / 1_000_000).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1000))} KB`;
}

/** Settings → Data: turn cloud sync on with the sync key, and manage cloud backups. */
export function CloudSyncPanel() {
	const { exportWorkspaceBackup, importWorkspaceBackup, refreshLibrary } = useStoryEngine();
	const [status, setStatus] = useState(readSyncStatus);
	const [pending, setPending] = useState<number | null>(null);
	const [keyInput, setKeyInput] = useState(readSyncToken);
	const [busy, setBusy] = useState<string | null>(null);
	const [message, setMessage] = useState<string | null>(null);
	const [error, setError] = useState<string | null>(null);
	const [backups, setBackups] = useState<CloudBackupSummary[] | null>(null);

	const refreshStatus = useCallback(() => {
		setStatus(readSyncStatus());
		void pendingUploadCount().then(setPending).catch(() => setPending(null));
	}, []);

	const loadBackups = useCallback(async () => {
		try {
			setBackups(await listCloudBackups());
		} catch {
			setBackups(null);
		}
	}, []);

	useEffect(() => {
		refreshStatus();
		if (readSyncStatus().enabled) void loadBackups();
		window.addEventListener(SYNC_STATUS_EVENT, refreshStatus);
		return () => window.removeEventListener(SYNC_STATUS_EVENT, refreshStatus);
	}, [loadBackups, refreshStatus]);

	async function act(label: string, task: () => Promise<string | void>) {
		setBusy(label);
		setError(null);
		setMessage(null);
		try {
			const done = await task();
			if (done) setMessage(done);
		} catch (caught) {
			setError(describeError(caught));
		} finally {
			setBusy(null);
			refreshStatus();
		}
	}

	const turnOn = () =>
		act("connect", async () => {
			const token = keyInput.trim();
			if (!token) throw new Error("Enter your sync key first.");
			await syncApi("/api/sync/status", {}, token);
			setCloudSyncSettings({ enabled: true, token });
			const result = await runCloudSync();
			if (result.pulled > 0) await refreshLibrary();
			await loadBackups();
			return `Cloud sync is on. Uploaded ${result.pushed} and downloaded ${result.pulled} records.`;
		});

	const syncNow = () =>
		act("sync", async () => {
			const result = await runCloudSync();
			if (result.pulled > 0) await refreshLibrary();
			return `Synced: ${result.pushed} up, ${result.pulled} down${result.rejected ? `, ${result.rejected} too large to sync` : ""}.`;
		});

	const turnOff = () =>
		act("off", async () => {
			setCloudSyncSettings({ enabled: false });
			return "Cloud sync is off on this device. Your stories stay here and in the cloud.";
		});

	const backupNow = () =>
		act("backup", async () => {
			await uploadCloudBackup(await exportWorkspaceBackup());
			await loadBackups();
			return "Backed up to the cloud.";
		});

	const restore = (backup: CloudBackupSummary) =>
		act(backup.key, async () => {
			if (
				!window.confirm(
					`Restore the cloud backup from ${formatDateTime(backup.uploaded)}? Anything missing on this device is added back; nothing here is deleted or overwritten.`,
				)
			) {
				return;
			}
			await importWorkspaceBackup(await downloadCloudBackup(backup.key), { mode: "merge", conflict: "skip" });
			return "Backup restored. Anything that was missing is back.";
		});

	return (
		<Panel variant="flat">
			<div className="text-[9px] font-bold uppercase tracking-[0.22em] text-accent-soft">Cloud sync & backup</div>
			<p className="mt-2 text-[13px] leading-6 text-ink-soft">
				Keeps your universes, characters and stories the same on every device, and stores backups online so a wiped
				browser loses nothing. API keys and AI settings stay on each device.
			</p>

			{status.enabled ? (
				<div className="mt-4 space-y-3">
					<div className="rounded-[10px] border border-emerald-400/20 bg-emerald-400/[0.06] px-3.5 py-3 text-[13px] leading-6 text-ink-soft">
						<div className="font-semibold text-emerald-200">Sync is on for this device</div>
						<div>Last synced: {status.lastSyncAt ? formatDateTime(new Date(status.lastSyncAt).toISOString()) : "not yet"}</div>
						<div>Waiting to upload: {pending ?? "…"}</div>
						{status.lastError ? <div className="text-rose-200">Last problem: {status.lastError}</div> : null}
					</div>
					<div className="flex flex-wrap gap-2">
						<Button type="button" size="sm" disabled={busy !== null} onClick={() => void syncNow()}>
							{busy === "sync" ? "Syncing…" : "Sync now"}
						</Button>
						<Button type="button" size="sm" variant="secondary" disabled={busy !== null} onClick={() => void backupNow()}>
							{busy === "backup" ? "Backing up…" : "Back up to cloud now"}
						</Button>
						<Button type="button" size="sm" variant="ghost" disabled={busy !== null} onClick={() => void turnOff()}>
							Turn off on this device
						</Button>
					</div>
				</div>
			) : (
				<div className="mt-4 space-y-2">
					<TextInput
						type="password"
						autoComplete="off"
						value={keyInput}
						onChange={(event) => setKeyInput(event.target.value)}
						placeholder="Sync key"
						aria-label="Sync key"
					/>
					<p className="text-[11px] leading-5 text-ink-muted">
						The same key on every device. It is the SYNC_TOKEN secret set on the StoryEngine Worker in Cloudflare.
					</p>
					<Button type="button" size="sm" disabled={busy !== null} onClick={() => void turnOn()}>
						{busy === "connect" ? "Connecting…" : "Turn on cloud sync"}
					</Button>
				</div>
			)}

			{error ? (
				<div className="mt-3 rounded-[8px] border border-rose-400/20 bg-rose-400/10 px-3.5 py-3 text-sm text-rose-200">{error}</div>
			) : null}
			{message ? (
				<div className="mt-3 rounded-[8px] border border-emerald-400/20 bg-emerald-400/10 px-3.5 py-3 text-sm text-emerald-100">
					{message}
				</div>
			) : null}

			{status.enabled ? (
				<div className="mt-5">
					<div className="text-[11px] font-semibold text-ink">Cloud backups</div>
					<p className="mt-1 text-[11px] leading-5 text-ink-muted">
						Made with every scheduled backup and whenever you press Back up. The latest 30 are kept.
					</p>
					{backups?.length ? (
						<ul className="mt-2 max-h-72 space-y-1.5 overflow-y-auto pr-1">
							{backups.map((backup) => (
								<li
									key={backup.key}
									className="flex items-center justify-between gap-3 rounded-[8px] border border-divider/[0.45] bg-panel-muted/40 px-3 py-2 text-[12px] text-ink-soft"
								>
									<span>
										{formatDateTime(backup.uploaded)} · {formatSize(backup.size)}
									</span>
									<Button
										type="button"
										size="sm"
										variant="ghost"
										disabled={busy !== null}
										onClick={() => void restore(backup)}
									>
										{busy === backup.key ? "Restoring…" : "Restore"}
									</Button>
								</li>
							))}
						</ul>
					) : (
						<p className="mt-2 text-[12px] text-ink-muted">{backups ? "No cloud backups yet." : "Couldn't load cloud backups."}</p>
					)}
				</div>
			) : null}

			{status.enabled ? <AiConnectionSection /> : null}
		</Panel>
	);
}
