import { afterEach, describe, expect, it, vi } from "vitest";
import { AIError } from "../errors";
import {
  matchExistingCharacter,
  buildRelationshipPairKey,
  buildIndexingPrompt,
  parseAndValidateIndexingExtraction,
  processIndexingBatch,
  normalizeNameKey,
} from "../storyIndexingPipeline";
import type {
  PlayerCharacter,
  Story,
  StoryIndex,
  StoryIndexCharacter,
  StoryIndexRelationship,
  StoryMessage,
} from "../../../types/models";
import type { AIProvider, GenerateResponseRequest, GenerateResponseResult } from "../types";

function makeMockProvider(responseJson: string): AIProvider {
  return {
    async generateResponse(): Promise<GenerateResponseResult> {
      return {
        content: responseJson,
        finishReason: "stop",
      };
    },
    async generateStream(): Promise<AsyncIterable<string>> {
      async function* gen() {
        yield responseJson;
      }
      return gen();
    },
    async validateConnection() {
      return true;
    },
  };
}

const mockPlayerCharacter: PlayerCharacter = {
  id: "player-1",
  name: "Arthur Pendragon",
  aliases: ["Artie", "Once and Future King"],
  createdAt: "2026-01-01T00:00:00Z",
  updatedAt: "2026-01-01T00:00:00Z",
};

const mockStory: Story = {
  id: "story-1",
  universeId: "universe-1",
  playerCharacterId: "player-1",
  title: "The Legend of Camelot",
  createdAt: "2026-01-01T00:00:00Z",
  updatedAt: "2026-01-01T00:00:00Z",
};

