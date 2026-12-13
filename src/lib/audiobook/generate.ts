import type { AudioLine } from "./script";
import type { AudioEngine } from "./voices";
import { assemble, decodeToSpeechRate, encodeSpeech, encodeWav, SPEECH_RATE, type AudioPiece, type ParagraphTiming } from "./encode";
import { kokoroSpeak } from "./kokoroEngine";
import { elevenLabsSpeak } from "./elevenLabs";

export type GenerateOptions = {
  engine: AudioEngine;
  lines: AudioLine[];
  /** Paragraph indexes that are chapter headings (a longer pause follows them). */
  headingParas?: Set<number>;
  eleven?: { key: string; model: string };
  onProgress?: (done: number, total: number) => void;
  signal?: AbortSignal;
};

export type GeneratedChapter = {
  bytes: Uint8Array;
  mime: "audio/webm" | "audio/wav";
  duration: number;
  timings: ParagraphTiming[];
};

/** Speaks every line, joins them with natural pauses, and encodes one file. */
export async function generateChapterAudio(options: GenerateOptions): Promise<GeneratedChapter> {
  const pieces: AudioPiece[] = [];
  const total = options.lines.length;
  for (let index = 0; index < total; index += 1) {
    if (options.signal?.aborted) throw new DOMException("Stopped", "AbortError");
    const line = options.lines[index]!;
    let samples: Float32Array;
    if (options.engine === "kokoro") {
      const result = await kokoroSpeak(line.text, line.voice);
      samples = result.rate === SPEECH_RATE ? result.samples : await decodeToSpeechRate(encodeWav(result.samples, result.rate).buffer as ArrayBuffer);
    } else {
      if (!options.eleven) throw new Error("Add your ElevenLabs key in Settings → AI first.");
      samples = await decodeToSpeechRate(await elevenLabsSpeak(options.eleven.key, line.text, line.voice, options.eleven.model));
    }
    const next = options.lines[index + 1];
    const pauseAfterMs = options.headingParas?.has(line.para) ? 900 : !next || next.para !== line.para ? 450 : 150;
    pieces.push({ para: line.para, samples, pauseAfterMs });
    options.onProgress?.(index + 1, total);
  }
  const { samples, timings } = assemble(pieces);
  const encoded = await encodeSpeech(samples);
  return { ...encoded, duration: samples.length / SPEECH_RATE, timings };
}
