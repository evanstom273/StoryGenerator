import type { ChapterAudioManifest } from "../../lib/audiobook/audioStore";
import type { AudiobookJobState } from "../../lib/audiobook/jobs";
import type { StoryAudiobookSettings } from "../../lib/audiobook/script";
import type { VoiceOption } from "../../lib/audiobook/voices";

export type ChapterAudioStatus = "none" | "ready" | "stale";

type ListenPanelProps = {
  settings: StoryAudiobookSettings;
  onChange: (next: StoryAudiobookSettings) => void;
  voices: VoiceOption[];
  voicesError: string | null;
  narrator: string;
  cast: Record<string, string>;
  speakers: string[];
  hasElevenKey: boolean;
  elevenModels: Array<{ id: string; name: string }>;
  /** The model that will actually be used (the saved choice, or the cheapest available). */
  elevenModel?: string;
  elevenCredits: { remaining: number; limit: number } | null;
  chapterLabel: string | null;
  chapterStatus: ChapterAudioStatus;
  chapterManifest: ChapterAudioManifest | null;
  bookPending: number;
  estimate: { chapter: number; book: number; measured?: boolean } | null;
  job: AudiobookJobState;
  storyId: string;
  onDownloadChapter: () => void;
  onDownloadBook: () => void;
  onCancel: () => void;
  onPlay: () => void;
  onDelete: () => void;
  onClose: () => void;
};

function formatDuration(seconds: number) {
  const minutes = Math.floor(seconds / 60);
  const rest = Math.round(seconds % 60);
  return `${minutes}:${String(rest).padStart(2, "0")}`;
}