describe("storyIndexingPipeline", () => {
  describe("normalizeNameKey", () => {
    it("normalizes casing, whitespace, and smart quotes", () => {
      expect(normalizeNameKey('  "Merlin" the Wise  ')).toBe("merlin the wise");
      expect(normalizeNameKey("Arthur ‘King’ Pendragon")).toBe("arthur king pendragon");
    });
  });

  describe("matchExistingCharacter", () => {
    const existingChars: StoryIndexCharacter[] = [
      {
        id: "char-merlin",
        canonicalName: "Merlin Ambrosius",
        aliases: ["Myrddin", "The Old Mage"],
        description: "Court wizard",
        status: "alive",
        developments: [],
        provenance: ["msg-1"],
        updatedAt: "2026-01-01T00:00:00Z",
      },
    ];

    it("matches by canonical character ID", () => {
      const match = matchExistingCharacter("char-merlin", existingChars);
      expect(match?.id).toBe("char-merlin");
    });

    it("matches by exact canonical name", () => {
      const match = matchExistingCharacter("Merlin Ambrosius", existingChars);
      expect(match?.id).toBe("char-merlin");
    });

    it("matches case-insensitively with extra whitespace", () => {
      const match = matchExistingCharacter("  merlin ambrosius ", existingChars);
      expect(match?.id).toBe("char-merlin");
    });

    it("matches by alias", () => {
      const match = matchExistingCharacter("The Old Mage", existingChars);
      expect(match?.id).toBe("char-merlin");
    });

    it("returns null for non-matching character", () => {
      const match = matchExistingCharacter("Lancelot", existingChars);
      expect(match).toBeNull();
    });
  });

  describe("buildRelationshipPairKey", () => {
    it("produces identical pair key regardless of parameter order", () => {
      expect(buildRelationshipPairKey("char-a", "char-b")).toBe("char-a::char-b");
      expect(buildRelationshipPairKey("char-b", "char-a")).toBe("char-a::char-b");
    });
  });

  describe("buildIndexingPrompt relationship guidance", () => {
    it("treats narratively significant interpersonal history as relationship-worthy", () => {
      const prompt = buildIndexingPrompt({
        storyTitle: mockStory.title,
        playerCharacter: mockPlayerCharacter,
        chapterLabel: "Chapter 1",
        existingCharacters: [],
        existingRelationships: [],
        newMessages: [
          {
            id: "msg-relationship",
            storyId: mockStory.id,
            role: "assistant",
            content: "A saboteur attacks Arthur after being confronted.",
            timestamp: "1",
          },
        ],
      });

      expect(prompt).toContain("A single consequential interaction can be relationship-worthy");
      expect(prompt).toContain("Bias toward preserving a meaningful relationship rather than omitting it");
      expect(prompt).toContain("mere co-presence or trivial incidental exchanges");
      expect(prompt).toContain("Keep relationship developments selective");
      expect(prompt).toContain("captain/officer");
      expect(prompt).toContain("adversaries");
    });
  });

  describe("parseAndValidateIndexingExtraction", () => {
    it("parses clean JSON", () => {
      const input = JSON.stringify({
        chapterSummary: "Arthur met Merlin in the deep woods.",
        characters: [{ name: "Merlin", description: "Enchanter" }],
        relationships: [{ characterA: "Arthur", characterB: "Merlin", nature: "Mentor" }],
      });
      const result = parseAndValidateIndexingExtraction(input);
      expect(result.chapterSummary).toBe("Arthur met Merlin in the deep woods.");
      expect(result.characters?.[0]?.name).toBe("Merlin");
      expect(result.relationships?.[0]?.nature).toBe("Mentor");
    });

    it("strips markdown code fences", () => {
      const input = "```json\n" + JSON.stringify({ chapterSummary: "Summary text." }) + "\n```";
      const result = parseAndValidateIndexingExtraction(input);
      expect(result.chapterSummary).toBe("Summary text.");
    });

    it("parses code fences with conversational preamble and trailing commentary", () => {
      const input = "Here is the extraction:\n```json\n" + JSON.stringify({ chapterSummary: "Summary text with intro." }) + "\n```\nHope this helps!";
      const result = parseAndValidateIndexingExtraction(input);
      expect(result.chapterSummary).toBe("Summary text with intro.");
    });

    it("repairs trailing commas in JSON object", () => {
      const input = '{\n  "chapterSummary": "Summary with trailing comma.",\n}';
      const result = parseAndValidateIndexingExtraction(input);
      expect(result.chapterSummary).toBe("Summary with trailing comma.");
    });

    it("copes with speech marks left unescaped inside a string", () => {
      const result = parseAndValidateIndexingExtraction(
        '{"chapterSummary":"Jake said "Ames. The dog has notes." and laughed, "loudly", at that.\nThen lunch.","runningBits":[{"name":"Burned pancake","examples":["Ellie: "A pancake emergency?"", "Jake: \\"It did not make it.\\""]}],"characters":[]}',
      );
      expect(result.chapterSummary).toBe('Jake said "Ames. The dog has notes." and laughed, "loudly", at that.\nThen lunch.');
      expect(result.runningBits?.[0]?.examples).toEqual(['Ellie: "A pancake emergency?"', 'Jake: "It did not make it."']);
    });

    it("throws on completely malformed JSON", () => {
      expect(() => parseAndValidateIndexingExtraction("Not JSON at all")).toThrow(
        /failed to parse structured JSON/i,
      );
    });
  });

  describe("processIndexingBatch", () => {
    it("gives Claude room to think, thinks less on the retry, and says when it ran out of room", async () => {
      const requests: GenerateResponseRequest[] = [];
      const provider = {
        async generateResponse(request: GenerateResponseRequest) {
          requests.push(request);
          return { content: '{"chapterSummary":"cut off', truncated: true };
        },
      } as unknown as AIProvider;
      await expect(processIndexingBatch({
        story: mockStory,
        playerCharacter: mockPlayerCharacter,
        chapterLabel: "Chapter 1",
        messages: [{ id: "msg-cut", storyId: "story-1", role: "user", content: "Hello", timestamp: "1" }],
        existingIndex: null,
        provider,
        model: "claude-haiku-5-5",
      })).rejects.toThrow(/ran out of room/);
      expect(requests).toHaveLength(2);
      expect(requests[0]).toMatchObject({ maxTokens: 48_000, idleTimeoutMs: 180_000 });
      expect(requests[0]?.thinking).toBeUndefined();
      expect(requests[1]?.thinking).toEqual({ thinkingLevel: "low" });
    });

    it("retries once when the model returns malformed JSON", async () => {
      let calls = 0;
      const provider: AIProvider = {
        async generateResponse(): Promise<GenerateResponseResult> {
          calls += 1;
          return {
            content: calls === 1
              ? '{"chapterSummary":"truncated"'
              : JSON.stringify({ chapterSummary: "Recovered summary.", characters: [], relationships: [] }),
            finishReason: "stop",
          };
        },
        async generateStream(): Promise<AsyncIterable<string>> {
          async function* gen() {
            yield "";
          }
          return gen();
        },
        async validateConnection() {
          return true;
        },
      };

      const result = await processIndexingBatch({
        story: mockStory,
        playerCharacter: mockPlayerCharacter,
        chapterLabel: "Chapter 1",
        messages: [{ id: "msg-retry", storyId: "story-1", role: "user", content: "Hello", timestamp: "1" }],
        existingIndex: null,
        provider,
        model: "gemini-2.5-flash",
      });

      expect(calls).toBe(2);
      expect(result.chapterSummaries[0]?.summary).toBe("Recovered summary.");
    });

    const messages: StoryMessage[] = [
      {
        id: "msg-1",
        storyId: "story-1",
        role: "assistant",
        content: 'Merlin approached: "Arthur, your quest begins now."',
        timestamp: "2026-01-01T01:00:00Z",
      },
    ];

    it("keeps relationships when the model returns canonical character IDs", async () => {
      const provider = makeMockProvider(JSON.stringify({
        chapterSummary: "Arthur confronts Merlin.",
        characters: [
          { name: "Merlin Ambrosius", description: "Court wizard" },
        ],
        relationships: [
          {
            characterA: "player-1",
            characterB: "char-merlin-fixed",
            nature: "Adversaries",
            state: "Hostile",
            developments: ["A serious confrontation established open hostility."],
          },
        ],
      }));

      const existingIndex: StoryIndex = {
        storyId: mockStory.id,
        chapterSummaries: [],
        characters: [{
          id: "char-merlin-fixed",
          canonicalName: "Merlin Ambrosius",
          aliases: ["Merlin"],
          description: "Court wizard",
          status: "active",
          developments: [],
          provenance: [],
          updatedAt: "1",
        }],
        relationships: [],
        indexedMessageCount: 0,
        updatedAt: "1",
      };

      const result = await processIndexingBatch({
        story: mockStory,
        playerCharacter: mockPlayerCharacter,
        chapterLabel: "Chapter 1",
        messages,
        existingIndex,
        provider,
        model: "gemini-2.5-flash",
      });

      expect(result.relationships).toHaveLength(1);
      expect(result.relationships[0]?.nature).toBe("Adversaries");
      expect(new Set([result.relationships[0]?.characterIdA, result.relationships[0]?.characterIdB])).toEqual(
        new Set(["player-1", "char-merlin-fixed"]),
      );
    });

    it("creates canonical character and maintains stable identity across aliases", async () => {
      const mockExtraction = {
        chapterSummary: "Arthur and Merlin begin the quest.",
        characters: [
          {
            name: "Merlin Ambrosius",
            aliases: ["The Old Wizard"],
            description: "Court sorcerer of Camelot.",
            status: "active advisor",
            developments: ["Revealed the prophecy to Arthur."],
          },
        ],
        relationships: [
          {
            characterA: "Arthur Pendragon",
            characterB: "Merlin Ambrosius",
            nature: "Mentor and Student",
            state: "Close advisory bond",
            developments: ["Merlin revealed the kingdom's destiny."],
          },
        ],
      };

      const provider = makeMockProvider(JSON.stringify(mockExtraction));
      const index1 = await processIndexingBatch({
        story: mockStory,
        playerCharacter: mockPlayerCharacter,
        chapterLabel: "Chapter 1",
        messages,
        existingIndex: null,
        provider,
        model: "gemini-2.5-flash",
      });

      expect(index1.characters.length).toBeGreaterThanOrEqual(2); // Arthur + Merlin
      const merlin = index1.characters.find((c) => c.canonicalName === "Merlin Ambrosius");
      expect(merlin).toBeDefined();
      expect(merlin?.aliases).toContain("The Old Wizard");
      const merlinId = merlin!.id;

      // Now index another message where Merlin is referred to by alias "The Old Wizard"
      const messages2: StoryMessage[] = [
        {
          id: "msg-2",
          storyId: "story-1",
          role: "assistant",
          content: 'The Old Wizard raised his staff: "Beware the dark valley."',
          timestamp: "2026-01-01T02:00:00Z",
        },
      ];

      const mockExtraction2 = {
        chapterSummary: "Arthur and Merlin begin the quest. The Old Wizard warned Arthur of the dark valley.",
        characters: [
          {
            name: "The Old Wizard",
            aliases: ["Myrddin"],
            description: "Ancient wise mentor.",
            status: "cautious",
            developments: ["Issued warning about the valley."],
          },
        ],
        relationships: [
          {
            characterA: "The Old Wizard",
            characterB: "Arthur Pendragon",
            nature: "Mentor and Student",
            state: "Protective caution",
            developments: ["Warned Arthur of impending danger."],
          },
        ],
      };

      const provider2 = makeMockProvider(JSON.stringify(mockExtraction2));
      const index2 = await processIndexingBatch({
        story: mockStory,
        playerCharacter: mockPlayerCharacter,
        chapterLabel: "Chapter 1",
        messages: messages2,
        existingIndex: index1,
        provider: provider2,
        model: "gemini-2.5-flash",
      });

      // Merlin's canonical ID must NOT change and no duplicate character should be created
      const merlinAfter = index2.characters.find((c) => c.id === merlinId);
      expect(merlinAfter).toBeDefined();
      expect(merlinAfter?.canonicalName).toBe("Merlin Ambrosius");
      expect(merlinAfter?.aliases).toContain("The Old Wizard");
      expect(merlinAfter?.aliases).toContain("Myrddin");

      // Verify no duplicate Merlin character was added
      const merlinMatches = index2.characters.filter(
        (c) => c.canonicalName === "Merlin Ambrosius" || c.canonicalName === "The Old Wizard",
      );
      expect(merlinMatches.length).toBe(1);

      // Verify relationship uses canonical IDs (not display name strings)
      expect(index2.relationships.length).toBe(1);
      const rel = index2.relationships[0];
      expect(rel.characterIdA).toBeDefined();
      expect(rel.characterIdB).toBeDefined();
      // Neither endpoint should be a name string like "The Old Wizard"
      expect(rel.characterIdA).not.toBe("The Old Wizard");
      expect(rel.characterIdB).not.toBe("The Old Wizard");
      expect(rel.state).toBe("Protective caution");
    });

    it("promotes an explicit new name and pronouns without changing character identity", async () => {
      const playerCharacter = {
        ...mockPlayerCharacter,
        id: "player-lyra",
        name: "James Peralta",
        aliases: ["Jamie"],
        pronouns: "He/him",
        background: "James is Jake and Amy's son. He is a bright student who trusts his parents.",
      } as PlayerCharacter;

      const existingIndex: StoryIndex = {
        storyId: mockStory.id,
        chapterSummaries: [],
        characters: [{
          id: "player-lyra",
          canonicalName: "James Peralta",
          aliases: ["Jamie"],
          pronouns: "He/him",
          description: "James is Jake and Amy's son. He is close to his parents.",
          status: "He is talking with his parents.",
          developments: ["Jamie asked his parents if he could talk privately."],
          provenance: ["msg-old"],
          updatedAt: "1",
        }],
        relationships: [{
          id: buildRelationshipPairKey("player-lyra", "char-jake"),
          characterIdA: "player-lyra",
          characterIdB: "char-jake",
          nature: "Father and son",
          state: "He trusts Jake deeply",
          developments: ["Jamie asked Jake for support because he trusts him."],
          provenance: ["msg-old"],
          updatedAt: "1",
        }],
        indexedMessageCount: 1,
        updatedAt: "1",
      };
      existingIndex.characters.push({
        id: "char-jake",
        canonicalName: "Jake Peralta",
        aliases: ["Jake"],
        description: "James's father.",
        status: "Supportive",
        developments: [],
        provenance: ["msg-old"],
        updatedAt: "1",
      });

      const provider = makeMockProvider(JSON.stringify({
        chapterSummary: "Lyra came out to her parents and chose her new name.",
        characters: [{
          matchedId: "player-lyra",
          name: "Lyra Peralta",
          aliases: ["Jamie", "James Peralta"],
          pronouns: "She/her",
          identityUpdate: { name: "Lyra Peralta", pronouns: "She/her" },
          description: "Lyra is Jake and Amy's daughter. She has chosen the name Lyra and uses she/her pronouns.",
          status: "She is embracing her parents.",
          developments: ["Lyra came out as transgender and chose her name."],
        }],
        relationships: [{
          characterA: "player-lyra",
          characterB: "char-jake",
          nature: "Father and daughter",
          state: "Loving and affirming",
          developments: ["Lyra came out to Jake and he affirmed her identity."],
        }],
      }));

      const result = await processIndexingBatch({
        story: { ...mockStory, playerCharacterId: "player-lyra" },
        playerCharacter,
        chapterLabel: "Chapter 2",
        messages: [{
          id: "msg-new",
          storyId: mockStory.id,
          role: "user",
          speakerName: "Lyra",
          content: '"Lyra. And she/her."',
          timestamp: "2",
        }],
        existingIndex,
        provider,
        model: "gemini-2.5-flash",
      });

      const lyra = result.characters.find((character) => character.id === "player-lyra");
      expect(lyra?.canonicalName).toBe("Lyra Peralta");
      expect(lyra?.pronouns).toBe("She/her");
      expect(lyra?.aliases).toContain("James Peralta");
      expect(lyra?.aliases).toContain("Jamie");
      expect(result.characters.filter((character) => character.id === "player-lyra")).toHaveLength(1);
      expect(lyra?.description).toContain("Lyra");
      expect(lyra?.description).toContain("She");
      expect(lyra?.developments.join(" ")).not.toMatch(/\b(he|him|his)\b/i);

      const relationship = result.relationships.find((rel) =>
        rel.characterIdA === "player-lyra" || rel.characterIdB === "player-lyra"
      );
      expect(relationship?.nature).toBe("Father and daughter");
      expect(relationship?.developments.join(" ")).not.toContain("Jamie");
      expect(relationship?.developments.join(" ")).toContain("Lyra");
    });

    it("updates existing chapter summary in place with provenance", async () => {
      const mockExtraction1 = {
        chapterSummary: "Initial chapter events.",
        characters: [],
        relationships: [],
      };
      const provider1 = makeMockProvider(JSON.stringify(mockExtraction1));

      const index1 = await processIndexingBatch({
        story: mockStory,
        playerCharacter: mockPlayerCharacter,
        chapterLabel: "Chapter 1",
        messages: [{ id: "msg-1", storyId: "story-1", role: "user", content: "Hello", timestamp: "1" }],
        existingIndex: null,
        provider: provider1,
        model: "gemini-2.5-flash",
      });

      expect(index1.chapterSummaries.length).toBe(1);
      expect(index1.chapterSummaries[0].summary).toBe("Initial chapter events.");
      expect(index1.chapterSummaries[0].sourceMessageIds).toEqual(["msg-1"]);

      // Update with new message in the same chapter
      const mockExtraction2 = {
        chapterSummary: "Initial chapter events followed by deeper revelations.",
        characters: [],
        relationships: [],
      };
      const provider2 = makeMockProvider(JSON.stringify(mockExtraction2));

      const index2 = await processIndexingBatch({
        story: mockStory,
        playerCharacter: mockPlayerCharacter,
        chapterLabel: "Chapter 1",
        messages: [{ id: "msg-2", storyId: "story-1", role: "assistant", content: "World", timestamp: "2" }],
        existingIndex: index1,
        provider: provider2,
        model: "gemini-2.5-flash",
      });

      // Still exactly 1 chapter summary record, updated in-place
      expect(index2.chapterSummaries.length).toBe(1);
      expect(index2.chapterSummaries[0].summary).toBe("Initial chapter events followed by deeper revelations.");
      expect(index2.chapterSummaries[0].sourceMessageIds).toEqual(["msg-1", "msg-2"]);
    });

    it("is idempotent when reprocessing identical messages", async () => {
      const mockExtraction = {
        chapterSummary: "A quiet morning in the great hall.",
        characters: [
          {
            name: "Guinevere",
            description: "Queen of Camelot",
            status: "healthy",
            developments: ["Sat at the high table."],
          },
        ],
        relationships: [],
      };
      const provider = makeMockProvider(JSON.stringify(mockExtraction));
      const msg: StoryMessage = { id: "msg-1", storyId: "story-1", role: "assistant", content: "Prose", timestamp: "1" };

      const index1 = await processIndexingBatch({
        story: mockStory,
        playerCharacter: mockPlayerCharacter,
        chapterLabel: "Chapter 1",
        messages: [msg],
        existingIndex: null,
        provider,
        model: "gemini-2.5-flash",
      });

      // Reprocess same message
      const index2 = await processIndexingBatch({
        story: mockStory,
        playerCharacter: mockPlayerCharacter,
        chapterLabel: "Chapter 1",
        messages: [msg],
        existingIndex: index1,
        provider,
        model: "gemini-2.5-flash",
      });

      // Character count and summary count should remain unchanged
      expect(index2.chapterSummaries.length).toBe(1);
      expect(index2.characters.filter((c) => c.canonicalName === "Guinevere").length).toBe(1);
      expect(index2.chapterSummaries[0].sourceMessageIds).toEqual(["msg-1"]);
    });
  });
});

