import { describe, expect, it } from "vitest";
import { buildStoryChatContext } from "../ai/contextBuilder";
import { CONTINUE_FROM_PLAYER_TURN_RULE, OTHER_CHARACTER_REACTIONS_RULE } from "../storyProseGuidance";
import { detectSceneStateRenarration } from "../storyText/transcriptSanitizer";
import type { PlayerCharacter, Story, Universe } from "../../types/models";

const NOW = "2026-12-26T15:14:00.000Z";
const universe: Universe = { id: "u", name: "Brooklyn 99", description: "", wikiUrl: "", importedLore: [], importedCharacters: [], importedLocations: [], importedRelationships: [], createdAt: NOW };
const story: Story = { id: "s", title: "Relative Velocity", universeId: "u", playerCharacterId: "p", currentSummary: "", createdAt: NOW, updatedAt: NOW };
const playerCharacter: PlayerCharacter = { id: "p", name: "Jamie Peralta", age: "15", gender: "Male", species: "Human", pronouns: "he/him", appearance: "", personality: "", background: "", goals: "", notes: "", universeId: "u", createdAt: NOW };
const turn = '*I let Dad help me down to the bottom, turning to look in the direction of Mom\'s voice, completely deadpan.* "What shape are they, Mom? That\'s very important for my 0.1% of vision." *I hear Dad snort next to me, then hear Mom chuckle.*';
const build = (latestUserMessage: string) => buildStoryChatContext({ story, universe, playerCharacter, imports: [], recentMessages: [], latestUserMessage, latestUserMessageSpeakerType: "player" });

describe("reactions the player's turn gives other characters", () => {
  it("asks for them to be played, right before the turn, and the already-happened rule makes room for it", () => {
    const messages = build(turn);
    const latest = messages.at(-1)!.content;
    expect(latest).toContain(OTHER_CHARACTER_REACTIONS_RULE);
    expect(latest.indexOf(OTHER_CHARACTER_REACTIONS_RULE)).toBeLessThan(latest.indexOf("0.1% of vision"));
    expect(messages.map((m) => m.content).join("\n")).toContain("except to play reactions it gives other characters");
  });

  it("is kept in retries, and still protects the player's own actions", () => {
    expect(CONTINUE_FROM_PLAYER_TURN_RULE).toContain(OTHER_CHARACTER_REACTIONS_RULE);
    expect(CONTINUE_FROM_PLAYER_TURN_RULE).toContain("Never repeat the player character's own actions or words");
  });

  it("isn't rejected as re-narration when they play it", () => {
    const reply = 'Jake: *He snorts, nearly missing the last step himself.* "He\'s got you there, Ames."\n\nAmy: *She chuckles over the griddle.* "Circles. Very round ones."';
    expect(detectSceneStateRenarration({ latestUserMessage: turn, assistantText: reply }).triggered).toBe(false);
  });
});
