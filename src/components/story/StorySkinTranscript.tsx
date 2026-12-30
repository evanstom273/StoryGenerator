import { StoryRollCard } from "./StoryRollCard";
import type { ReactNode } from "react";
import type { StoryChapter, StoryMessage } from "../../types/models";
import type { SkinKey } from "../../app/theming/skins";
import { cn } from "../../utils/cn";
import { parseActionSegments } from "../../lib/storyText/parseActionSegments";
import { parseSceneBlocks, speechParagraphs } from "../../lib/storyText/parseSceneBlocks";
import { normalizeSceneSpeakerLabel } from "../../lib/storyText/speakerLabels";
import { isAuthorDirectiveMessage } from "../../lib/storyText/authorDirectives";
import { isContinueMessage } from "../../lib/storyText/continueMode";
import { isDirectorMessage, isDirectorSpeakerLabel } from "../../lib/storyText/directorMode";
import { resolveMessageChapterBoundary } from "../../lib/storyText/chapterNavigation";
import { isStoryHistoryDividerMessage } from "../../lib/guidedChapterGeneration/storyHistoryDivider";
import { ChapterPlanButton } from "./GuidedChapterSetupModal";

/**
 * The transcript as it appears under a skin. Every skin shares this markup;
 * src/app/theming/skins.css turns it into book prose, typed report entries,
 * ship's log lines, a messenger chat or neon bubbles. Wording is never
 * changed: only labels around the text differ.
 */

type EntryKind = "narration" | "speech" | "player" | "author" | "system";

type StorySkinTranscriptProps = {
  skin: SkinKey;
  messages: StoryMessage[];
  playerName: string;
  /** Other names the player character goes by (full name, aliases), so AI-written lines by them get player styling too. */
  playerNames?: string[];
  chapters?: StoryChapter[];
  className?: string;
  highlightedMessageId?: string | null;
  onBranchFromChapter?: (message: StoryMessage) => void;
};

function hashHue(value: string) {
  let hash = 0;
  for (let i = 0; i < value.length; i += 1) hash = (hash * 31 + value.charCodeAt(i)) | 0;
  return Math.abs(hash) % 5;
}

function renderSegments(text: string, actionClass = "se-action"): ReactNode {
  const segments = parseActionSegments(text);
  if (!segments.some((segment) => segment.type === "action")) return segments.map((segment) => segment.text).join("");
  return segments.map((segment, index) =>
    segment.type === "action" ? (
      <em key={index} className={actionClass}>
        {segment.text}
      </em>
    ) : (
      <span key={index}>{segment.text}</span>
    ),
  );
}

function renderLines(text: string) {
  return text
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line, index) => (
      <p key={index} className="se-line">
        {renderSegments(line)}
      </p>
    ));
}

const ROMAN: Record<string, number> = { I: 1, V: 5, X: 10, L: 50, C: 100 };

/** "Chapter IV" → 4, "Chapter 12: The Pier" → 12; null when the label has no number. */
export function chapterNumberFromLabel(label: string): number | null {
  const digits = label.match(/\b(\d{1,3})\b/);
  if (digits) return Number(digits[1]);
  const roman = label.match(/\b([IVXLC]{1,8})\b/);
  if (!roman) return null;
  let total = 0;
  const letters = roman[1]!.split("").map((letter) => ROMAN[letter]!);
  letters.forEach((value, index) => {
    total += value < (letters[index + 1] ?? 0) ? -value : value;
  });
  return total > 0 ? total : null;
}

function nameKey(value: string) {
  return value.trim().toLowerCase().replace(/\s+/g, " ");
}

/**
 * True when a scene speaker label is the player character: their scene name,
 * full name, an alias, or their first name on its own ("Jamie" for Jamie Peralta).
 */
export function isPlayerSpeaker(speaker: string, names: string[]): boolean {
  const key = nameKey(speaker);
  if (!key) return false;
  return names.some((name) => {
    const full = nameKey(name);
    if (!full) return false;
    return full === key || full.split(" ")[0] === key;
  });
}

function formatClock(timestamp: string) {
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return "";
  return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}

/** The small label some skins put on narration: a log number or a report time. */
export function narrationTagFor(skin: SkinKey, chapterNumber: number, entryNumber: number, timestamp: string) {
  if (skin === "starship") return `Log ${Math.max(chapterNumber, 1)}.${String(entryNumber).padStart(2, "0")}`;
  if (skin === "caseFile") {
    const clock = formatClock(timestamp);
    return clock ? `${clock} · Scene` : "Scene";
  }
  return "";
}

function Entry({
  kind,
  tag,
  hue,
  voicedByAi,
  children,
}: {
  kind: EntryKind;
  tag?: string;
  hue?: number;
  /** The player character's line, written by the AI rather than typed. */
  voicedByAi?: boolean;
  children: ReactNode;
}) {
  return (
    <div className={cn("se-entry", `se-${kind}`)} data-hue={hue} data-voiced={voicedByAi ? "ai" : undefined}>
      {tag ? <span className="se-tag">{tag}</span> : null}
      <div className="se-body">{children}</div>
    </div>
  );
}