describe("processIndexingBatch request limits and retries", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  const okJson = JSON.stringify({ chapterSummary: "Jamie meets his dad.", characters: [], relationships: [] });

  function scriptedProvider(outcomes: Array<Error | string>) {
    const requests: GenerateResponseRequest[] = [];
    const provider: AIProvider = {
      async generateResponse(params): Promise<GenerateResponseResult> {
        requests.push(params);
        const next = outcomes[Math.min(requests.length - 1, outcomes.length - 1)];
        if (next instanceof Error) throw next;
        return { content: next, finishReason: "stop" };
      },
      async generateStream(): Promise<AsyncIterable<string>> {
        async function* gen() {
          yield "";
        }
        return gen();
      },
      async validateConnection() {
        return true;
      },
    };
    return { provider, requests };
  }

  function run(provider: AIProvider, model: string) {
    return processIndexingBatch({
      story: mockStory,
      playerCharacter: mockPlayerCharacter,
      chapterLabel: "Chapter 1",
      messages: [{ id: "msg-1", storyId: "story-1", role: "user", content: "Hello", timestamp: "1" }],
      existingIndex: null,
      provider,
      model,
    });
  }

  const timeout = () => new AIError("timeout", "The request timed out.");

  it.each([
    ["claude-haiku-5-5", 300_000, 48_000],
    ["gemini-2.5-flash", 120_000, 8_192],
  ])("gives %s its indexing time and token budget", async (model, timeoutMs, maxTokens) => {
    const { provider, requests } = scriptedProvider([okJson]);
    await run(provider, model);
    expect(requests[0]).toMatchObject({ timeoutMs, maxTokens, jsonMode: true });
  });

  it("retries a timed-out extraction and then succeeds", async () => {
    vi.useFakeTimers();
    const { provider, requests } = scriptedProvider([timeout(), okJson]);
    const pending = run(provider, "claude-haiku-5-5");
    await vi.runAllTimersAsync();
    const result = await pending;
    expect(requests).toHaveLength(2);
    expect(result.chapterSummaries[0]?.summary).toBe("Jamie meets his dad.");
  });

  it("does not retry a safety refusal", async () => {
    const { provider, requests } = scriptedProvider([
      new AIError("safety_refusal", "Declined.", 200, { retryable: false, kind: "safety" }),
    ]);
    await expect(run(provider, "claude-haiku-5-5")).rejects.toMatchObject({ code: "safety_refusal" });
    expect(requests).toHaveLength(1);
  });

  it("gives up after three timed-out attempts", async () => {
    vi.useFakeTimers();
    const { provider, requests } = scriptedProvider([timeout()]);
    const pending = run(provider, "claude-haiku-5-5");
    const assertion = expect(pending).rejects.toMatchObject({ code: "timeout" });
    await vi.runAllTimersAsync();
    await assertion;
    expect(requests).toHaveLength(3);
  });
});
