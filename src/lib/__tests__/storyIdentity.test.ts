import { describe, expect, it } from "vitest";
import type { StoryIndex } from "../../types/models";
import { deriveIdentityChanges, tidyIdentities } from "../storyIdentity";

const now = "2026-12-15T00:00:00Z";
const character = (id: string, canonicalName: string, aliases: string[], description: string) => ({ id, canonicalName, aliases, description, status: "", developments: [], provenance: [], updatedAt: now });

function hudson(): StoryIndex {
  return {
    id: "i", storyId: "s", indexedMessageCount: 3, updatedAt: now,
    chapterSummaries: [{ chapterLabel: "Chapter I", summary: "Fifteen-year-old Jamie sleeps in." }],
    characters: [
      character("sheet-jamie", "Lyra Diaz", ["Jamie Diaz", "Jamie"], "The daughter of Rosa and Jason."),
      character("rosa", "Rosa Diaz", [], "Mother of Jamie Diaz; a stay-at-home mum since Jamie was born."),
      character("jason", "Jason Diaz", [], "Lyra's father."),
    ],
    relationships: [{ id: "r", characterIdA: "jason", characterIdB: "sheet-jamie", nature: "father and daughter", state: "loving", developments: ["Jason sent Jamie her allowance and finished his coffee."], provenance: [], updatedAt: now }],
    locations: [{
      id: "estate", name: "The Diaz Estate", aliases: [], kind: "home", description: "A clifftop home.", associations: ["Jamie Diaz lives here"], status: "current", developments: [], provenance: [], pinned: true, updatedAt: now,
      rooms: [
        { id: "room", name: "Jamie's bedroom", aliases: ["Lyra's bedroom", "Jamie's bedroom"], description: "First floor bedroom.", owner: "Jamie Diaz", moments: [], developments: [], provenance: [], pinned: true, updatedAt: now },
        { id: "shop", name: "Workshop", aliases: [], description: "Jason's, which Jamie regularly uses.", moments: [], developments: [], provenance: [], updatedAt: now },
      ],
    }],
    items: [{ id: "phone", name: "Jamie's Personal smartphone", aliases: [], owner: "Jamie Diaz", whereabouts: "With Jamie Diaz", description: "Smartphone.", status: "current", developments: [], provenance: [], pinned: true, updatedAt: now }],
    phone: [{ id: "c", name: "", aliases: [], members: ["Jamie Diaz", "Rosa Diaz"], isGroup: false, developments: [], provenance: [], updatedAt: now, messages: [{ id: "t", from: "Jamie Diaz", text: "Jamie here, running late" }] }],
  } as unknown as StoryIndex;
}

describe("renames across the index", () => {
  it("spots a rename from the sheet's id and sweeps the old name everywhere else, with no AI", () => {
    const sheets = [{ id: "sheet-jamie", name: "Jamie Diaz" }];
    expect(deriveIdentityChanges(hudson(), sheets)).toEqual([{ characterId: "sheet-jamie", formerNames: ["Jamie Diaz", "Jamie"], newName: "Lyra Diaz" }]);
    const next = tidyIdentities(hudson(), sheets);
    expect(next.items![0]).toMatchObject({ name: "Lyra's Personal smartphone", owner: "Lyra Diaz", whereabouts: "With Lyra Diaz" });
    const estate = next.locations![0]!;
    expect(estate.associations).toEqual(["Lyra Diaz lives here"]);
    expect(estate.rooms![0]).toMatchObject({ name: "Lyra's bedroom", aliases: [], owner: "Lyra Diaz" });
    expect(estate.rooms![1]!.description).toBe("Jason's, which Lyra regularly uses.");
    expect(next.characters[1]!.description).toBe("Mother of Lyra Diaz; a stay-at-home mum since Lyra was born.");
    // Names only: Jason's "his" stays his.
    expect(next.relationships[0]!.developments[0]).toBe("Jason sent Lyra her allowance and finished his coffee.");
    // Her own aliases keep the old names (for matching); chapter summaries and text messages are history.
    expect(next.characters[0]!.aliases).toEqual(["Jamie Diaz", "Jamie"]);
    expect(next.chapterSummaries[0]!.summary).toBe("Fifteen-year-old Jamie sleeps in.");
    expect(next.phone![0]!.messages[0]).toEqual({ id: "t", from: "Lyra Diaz", text: "Jamie here, running late" });
    // Running it again changes nothing.
    expect(tidyIdentities(next, sheets)).toBe(next);
  });

  it("leaves things alone when nobody was renamed, or when someone else still goes by the old name", () => {
    const index = hudson();
    expect(tidyIdentities(index, [{ id: "rosa", name: "Rosa Diaz" }])).toBe(index);
    const withAnotherJamie = { ...index, characters: [...index.characters, character("jp", "Jamie Peralta", [], "Jake's son.")] } as StoryIndex;
    const changes = deriveIdentityChanges(withAnotherJamie, [{ id: "sheet-jamie", name: "Jamie Diaz" }]);
    expect(changes[0]!.formerNames).toEqual(["Jamie Diaz"]);
  });
});

