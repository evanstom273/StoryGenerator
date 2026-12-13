import { describe, expect, it } from "vitest";
import {
  TITLE_ANGLES,
  freshTitles,
  parseTitleCandidates,
  pickTitleAngles,
  titleContextKey,
  titleKey,
} from "../storyTitleSuggestions";

describe("story title suggestions", () => {
  it("parses a batch, stripping numbering, bullets, quotes, labels and angle notes", () => {
    const reply = [
      "Here are six titles:",
      "1. \"Walked Under His Own Power\"",
      "2) The Pantry Bin",
      "- **Salted Caramel Diplomacy**",
      "Title: Nine-Nine Minus One",
      "• Homework Is a Two-Person Job (angle: relationship)",
      "6. The Pantry Bin",
    ].join("\n");
    expect(parseTitleCandidates(reply)).toEqual([
      "Walked Under His Own Power",
      "The Pantry Bin",
      "Salted Caramel Diplomacy",
      "Nine-Nine Minus One",
      "Homework Is a Two-Person Job",
    ]);
  });

  it("treats near-identical titles as the same", () => {
    expect(titleKey("The Harbour Job!")).toBe(titleKey("harbour job"));
    expect(titleKey("Skipped a Grade")).not.toBe(titleKey("Skipped Two Grades"));
  });

  it("drops titles that were already suggested or are already stories", () => {
    expect(freshTitles(["Skipped a Grade", "The Pantry Bin", "Nine-Nine Minus One"], ["skipped a grade", "Pantry Bin"])).toEqual([
      "Nine-Nine Minus One",
    ]);
  });

  it("picks distinct angles", () => {
    let seed = 1;
    const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const angles = pickTitleAngles(6, random);
    expect(angles).toHaveLength(6);
    expect(new Set(angles).size).toBe(6);
    expect(angles.every((angle) => (TITLE_ANGLES as readonly string[]).includes(angle))).toBe(true);
  });

  it("changes the context key when the setup changes, not when lists are reordered", () => {
    const base = { universeIds: ["u1", "u2"], playerCharacterName: "Jamie", importedCharacterIds: ["a", "b"], openingPrompt: "" };
    expect(titleContextKey(base)).toBe(titleContextKey({ ...base, universeIds: ["u2", "u1"], importedCharacterIds: ["b", "a"] }));
    expect(titleContextKey(base)).not.toBe(titleContextKey({ ...base, openingPrompt: "Jamie starts college" }));
  });
});
