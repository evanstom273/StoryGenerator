import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { BookSection } from "../../lib/book/bookLayout";
import { bookParagraphs, type BookParagraph } from "../../lib/book/bookParagraphs";
import {
  assertAudioStorageReady,
  deleteChapterAudio,
  listChapterAudio,
  loadChapterAudio,
  type ChapterAudioManifest,
} from "../../lib/audiobook/audioStore";
import { audiobookJobs, type ChapterJob } from "../../lib/audiobook/jobs";
import { buildAudioScript, chapterSpeakers, scriptCharacters, scriptFingerprint, type StoryAudiobookSettings } from "../../lib/audiobook/script";
import { assignCast, DEFAULT_KOKORO_NARRATOR, KOKORO_VOICES, type VoiceGender, type VoiceOption } from "../../lib/audiobook/voices";
import {
  defaultElevenModel,
  elevenLabsCredits,
  elevenLabsModels,
  elevenLabsVoices,
  learnedRate,
  readElevenLabsKey,
  type ElevenModel,
} from "../../lib/audiobook/elevenLabs";
import type { ChapterAudioStatus } from "./BookListenPanel";

export const DEFAULT_AUDIOBOOK: StoryAudiobookSettings = { engine: "kokoro", mode: "cast", narrator: DEFAULT_KOKORO_NARRATOR, cast: {} };

type ChapterSection = Extract<BookSection, { kind: "chapter" }>;

const RATES = [1, 1.15, 1.3, 1.5, 0.85];

/**
 * Everything the book needs for listening: voices, downloads, and a player
 * that reports which paragraph it's on so the book can follow along.
 */
