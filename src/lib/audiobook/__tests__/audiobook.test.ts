// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { assignCast, genderFromName, genderFromPronouns, KOKORO_VOICES } from "../voices";
import { buildAudioScript, chapterSpeakers, scriptCharacters, scriptFingerprint, splitDialogue } from "../script";
import { splitForKokoro } from "../kokoroEngine";
import { assemble, encodeWav } from "../encode";
import type { BookParagraph } from "../../book/bookParagraphs";

const paragraphs: BookParagraph[] = [
  { kind: "heading", text: "Chapter I", key: "h" },
  { kind: "p", text: "The cafeteria is loud.", key: "a", first: true },
  { kind: "p", text: "Mac tosses a baby carrot. “Tell me that had the arc.”", key: "b", speaker: "Mac" },
  { kind: "p", text: "“No way,” Ellie said. “The salted caramel ones?”", key: "c", speaker: "Ellie" },
];

describe("audiobook cast", () => {
  it("gives each speaker a voice that suits them, never the narrator's, and keeps choices", () => {
    const genders: Record<string, "male" | "female"> = { Mac: "male", Ellie: "female", Jamie: "male" };
    const cast = assignCast(["Mac", "Ellie", "Jamie"], KOKORO_VOICES, { narrator: "af_heart", genderOf: (name) => genders[name] ?? "unknown" });
    const gender = (id: string) => KOKORO_VOICES.find((voice) => voice.id === id)?.gender;
    expect(gender(cast.Mac!)).toBe("male");
    expect(gender(cast.Jamie!)).toBe("male");
    expect(gender(cast.Ellie!)).toBe("female");
    expect(Object.values(cast)).not.toContain("af_heart");
    expect(new Set(Object.values(cast)).size).toBe(3);
    const again = assignCast(["Mac", "Ellie", "Jamie"], KOKORO_VOICES, { narrator: "af_heart", genderOf: () => "unknown", existing: { Mac: "bm_george" } });
    expect(again.Mac).toBe("bm_george");
  });

  it("guesses gender from a sheet's pronouns, or a common first name", () => {
    expect(genderFromPronouns("she/her")).toBe("female");
    expect(genderFromPronouns("he/him")).toBe("male");
    expect(genderFromPronouns("they/them")).toBe("unknown");
    expect(genderFromName("Jake Peralta")).toBe("male");
    expect(genderFromName("Amy")).toBe("female");
    expect(genderFromName("Zorblax")).toBe("unknown");
  });
});

describe("audiobook script", () => {
  it("splits a speaker's paragraph so their words get their voice and the rest the narrator", () => {
    expect(splitDialogue("“No way,” Ellie said. “The salted caramel ones?”")).toEqual([
      { quoted: true, text: "No way," },
      { quoted: false, text: "Ellie said." },
      { quoted: true, text: "The salted caramel ones?" },
    ]);
  });

  it("reads with a cast or one narrator", () => {
    const cast = { Mac: "am_michael", Ellie: "af_bella" };
    const lines = buildAudioScript(paragraphs, { mode: "cast", narrator: "af_heart", cast });
    expect(lines).toEqual([
      { para: 0, voice: "af_heart", text: "Chapter I." },
      { para: 1, voice: "af_heart", text: "The cafeteria is loud." },
      { para: 2, voice: "af_heart", text: "Mac tosses a baby carrot." },
      { para: 2, voice: "am_michael", text: "Tell me that had the arc." },
      { para: 3, voice: "af_bella", text: "No way," },
      { para: 3, voice: "af_heart", text: "Ellie said." },
      { para: 3, voice: "af_bella", text: "The salted caramel ones?" },
    ]);
    const solo = buildAudioScript(paragraphs, { mode: "narrator", narrator: "af_heart", cast });
    expect(solo.every((line) => line.voice === "af_heart")).toBe(true);
    expect(solo).toHaveLength(4);
    expect(chapterSpeakers(paragraphs)).toEqual(["Mac", "Ellie"]);
    expect(scriptCharacters(solo)).toBeGreaterThan(50);
  });

  it("changes its fingerprint when the words, voices or engine change", () => {
    const lines = buildAudioScript(paragraphs, { mode: "narrator", narrator: "af_heart", cast: {} });
    const base = scriptFingerprint("kokoro", lines);
    expect(scriptFingerprint("kokoro", lines)).toBe(base);
    expect(scriptFingerprint("elevenlabs", lines)).not.toBe(base);
    expect(scriptFingerprint("kokoro", [{ ...lines[0]!, voice: "bf_emma" }, ...lines.slice(1)])).not.toBe(base);
  });
});

describe("audio assembly", () => {
  it("breaks long text into sentence-sized pieces for Kokoro", () => {
    const long = Array.from({ length: 12 }, (_, i) => `This is sentence number ${i + 1}, which is reasonably long.`).join(" ");
    const parts = splitForKokoro(long, 120);
    expect(parts.length).toBeGreaterThan(3);
    expect(parts.every((part) => part.length <= 125)).toBe(true);
    expect(parts.join(" ").replace(/\s+/g, " ")).toBe(long);
  });

  it("records when each paragraph starts and ends", () => {
    const rate = 1000;
    const { samples, timings } = assemble(
      [
        { para: 0, samples: new Float32Array(1000), pauseAfterMs: 500 },
        { para: 1, samples: new Float32Array(500), pauseAfterMs: 100 },
        { para: 1, samples: new Float32Array(500), pauseAfterMs: 0 },
      ],
      rate,
    );
    expect(samples.length).toBe(2600);
    expect(timings).toEqual([
      { para: 0, start: 0, end: 1 },
      { para: 1, start: 1.5, end: 2.6 },
    ]);
    expect(encodeWav(new Float32Array(10), 24000).byteLength).toBe(64);
  });
});

describe("learned ElevenLabs cost", () => {
  it("measures credits per character from real downloads and averages them", async () => {
    const { learnedRate, recordUsage } = await import("../elevenLabs");
    localStorage.removeItem("story-engine:elevenlabs:rates");
    expect(learnedRate("eleven_v4")).toBeNull();
    recordUsage("eleven_v4", 3166, 349);
    expect(learnedRate("eleven_v4")).toBeCloseTo(349 / 3166, 5);
    recordUsage("eleven_v4", 1000, 200);
    expect(learnedRate("eleven_v4")).toBeCloseTo(549 / 4166, 5);
    recordUsage("eleven_v4", 1000, 0);
    expect(learnedRate("eleven_v4")).toBeCloseTo(549 / 4166, 5);
  });
});
