import { describe, expect, it } from "vitest";
import {
  applyExtractionToIndex,
  mergeExtractedKnowledge,
  mergeExtractedThreads,
  mergeExtractedRunningBits,
  parseAndValidateIndexingExtraction as parseExtraction,
  mergeExtractedItems,
  buildIndexingPrompt,
  matchExistingLocation,
  mergeExtractedLocations,
  parseAndValidateIndexingExtraction,
} from "../ai/storyIndexingPipeline";
import { buildDirectorIndexedMemory, selectRelevantItems, selectRelevantLocations } from "../ai/storyIndexRetrieval";
import { createInheritedStoryIndex as inherit } from "../storyInheritance";
import { carryPinnedLocations } from "../storyIndexManager";
import { createInheritedStoryIndex } from "../storyInheritance";
import type { PlayerCharacter, StoryIndex, StoryIndexItem, StoryIndexLocation, StoryMessage } from "../../types/models";

const now = "2026-12-13T10:00:00.000Z";

function place(overrides: Partial<StoryIndexLocation> = {}): StoryIndexLocation {
  return {
    id: "loc-brownstone",
    name: "The Peralta Brownstone",
    aliases: ["home"],
    kind: "home",
    description: "Three-storey brownstone in Park Slope.",
    associations: ["Jake and Amy Peralta live here with their kids"],
    status: "current",
    developments: [],
    provenance: ["m1"],
    updatedAt: now,
    ...overrides,
  };
}

function index(overrides: Partial<StoryIndex> = {}): StoryIndex {
  return {
    id: "story-index:s1",
    storyId: "s1",
    chapterSummaries: [],
    characters: [],
    relationships: [],
    locations: [],
    indexedMessageCount: 0,
    updatedAt: now,
    ...overrides,
  };
}

const player = { id: "pc1", name: "Lyra Peralta", aliases: [] } as unknown as PlayerCharacter;

function msg(id: string, content: string): StoryMessage {
  return { id, storyId: "s1", role: "assistant", content, timestamp: now } as StoryMessage;
}

