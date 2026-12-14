import { describe, expect, it } from "vitest";
import { rejoinSplitTitleLabels } from "../speakerLabels";
import { repairInlineSpeakerBoundaries } from "../transcriptFormatRepair";
import { parseSceneBlocks } from "../parseSceneBlocks";

describe("titled speaker labels", () => {
  it("doesn't split Dr. Henderson at the title's full stop", () => {
    const out = repairInlineSpeakerBoundaries('Narrator: *The door opens.* Dr. Henderson: *He checks the chart.* "Morning."');
    expect(out).toBe('Narrator: *The door opens.*\n\nDr. Henderson: *He checks the chart.* "Morning."');
    expect(repairInlineSpeakerBoundaries('Mrs. Okafor: *She waves.* "Hi."')).toBe('Mrs. Okafor: *She waves.* "Hi."');
    // Ordinary run-ons still split.
    expect(repairInlineSpeakerBoundaries('Narrator: *He nods.* Jake: "Cool."')).toBe('Narrator: *He nods.*\n\nJake: "Cool."');
  });

  it("repairs replies already split that way", () => {
    expect(rejoinSplitTitleLabels('Narrator: *The door opens.* Dr.\n\nHenderson: *He checks.* "Hi."')).toBe(
      'Narrator: *The door opens.*\n\nDr. Henderson: *He checks.* "Hi."',
    );
    expect(rejoinSplitTitleLabels('Dr.\nHenderson: *He checks.* "Hi."')).toBe('Dr. Henderson: *He checks.* "Hi."');
    const blocks = parseSceneBlocks('Narrator: *The door opens.* Dr.\n\nHenderson: *He checks.* "Hi."');
    expect(blocks.map((b) => b.speakerLabel)).toEqual(["Narrator", "Dr. Henderson"]);
    expect(blocks[0]!.text).not.toContain("Dr.");
  });

  it("leaves ordinary sentences alone", () => {
    const text = "Narrator: *He saw the Dr. later that day.*\n\nJake: \"Fine.\"";
    expect(rejoinSplitTitleLabels(text)).toBe(text);
  });
});

describe("speaker label shortening", () => {
  it("shortens full names but keeps titles and descriptive labels whole", async () => {
    const { normalizeSceneSpeakerLabel, normalizeSpeakerNamesInTranscript } = await import("../speakerLabels");
    expect(normalizeSceneSpeakerLabel("Jake Peralta")).toBe("Jake");
    expect(normalizeSceneSpeakerLabel('Jake "Jakey" Peralta')).toBe("Jake");
    expect(normalizeSceneSpeakerLabel("Nurse Gwen")).toBe("Nurse Gwen");
    expect(normalizeSceneSpeakerLabel("Officer Dan")).toBe("Officer Dan");
    expect(normalizeSceneSpeakerLabel("Dr. Henderson")).toBe("Dr. Henderson");
    expect(normalizeSceneSpeakerLabel("Older officer")).toBe("Older officer");
    expect(normalizeSceneSpeakerLabel("Paramedic 2")).toBe("Paramedic 2");
    expect(normalizeSpeakerNamesInTranscript('Officer Dan: "Hi."\nPassenger officer: "Hey."\nJake Peralta: "Noice."')).toBe(
      'Officer Dan: "Hi."\nPassenger officer: "Hey."\nJake: "Noice."',
    );
  });
});
