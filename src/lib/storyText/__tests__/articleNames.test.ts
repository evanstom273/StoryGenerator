import { describe, expect, it } from "vitest";
import {
  formatPlayerCharacterIdentityForPrompt,
  formatPlayerPrimaryAliasNamingPolicy,
  resolveEffectivePlayerIdentity,
  resolvePlayerCharacterPreferredSceneName,
} from "../../playerCharacterPrompt";
import type { StoryMessage } from "../../../types/models";
import { buildPlayerTranscriptIdentityFromStoryContext } from "../playerTranscriptIdentity";
import { validateAssistantTranscriptForSave } from "../transcriptSanitizer";
import { repairAssistantTranscript } from "../transcriptRepairPipeline";

// A player character called "The Doctor": the preferred scene name was "The", so the prompt told
// the model to head the player's lines "The:", the repair pass relabelled them "The:", and
// validation rejected "The" as a speaker. Every generation attempt failed.
const doctor = { id: "pc-doctor", name: "The Doctor", aliases: [] as string[], pronouns: "She/her", knownTies: [] as string[] };
const at = (minute: number) => `2026-12-21T15:${String(minute).padStart(2, "0")}:00.000Z`;
const recent: StoryMessage[] = [
  { id: "m1", storyId: "s", role: "user", speakerType: "player", speakerName: "Doctor", content: '"May I sit? This will take some explaining."', timestamp: at(16) },
  { id: "m2", storyId: "s", role: "assistant", content: 'Jake: "Couch is yours."', timestamp: at(17) },
];
const latest = "Director: *The Doctor settles onto the sofa. Ellie prompts her for the full story and she begins recounting.*";

describe("a player character whose name starts with The", () => {
  it("goes by Doctor in the prompt", () => {
    expect(resolvePlayerCharacterPreferredSceneName(doctor)).toBe("Doctor");
    const identity = resolveEffectivePlayerIdentity(doctor, { storyState: null, recentMessages: recent });
    expect(identity.sceneName).toBe("Doctor");
    const prompt = `${formatPlayerCharacterIdentityForPrompt({ ...doctor, gender: "Female", species: "Time Lord", age: "2317" }, identity.sceneName, identity.pronouns)}\n${formatPlayerPrimaryAliasNamingPolicy(doctor, identity.sceneName)}`;
    expect(prompt).toContain('"Doctor"');
    expect(prompt).not.toMatch(/"The"/);
  });

  for (const label of ["The", "The Doctor", "Doctor"]) {
    it(`repairs "${label}:" to "Doctor:" and passes validation`, () => {
      const playerIdentity = resolveEffectivePlayerIdentity(doctor, { storyState: null, recentMessages: recent });
      const identity = buildPlayerTranscriptIdentityFromStoryContext({ character: doctor, playerIdentity, transcriptText: latest });
      const text = `${label}: *She drops down onto the cushion.* "Right. Well. It started after I dropped you lot back here."\n\nNarrator: *The living room goes quiet.*\n\nEllie: *She tilts her head.* "And then something tried to eat you?"\n\n${label}: "Not quite eat, more sort of... unravel."`;
      const repaired = repairAssistantTranscript(text, { identity, latestUserMessage: latest, directedTurn: true });
      expect(repaired.split("\n").filter(Boolean).map((l) => l.split(":")[0])).toEqual(["Doctor", "Narrator", "Ellie", "Doctor"]);
      expect(repaired).toContain("*The living room goes quiet.*");
      const result = validateAssistantTranscriptForSave({
        text: repaired,
        latestUserMessage: latest,
        playerName: doctor.name,
        playerSceneName: playerIdentity.sceneName,
        playerPronouns: "She/her",
        playerAliases: doctor.aliases,
        allowDirectedPlayerControl: true,
        hiddenDialoguePattern: /\[\[hidden\]\]/,
      });
      expect(result.valid).toBe(true);
    });
  }
});
