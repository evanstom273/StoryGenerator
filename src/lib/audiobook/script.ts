import type { BookParagraph } from "../book/bookParagraphs";
import type { AudioEngine } from "./voices";

/** A story's audiobook choices, saved on the story (no keys, so it can sync). */
export type StoryAudiobookSettings = {
  engine: AudioEngine;
  /** "cast": a voice per character for their dialogue. "narrator": one voice reads everything. */
  mode: "cast" | "narrator";
  /** Left over from the removed on-device engine; unused. */
  narrator?: string;
  /** Speaker name → voice id, per engine. */
  cast: Partial<Record<AudioEngine, Record<string, string>>>;
  /** ElevenLabs model id. */
  elevenModel?: string;
  /** The narrator's ElevenLabs voice id. */
  elevenNarrator?: string;
};

export type AudioLine = {
  /** Index into the chapter's paragraphs, for page-following. */
  para: number;
  voice: string;
  text: string;
};

/** Speakers in a chapter, in order of first appearance. */
export function chapterSpeakers(paragraphs: BookParagraph[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const paragraph of paragraphs) {
    if (paragraph.kind !== "p" || !paragraph.speaker) continue;
    const key = paragraph.speaker.trim();
    if (key && !seen.has(key.toLowerCase())) {
      seen.add(key.toLowerCase());
      out.push(key);
    }
  }
  return out;
}

const QUOTED = /“[^”]*”/g;

/**
 * Splits a speaker's paragraph so the quoted words go to their voice and the
 * rest ("Mac said", their actions) to the narrator.
 */
export function splitDialogue(text: string): Array<{ quoted: boolean; text: string }> {
  const parts: Array<{ quoted: boolean; text: string }> = [];
  let cursor = 0;
  for (const match of text.matchAll(QUOTED)) {
    const start = match.index ?? 0;
    const before = text.slice(cursor, start).trim();
    if (before) parts.push({ quoted: false, text: before });
    const inner = match[0].slice(1, -1).trim();
    if (inner) parts.push({ quoted: true, text: inner });
    cursor = start + match[0].length;
  }
  const rest = text.slice(cursor).trim();
  if (rest) parts.push({ quoted: false, text: rest });
  return parts.length ? parts : [{ quoted: false, text }];
}

/** What to say, in which voice, for a chapter. Headings are read too ("Chapter Four"). */
export function buildAudioScript(
  paragraphs: BookParagraph[],
  options: { mode: "cast" | "narrator"; narrator: string; cast: Record<string, string> },
): AudioLine[] {
  const lines: AudioLine[] = [];
  paragraphs.forEach((paragraph, para) => {
    if (paragraph.kind === "heading") {
      lines.push({ para, voice: options.narrator, text: `${paragraph.text}.` });
      return;
    }
    const speakerVoice = paragraph.speaker ? options.cast[paragraph.speaker] : undefined;
    if (options.mode === "narrator" || !speakerVoice) {
      lines.push({ para, voice: options.narrator, text: paragraph.text });
      return;
    }
    for (const part of splitDialogue(paragraph.text)) {
      lines.push({ para, voice: part.quoted ? speakerVoice : options.narrator, text: part.text });
    }
  });
  // Neighbouring lines in the same voice and paragraph are read in one go.
  return lines.reduce<AudioLine[]>((merged, line) => {
    const last = merged[merged.length - 1];
    if (last && last.para === line.para && last.voice === line.voice) last.text = `${last.text} ${line.text}`;
    else merged.push({ ...line });
    return merged;
  }, []);
}

export function scriptCharacters(lines: AudioLine[]): number {
  return lines.reduce((total, line) => total + line.text.length, 0);
}

/** Identifies exactly what was recorded, so an edited chapter or new voices show as out of date. */
export function scriptFingerprint(engine: AudioEngine, lines: AudioLine[], model = ""): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  const text = `${engine}|${model}|${lines.map((line) => `${line.para}:${line.voice}:${line.text}`).join("\n")}`;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ code, 16777619);
    h2 = Math.imul(h2 ^ code, 2246822507);
  }
  return `${(h1 >>> 0).toString(16).padStart(8, "0")}${(h2 >>> 0).toString(16).padStart(8, "0")}`;
}