describe("pronouns after a rename", () => {
  const people = (developments: Record<string, string[]>) =>
    ({
      id: "i", storyId: "s", indexedMessageCount: 3, updatedAt: now, chapterSummaries: [], relationships: [],
      characters: [
        { id: "lyra", canonicalName: "Lyra Diaz", aliases: ["Jamie Diaz", "Jamie"], pronouns: "She/her", description: "", status: "", developments: [], provenance: [], updatedAt: now },
        { id: "claude", canonicalName: "Claude", aliases: [], pronouns: "He/him", description: "", status: "", developments: developments.claude ?? [], provenance: [], updatedAt: now },
        { id: "mike", canonicalName: "Mike", aliases: [], pronouns: "He/him", description: "", status: "", developments: developments.mike ?? [], provenance: [], updatedAt: now },
        { id: "jason", canonicalName: "Jason Diaz", aliases: [], pronouns: "He/him", description: "", status: "", developments: developments.jason ?? [], provenance: [], updatedAt: now },
      ],
    }) as unknown as StoryIndex;
  const sheets = [{ id: "lyra", name: "Jamie Diaz", pronouns: "He/him" }];

  it("fixes the pronouns that follow her name, and leaves other people's alone", () => {
    const index = people({
      claude: ["Processed Lyra's $1,500 allowance without waking him, summarized his late-night servo coding session, and deferred an urgent call."],
      mike: ["Reassured Laurent about his cooking and supported letting Lyra sleep in after his late-night robotics coding session."],
      jason: ["Jason sent Lyra her allowance and finished his coffee.\nHe smiled."],
    });
    const next = tidyIdentities(index, sheets);
    // After the comma it's a new action of Claude's, so the stricter rule leaves that one.
    expect(next.characters[1]!.developments[0]).toBe("Processed Lyra's $1,500 allowance without waking her, summarized his late-night servo coding session, and deferred an urgent call.");
    // Laurent's cooking stays his; the coding session after "Lyra" is hers.
    expect(next.characters[2]!.developments[0]).toBe("Reassured Laurent about his cooking and supported letting Lyra sleep in after her late-night robotics coding session.");
    // Jason's coffee is his, and the line break is kept.
    expect(next.characters[3]!.developments[0]).toBe("Jason sent Lyra her allowance and finished his coffee.\nHe smiled.");
    expect(next.identityTidied).toEqual({ lyra: "Lyra Diaz|2" });
  });

  it("does the full pass once; later, only sentences that still had her old name are touched", () => {
    const done = tidyIdentities(people({}), sheets);
    expect(tidyIdentities(done, sheets)).toBe(done);
    // A sentence the AI writes later about someone else near her name isn't rewritten.
    const later = { ...done, characters: done.characters.map((c) => (c.id === "jason" ? { ...c, developments: ["Hugged Lyra and he smiled."] } : c)) } as StoryIndex;
    expect(tidyIdentities(later, sheets)).toBe(later);
    // But a sentence that slipped in with her old name is renamed and fixed.
    const slipped = { ...done, characters: done.characters.map((c) => (c.id === "mike" ? { ...c, developments: ["Corrected Jamie's stance when he dropped his guard."] } : c)) } as StoryIndex;
    expect(tidyIdentities(slipped, sheets).characters[2]!.developments[0]).toBe("Corrected Lyra's stance when she dropped her guard.");
  });
});

