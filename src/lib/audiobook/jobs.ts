import { generateChapterAudio } from "./generate";
import { saveChapterAudio, type ChapterAudioManifest } from "./audioStore";
import { loadKokoro, onKokoroProgress, type ModelProgress } from "./kokoroEngine";
import { scriptCharacters, type AudioLine } from "./script";
import { elevenLabsCredits, recordUsage } from "./elevenLabs";
import type { AudioEngine } from "./voices";

/**
 * The download queue. Chapters are made one at a time in the background,
 * so you can keep reading (or close the menu) while a whole book downloads.
 */

export type ChapterJob = {
  storyId: string;
  chapterKey: string;
  chapterLabel: string;
  engine: AudioEngine;
  mode: "cast" | "narrator";
  lines: AudioLine[];
  headingParas: number[];
  fingerprint: string;
  eleven?: { key: string; model: string };
  previous?: ChapterAudioManifest | null;
};

export type AudiobookJobState = {
  running: { storyId: string; chapterKey: string; chapterLabel: string; done: number; total: number } | null;
  queued: Array<{ storyId: string; chapterKey: string; chapterLabel: string }>;
  /** First-time model download for Kokoro. */
  model: { loading: boolean; percent: number | null } | null;
  error: string | null;
  /** Manifests finished during this session, newest last. */
  finished: ChapterAudioManifest[];
};

let state: AudiobookJobState = { running: null, queued: [], model: null, error: null, finished: [] };
let queue: ChapterJob[] = [];
let controller: AbortController | null = null;
let working = false;
const listeners = new Set<() => void>();

function set(patch: Partial<AudiobookJobState>) {
  state = { ...state, ...patch };
  listeners.forEach((listener) => listener());
}

export const audiobookJobs = {
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  getSnapshot: () => state,
  enqueue(jobs: ChapterJob[]) {
    const keys = new Set(jobs.map((job) => `${job.storyId}|${job.chapterKey}`));
    queue = [...queue.filter((job) => !keys.has(`${job.storyId}|${job.chapterKey}`)), ...jobs];
    set({ error: null, queued: queue.map(({ storyId, chapterKey, chapterLabel }) => ({ storyId, chapterKey, chapterLabel })) });
    void work();
  },
  cancel(storyId: string) {
    queue = queue.filter((job) => job.storyId !== storyId);
    if (state.running?.storyId === storyId) controller?.abort();
    set({ queued: queue.map(({ storyId: id, chapterKey, chapterLabel }) => ({ storyId: id, chapterKey, chapterLabel })) });
  },
  clearError() {
    set({ error: null });
  },
};

async function work() {
  if (working) return;
  working = true;
  try {
    while (queue.length) {
      const job = queue.shift()!;
      set({
        running: { storyId: job.storyId, chapterKey: job.chapterKey, chapterLabel: job.chapterLabel, done: 0, total: job.lines.length },
        queued: queue.map(({ storyId, chapterKey, chapterLabel }) => ({ storyId, chapterKey, chapterLabel })),
      });
      controller = new AbortController();
      try {
        if (job.engine === "kokoro") await ensureKokoro();
        // Measure what ElevenLabs really charges, for better estimates next time.
        const before = job.eleven ? await elevenLabsCredits(job.eleven.key).catch(() => null) : null;
        const result = await generateChapterAudio({
          engine: job.engine,
          lines: job.lines,
          headingParas: new Set(job.headingParas),
          eleven: job.eleven,
          signal: controller.signal,
          onProgress: (done, total) =>
            set({ running: { storyId: job.storyId, chapterKey: job.chapterKey, chapterLabel: job.chapterLabel, done, total } }),
        });
        const manifest = await saveChapterAudio(
          {
            storyId: job.storyId,
            chapterKey: job.chapterKey,
            chapterLabel: job.chapterLabel,
            engine: job.engine,
            mode: job.mode,
            fingerprint: job.fingerprint,
            mime: result.mime,
            duration: result.duration,
            timings: result.timings,
          },
          result.bytes,
          job.previous,
        );
        if (job.eleven && before) {
          const after = await elevenLabsCredits(job.eleven.key).catch(() => null);
          if (after) recordUsage(job.eleven.model, scriptCharacters(job.lines), before.remaining - after.remaining);
        }
        set({ finished: [...state.finished, manifest] });
      } catch (error) {
        if ((error as Error)?.name === "AbortError") continue;
        // Stop the rest of this story's queue: the same problem would repeat.
        queue = queue.filter((queued) => queued.storyId !== job.storyId);
        set({ error: `${job.chapterLabel}: ${error instanceof Error ? error.message : String(error)}` });
      }
    }
  } finally {
    working = false;
    controller = null;
    set({ running: null, queued: [] });
  }
}

let kokoroReady = false;
async function ensureKokoro() {
  if (kokoroReady) return;
  const files = new Map<string, { loaded: number; total: number }>();
  const stop = onKokoroProgress((progress: ModelProgress) => {
    if (progress.file && progress.total) files.set(progress.file, { loaded: progress.loaded ?? 0, total: progress.total });
    const totals = [...files.values()].reduce((sum, file) => ({ loaded: sum.loaded + file.loaded, total: sum.total + file.total }), { loaded: 0, total: 0 });
    set({ model: { loading: true, percent: totals.total ? Math.round((totals.loaded / totals.total) * 100) : null } });
  });
  try {
    set({ model: { loading: true, percent: null } });
    await loadKokoro();
    kokoroReady = true;
  } finally {
    stop();
    set({ model: null });
  }
}