function formatSize(bytes: number) {
  return bytes > 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function VoiceSelect({ value, voices, onChange, label }: { value: string; voices: VoiceOption[]; onChange: (id: string) => void; label: string }) {
  return (
    <select aria-label={label} value={value} onChange={(event) => onChange(event.target.value)}>
      {voices.map((voice) => (
        <option key={voice.id} value={voice.id}>
          {voice.name}
          {voice.accent ? ` · ${voice.accent}` : ""}
          {voice.gender !== "unknown" ? ` · ${voice.gender}` : ""}
          {voice.grade ? ` · ${voice.grade}` : ""}
        </option>
      ))}
    </select>
  );
}

/** The book's Listen menu: engine, voices, downloads and play. */
export function BookListenPanel(props: ListenPanelProps) {
  const { settings, onChange, voices, job, storyId } = props;
  const running = job.running?.storyId === storyId ? job.running : null;
  const queued = job.queued.filter((entry) => entry.storyId === storyId).length;
  const busy = Boolean(running) || queued > 0;
  const engineCast = settings.cast[settings.engine] ?? {};

  const setNarrator = (id: string) =>
    onChange(settings.engine === "kokoro" ? { ...settings, narrator: id } : { ...settings, elevenNarrator: id });
  const setCastVoice = (speaker: string, id: string) =>
    onChange({ ...settings, cast: { ...settings.cast, [settings.engine]: { ...props.cast, ...engineCast, [speaker]: id } } });

  return (
    <div className="se-book-listen" role="dialog" aria-label="Listen">
      <div className="se-book-listen-head">
        <strong>Listen</strong>
        <button type="button" onClick={props.onClose}>
          Done
        </button>
      </div>

      <div className="se-book-listen-body">
        <div className="se-book-listen-row">
          <span className="se-book-listen-label">Voice engine</span>
          <div className="se-book-seg" role="radiogroup" aria-label="Voice engine">
            <button type="button" role="radio" aria-checked={settings.engine === "kokoro"} onClick={() => onChange({ ...settings, engine: "kokoro" })}>
              Kokoro · free
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={settings.engine === "elevenlabs"}
              disabled={!props.hasElevenKey}
              title={props.hasElevenKey ? undefined : "Add your ElevenLabs key in Settings → AI"}
              onClick={() => onChange({ ...settings, engine: "elevenlabs" })}
            >
              ElevenLabs
            </button>
          </div>
        </div>
        {!props.hasElevenKey ? <p className="se-book-listen-note">To use ElevenLabs, add your key in Settings → AI.</p> : null}
        {settings.engine === "elevenlabs" && props.elevenCredits ? (
          <p className="se-book-listen-note">
            {props.elevenCredits.remaining.toLocaleString()} of {props.elevenCredits.limit.toLocaleString()} credits left this month.
          </p>
        ) : null}
        {settings.engine === "elevenlabs" && props.elevenModels.length ? (
          <div className="se-book-listen-row">
            <span className="se-book-listen-label">Model</span>
            <select aria-label="ElevenLabs model" value={props.elevenModel ?? ""} onChange={(event) => onChange({ ...settings, elevenModel: event.target.value })}>
              {props.elevenModels.map((model) => (
                <option key={model.id} value={model.id}>
                  {model.name}
                </option>
              ))}
            </select>
          </div>
        ) : null}

        <div className="se-book-listen-row">
          <span className="se-book-listen-label">Who reads</span>
          <div className="se-book-seg" role="radiogroup" aria-label="Who reads">
            <button type="button" role="radio" aria-checked={settings.mode === "cast"} onClick={() => onChange({ ...settings, mode: "cast" })}>
              A cast of voices
            </button>
            <button type="button" role="radio" aria-checked={settings.mode === "narrator"} onClick={() => onChange({ ...settings, mode: "narrator" })}>
              One narrator
            </button>
          </div>
        </div>

        {props.voicesError ? <p className="se-book-listen-error">{props.voicesError}</p> : null}
        {voices.length ? (
          <>
            <div className="se-book-listen-row">
              <span className="se-book-listen-label">Narrator</span>
              <VoiceSelect label="Narrator voice" value={props.narrator} voices={voices} onChange={setNarrator} />
            </div>
            {settings.mode === "cast" && props.speakers.length ? (
              <div className="se-book-cast">
                {props.speakers.map((speaker) => (
                  <div key={speaker} className="se-book-listen-row">
                    <span className="se-book-listen-label">{speaker}</span>
                    <VoiceSelect label={`${speaker}'s voice`} value={props.cast[speaker] ?? props.narrator} voices={voices} onChange={(id) => setCastVoice(speaker, id)} />
                  </div>
                ))}
              </div>
            ) : null}
          </>
        ) : null}

        <div className="se-book-listen-status">
          {props.chapterLabel ? (
            <div>
              <strong>{props.chapterLabel}</strong>
              {" · "}
              {props.chapterStatus === "ready" && props.chapterManifest
                ? `downloaded, ${formatDuration(props.chapterManifest.duration)} (${formatSize(props.chapterManifest.size)})`
                : props.chapterStatus === "stale"
                  ? "changed since it was downloaded"
                  : "not downloaded yet"}
            </div>
          ) : (
            <div>Turn to a chapter to listen to it.</div>
          )}
          {job.model?.loading ? (
            <div className="se-book-listen-progress">
              Downloading the voice model{job.model.percent !== null ? ` · ${job.model.percent}%` : "…"} (one time only)
            </div>
          ) : null}
          {running ? (
            <div className="se-book-listen-progress">
              Making {running.chapterLabel}: {running.done} of {running.total}
              {queued ? ` · ${queued} more chapter${queued === 1 ? "" : "s"} after this` : ""}
              <div className="se-book-progress">
                <div style={{ width: `${running.total ? Math.round((running.done / running.total) * 100) : 0}%` }} />
              </div>
            </div>
          ) : null}
          {job.error ? <p className="se-book-listen-error">{job.error}</p> : null}
          {props.estimate && settings.engine === "elevenlabs" ? (
            <p className="se-book-listen-note">
              About {props.estimate.chapter.toLocaleString()} credits for this chapter
              {props.bookPending > 1 ? `, ${props.estimate.book.toLocaleString()} for the rest of the book` : ""}
              {props.estimate.measured ? " (based on what this model has cost you so far)." : " (at full price; it learns the real cost after your first download)."}
            </p>
          ) : null}
        </div>

        <div className="se-book-listen-actions">
          {props.chapterStatus === "ready" ? (
            <button type="button" className="is-primary" onClick={props.onPlay}>
              Play this chapter
            </button>
          ) : null}
          {props.chapterLabel && props.chapterStatus !== "ready" ? (
            <button type="button" className="is-primary" disabled={busy} onClick={props.onDownloadChapter}>
              {props.chapterStatus === "stale" ? "Download again" : "Download this chapter"}
            </button>
          ) : null}
          {props.bookPending > 1 || (props.bookPending === 1 && props.chapterStatus === "ready") ? (
            <button type="button" disabled={busy} onClick={props.onDownloadBook}>
              Download {props.bookPending === 1 ? "the remaining chapter" : `all ${props.bookPending} remaining chapters`}
            </button>
          ) : null}
          {busy ? (
            <button type="button" onClick={props.onCancel}>
              Stop downloading
            </button>
          ) : null}
          {props.chapterManifest ? (
            <button type="button" className="is-danger" onClick={props.onDelete}>
              Delete this chapter's audio
            </button>
          ) : null}
        </div>
        <p className="se-book-listen-note">
          Audio is saved to your cloud storage, so it plays on all your devices.{" "}
          {settings.engine === "kokoro" ? "Kokoro runs on this device: free, but a long chapter takes a few minutes to make." : ""}
        </p>
      </div>
    </div>
  );
}
