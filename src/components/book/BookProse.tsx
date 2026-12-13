import type { ReactNode } from "react";
import type { StoryMessage } from "../../types/models";
import { parseSceneBlocks } from "../../lib/storyText/parseSceneBlocks";
import { normalizeSceneSpeakerLabel } from "../../lib/storyText/speakerLabels";
import { isAuthorDirectiveMessage } from "../../lib/storyText/authorDirectives";
import { isContinueMessage } from "../../lib/storyText/continueMode";
import { isDirectorMessage, isDirectorSpeakerLabel } from "../../lib/storyText/directorMode";
import { resolveMessageChapterBoundary } from "../../lib/storyText/chapterNavigation";
import { novelizeNarration, novelizeSpeech } from "../../lib/book/novelize";

/**
 * A chapter typeset as a novel: indented paragraphs, dialogue in quotes with
 * "said" tags, actions as plain narration. Out-of-story entries (Director,
 * Continue and Author notes, system notes) are left out of the book.
 */
export function BookProse({ messages, playerName }: { messages: StoryMessage[]; playerName: string }) {
  const nodes: ReactNode[] = [];
  let firstAfterHeading = true;
  const paragraph = (key: string, text: string) => {
    if (!text) return;
    nodes.push(
      <p key={key} className={firstAfterHeading ? "bk-p bk-first" : "bk-p"}>
        {text}
      </p>,
    );
    firstAfterHeading = false;
  };

  for (const message of messages) {
    const boundary = resolveMessageChapterBoundary(message);
    if (boundary?.kind === "start") {
      nodes.push(
        <div key={message.id} className="bk-chapter">
          <span className="bk-chapter-label">{boundary.label}</span>
        </div>,
      );
      firstAfterHeading = true;
      continue;
    }
    if (boundary || message.role === "system") continue;

    if (message.role === "user") {
      if (isContinueMessage(message) || isDirectorMessage(message) || isAuthorDirectiveMessage(message)) continue;
      message.content
        .replace(/\r\n/g, "\n")
        .split(/\n\s*\n/)
        .forEach((chunk, index) => paragraph(`${message.id}-${index}`, novelizeSpeech(playerName, chunk)));
      continue;
    }

    if (message.speakerType === "director" || isDirectorSpeakerLabel(message.speakerName)) continue;
    parseSceneBlocks(message.content).forEach((block, blockIndex) => {
      const isNarration = !block.speakerLabel || block.speakerLabel === "Narrator";
      if (isNarration) {
        novelizeNarration(block.text).forEach((text, index) => paragraph(`${message.id}-${blockIndex}-${index}`, text));
        return;
      }
      const speaker = normalizeSceneSpeakerLabel(block.speakerLabel) || "";
      paragraph(`${message.id}-${blockIndex}`, novelizeSpeech(speaker, block.text, { quoteBareSpeech: true }));
    });
  }

  return <div className="bk-prose">{nodes}</div>;
}
