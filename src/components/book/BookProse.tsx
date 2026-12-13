import { useMemo } from "react";
import type { StoryMessage } from "../../types/models";
import { bookParagraphs } from "../../lib/book/bookParagraphs";

/**
 * A chapter typeset as a novel. Paragraphs carry data-para so the audiobook
 * can find the page it's reading and highlight the current paragraph.
 */
export function BookProse({
  messages,
  playerName,
  activeParagraph,
}: {
  messages: StoryMessage[];
  playerName: string;
  activeParagraph?: number | null;
}) {
  const paragraphs = useMemo(() => bookParagraphs(messages, playerName), [messages, playerName]);
  return (
    <div className="bk-prose">
      {paragraphs.map((paragraph, index) =>
        paragraph.kind === "heading" ? (
          <div key={paragraph.key} className="bk-chapter">
            <span className="bk-chapter-label">{paragraph.text}</span>
          </div>
        ) : (
          <p
            key={paragraph.key}
            data-para={index}
            className={["bk-p", paragraph.first ? "bk-first" : "", activeParagraph === index ? "bk-reading" : ""].filter(Boolean).join(" ")}
          >
            {paragraph.text}
          </p>
        ),
      )}
    </div>
  );
}