describe("story index locations", () => {
  it("parses locations from the extraction JSON", () => {
    const parsed = parseAndValidateIndexingExtraction(
      JSON.stringify({
        locations: [
          { name: "The Brownstone", aliases: ["home", ""], kind: "home", associations: ["The Peraltas"], status: "Former" },
          { name: "" },
        ],
      }),
    );
    expect(parsed.locations).toHaveLength(1);
    expect(parsed.locations?.[0]).toMatchObject({ name: "The Brownstone", aliases: ["home"], status: "former" });
  });

  it("matches places by name or alias, ignoring a leading 'the'", () => {
    expect(matchExistingLocation("Peralta Brownstone", [place()])?.id).toBe("loc-brownstone");
    expect(matchExistingLocation("Home", [place()])?.id).toBe("loc-brownstone");
    expect(matchExistingLocation("The Nine-Nine", [place()])).toBeNull();
  });

  it("merges new places and updates existing ones without duplicating", () => {
    const merged = mergeExtractedLocations(
      [place()],
      [
        { name: "home", associations: ["Their dog Cheddar"], developments: ["Amy repainted the kitchen"] },
        { name: "The Nine-Nine", kind: "workplace", associations: ["Jake works here"] },
      ],
      ["m2"],
      now,
    );
    expect(merged).toHaveLength(2);
    expect(merged[0]!.associations).toContain("Their dog Cheddar");
    expect(merged[0]!.developments).toEqual(["Amy repainted the kitchen"]);
    expect(merged[0]!.provenance).toEqual(["m1", "m2"]);
    expect(merged[1]).toMatchObject({ name: "The Nine-Nine", status: "current", kind: "workplace" });
  });

  it("never rewrites a pinned place's text, but still records new developments", () => {
    const [merged] = mergeExtractedLocations(
      [place({ pinned: true })],
      [{ name: "The Peralta Brownstone", description: "A cramped apartment in a much longer description than before", status: "former", developments: ["New boiler"] }],
      ["m3"],
      now,
    );
    expect(merged!.description).toBe("Three-storey brownstone in Park Slope.");
    expect(merged!.status).toBe("current");
    expect(merged!.developments).toEqual(["New boiler"]);
  });

  it("puts places first in the prompt memory, labelled as overriding show canon", () => {
    const block = buildDirectorIndexedMemory({
      index: index({
        locations: [place(), place({ id: "loc-apt", name: "Jake's old apartment", aliases: [], status: "former" })],
        chapterSummaries: [
          { chapterId: "c1", chapterLabel: "Chapter I", summary: "Stuff happened.", sourceMessageIds: ["m1"], lastIndexedMessageId: "m1", updatedAt: now },
        ],
      }),
      recentMessages: [],
      playerCharacter: player,
    })!;
    expect(block.indexOf("Established Places")).toBe(block.indexOf("####") + 5);
    expect(block).toContain("overrides the show's usual settings");
    expect(block).toContain("The Peralta Brownstone (also: home) [home]");
    expect(block).toContain("Jake's old apartment [home, FORMER — no longer in use]");
    expect(block.indexOf("Peralta Brownstone")).toBeLessThan(block.indexOf("Chapter Summaries"));
  });

  it("returns memory for an index that only has hand-added places", () => {
    expect(
      buildDirectorIndexedMemory({ index: index({ locations: [place({ pinned: true, provenance: [] })] }), recentMessages: [], playerCharacter: player }),
    ).toContain("Peralta Brownstone");
  });

  it("prefers pinned and recently mentioned places when there are too many", () => {
    const many = Array.from({ length: 6 }, (_, i) => place({ id: `l${i}`, name: `Place ${i}`, aliases: [] }));
    many.push(place({ id: "pinned", name: "Pinned Spot", aliases: [], pinned: true }));
    const picked = selectRelevantLocations(many, [msg("m9", "They met up at Place 4 after work.")], 2);
    expect(picked.slice(0, 2).map((l) => l.id)).toEqual(["pinned", "l4"]);
  });

  it("tells the indexer about existing places and the canon-override rule", () => {
    const prompt = buildIndexingPrompt({
      storyTitle: "T",
      playerCharacter: player,
      chapterLabel: "Chapter I",
      existingCharacters: [],
      existingRelationships: [],
      existingLocations: [place()],
      newMessages: [msg("m1", "Hi")],
    });
    expect(prompt).toContain("ID: loc-brownstone");
    expect(prompt).toContain("Story-established places outrank the show/universe's usual setting");
    expect(prompt).toContain('"locations": [');
    expect(prompt).toContain("UNNAMED PLACES");
    expect(prompt).toContain("Jamie and Mac's high school");
    expect(prompt).toContain("ROOMS: rooms and areas inside a place go in that place's rooms list");
    expect(prompt).toContain("CHECK EVERY PLACE ABOVE FOR ROOMS");
    expect(prompt).toContain("SUPPLIES AND KITS COUNT");
    expect(prompt).toContain("GIFTS AND TREATS, ALWAYS, ONE PER ITEM");
    expect(prompt).toContain("EVERYDAY THINGS FROM THE SECOND MENTION");
    expect(prompt).toContain("VEHICLES FROM THE FIRST MENTION");
    expect(prompt).toContain("MONEY ISN'T A BELONGING");
    expect(prompt).toContain("Gone entries stay in the index");
    expect(prompt).toContain("They are NOT what happened there");
    expect(prompt).toContain("Never who happens to be there in the current scene");
    expect(prompt).toContain("Vehicles (the family car, a ship's shuttle) are belongings, not locations");
    expect(prompt).not.toContain("other short label");
    expect(prompt).toContain("FIRST APPEARANCE IS NOT A CHANGE");
    expect(prompt).toContain("kept at the Peralta brownstone");
    expect(prompt).toContain("They are NOT each time it was used or what it showed");
    expect(prompt).toContain("Don't tie it to the current scene's location");
  });

  it("re-applies pinned places saved while an index run was in flight", () => {
    const staged = index({ locations: [place({ description: "old text", developments: ["found by indexer"] })] });
    const latest = index({
      locations: [
        place({ description: "Lyra's text", pinned: true }),
        place({ id: "loc-new", name: "Grandma's lake house", pinned: true, provenance: [] }),
      ],
    });
    const result = carryPinnedLocations(staged, latest);
    expect(result.locations).toHaveLength(2);
    expect(result.locations![0]).toMatchObject({ description: "Lyra's text", pinned: true, developments: ["found by indexer"] });
    expect(result.locations![1]!.name).toBe("Grandma's lake house");
    expect(carryPinnedLocations(staged, null)).toBe(staged);

    // Full rebuilds re-derive a pinned entry's Changes instead of stacking old ones.
    const old = index({ locations: [place({ pinned: true, description: "Lyra's text", developments: ["junk 1", "junk 2"] })] });
    const seeded = carryPinnedLocations(index({ locations: [] }), old, "seed");
    expect(seeded.locations![0]).toMatchObject({ description: "Lyra's text", developments: [], provenance: [] });
    const rebuilt = carryPinnedLocations(
      index({ locations: [{ ...seeded.locations![0]!, developments: ["Mac moved into the attic"], provenance: ["m9"] }] }),
      old,
      "rebuild",
    );
    expect(rebuilt.locations![0]).toMatchObject({ description: "Lyra's text", developments: ["Mac moved into the attic"], provenance: ["m9"] });
  });

  it("carries places into a sequel's inherited index", () => {
    const child = createInheritedStoryIndex({
      parentIndex: index({ locations: [place()] }),
      parentStoryId: "s1",
      parentStoryTitle: "First",
      childStoryId: "s2",
    });
    expect(child.locations?.[0]?.name).toBe("The Peralta Brownstone");
    expect(child.locations?.[0]?.associations).not.toBe(index({ locations: [place()] }).locations?.[0]?.associations);
  });

  describe("belongings", () => {
    const cgm = (overrides: Partial<StoryIndexItem> = {}): StoryIndexItem => ({
      id: "item-cgm",
      name: "Jamie's CGM",
      aliases: ["sensor"],
      owner: "Jamie",
      description: "Dexcom on his left arm",
      whereabouts: "on Jamie's arm",
      status: "current",
      developments: [],
      provenance: ["m1"],
      updatedAt: now,
      ...overrides,
    });

    it("merges belongings and keeps pinned wording while updating who has it", () => {
      const [merged, phone] = mergeExtractedItems(
        [cgm({ pinned: true })],
        [
          { name: "sensor", description: "A much longer and different description of the sensor", whereabouts: "in Amy's bag after it fell off", developments: ["Fell off at football"] },
          { name: "Mac's phone", owner: "Mac", whereabouts: "confiscated by Amy" },
        ],
        ["m2"],
        now,
      );
      expect(merged!.description).toBe("Dexcom on his left arm");
      expect(merged!.whereabouts).toBe("in Amy's bag after it fell off");
      expect(merged!.developments).toEqual(["Fell off at football"]);
      expect(phone).toMatchObject({ name: "Mac's phone", owner: "Mac", status: "current" });
    });

    it("lets a corrected description replace a longer wrong one", () => {
      const wrong = cgm({ name: "Jamie's wand", aliases: [], description: "A wand Jamie uses in pretend magic play, with yarn on it." });
      const fix = { name: "Jamie's wand", description: "Jamie's working wand." };
      expect(mergeExtractedItems([wrong], [fix], ["m2"], now)[0]!.description).toBe(wrong.description);
      expect(mergeExtractedItems([wrong], [{ ...fix, corrected: true }], ["m2"], now)[0]!.description).toBe("Jamie's working wand.");
      expect(mergeExtractedItems([{ ...wrong, pinned: true }], [{ ...fix, corrected: true }], ["m2"], now)[0]!.description).toBe(wrong.description);
    });

    it("sends belongings of people in the scene, and gone items only when mentioned", () => {
      const items = [
        cgm(),
        cgm({ id: "i2", name: "Hitchcock's car", aliases: [], owner: "Hitchcock", whereabouts: "precinct garage" }),
        cgm({ id: "i3", name: "Mac's old phone", aliases: [], owner: "Mac", status: "gone" }),
      ];
      const picked = selectRelevantItems(items, [msg("m5", "Jamie checks the sensor.")], ["Jamie Peralta"]);
      expect(picked.map((i) => i.id)).toEqual(["item-cgm"]);
      const withGone = selectRelevantItems(items, [msg("m6", "Remember Mac's old phone?")], ["Jamie Peralta"]);
      expect(withGone.map((i) => i.id)).toContain("i3");
      const block = buildDirectorIndexedMemory({ index: index({ items }), recentMessages: [msg("m7", "Jamie sighs")], playerCharacter: { ...player, name: "Jamie Peralta" } as PlayerCharacter })!;
      expect(block).toContain("#### Belongings");
      expect(block).toContain("Jamie's CGM (also: sensor)");
      expect(block).toContain("belongs to Jamie; now: on Jamie's arm");
    });
  });

  describe("running bits", () => {
    it("records whose bit it is and who picked it up, without flipping the owner", () => {
      const parsed = parseExtraction(JSON.stringify({ runningBits: [{ name: "Tactical/cop-ops banter", owner: "Jake", usedBy: ["Jake", "Mac"], examples: ["perimeter", "asset protection"] }] }));
      let bits = mergeExtractedRunningBits([], parsed.runningBits!, ["m1"], now);
      expect(bits[0]).toMatchObject({ name: "Tactical/cop-ops banter", owner: "Jake", spreadTo: ["Mac"], status: "rest", description: '"perimeter", "asset protection"' });
      bits = mergeExtractedRunningBits(bits, [{ name: "tactical/cop-ops banter", owner: "Mac", usedBy: ["Mac", "Amy", "Ellie"], examples: ["field expenses"] }], ["m2"], now);
      expect(bits).toHaveLength(1);
      expect(bits[0]!.owner).toBe("Jake");
      expect(bits[0]!.spreadTo).toEqual(["Mac", "Amy", "Ellie"]);
      expect(bits[0]!.description).toContain('"field expenses"');
    });

    it("records situational gags as noted, never as spreading, and never overrides Lyra's choice", () => {
      let bits = mergeExtractedRunningBits(
        [],
        [{ name: "Squad discusses Alex while he eats", kind: "situational", owner: "Alex", usedBy: ["Jake", "Rosa"], examples: ["Squad argue about him; Alex eats a bagel"] }],
        ["m1"],
        now,
      );
      expect(bits[0]).toMatchObject({ kind: "situational", status: "noted", spreadTo: [], owner: "Alex" });
      // Lyra marks it keep (hand edits pin it); later chapters add examples but don't change her choice.
      bits = [{ ...bits[0]!, status: "keep", pinned: true }];
      bits = mergeExtractedRunningBits(bits, [{ name: "squad discusses alex while he eats", kind: "situational", examples: ["Alex reads a menu while Holt lectures"] }], ["m2"], now);
      expect(bits[0]!.status).toBe("keep");

      // An unpinned noted verbal bit that starts spreading gets rested.
      let verbal = mergeExtractedRunningBits([], [{ name: "Cop jokes", kind: "verbal", owner: "Jake", examples: ["perp"] }], ["m1"], now);
      expect(verbal[0]!.status).toBe("noted");
      verbal = mergeExtractedRunningBits(verbal, [{ name: "Cop jokes", owner: "Jake", usedBy: ["Mac"] }], ["m2"], now);
      expect(verbal[0]!.status).toBe("rest");
    });

    it("tells the indexer to keep jokes out of the memory and track them as bits", () => {
      const prompt = buildIndexingPrompt({
        storyTitle: "T",
        playerCharacter: player,
        chapterLabel: "Chapter IV",
        existingCharacters: [],
        existingRelationships: [],
        newMessages: [msg("m1", "Hi")],
      });
      expect(prompt).toContain("PLAIN WORDS, NOT THE JOKES");
      expect(prompt).toContain("not \"Jake reimbursed Jamie under precinct protocol\"");
      expect(prompt).toContain("### Running Bits (Important):");
      expect(prompt).toContain("situational: a recurring setup, cutaway, contrast or sight gag");
      expect(prompt).toContain('"runningBits": [');
    });
  });

  describe("nicknames, who knows, open threads", () => {
    it("records what people call each other on the relationship", () => {
      const base = index({
        characters: [
          { id: "jamie", canonicalName: "Jamie Peralta", aliases: [], description: "", status: "", developments: [], provenance: [], updatedAt: now },
          { id: "ellie", canonicalName: "Ellie Peralta", aliases: [], description: "", status: "", developments: [], provenance: [], updatedAt: now },
        ],
      });
      let next = applyExtractionToIndex({
        extraction: { relationships: [{ characterA: "Jamie Peralta", characterB: "Ellie Peralta", nature: "Siblings", nicknames: ['Jamie calls Ellie "El"'] }] },
        existingIndex: base, storyId: "s1", chapterLabel: "Chapter IV", messageIds: ["m1"], playerCharacter: { ...player, id: "jamie", name: "Jamie Peralta" } as PlayerCharacter,
      });
      next = applyExtractionToIndex({
        extraction: { relationships: [{ characterA: "Jamie Peralta", characterB: "Ellie Peralta", nature: "Siblings", nicknames: ['jamie calls ellie "el"', 'Ellie calls Jamie "the best brother"'] }] },
        existingIndex: next, storyId: "s1", chapterLabel: "Chapter IV", messageIds: ["m2"], playerCharacter: { ...player, id: "jamie", name: "Jamie Peralta" } as PlayerCharacter,
      });
      expect(next.relationships[0]!.nicknames).toEqual(['Jamie calls Ellie "El"', 'Ellie calls Jamie "the best brother"']);
      const block = buildDirectorIndexedMemory({ index: next, recentMessages: [], playerCharacter: { ...player, id: "jamie", name: "Jamie Peralta" } as PlayerCharacter })!;
      expect(block).toContain('What they call each other: Jamie calls Ellie "El"');
      expect(inherit({ parentIndex: next, parentStoryId: "s1", parentStoryTitle: "T", childStoryId: "s2" }).relationships[0]!.nicknames).toHaveLength(2);
    });

    it("tracks who knows a secret as people find out", () => {
      let facts = mergeExtractedKnowledge([], [{ name: "Ellie faked being sick", knownBy: ["Jake", "Amy"], unknownTo: ["Mac"] }], ["m1"], now);
      expect(facts[0]).toMatchObject({ status: "secret", knownBy: ["Jake", "Amy"], unknownTo: ["Mac"] });
      facts = mergeExtractedKnowledge(facts, [{ name: "ellie faked being sick", knownBy: ["Mac"], developments: ["Ellie told Mac at dinner"] }], ["m2"], now);
      expect(facts[0]).toMatchObject({ knownBy: ["Jake", "Amy", "Mac"], unknownTo: [], developments: ["Ellie told Mac at dinner"] });
      facts = mergeExtractedKnowledge(facts, [{ name: "Ellie faked being sick", status: "out" }], ["m3"], now);
      expect(facts[0]!.status).toBe("out");
    });

    it("keeps threads open until the story resolves them, even when pinned", () => {
      let threads = mergeExtractedThreads([], [{ name: "Ellie's recorder recital", kind: "event", due: "next Tuesday", involves: ["Ellie", "Jake", "Amy"] }], ["m1"], now);
      expect(threads[0]).toMatchObject({ status: "open", due: "next Tuesday", kind: "event" });
      threads = [{ ...threads[0]!, pinned: true, description: "Lyra's wording" }];
      threads = mergeExtractedThreads(threads, [{ name: "Ellie's recorder recital", status: "resolved", description: "longer indexer text that should not replace Lyra's", developments: ["Ellie played; Jake filmed it"] }], ["m2"], now);
      expect(threads[0]).toMatchObject({ status: "resolved", description: "Lyra's wording", developments: ["Ellie played; Jake filmed it"] });
    });

    it("sends secrets and open threads relevant to the scene, skipping resolved and common knowledge", () => {
      const block = buildDirectorIndexedMemory({
        index: index({
          knowledge: [
            { id: "k1", name: "Ellie faked being sick", aliases: [], knownBy: ["Jake", "Amy"], unknownTo: ["Mac"], description: "", status: "secret", developments: [], provenance: [], updatedAt: now },
            { id: "k2", name: "Old news", aliases: [], knownBy: ["Mac"], unknownTo: [], description: "", status: "out", developments: [], provenance: [], updatedAt: now },
          ],
          threads: [
            { id: "t1", name: "Ellie's recorder recital", aliases: [], kind: "event", due: "next Tuesday", involves: ["Mac"], description: "", status: "open", developments: [], provenance: [], updatedAt: now },
            { id: "t2", name: "Done thing", aliases: [], involves: ["Mac"], description: "", status: "resolved", developments: [], provenance: [], updatedAt: now },
          ],
        }),
        recentMessages: [msg("m1", "Mac grabs a soda.")],
        playerCharacter: { ...player, name: "Mac Peralta" } as PlayerCharacter,
      })!;
      expect(block).toContain("Ellie faked being sick: known by Jake, Amy; NOT known by Mac");
      expect(block).toContain("Ellie's recorder recital [event, due next Tuesday] (Mac)");
      expect(block).not.toContain("Old news");
      expect(block).not.toContain("Done thing");
    });

    it("asks the indexer for nicknames, who knows and open threads", () => {
      const prompt = buildIndexingPrompt({ storyTitle: "T", playerCharacter: player, chapterLabel: "I", existingCharacters: [], existingRelationships: [], newMessages: [msg("m1", "Hi")] });
      expect(prompt).toContain("### Nicknames:");
      expect(prompt).toContain("### Who Knows What (keep it light):");
      expect(prompt).toContain("### Open Threads:");
      expect(prompt).toContain('"threads": [');
      expect(prompt).toContain('"knowledge": [');
    });
  });

  it("turns character IDs the indexer copied into names, and drops duplicates", () => {
    const pc = { ...player, id: "player-character-cdaba2b6-9cd0-468e-819e-69d63b0d4896", name: "Jamie Peralta" } as PlayerCharacter;
    const next = applyExtractionToIndex({
      extraction: {
        threads: [{
          name: "Mr. Henderson's weekend problem set",
          status: "resolved",
          involves: ["Jamie Peralta", "Tyler", "player-character-cdaba2b6-9cd0-468e-819e-69d63b0d4896", "char-9718944d-6075-410b-9cae-a87cc20a97fe", "char-unknown-af7d58e6-00e1"],
        }],
        knowledge: [{ name: "Ellie faked it", knownBy: ["char-9718944d-6075-410b-9cae-a87cc20a97fe", "Amy"], unknownTo: ["Mac"] }],
      },
      existingIndex: index({
        characters: [
          { id: "player-character-cdaba2b6-9cd0-468e-819e-69d63b0d4896", canonicalName: "Jamie Peralta", aliases: [], description: "", status: "", developments: [], provenance: [], updatedAt: now },
          { id: "char-9718944d-6075-410b-9cae-a87cc20a97fe", canonicalName: "Mac Peralta", aliases: [], description: "", status: "", developments: [], provenance: [], updatedAt: now },
        ],
      }),
      storyId: "s1",
      chapterLabel: "Chapter I",
      messageIds: ["m1"],
      playerCharacter: pc,
    });
    expect(next.threads![0]!.involves).toEqual(["Jamie Peralta", "Tyler", "Mac Peralta"]);
    // "Mac" is the same person as "Mac Peralta", so he can't also be in "doesn't know".
    expect(next.knowledge![0]).toMatchObject({ knownBy: ["Mac Peralta", "Amy"], unknownTo: [] });
  });
});

