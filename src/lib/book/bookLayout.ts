import type { StoryChapter, StoryMessage } from "../../types/models";
import { resolveMessageChapterBoundary } from "../storyText/chapterNavigation";

/**
 * The reading-mode book. A story becomes a list of sections (title page,
 * contents, then one per chapter); each section is laid out in CSS columns
 * the exact size of a page, so a "page" is one column.
 */

export type BookSection =
  | { kind: "title"; key: "title"; label: string }
  | { kind: "contents"; key: "contents"; label: string }
  | { kind: "chapter"; key: string; label: string; messages: StoryMessage[] };

export function buildBookSections(messages: StoryMessage[], chapters: StoryChapter[] = []): BookSection[] {
  const endLabels = new Map<string, string>();
  for (const chapter of chapters) {
    if (chapter.endsAtMessageId) endLabels.set(chapter.endsAtMessageId, chapter.label);
  }
  const chaptersOut: Extract<BookSection, { kind: "chapter" }>[] = [];
  let current: Extract<BookSection, { kind: "chapter" }> | null = null;
  for (const message of messages) {
    const boundary = resolveMessageChapterBoundary(message);
    if (boundary?.kind === "start") {
      current = { kind: "chapter", key: message.id, label: boundary.label.trim(), messages: [message] };
      chaptersOut.push(current);
      continue;
    }
    if (!current) {
      current = { kind: "chapter", key: "prologue", label: "Prologue", messages: [] };
      chaptersOut.push(current);
    }
    current.messages.push(message);
  }
  const withContent = chaptersOut.filter((section) =>
    section.messages.some((message) => message.content.trim() && !resolveMessageChapterBoundary(message)),
  );
  return [
    { kind: "title", key: "title", label: "Title page" },
    { kind: "contents", key: "contents", label: "Contents" },
    ...withContent,
  ];
}

export type BookGeometry = {
  /** Two facing pages (tablet, desktop, unfolded Fold, sideways phone). */
  spread: boolean;
  pages: 1 | 2;
  /** The whole book area, both pages. */
  width: number;
  height: number;
  pageW: number;
  padX: number;
  padTop: number;
  padBottom: number;
  /** Text area of one page; a column is exactly this wide and tall. */
  contentW: number;
  contentH: number;
  /** Space between columns, so the next column starts on the next page. */
  gap: number;
};

const MAX_PAGE_W = 600;
const MAX_PAGE_H = 940;

export function bookGeometry(availableW: number, availableH: number): BookGeometry {
  const spread = availableW >= 700 && availableW >= availableH * 0.85;
  const pages: 1 | 2 = spread ? 2 : 1;
  // Fill a phone edge to edge; on big screens leave a little desk around the book.
  const roomy = availableW >= 700;
  const margin = roomy ? 20 : 0;
  const width = Math.floor(Math.min(availableW - margin * 2, pages * MAX_PAGE_W));
  const height = Math.floor(Math.min(availableH - margin * 2, MAX_PAGE_H));
  const pageW = width / pages;
  const padX = Math.round(Math.min(56, Math.max(22, pageW * 0.08)));
  const padTop = 50;
  const padBottom = 46;
  const contentW = Math.max(120, Math.floor(pageW - padX * 2));
  const contentH = Math.max(160, Math.floor(height - padTop - padBottom));
  return { spread, pages, width, height, pageW, padX, padTop, padBottom, contentW, contentH, gap: padX * 2 };
}

/** How many pages (columns) a laid-out section fills. */
export function columnCount(scrollWidth: number, geometry: Pick<BookGeometry, "contentW" | "gap">): number {
  return Math.max(1, Math.round((scrollWidth + geometry.gap) / (geometry.contentW + geometry.gap)));
}

/** Views are what's on screen at once: one page, or a two-page spread. */
export function viewCount(columns: number, pages: number): number {
  return Math.max(1, Math.ceil(columns / pages));
}

export function viewOffset(view: number, geometry: Pick<BookGeometry, "pages" | "contentW" | "gap">): number {
  return view * geometry.pages * (geometry.contentW + geometry.gap);
}

export type BookPlace = { section: string; fraction: number };

const placeKey = (storyId: string) => `story-engine:book:place:${storyId}`;

export function loadBookPlace(storyId: string): BookPlace | null {
  try {
    const parsed = JSON.parse(localStorage.getItem(placeKey(storyId)) ?? "null");
    if (parsed && typeof parsed.section === "string" && typeof parsed.fraction === "number") {
      return { section: parsed.section, fraction: Math.min(1, Math.max(0, parsed.fraction)) };
    }
  } catch {}
  return null;
}

export function saveBookPlace(storyId: string, place: BookPlace) {
  try {
    localStorage.setItem(placeKey(storyId), JSON.stringify(place));
  } catch {}
}

/** Position within a section as 0..1, so a saved place survives a new text size or screen. */
export function viewToFraction(view: number, views: number): number {
  return views <= 1 ? 0 : view / (views - 1);
}

export function fractionToView(fraction: number, views: number): number {
  return Math.min(views - 1, Math.max(0, Math.round(fraction * (views - 1))));
}

const FONT_KEY = "story-engine:book:font-size";
export const BOOK_FONT_MIN = 14;
export const BOOK_FONT_MAX = 28;

export function loadBookFontSize(): number {
  try {
    const value = Number(localStorage.getItem(FONT_KEY));
    if (value >= BOOK_FONT_MIN && value <= BOOK_FONT_MAX) return value;
  } catch {}
  return 18;
}

export function saveBookFontSize(size: number) {
  try {
    localStorage.setItem(FONT_KEY, String(size));
  } catch {}
}