export function useBookAudiobook(options: {
  storyId: string;
  storyTitle: string;
  sections: BookSection[];
  currentSectionKey: string;
  playerName: string;
  settings: StoryAudiobookSettings | undefined;
  onSettingsChange: (next: StoryAudiobookSettings) => void;
  genderOf: (name: string) => VoiceGender;
  /** Asks the book to show a paragraph (turning pages or chapters as needed). */
  follow: (sectionKey: string, para: number) => void;
}) {
  const { storyId, sections, currentSectionKey, playerName, genderOf, follow } = options;
  const settings = options.settings ?? DEFAULT_AUDIOBOOK;
  const job = useSyncExternalStore(audiobookJobs.subscribe, audiobookJobs.getSnapshot);

  const chapters = useMemo(() => sections.filter((section): section is ChapterSection => section.kind === "chapter"), [sections]);
  const paragraphsByKey = useMemo(() => {
    const map = new Map<string, BookParagraph[]>();
    chapters.forEach((chapter) => map.set(chapter.key, bookParagraphs(chapter.messages, playerName)));
    return map;
  }, [chapters, playerName]);
  const speakers = useMemo(() => {
    const all = chapters.flatMap((chapter) => chapterSpeakers(paragraphsByKey.get(chapter.key) ?? []));
    return [...new Map(all.map((name) => [name.toLowerCase(), name])).values()];
  }, [chapters, paragraphsByKey]);

  // ElevenLabs: voices, models and credits from the person's own account.
  const elevenKey = readElevenLabsKey();
  const [elevenVoices, setElevenVoices] = useState<VoiceOption[]>([]);
  const [elevenModels, setElevenModels] = useState<ElevenModel[]>([]);
  const [elevenCredits, setElevenCredits] = useState<{ remaining: number; limit: number } | null>(null);
  const [voicesError, setVoicesError] = useState<string | null>(null);
  useEffect(() => {
    if (settings.engine !== "elevenlabs" || !elevenKey) return;
    let cancelled = false;
    setVoicesError(null);
    Promise.all([elevenLabsVoices(elevenKey), elevenLabsModels(elevenKey), elevenLabsCredits(elevenKey)])
      .then(([voices, models, credits]) => {
        if (cancelled) return;
        setElevenVoices(voices);
        setElevenModels(models);
        setElevenCredits(credits);
      })
      .catch((error) => !cancelled && setVoicesError(error instanceof Error ? error.message : String(error)));
    return () => {
      cancelled = true;
    };
  }, [elevenKey, settings.engine, job.finished.length]);

  const voices = settings.engine === "kokoro" ? KOKORO_VOICES : elevenVoices;
  const narrator =
    settings.engine === "kokoro"
      ? KOKORO_VOICES.some((voice) => voice.id === settings.narrator) ? settings.narrator : DEFAULT_KOKORO_NARRATOR
      : settings.elevenNarrator && elevenVoices.some((voice) => voice.id === settings.elevenNarrator)
        ? settings.elevenNarrator
        : elevenVoices[0]?.id ?? "";
  const elevenModel = settings.elevenModel && elevenModels.some((model) => model.id === settings.elevenModel) ? settings.elevenModel : defaultElevenModel(elevenModels);
  const cast = useMemo(
    () => (voices.length ? assignCast(speakers, voices, { narrator, genderOf, existing: settings.cast[settings.engine] }) : {}),
    [genderOf, narrator, settings.cast, settings.engine, speakers, voices],
  );

  const scriptFor = useCallback(
    (chapterKey: string) => {
      const paragraphs = paragraphsByKey.get(chapterKey) ?? [];
      const lines = buildAudioScript(paragraphs, { mode: settings.mode, narrator, cast });
      const fingerprint = scriptFingerprint(settings.engine, lines, settings.engine === "elevenlabs" ? elevenModel : "");
      const headingParas = paragraphs.flatMap((paragraph, index) => (paragraph.kind === "heading" ? [index] : []));
      return { lines, fingerprint, headingParas };
    },
    [cast, elevenModel, narrator, paragraphsByKey, settings.engine, settings.mode],
  );

  // What's already downloaded, from your cloud storage.
  const [manifests, setManifests] = useState<Map<string, ChapterAudioManifest>>(new Map());
  const refresh = useCallback(() => {
    listChapterAudio(storyId)
      .then((list) => setManifests(new Map(list.map((manifest) => [manifest.chapterKey, manifest]))))
      .catch(() => undefined);
  }, [storyId]);
  useEffect(refresh, [refresh, job.finished.length]);

  const statusOf = useCallback(
    (chapterKey: string): ChapterAudioStatus => {
      const manifest = manifests.get(chapterKey);
      if (!manifest) return "none";
      return manifest.fingerprint === scriptFor(chapterKey).fingerprint ? "ready" : "stale";
    },
    [manifests, scriptFor],
  );

  const currentChapter = chapters.find((chapter) => chapter.key === currentSectionKey) ?? null;
  const pendingChapters = chapters.filter((chapter) => statusOf(chapter.key) !== "ready");
  // Prefer what this model has actually cost you; otherwise assume full price (never under-estimate).
  const measuredRate = elevenModel ? learnedRate(elevenModel) : null;
  const costPerChar = measuredRate ?? elevenModels.find((model) => model.id === elevenModel)?.costPerCharacter ?? 1;
  const estimate = useMemo(() => {
    if (settings.engine !== "elevenlabs") return null;
    const chars = (key: string) => Math.ceil(scriptCharacters(scriptFor(key).lines) * costPerChar);
    return {
      chapter: currentChapter ? chars(currentChapter.key) : 0,
      book: pendingChapters.reduce((sum, chapter) => sum + chars(chapter.key), 0),
      measured: measuredRate !== null,
    };
  }, [costPerChar, currentChapter, measuredRate, pendingChapters, scriptFor, settings.engine]);

  const [panelError, setPanelError] = useState<string | null>(null);
  const download = useCallback(
    (targets: ChapterSection[]) => {
      try {
        assertAudioStorageReady();
        if (settings.engine === "elevenlabs") {
          if (!elevenKey || !elevenModel) throw new Error("Add your ElevenLabs key in Settings → AI first.");
          const needed = targets.reduce((sum, chapter) => sum + Math.ceil(scriptCharacters(scriptFor(chapter.key).lines) * costPerChar), 0);
          if (elevenCredits && needed > elevenCredits.remaining) {
            throw new Error(`That needs about ${needed.toLocaleString()} credits and you have ${elevenCredits.remaining.toLocaleString()} left.`);
          }
          if (!window.confirm(`This uses about ${needed.toLocaleString()} ElevenLabs credits. Go ahead?`)) return;
        }
        // Keep the cast as it is now, so the voices don't shift later.
        options.onSettingsChange({ ...settings, cast: { ...settings.cast, [settings.engine]: cast } });
        const jobs: ChapterJob[] = targets.map((chapter) => {
          const script = scriptFor(chapter.key);
          return {
            storyId,
            chapterKey: chapter.key,
            chapterLabel: chapter.label,
            engine: settings.engine,
            mode: settings.mode,
            lines: script.lines,
            headingParas: script.headingParas,
            fingerprint: script.fingerprint,
            eleven: settings.engine === "elevenlabs" ? { key: elevenKey, model: elevenModel! } : undefined,
            previous: manifests.get(chapter.key) ?? null,
          };
        });
        setPanelError(null);
        audiobookJobs.enqueue(jobs);
      } catch (error) {
        setPanelError(error instanceof Error ? error.message : String(error));
      }
    },
    [cast, costPerChar, elevenCredits, elevenKey, elevenModel, manifests, options, scriptFor, settings, storyId],
  );

  // ─── The player ───
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const urlRef = useRef<string | null>(null);
  const [playing, setPlaying] = useState<{ chapterKey: string; manifest: ChapterAudioManifest } | null>(null);
  const [paused, setPaused] = useState(true);
  const [para, setPara] = useState<number | null>(null);
  const [rate, setRate] = useState(1);
  const [time, setTime] = useState(0);
  const followRef = useRef(follow);
  followRef.current = follow;

  const stop = useCallback(() => {
    audioRef.current?.pause();
    audioRef.current = null;
    if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    urlRef.current = null;
    setPlaying(null);
    setPara(null);
    setPaused(true);
  }, []);
  useEffect(() => stop, [stop]);

  const playChapter = useCallback(
    async (chapterKey: string, startPara?: number) => {
      const manifest = manifests.get(chapterKey);
      if (!manifest) return;
      try {
        setPanelError(null);
        const blob = await loadChapterAudio(manifest);
        audioRef.current?.pause();
        if (urlRef.current) URL.revokeObjectURL(urlRef.current);
        const url = URL.createObjectURL(blob);
        urlRef.current = url;
        const audio = new Audio(url);
        audio.playbackRate = rate;
        audioRef.current = audio;
        const timingAt = (seconds: number) =>
          manifest.timings.find((timing) => seconds >= timing.start && seconds < timing.end + 0.4) ?? null;
        audio.ontimeupdate = () => {
          setTime(audio.currentTime);
          const timing = timingAt(audio.currentTime);
          if (timing) {
            setPara((current) => {
              if (current !== timing.para) followRef.current(chapterKey, timing.para);
              return timing.para;
            });
          }
        };
        audio.onplay = () => setPaused(false);
        audio.onpause = () => setPaused(true);
        audio.onended = () => {
          // Carry on into the next chapter if it's ready.
          const index = chapters.findIndex((chapter) => chapter.key === chapterKey);
          const nextChapter = chapters[index + 1];
          if (nextChapter && manifests.get(nextChapter.key) && statusOf(nextChapter.key) === "ready") {
            void playChapterRef.current(nextChapter.key);
          } else {
            setPaused(true);
          }
        };
        const start = startPara !== undefined ? manifest.timings.find((timing) => timing.para >= startPara)?.start ?? 0 : 0;
        audio.currentTime = start;
        setPlaying({ chapterKey, manifest });
        await audio.play();
        if ("mediaSession" in navigator) {
          navigator.mediaSession.metadata = new MediaMetadata({ title: manifest.chapterLabel, album: options.storyTitle, artist: "StoryEngine" });
          navigator.mediaSession.setActionHandler("play", () => void audioRef.current?.play());
          navigator.mediaSession.setActionHandler("pause", () => audioRef.current?.pause());
          navigator.mediaSession.setActionHandler("previoustrack", () => skipRef.current(-1));
          navigator.mediaSession.setActionHandler("nexttrack", () => skipRef.current(1));
        }
      } catch (error) {
        setPanelError(error instanceof Error ? error.message : String(error));
      }
    },
    [chapters, manifests, options.storyTitle, rate, statusOf],
  );
  const playChapterRef = useRef(playChapter);
  playChapterRef.current = playChapter;

  const skip = useCallback(
    (delta: number) => {
      const audio = audioRef.current;
      if (!audio || !playing) return;
      const timings = playing.manifest.timings;
      const index = timings.findIndex((timing) => audio.currentTime >= timing.start && audio.currentTime < timing.end + 0.4);
      // Back once restarts the paragraph; back again (within 2s) goes to the one before.
      const target =
        delta < 0 && index >= 0 && audio.currentTime - timings[index]!.start > 2 ? timings[index] : timings[Math.max(0, Math.min(timings.length - 1, index + delta))];
      if (target) audio.currentTime = target.start;
    },
    [playing],
  );
  const skipRef = useRef(skip);
  skipRef.current = skip;

  const toggle = useCallback(() => {
    const audio = audioRef.current;
    if (!audio) return;
    if (audio.paused) void audio.play();
    else audio.pause();
  }, []);

  const cycleRate = useCallback(() => {
    setRate((current) => {
      const next = RATES[(RATES.indexOf(current) + 1) % RATES.length] ?? 1;
      if (audioRef.current) audioRef.current.playbackRate = next;
      return next;
    });
  }, []);

  const currentManifest = currentChapter ? manifests.get(currentChapter.key) ?? null : null;

  return {
    settings,
    voices,
    voicesError: voicesError ?? panelError,
    narrator,
    cast,
    speakers,
    hasElevenKey: Boolean(elevenKey),
    elevenModels,
    elevenModel,
    elevenCredits,
    currentChapter,
    chapterStatus: currentChapter ? statusOf(currentChapter.key) : ("none" as ChapterAudioStatus),
    chapterManifest: currentManifest,
    pendingCount: pendingChapters.length,
    estimate,
    job,
    downloadChapter: () => currentChapter && download([currentChapter]),
    downloadBook: () => download(pendingChapters),
    cancel: () => audiobookJobs.cancel(storyId),
    deleteChapter: async () => {
      if (!currentManifest || !window.confirm(`Delete the audio for ${currentManifest.chapterLabel}?`)) return;
      if (playing?.chapterKey === currentManifest.chapterKey) stop();
      await deleteChapterAudio(currentManifest).catch((error) => setPanelError(error instanceof Error ? error.message : String(error)));
      refresh();
    },
    player: {
      playing,
      paused,
      para,
      rate,
      time,
      play: (chapterKey: string, startPara?: number) => void playChapter(chapterKey, startPara),
      toggle,
      skip,
      cycleRate,
      stop,
    },
  };
}