describe("rooms and areas", () => {
  it("adds rooms inside a place, with whose they are and notable moments, and never repeats a moment", async () => {
    const { mergeExtractedLocations } = await import("../ai/storyIndexingPipeline");
    const school = place({ id: "loc-school", name: "Jamie and Mac's high school", aliases: ["school"], kind: "school" });
    const first = mergeExtractedLocations(
      [school],
      [
        {
          name: "Jamie and Mac's high school",
          matchedId: "loc-school",
          rooms: [
            { name: "Cafeteria", description: "Packed at Friday lunch", moments: ["Jamie bought the table a round of drinks"] },
            { name: "Hallway by the gym stairs", aliases: ["vending machine hallway"], description: "Quieter, with a drink machine against the cinderblock wall" },
          ],
        },
      ],
      ["m2"],
      now,
    );
    const rooms = first[0]!.rooms!;
    expect(rooms.map((room) => room.name)).toEqual(["Cafeteria", "Hallway by the gym stairs"]);
    const again = mergeExtractedLocations(first, [{ name: "school", rooms: [{ name: "cafeteria", moments: ["Jamie bought the table a round of drinks!", "Mac lost a carrot trick-shot bet"] }] }], ["m3"], now);
    expect(again[0]!.rooms![0]!.moments).toEqual(["Jamie bought the table a round of drinks", "Mac lost a carrot trick-shot bet"]);
  });

  it("protects a pinned room's wording but still adds moments to it", async () => {
    const { mergeExtractedRooms } = await import("../ai/storyIndexingPipeline");
    const pinned = { id: "room-jamie", name: "Jamie's bedroom", aliases: [], description: "Top floor", owner: "Jamie", moments: [], developments: [], provenance: [], pinned: true, updatedAt: now };
    const merged = mergeExtractedRooms([pinned], [{ name: "Jamie's bedroom", description: "A messy room", owner: "Mac", moments: ["Mac and Jamie stayed up talking about college"] }], ["m4"], now);
    expect(merged[0]).toMatchObject({ description: "Top floor", owner: "Jamie", moments: ["Mac and Jamie stayed up talking about college"] });
  });

  it("keeps pinned rooms through a full rebuild, even inside a place the indexer owns", () => {
    const pinnedRoom = { id: "room-jamie", name: "Jamie's bedroom", aliases: [], description: "Top floor", owner: "Jamie", moments: ["Old moment"], developments: [], provenance: ["m1"], pinned: true, updatedAt: now };
    const latest = index({ locations: [place({ rooms: [pinnedRoom] })] });
    const seeded = carryPinnedLocations(index({ locations: [] }), latest, "seed");
    expect(seeded.locations?.[0]?.rooms?.[0]).toMatchObject({ name: "Jamie's bedroom", moments: [] });
    const rebuilt = carryPinnedLocations(
      index({ locations: [place({ id: "loc-new", rooms: [{ ...pinnedRoom, id: "room-x", description: "Indexer text", pinned: false, moments: ["New moment"] }] })] }),
      latest,
      "rebuild",
    );
    expect(rebuilt.locations?.[0]?.rooms).toHaveLength(1);
    expect(rebuilt.locations?.[0]?.rooms?.[0]).toMatchObject({ description: "Top floor", pinned: true, moments: ["New moment"] });
  });
});

