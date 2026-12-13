import { describe, expect, it } from "vitest";
import type { StoryMessage } from "../../../types/models";
import { bookGeometry, buildBookSections, columnCount, fractionToView, viewCount, viewOffset, viewToFraction } from "../bookLayout";

const msg = (id: string, content: string, extra: Partial<StoryMessage> = {}): StoryMessage => ({
  id,
  storyId: "s",
  role: "assistant",
  content,
  timestamp: "2026-12-13T10:00:00.000Z",
  ...extra,
});

describe("book sections", () => {
  it("opens with a title page and contents, then one section per chapter", () => {
    const sections = buildBookSections([
      msg("c1", "Chapter I", { role: "system", chapterBoundary: { kind: "start", label: "Chapter I" } }),
      msg("a1", "Narrator: The cafeteria."),
      msg("c2", "Chapter II", { role: "system", chapterBoundary: { kind: "start", label: "Chapter II" } }),
      msg("a2", "Mac: \"Science.\""),
    ]);
    expect(sections.map((section) => section.label)).toEqual(["Title page", "Contents", "Chapter I", "Chapter II"]);
    const chapterTwo = sections[3];
    expect(chapterTwo?.kind === "chapter" && chapterTwo.messages.map((message) => message.id)).toEqual(["c2", "a2"]);
  });

  it("puts anything before the first chapter in a prologue and skips empty chapters", () => {
    const sections = buildBookSections([
      msg("a0", "Narrator: Before it all."),
      msg("c1", "Chapter I", { role: "system", chapterBoundary: { kind: "start", label: "Chapter I" } }),
    ]);
    expect(sections.map((section) => section.label)).toEqual(["Title page", "Contents", "Prologue"]);
  });
});

describe("book geometry", () => {
  it("shows one page on a phone and two on an unfolded Fold or desktop", () => {
    expect(bookGeometry(412, 915).pages).toBe(1);
    expect(bookGeometry(840, 880).pages).toBe(2);
    expect(bookGeometry(1280, 900).pages).toBe(2);
    expect(bookGeometry(768, 1024).pages).toBe(1);
  });

  it("fills a phone edge to edge and caps big screens", () => {
    const phone = bookGeometry(412, 915);
    expect(phone.width).toBe(412);
    expect(phone.contentW + phone.gap).toBeCloseTo(phone.pageW, 0);
    expect(bookGeometry(2560, 1440).width).toBe(1200);
  });

  it("counts pages from the laid-out columns and turns by whole views", () => {
    const g = { contentW: 300, gap: 40, pages: 2 as const };
    expect(columnCount(300, g)).toBe(1);
    expect(columnCount(300 * 5 + 40 * 4, g)).toBe(5);
    expect(viewCount(5, 2)).toBe(3);
    expect(viewOffset(1, g)).toBe(680);
  });

  it("keeps your place as a fraction so a new text size lands nearby", () => {
    expect(viewToFraction(2, 5)).toBe(0.5);
    expect(fractionToView(0.5, 9)).toBe(4);
    expect(fractionToView(1, 3)).toBe(2);
    expect(viewToFraction(0, 1)).toBe(0);
  });
});
