import type { StoryMessage } from "../../types/models";
import { parseSceneBlocks } from "../storyText/parseSceneBlocks";
import { normalizeSceneSpeakerLabel } from "../storyText/speakerLabels";
import { isAuthorDirectiveMessage } from "../storyText/authorDirectives";
import { isContinueMessage } from "../storyText/continueMode";
import { isDirectorMessage, isDirectorSpeakerLabel } from "../storyText/directorMode";
import { resolveMessageChapterBoundary } from "../storyText/chapterNavigation";
import { novelizeNarration, novelizeSpeech } from "./novelize";

/**
 * A chapter as the book prints it, one entry per paragraph. The page and the
 * audiobook both read from this, so what you hear is what you see.
 * Out-of-story entries (Director, Continue and Author notes, system notes)
 * are left out.
 */
export type BookParagraph =
  | { kind: "heading"; text: string; key: string }
  | { kind: "p"; text: string; key: string; speaker?: string; first?: boolean };

export function bookParagraphs(messages: StoryMessage[], playerName: string): BookParagraph[] {
  const out: BookParagraph[] = [];
  let firstAfterHeading = true;
  const push = (key: string, text: string, speaker?: string) => {
    if (!text) return;
    out.push({ kind: "p", text, key, speaker, first: firstAfterHeading || undefined });
    firstAfterHeading = false;
  };

  for (const message of messages) {
    const boundary = resolveMessageChapterBoundary(message);
    if (boundary?.kind === "start") {
      out.push({ kind: "heading", text: boundary.label, key: message.id });
      firstAfterHeading = true;
      continue;
    }
    if (boundary || message.role === "system") continue;

    if (message.role === "user") {
      if (isContinueMessage(message) || isDirectorMessage(message) || isAuthorDirectiveMessage(message)) continue;
      message.content
        .replace(/\r\n/g, "\n")
        .split(/\n\s*\n/)
        .forEach((chunk, index) => push(`${message.id}-${index}`, novelizeSpeech(playerName, chunk), playerName));
      continue;
    }

    if (message.speakerType === "director" || isDirectorSpeakerLabel(message.speakerName)) continue;
    parseSceneBlocks(message.content).forEach((block, blockIndex) => {
      const isNarration = !block.speakerLabel || block.speakerLabel === "Narrator";
      if (isNarration) {
        novelizeNarration(block.text).forEach((text, index) => push(`${message.id}-${blockIndex}-${index}`, text));
        return;
      }
      const speaker = normalizeSceneSpeakerLabel(block.speakerLabel) || "";
      push(`${message.id}-${blockIndex}`, novelizeSpeech(speaker, block.text, { quoteBareSpeech: true }), speaker || undefined);
    });
  }
  return out;
}
