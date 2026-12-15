import { describe, expect, it } from "vitest";
import { strToU8, zipSync } from "fflate";
import { describeImportResult, readImportFiles } from "../bulkImport";

const character = (name: string) => ({ exportVersion: 1, type: "playerCharacter", character: { name } });
const json = (value: unknown) => strToU8(JSON.stringify(value));

describe("bulk import", () => {
  it("reads several JSON files, JSON arrays and zips, and reports what it couldn't read", () => {
    const zip = zipSync({
      "Jake.json": json(character("Jake")),
      "nested/Amy.json": json(character("Amy")),
      "readme.txt": strToU8("hi"),
      "__MACOSX/._Jake.json": strToU8("junk"),
      "broken.json": strToU8("{nope"),
    });
    const { documents, problems } = readImportFiles([
      { name: "Rosa.json", bytes: json(character("Rosa")) },
      { name: "pair.json", bytes: json([character("Terry"), character("Holt")]) },
      { name: "story-engine-characters-3.zip", bytes: zip },
      { name: "notes.json", bytes: strToU8("not json") },
    ]);
    expect(documents.map((d) => (d.data as { character: { name: string } }).character.name)).toEqual(["Rosa", "Terry", "Holt", "Jake", "Amy"]);
    expect(documents[3]!.source).toBe("story-engine-characters-3.zip › Jake.json");
    expect(problems).toEqual([
      { source: "story-engine-characters-3.zip › broken.json", reason: "isn't valid JSON" },
      { source: "notes.json", reason: "isn't valid JSON" },
    ]);
  });

  it("sums it up in one line", () => {
    expect(describeImportResult(7, ["character sheet", "character sheets"], [])).toBe("Imported 7 character sheets.");
    expect(describeImportResult(1, ["story", "stories"], [{ source: "x.json", reason: "not a story export" }])).toBe("Imported 1 story. Skipped 1: x.json (not a story export).");
    expect(describeImportResult(0, ["story", "stories"], [])).toBe("Nothing imported.");
  });
});