describe("the stricter rule and the one-off repair", () => {
  const lyra = { id: "lyra", canonicalName: "Lyra Diaz", aliases: ["Jamie Diaz", "Jamie"], pronouns: "She/her", description: "", status: "", developments: [], provenance: [], updatedAt: now };
  const he = (id: string, name: string, extra: object = {}) => ({ id, canonicalName: name, aliases: [], pronouns: "He/him", description: "", status: "", developments: [], provenance: [], updatedAt: now, ...extra });
  const sheets = [{ id: "lyra", name: "Jamie Diaz", pronouns: "He/him" }];

  it("never turns a pronoun that can't be hers", () => {
    const index = {
      id: "i", storyId: "s", indexedMessageCount: 1, updatedAt: now, chapterSummaries: [], relationships: [],
      characters: [
        lyra,
        he("jason", "Jason Diaz", { developments: ["Came up to Lyra's bedroom, caught himself on her old name, and apologized."] }),
        he("laurent", "Laurent", { description: "Particularly fond of their daughter Lyra Diaz, whom he encourages to cook." }),
      ],
      locations: [{ id: "e", name: "Estate", aliases: [], description: "", associations: [], status: "current", developments: [], provenance: [], updatedAt: now,
        rooms: [{ id: "w", name: "Workshop", aliases: [], owner: "Jason Diaz", description: "Belonging to Jason, which Lyra regularly uses alongside him.", moments: [], developments: [], provenance: [], updatedAt: now }] }],
    } as unknown as StoryIndex;
    const next = tidyIdentities(index, sheets);
    expect(next.characters[1]!.developments[0]).toBe("Came up to Lyra's bedroom, caught himself on her old name, and apologized.");
    expect(next.characters[2]!.description).toBe("Particularly fond of their daughter Lyra Diaz, whom he encourages to cook.");
    expect(next.locations![0]!.rooms![0]!.description).toBe("Belonging to Jason, which Lyra regularly uses alongside him.");
  });

  it("puts back what the looser 4.21.7 sweep got wrong, once", () => {
    const swept = {
      id: "i", storyId: "s", indexedMessageCount: 1, updatedAt: now, chapterSummaries: [], relationships: [],
      identityTidied: { lyra: "Lyra Diaz" },
      characters: [
        lyra,
        he("jason", "Jason Diaz", { developments: ["Came up to Lyra's bedroom, caught herself on her old name to address her as Lyra, and apologized sincerely."] }),
        he("laurent", "Laurent", { description: "He is particularly fond of their fifteen-year-old daughter Lyra Diaz, whom she encourages to explore cooking." }),
        he("claude", "Claude", { developments: ["Processed Lyra's $1,500 allowance without waking her, summarized her late-night servo coding session."] }),
      ],
      locations: [{ id: "e", name: "Estate", aliases: [], description: "", associations: [], status: "current", developments: [], provenance: [], updatedAt: now,
        rooms: [{ id: "w", name: "Engineering and robotics workshop", aliases: [], owner: "Jason Diaz", description: "Second floor workshop belonging to Jason, which Lyra regularly uses alongside her.", moments: [], developments: [], provenance: [], updatedAt: now }] }],
    } as unknown as StoryIndex;
    const next = tidyIdentities(swept, sheets);
    expect(next.characters[1]!.developments[0]).toBe("Came up to Lyra's bedroom, caught himself on her old name to address her as Lyra, and apologized sincerely.");
    expect(next.characters[2]!.description).toBe("He is particularly fond of their fifteen-year-old daughter Lyra Diaz, whom he encourages to explore cooking.");
    expect(next.locations![0]!.rooms![0]!.description).toBe("Second floor workshop belonging to Jason, which Lyra regularly uses alongside him.");
    // The right ones stay right.
    expect(next.characters[3]!.developments[0]).toBe("Processed Lyra's $1,500 allowance without waking her, summarized her late-night servo coding session.");
    expect(next.identityTidied).toEqual({ lyra: "Lyra Diaz|2" });
    expect(tidyIdentities(next, sheets)).toBe(next);
  });
});
