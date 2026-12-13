import { describe, expect, it } from "vitest";
import { nameTheAction, novelizeNarration, novelizeSpeech, smartQuotes, tagSpeech } from "../novelize";

describe("book typesetting", () => {
  it("curls quotes and apostrophes", () => {
    expect(smartQuotes(`"Tell me that didn't have the arc."`)).toBe("“Tell me that didn’t have the arc.”");
  });

  it("puts the speaker's name into an action that opens with a pronoun", () => {
    expect(nameTheAction("He points his fork at Jamie's closed thermos.", "Mac")).toBe("Mac points his fork at Jamie's closed thermos.");
    expect(nameTheAction("Her eyes go wide.", "Ellie")).toBe("Ellie’s eyes go wide.");
    expect(nameTheAction("His.", "James")).toBe("James’.");
    expect(nameTheAction("Leaning back, he grins.", "Jake")).toBe("Leaning back, Jake grins.");
    expect(nameTheAction("They both laugh.", "Mac")).toBeNull();
    expect(nameTheAction("The bell rings.", "Mac")).toBeNull();
  });

  it("tags speech like a novel", () => {
    expect(tagSpeech("“Walked under his own power.”", "Mac")).toBe("“Walked under his own power,” Mac said.");
    expect(tagSpeech("“No way. The salted caramel ones?”", "Ellie")).toBe("“No way,” Ellie said. “The salted caramel ones?”");
    expect(tagSpeech("“The salted caramel ones?”", "Ellie")).toBe("“The salted caramel ones?” Ellie asked.");
    expect(tagSpeech("“Wait, no, Jamie, buddy—”", "Mac")).toBe("“Wait, no, Jamie, buddy—” Mac said.");
    expect(novelizeSpeech("Mac", `"Wait, no, Jamie, buddy, best friend, favorite brother—"`)).toBe(
      "“Wait, no, Jamie, buddy, best friend, favorite brother—” Mac said.",
    );
    expect(smartQuotes(`He said—"Wait."`)).toBe("He said—“Wait.”");
  });

  it("turns a script entry into a paragraph of prose", () => {
    expect(novelizeSpeech("Mac", `*He points his fork at Jamie's closed thermos.* "Hey, genius, your sandwich is literally getting cold."`)).toBe(
      "Mac points his fork at Jamie’s closed thermos. “Hey, genius, your sandwich is literally getting cold.”",
    );
    expect(novelizeSpeech("Jamie", `"I respect physics, which unfortunately applies to you too."`)).toBe(
      "“I respect physics, which unfortunately applies to you too,” Jamie said.",
    );
    expect(novelizeSpeech("Sarah", `*She drops her sandwich onto a wax paper wrapper.* "He's got you there, Mac."`)).toBe(
      "Sarah drops her sandwich onto a wax paper wrapper. “He’s got you there, Mac.”",
    );
    expect(novelizeSpeech("Marcus", `*The bell rings.* "Saved by it."`)).toBe("The bell rings. “Saved by it,” Marcus said.");
    expect(novelizeSpeech("Mac", "Walked under his own power.", { quoteBareSpeech: true })).toBe("“Walked under his own power,” Mac said.");
  });

  it("keeps narration as plain paragraphs", () => {
    expect(novelizeNarration("*The front door clicks shut.*\n\nCoffee and radiator heat.")).toEqual([
      "The front door clicks shut.",
      "Coffee and radiator heat.",
    ]);
  });
});
