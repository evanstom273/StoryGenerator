import { syncApi } from "./syncEngine";

/** What an outside AI (ChatGPT, Claude) may do through the connector link. */
export type AiConnectionAccess = "read" | "edit";

export type AiConnectionStatus = { enabled: boolean; access: AiConnectionAccess | null; createdAt: number | null };

const LAST_LINK_KEY = "story-engine:mcp:lastLink";

export function getAiConnectionStatus() {
	return syncApi<AiConnectionStatus>("/api/mcp-link");
}

/** Makes a new connector link (revoking any older one) and returns it. */
export async function createAiConnectionLink(access: AiConnectionAccess) {
	const result = await syncApi<{ key: string; access: AiConnectionAccess; createdAt: number }>("/api/mcp-link", {
		method: "POST",
		body: JSON.stringify({ access }),
	});
	const link = `${window.location.origin}/mcp/${result.key}`;
	try {
		// The server keeps only a hash, so this device remembers the link to show it again.
		localStorage.setItem(LAST_LINK_KEY, JSON.stringify({ link, createdAt: result.createdAt }));
	} catch {}
	return { link, access: result.access, createdAt: result.createdAt };
}

export async function turnOffAiConnection() {
	await syncApi("/api/mcp-link", { method: "DELETE" });
	try {
		localStorage.removeItem(LAST_LINK_KEY);
	} catch {}
}

/** The link this device made, if it is still the live one. */
export function readRememberedLink(status: AiConnectionStatus) {
	try {
		const saved = JSON.parse(localStorage.getItem(LAST_LINK_KEY) ?? "null") as { link?: string; createdAt?: number } | null;
		return saved?.link && status.enabled && saved.createdAt === status.createdAt ? saved.link : null;
	} catch {
		return null;
	}
}

/** Lyra's review guide: how ChatGPT or Claude reviews a story through the connector. */
export type ReviewGuideStatus = { text: string; isDefault: boolean; updatedAt: number | null };

export function getReviewGuide() {
	return syncApi<ReviewGuideStatus>("/api/review-guide");
}

/** Saves the guide; an empty one goes back to the default. */
export function saveReviewGuide(text: string) {
	return syncApi<ReviewGuideStatus>("/api/review-guide", { method: "PUT", body: JSON.stringify({ text }) });
}