export function StorySkinTranscript({
  skin,
  messages,
  playerName,
  playerNames,
  chapters,
  className,
  highlightedMessageId,
  onBranchFromChapter,
}: StorySkinTranscriptProps) {
  const chapterEndByMessageId = new Map<string, string>();
  for (const chapter of [...(chapters ?? [])].sort((left, right) => left.endsAtIndex - right.endsAtIndex)) {
    if (chapter.endsAtMessageId) chapterEndByMessageId.set(chapter.endsAtMessageId, chapter.label);
  }

  const allPlayerNames = [playerName, ...(playerNames ?? [])].filter((name) => name?.trim());
  let chapterNumber = 0;
  let logNumber = 0;
  const nodes: ReactNode[] = [];

  for (const message of messages) {
    const highlight = highlightedMessageId === message.id;
    const chapterEndLabel = chapterEndByMessageId.get(message.id);
    const chapterBoundary =
      resolveMessageChapterBoundary(message) ??
      (chapterEndLabel ? { kind: "end" as const, label: chapterEndLabel } : null);

    if (chapterBoundary?.kind === "end") {
      nodes.push(
        <div key={message.id} id={`story-chapter-marker-${message.id}`} className="se-chapter-end">
          <span>Chapter End · {chapterBoundary.label}</span>
        </div>,
      );
      continue;
    }

    if (chapterBoundary?.kind === "start") {
      chapterNumber = chapterNumberFromLabel(chapterBoundary.label) ?? chapterNumber + 1;
      logNumber = 0;
      nodes.push(
        <div
          key={message.id}
          id={`story-chapter-start-${message.id}`}
          className={cn("se-chapter max-lg:scroll-mt-[6.5rem] lg:scroll-mt-10", highlight && "se-highlight")}
        >
          <span className="se-chapter-label">{chapterBoundary.label}</span>
          {message.guidedChapterSetup || onBranchFromChapter ? (
            <span className="se-chapter-actions">
              <ChapterPlanButton setup={message.guidedChapterSetup} />
              {onBranchFromChapter ? (
                <button
                  type="button"
                  className="se-chapter-button"
                  title="Start a new story from the beginning of this chapter"
                  onClick={() => onBranchFromChapter(message)}
                >
                  Branch from here
                </button>
              ) : null}
            </span>
          ) : null}
        </div>,
      );
      continue;
    }

    if (message.role === "system") {
      if (isStoryHistoryDividerMessage(message)) {
        nodes.push(
          <div key={message.id} id={`story-message-${message.id}`} className="se-divider">
            {message.content}
          </div>,
        );
        continue;
      }
      nodes.push(
        <div key={message.id} id={`story-message-${message.id}`} className={cn("se-message", highlight && "se-highlight")}>
          <Entry kind="system" tag="System">
            <p className="se-line">{message.content}</p>
          </Entry>
        </div>,
      );
      continue;
    }

    if (message.role === "user") {
      const rollCard = message.roll ? <StoryRollCard key={`roll-${message.id}`} roll={message.roll} /> : null;
      if (isContinueMessage(message) || isDirectorMessage(message)) {
        if (rollCard) nodes.push(rollCard);
        continue;
      }
      const isAuthor = isAuthorDirectiveMessage(message);
      const label = isAuthor
        ? message.speakerName?.trim() || "Author"
        : message.speakerName?.trim() || playerName || "Player";
      nodes.push(
        <div key={message.id} id={`story-message-${message.id}`} className={cn("se-message", highlight && "se-highlight")}>
          <Entry kind={isAuthor ? "author" : "player"} tag={label}>
            {renderLines(message.content)}
          </Entry>
        </div>,
      );
      if (rollCard) nodes.push(rollCard);
      continue;
    }

    const isAssistantTranscript =
      message.role === "assistant" &&
      message.speakerType !== "director" &&
      !isDirectorSpeakerLabel(message.speakerName);

    if (!isAssistantTranscript) {
      nodes.push(
        <div key={message.id} id={`story-message-${message.id}`} className={cn("se-message", highlight && "se-highlight")}>
          <Entry kind="system">{renderLines(message.content)}</Entry>
        </div>,
      );
      continue;
    }

    const blocks = parseSceneBlocks(message.content);
    nodes.push(
      <div key={message.id} id={`story-message-${message.id}`} className={cn("se-message", highlight && "se-highlight")}>
        {blocks.map((block, blockIndex) => {
          const isNarration = !block.speakerLabel || block.speakerLabel === "Narrator";
          if (isNarration) {
            logNumber += 1;
            return (
              <Entry
                key={blockIndex}
                kind="narration"
                tag={narrationTagFor(skin, chapterNumber, logNumber, message.timestamp) || undefined}
              >
                {renderLines(block.text)}
              </Entry>
            );
          }
          const speaker = normalizeSceneSpeakerLabel(block.speakerLabel) || "Unknown";
          // The player character looks the same whoever wrote the line.
          const byPlayer = isPlayerSpeaker(speaker, allPlayerNames);
          return (
            <Entry
              key={blockIndex}
              kind={byPlayer ? "player" : "speech"}
              tag={speaker}
              hue={byPlayer ? undefined : hashHue(speaker)}
              voicedByAi={byPlayer}
            >
              {speechParagraphs(block.text).map((paragraph, index) => (
                <p key={index} className="se-line">{renderSegments(paragraph)}</p>
              ))}
            </Entry>
          );
        })}
      </div>,
    );
  }

  return (
    <div className={cn("se-transcript font-story", className)} data-layout={skin}>
      {nodes}
    </div>
  );
}