describe("hand-made nicknames", () => {
  const characters = [
    { id: "c-jamie", canonicalName: "Jamie Peralta" },
    { id: "c-mac", canonicalName: "Mac Peralta" },
  ] as StoryIndex["characters"];

  it("remembers what Lyra added and removed", async () => {
    const { applyNicknameEdit } = await import("../relationshipNicknames");
    const rel = { id: "r1", characterIdA: "c-jamie", characterIdB: "c-mac", nature: "Brothers", state: "", nicknames: ['Mac calls Jamie "genius"', 'Mac calls Jamie "best friend"'], developments: [], provenance: [], updatedAt: now };
    const edited = applyNicknameEdit(rel, ['Mac calls Jamie "genius"', 'Jamie calls Mac "M"']);
    expect(edited.manualNicknames).toEqual(['Jamie calls Mac "M"']);
    expect(edited.removedNicknames).toEqual(['Mac calls Jamie "best friend"']);
  });

  it("puts them back after a rebuild, matched by character names, without the removed ones", () => {
    const latest = index({
      characters,
      relationships: [
        { id: "r1", characterIdA: "c-jamie", characterIdB: "c-mac", nature: "Brothers", state: "", nicknames: ['Jamie calls Mac "M"'], manualNicknames: ['Jamie calls Mac "M"', 'Mac calls Jamie "Jay"'], removedNicknames: ['Mac calls Jamie "best friend"'], developments: [], provenance: [], updatedAt: now },
      ],
    });
    const rebuiltCharacters = [
      { id: "c-new-jamie", canonicalName: "Jamie Peralta" },
      { id: "c-new-mac", canonicalName: "Mac Peralta" },
    ] as StoryIndex["characters"];
    const staged = index({
      characters: rebuiltCharacters,
      relationships: [{ id: "r9", characterIdA: "c-new-mac", characterIdB: "c-new-jamie", nature: "Brothers", state: "", nicknames: ['Mac calls Jamie "best friend"', 'Mac calls Jamie "buddy"'], developments: [], provenance: [], updatedAt: now }],
    });
    const result = carryPinnedLocations(staged, latest, "rebuild");
    expect(result.relationships[0]!.nicknames).toEqual(['Jamie calls Mac "M"', 'Mac calls Jamie "Jay"', 'Mac calls Jamie "buddy"']);
    expect(result.relationships[0]!.manualNicknames).toEqual(['Jamie calls Mac "M"', 'Mac calls Jamie "Jay"']);
  });
});

