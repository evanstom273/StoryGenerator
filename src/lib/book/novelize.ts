import { parseActionSegments } from "../storyText/parseActionSegments";

/**
 * Display-only typesetting for the book: turns script-style entries
 * ("Mac: *He points his fork.* "Hey, genius."") into novel prose
 * ("Mac points his fork. “Hey, genius.”"). Nothing here is ever saved;
 * the transcript keeps the original wording.
 */

const QUOTE_OPEN = /["“]/;

/** Straight quotes and apostrophes become typographic ones. */
export function smartQuotes(text: string): string {
  return text
    // An opening quote follows the start, a space or a bracket, or a dash
    // when a word comes next ("—"Wait"); after a dash at the end it closes ("brother—").
    .replace(/(^|[\s([{])"/g, "$1“")
    .replace(/([—–-])"(?=[\p{L}\p{N}])/gu, "$1“")
    .replace(/"/g, "”")
    .replace(/(^|[\s([{])'/g, "$1‘")
    .replace(/([—–-])'(?=[\p{L}\p{N}])/gu, "$1‘")
    .replace(/'/g, "’");
}

function tidySpaces(text: string) {
  return text.replace(/\s*\n+\s*/g, " ").replace(/\s{2,}/g, " ").trim();
}

// "They"/"Their" are left alone: at the start of an action they usually mean a group.
const SUBJECT_PRONOUN = /^(He|She)\b/;
const POSSESSIVE_PRONOUN = /^(His|Her)\b/;

function possessive(name: string) {
  return /s$/i.test(name) ? `${name}’` : `${name}’s`;
}

/**
 * Puts the speaker's name into their action, so the reader knows who's
 * talking: "He points" → "Mac points", "His eyes" → "Mac’s eyes",
 * "Leaning back, he grins" → "Leaning back, Mac grins". Returns null when
 * there's no pronoun to replace.
 */
export function nameTheAction(action: string, speaker: string): string | null {
  const trimmed = action.trim();
  if (SUBJECT_PRONOUN.test(trimmed)) return trimmed.replace(SUBJECT_PRONOUN, speaker);
  if (POSSESSIVE_PRONOUN.test(trimmed)) return trimmed.replace(POSSESSIVE_PRONOUN, possessive(speaker));
  const midSentence = /^([^.!?]{0,80}?[,;]\s+)(he|she)\b/;
  if (midSentence.test(trimmed)) return trimmed.replace(midSentence, `$1${speaker}`);
  return null;
}

function mentionsName(text: string, speaker: string) {
  const first = speaker.trim().split(/\s+/)[0];
  if (!first) return false;
  return new RegExp(`\\b${first.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(text);
}

/**
 * Adds a dialogue tag to a line of speech: “Walked under his own power,” Mac said.
 * A longer quote is tagged after its first sentence, the way novels do:
 * “One of them after dinner, Ellie,” Amy said. “The other three go in the pantry bin.”
 */
export function tagSpeech(speech: string, speaker: string): string {
  const text = speech.trim();
  const open = text[0];
  if (!open || !QUOTE_OPEN.test(open)) return `${text} ${speaker} said.`;
  const closeIndex = Math.max(text.indexOf("”", 1), text.indexOf('"', 1));
  const close = closeIndex > 0 ? closeIndex : text.length;
  const inner = text.slice(1, close);
  const rest = text.slice(close + 1);
  const verb = (ending: string) => (ending === "?" ? "asked" : "said");

  // Split after the first sentence when more follows.
  const split = inner.match(/^(.+?)([.!?])\s+(?=[“"A-Z])/);
  if (split && split[0].length < inner.length) {
    const [whole, firstSentence, mark] = split;
    const remainder = inner.slice(whole!.length);
    const head = mark === "." ? `“${firstSentence},”` : `“${firstSentence}${mark}”`;
    return `${head} ${speaker} ${verb(mark!)}. “${remainder}”${rest}`.trim();
  }

  const lastMark = inner.match(/([.!?,…—-])$/)?.[1];
  if (lastMark === "." || !lastMark) {
    const body = lastMark === "." ? inner.slice(0, -1) : inner;
    return `“${body},” ${speaker} said.${rest}`.trim();
  }
  if (lastMark === "—" || lastMark === "-" || lastMark === "…") {
    return `“${inner}” ${speaker} said.${rest}`.trim();
  }
  return `“${inner}” ${speaker} ${verb(lastMark)}.${rest}`.trim();
}

/**
 * A speaker's block as one paragraph of novel prose.
 * - An action that opens with a pronoun gets the speaker's name instead.
 * - Speech with no action naming the speaker gets a "said" tag.
 * - Bare speech without quote marks is quoted (scene blocks only).
 */
export function novelizeSpeech(speaker: string, rawText: string, options: { quoteBareSpeech?: boolean } = {}): string {
  const text = tidySpaces(rawText);
  if (!text) return "";
  const segments = parseActionSegments(text)
    .map((segment) => ({ ...segment, text: segment.text.trim() }))
    .filter((segment) => segment.text);
  const name = speaker.trim();
  if (!segments.length || !name) return smartQuotes(text.replace(/\*/g, ""));

  let named = false;
  const parts: string[] = [];
  segments.forEach((segment, index) => {
    if (segment.type === "action") {
      let action = segment.text;
      if (!named) {
        const withName = nameTheAction(action, name);
        if (withName) {
          action = withName;
          named = true;
        } else if (mentionsName(action, name)) {
          named = true;
        }
      }
      parts.push(action);
      return;
    }
    let speech = segment.text;
    const quoted = QUOTE_OPEN.test(speech[0] ?? "");
    if (!quoted && options.quoteBareSpeech) speech = `"${speech}"`;
    if (!named && index === segments.findIndex((candidate) => candidate.type === "text") && (quoted || options.quoteBareSpeech)) {
      speech = tagSpeech(smartQuotes(speech), name);
      named = true;
    }
    parts.push(speech);
  });

  return smartQuotes(parts.join(" ").replace(/\s+([,.!?;:])/g, "$1"));
}

/** Narration as plain paragraphs: actions lose their asterisks. */
export function novelizeNarration(rawText: string): string[] {
  return rawText
    .replace(/\r\n/g, "\n")
    .split(/\n+/)
    .map((line) =>
      smartQuotes(
        parseActionSegments(line.trim())
          .map((segment) => segment.text.trim())
          .filter(Boolean)
          .join(" "),
      ),
    )
    .filter(Boolean);
}
