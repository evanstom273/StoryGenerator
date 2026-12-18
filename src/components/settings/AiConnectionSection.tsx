import { useCallback, useEffect, useState } from "react";
import { formatDateTime } from "../../lib/dates";
import {
	createAiConnectionLink,
	getAiConnectionStatus,
	readRememberedLink,
	turnOffAiConnection,
	type AiConnectionAccess,
	type AiConnectionStatus,
} from "../../lib/sync/aiConnection";
import { Button } from "../ui/Button";
import { ReviewGuideSection } from "./ReviewGuideSection";

const ACCESS_LABELS: Record<AiConnectionAccess, string> = {
	read: "Look only",
	edit: "Look and edit",
};

/**
 * Settings → Data → AI connection: a secret connector link that lets ChatGPT or Claude
 * search and read StoryEngine (and, with "Look and edit", create or update character
 * sheets). Lives inside the cloud sync panel because it reads the synced copy.
 */
export function AiConnectionSection() {
	const [status, setStatus] = useState<AiConnectionStatus | null>(null);
	const [access, setAccess] = useState<AiConnectionAccess>("read");
	const [link, setLink] = useState<string | null>(null);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const [copied, setCopied] = useState(false);

	const load = useCallback(async () => {
		try {
			const next = await getAiConnectionStatus();
			setStatus(next);
			if (next.access) setAccess(next.access);
			setLink(readRememberedLink(next));
		} catch (caught) {
			setError(caught instanceof Error ? caught.message : "Couldn't check the AI connection.");
		}
	}, []);

	useEffect(() => {
		void load();
	}, [load]);

	async function makeLink() {
		if (status?.enabled && !window.confirm("Make a new link? The current link stops working straight away.")) return;
		setBusy(true);
		setError(null);
		try {
			const made = await createAiConnectionLink(access);
			setLink(made.link);
			setStatus({ enabled: true, access: made.access, createdAt: made.createdAt });
		} catch (caught) {
			setError(caught instanceof Error ? caught.message : "Couldn't make a link.");
		} finally {
			setBusy(false);
		}
	}

	async function turnOff() {
		if (!window.confirm("Turn off the AI connection? ChatGPT and Claude lose access straight away.")) return;
		setBusy(true);
		setError(null);
		try {
			await turnOffAiConnection();
			setLink(null);
			setStatus({ enabled: false, access: null, createdAt: null });
		} catch (caught) {
			setError(caught instanceof Error ? caught.message : "Couldn't turn it off.");
		} finally {
			setBusy(false);
		}
	}

	async function copy() {
		if (!link) return;
		try {
			await navigator.clipboard.writeText(link);
			setCopied(true);
			window.setTimeout(() => setCopied(false), 2000);
		} catch {
			window.prompt("Copy the connector link:", link);
		}
	}

	return (
		<div className="mt-5 border-t border-divider/[0.35] pt-4">
			<div className="text-[11px] font-semibold text-ink">AI connection (ChatGPT, Claude)</div>
			<p className="mt-1 text-[11px] leading-5 text-ink-muted">
				A secret connector link that lets ChatGPT or Claude search and read your stories, characters, universes,
				changelog and design document, so you don't need to upload archives. Add it in ChatGPT as a custom connector
				(no authentication). Anyone with the link can read your stories, so keep it private.
			</p>

			<div className="mt-3 flex flex-wrap items-center gap-2">
				<label className="text-[12px] text-ink-soft" htmlFor="ai-connection-access">
					Access
				</label>
				<select
					id="ai-connection-access"
					value={access}
					onChange={(event) => setAccess(event.target.value as AiConnectionAccess)}
					className="rounded-[8px] border border-divider bg-panel-muted/50 px-2.5 py-1.5 text-[12px] text-ink"
				>
					<option value="read">{ACCESS_LABELS.read}</option>
					<option value="edit">{ACCESS_LABELS.edit} (character sheets, and setting up new stories)</option>
				</select>
				<Button type="button" size="sm" disabled={busy || status === null} onClick={() => void makeLink()}>
					{status?.enabled ? "New link" : "Turn on and make a link"}
				</Button>
				{status?.enabled ? (
					<Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => void turnOff()}>
						Turn off
					</Button>
				) : null}
			</div>

			{status?.enabled ? (
				<p className="mt-2 text-[11px] text-ink-muted">
					On · {status.access ? ACCESS_LABELS[status.access] : ""} · link made{" "}
					{status.createdAt ? formatDateTime(new Date(status.createdAt).toISOString()) : ""}
					{status.access !== access ? " · press New link to change the access" : ""}
				</p>
			) : status ? (
				<p className="mt-2 text-[11px] text-ink-muted">Off.</p>
			) : null}

			{link ? (
				<div className="mt-2 flex items-center gap-2">
					<code className="min-w-0 flex-1 truncate rounded-[8px] border border-divider bg-panel-muted/50 px-2.5 py-2 text-[11px] text-ink-soft">
						{link}
					</code>
					<Button type="button" size="sm" variant="secondary" onClick={() => void copy()}>
						{copied ? "Copied" : "Copy"}
					</Button>
				</div>
			) : status?.enabled ? (
				<p className="mt-2 text-[11px] text-ink-muted">
					The link was made on another device. Press New link to make one here (the old one stops working).
				</p>
			) : null}

			{error ? <p className="mt-2 text-[12px] text-rose-200">{error}</p> : null}

			{status?.enabled ? <ReviewGuideSection /> : null}
		</div>
	);
}