describe("corrections from the story", () => {
  it("a correction replaces a description even when shorter, and drops a title that's no longer true", () => {
    const rosa = {
      id: "rosa", canonicalName: "Rosa Diaz", aliases: ["Detective Rosa Diaz", "Rosa"],
      description: "Detective Rosa Diaz is Jason Diaz's wife and Jamie Diaz's mother. Known for her formidable instincts, physical toughness and fierce protectiveness.",
      status: "Not yet appeared", developments: [], provenance: [], updatedAt: now,
    };
    const base = { id: "i", storyId: "s1", chapterSummaries: [], characters: [rosa], relationships: [], indexedMessageCount: 0, updatedAt: now } as unknown as StoryIndex;
    const extraction = parseAndValidateIndexingExtraction(JSON.stringify({
      chapterSummary: "x",
      characters: [{ name: "Rosa Diaz", matchedId: "rosa", description: "Former NYPD detective, Jason's wife and Jamie's mother; a stay-at-home mum since Jamie was born.", corrected: true, dropAliases: ["Detective Rosa Diaz"] }],
    }));
    const next = applyExtractionToIndex({ extraction, existingIndex: base, storyId: "s1", chapterLabel: "Chapter I", messageIds: ["m1"], playerCharacter: { id: "jamie", name: "Jamie Diaz" } as PlayerCharacter });
    const updated = next.characters.find((c) => c.id === "rosa")!;
    expect(updated.description).toContain("stay-at-home mum");
    expect(updated.aliases).toEqual(["Rosa"]);
  });

  it("puts a big reveal on the character without losing what was there, and only once", () => {
    const background = "Jamie is Jake and Amy's middle child, a year younger than Mac and five years older than Ellie. He has never known home without a big brother who is also his best friend.";
    const jamie = { id: "jamie", name: "Jamie Peralta", background } as PlayerCharacter;
    const reveal = "Jamie is a wizard at Hogwarts.";
    const extraction = () => parseAndValidateIndexingExtraction(JSON.stringify({
      chapterSummary: "x",
      characters: [{ name: "Jamie Peralta", reveal, developments: ["Got his wand back"] }, { name: "Flitwick", description: "Teaches Charms.", reveal: "Flitwick is a Hogwarts teacher" }],
    }));
    const run = (existingIndex: StoryIndex | null) => applyExtractionToIndex({ extraction: extraction(), existingIndex, storyId: "s1", chapterLabel: "Chapter I", messageIds: ["m1"], playerCharacter: jamie });
    const twice = run(run(null));
    expect(twice.characters.find((c) => c.id === "jamie")).toMatchObject({ description: `${reveal} ${background}`, developments: [reveal, "Got his wand back"] });
    expect(twice.characters.find((c) => c.canonicalName === "Flitwick")!.description).toBe("Flitwick is a Hogwarts teacher. Teaches Charms.");
    expect(jamie.background).toBe(background);
  });

  it("the setup rules ask for every pair, with a real starting state, and for shared scenes to update them", () => {
    const prompt = buildIndexingPrompt({
      storyTitle: "T", playerCharacter: { id: "jamie", name: "Jamie Diaz" } as PlayerCharacter, chapterLabel: "Chapter I",
      existingChapterSummary: null, existingCharacters: [], existingRelationships: [], newMessages: [], setupContext: "Sheets…",
    } as never);
    expect(prompt).toContain("EVERY pair the Story Setup describes");
    expect(prompt).not.toContain('set state to \\"Not yet seen together\\"');
    expect(prompt).toContain("must be replaced the first time they share a scene");
  });
});
