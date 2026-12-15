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
