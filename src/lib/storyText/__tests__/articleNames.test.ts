import { describe, expect, it } from "vitest";
import { validateAssistantTranscriptForSave } from "../transcriptSanitizer";
import { repairAssistantTranscript } from "../transcriptRepairPipeline";

// A player character called "The Doctor": the repair pass used to relabel every line as "The:",
// which validation then rejected, so every generation attempt failed.
describe("a player character whose name starts with The", () => {
  const latest = "Director: *The Doctor settles onto the sofa. Ellie prompts her for the full story and she begins recounting.*";
  for (const label of ["The", "The Doctor", "Doctor"]) {
    it(`repairs "${label}:" to "Doctor:" and passes`, () => {
      const text = `${label}: *She drops down onto the cushion.* "Right. Well. It started after I dropped you lot back here."\n\nNarrator: *The living room goes quiet.*\n\nEllie: *She tilts her head.* "And then something tried to eat you?"\n\n${label}: "Not quite eat, more sort of... unravel."`;
      const repaired = repairAssistantTranscript(text, {
        identity: { legalName: "The Doctor", sceneName: "The Doctor", pronouns: "She/her", aliases: ["The Doctor", "Doctor"] },
        latestUserMessage: latest,
        directedTurn: true,
      });
      expect(repaired.split("\n").filter(Boolean).map((l) => l.split(":")[0])).toEqual(["Doctor", "Narrator", "Ellie", "Doctor"]);
      expect(repaired).toContain("*The living room goes quiet.*");
      const result = validateAssistantTranscriptForSave({
        text: repaired,
        latestUserMessage: latest,
        playerName: "The Doctor",
        playerSceneName: "The Doctor",
        playerPronouns: "She/her",
        playerAliases: ["Doctor"],
        allowDirectedPlayerControl: true,
        hiddenDialoguePattern: /\[\[hidden\]\]/,
      });
      expect(result.valid).toBe(true);
    });
  }
});
