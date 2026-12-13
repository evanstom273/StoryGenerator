import { isCloudSyncEnabled, readSyncToken } from "../sync/syncConfig";
import type { AudioEngine } from "./voices";
import type { ParagraphTiming } from "./encode";

/**
 * Audiobook chapters live in your Cloudflare storage (R2, under audio/), so
 * they're on every device. A copy is kept in the browser's cache once played,
 * so listening again works offline.
 */

export type ChapterAudioManifest = {
  version: 1;
  storyId: string;
  chapterKey: string;
  chapterLabel: string;
  engine: AudioEngine;
  mode: "cast" | "narrator";
  fingerprint: string;
  audioKey: string;
  mime: string;
  size: number;
  duration: number;
  timings: ParagraphTiming[];
  createdAt: string;
};

const CACHE_NAME = "story-engine-audiobook";

export function assertAudioStorageReady() {
  if (!isCloudSyncEnabled()) {
    throw new Error("Audiobooks are saved to your cloud storage. Turn on Cloud sync in Settings first.");
  }
}

const safe = (value: string) => value.replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 120);
export const manifestKey = (storyId: string, chapterKey: string) => `audio/${safe(storyId)}/${safe(chapterKey)}.json`;
export const audioFileKey = (storyId: string, chapterKey: string, fingerprint: string, mime: string) =>
  `audio/${safe(storyId)}/${safe(chapterKey)}-${fingerprint}.${mime === "audio/webm" ? "webm" : mime === "audio/mpeg" ? "mp3" : "wav"}`;

async function api(path: string, init: RequestInit = {}): Promise<Response> {
  const response = await fetch(path, {
    ...init,
    headers: { ...(init.headers ?? {}), authorization: `Bearer ${readSyncToken()}` },
  });
  if (!response.ok) {
    let message = `Cloud storage request failed (${response.status}).`;
    try {
      message = (await response.json())?.message ?? message;
    } catch {}
    throw new Error(message);
  }
  return response;
}

export async function listChapterAudio(storyId: string): Promise<ChapterAudioManifest[]> {
  if (!isCloudSyncEnabled()) return [];
  const { objects } = (await (await api(`/api/audio?storyId=${encodeURIComponent(safe(storyId))}`)).json()) as { objects: { key: string }[] };
  const manifests = await Promise.all(
    objects
      .filter((object) => object.key.endsWith(".json"))
      .map(async (object) => {
        try {
          return (await (await api(`/api/audio/item?key=${encodeURIComponent(object.key)}`)).json()) as ChapterAudioManifest;
        } catch {
          return null;
        }
      }),
  );
  return manifests.filter((manifest): manifest is ChapterAudioManifest => Boolean(manifest?.audioKey));
}

export async function saveChapterAudio(
  manifest: Omit<ChapterAudioManifest, "audioKey" | "size" | "version" | "createdAt">,
  bytes: Uint8Array,
  previous?: ChapterAudioManifest | null,
): Promise<ChapterAudioManifest> {
  assertAudioStorageReady();
  const audioKey = audioFileKey(manifest.storyId, manifest.chapterKey, manifest.fingerprint, manifest.mime);
  await api(`/api/audio/item?key=${encodeURIComponent(audioKey)}`, {
    method: "PUT",
    headers: { "content-type": manifest.mime },
    body: new Blob([new Uint8Array(bytes)], { type: manifest.mime }),
  });
  const full: ChapterAudioManifest = { ...manifest, version: 1, audioKey, size: bytes.byteLength, createdAt: new Date().toISOString() };
  await api(`/api/audio/item?key=${encodeURIComponent(manifestKey(manifest.storyId, manifest.chapterKey))}`, {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(full),
  });
  if (previous?.audioKey && previous.audioKey !== audioKey) {
    await api(`/api/audio/item?key=${encodeURIComponent(previous.audioKey)}`, { method: "DELETE" }).catch(() => undefined);
    await caches?.open(CACHE_NAME).then((cache) => cache.delete(cacheUrl(previous.audioKey))).catch(() => undefined);
  }
  return full;
}

const cacheUrl = (audioKey: string) => `/__audiobook/${audioKey}`;

/** The chapter's audio as a Blob, from this device's cache or your cloud storage. */
export async function loadChapterAudio(manifest: ChapterAudioManifest): Promise<Blob> {
  const cache = typeof caches !== "undefined" ? await caches.open(CACHE_NAME).catch(() => null) : null;
  const cached = await cache?.match(cacheUrl(manifest.audioKey));
  if (cached) return cached.blob();
  const response = await api(`/api/audio/item?key=${encodeURIComponent(manifest.audioKey)}`);
  const blob = new Blob([await response.arrayBuffer()], { type: manifest.mime });
  await cache?.put(cacheUrl(manifest.audioKey), new Response(blob, { headers: { "content-type": manifest.mime } })).catch(() => undefined);
  return blob;
}

export async function deleteChapterAudio(manifest: ChapterAudioManifest) {
  await api(`/api/audio/item?key=${encodeURIComponent(manifest.audioKey)}`, { method: "DELETE" }).catch(() => undefined);
  await api(`/api/audio/item?key=${encodeURIComponent(manifestKey(manifest.storyId, manifest.chapterKey))}`, { method: "DELETE" });
  await caches?.open(CACHE_NAME).then((cache) => cache.delete(cacheUrl(manifest.audioKey))).catch(() => undefined);
}
