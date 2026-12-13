import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { StoryMessage } from "../../../types/models";
import { StorySkinTranscript, chapterNumberFromLabel, isPlayerSpeaker, narrationTagFor } from "../StorySkinTranscript";
import { isSkinKey, resolveEffectiveSkin, skins, SKIN_KEYS, googleFontsHref } from "../../../app/theming/skins";
import { buildThemeCssVariables, readableAccentOn, resolveAccentHex } from "../../../app/theming/ThemeContext";

const messages: StoryMessage[] = [
  { id: "c4", storyId: "s", role: "system", content: "Chapter IV", chapterBoundary: { kind: "start", label: "Chapter IV" }, timestamp: "2026-12-01T18:40:00.000Z" },
  {
    id: "a1",
    storyId: "s",
    role: "assistant",
    speakerType: "narrator",
    content: 'Narrator: The front door clicks shut.\n\nJake: *He steps out.* "The survivors return."',
    timestamp: "2026-12-01T18:41:00.000Z",
  },
  { id: "u1", storyId: "s", role: "user", speakerType: "player", content: '"Hey, El."', timestamp: "2026-12-01T18:42:00.000Z" },
  { id: "d1", storyId: "s", role: "user", speakerType: "director", speakerName: "Director", content: "Make it rain", timestamp: "2026-12-01T18:43:00.000Z" },
];

describe("skins", () => {
  it("every non-default skin has a full palette and fonts", () => {
    for (const key of SKIN_KEYS) {
      const skin = skins[key];
      expect(skin.key).toBe(key);
      if (key === "default") {
        expect(skin.palette).toBeUndefined();
        expect(googleFontsHref(skin)).toBeNull();
        continue;
      }
      expect(skin.palette && Object.values(skin.palette).every((value) => /^#[0-9A-F]{6}$/i.test(value))).toBe(true);
      expect(skin.fonts?.story).toBeTruthy();
      expect(googleFontsHref(skin)).toMatch(/^https:\/\/fonts\.googleapis\.com\/css2\?family=/);
    }
  });

  it("a story's skin wins over the app skin, unknown values fall back", () => {
    expect(resolveEffectiveSkin("neon", "manuscript")).toBe("manuscript");
    expect(resolveEffectiveSkin("neon", undefined)).toBe("neon");
    expect(resolveEffectiveSkin("neon", "lcars")).toBe("neon");
    expect(isSkinKey("caseFile")).toBe(true);
    expect(isSkinKey("constructor")).toBe(false);
  });

  it("skins use their own palette instead of the accent theme", () => {
    const vars = buildThemeCssVariables({ themeKey: "emerald", customAccent: "#000000", skinKey: "manuscript" });
    expect(vars["--app-rgb"]).toBe("217 197 156");
    expect(vars["--accent-rgb"]).toBe("110 36 36");
    const plain = buildThemeCssVariables({ themeKey: "emerald", customAccent: "#000000", skinKey: "default" });
    expect(plain["--accent-rgb"]).toBe("16 185 129");
  });

  it("softer accents go darker on light skins so labels stay readable", () => {
    const light = buildThemeCssVariables({ themeKey: "amethyst", customAccent: "#000000", skinKey: "caseFile" });
    const [r] = light["--accent-soft-rgb"].split(" ").map(Number);
    expect(r).toBeLessThan(163);
  });
});

describe("StorySkinTranscript", () => {
  it("reads chapter numbers from labels", () => {
    expect(chapterNumberFromLabel("Chapter IV")).toBe(4);
    expect(chapterNumberFromLabel("Chapter XIV: The Pier")).toBe(14);
    expect(chapterNumberFromLabel("Chapter 12")).toBe(12);
    expect(chapterNumberFromLabel("Prologue")).toBeNull();
  });

  it("labels narration as a log entry or a report time", () => {
    expect(narrationTagFor("starship", 4, 1, "2026-12-01T18:41:00.000Z")).toBe("Log 4.01");
    expect(narrationTagFor("caseFile", 4, 1, "not a date")).toBe("Scene");
    expect(narrationTagFor("manuscript", 4, 1, "2026-12-01T18:41:00.000Z")).toBe("");
  });

  it("keeps the wording, names speakers and hides director beats", () => {
    const html = renderToStaticMarkup(<StorySkinTranscript skin="starship" messages={messages} playerName="Jamie" />);
    expect(html).toContain('data-layout="starship"');
    expect(html).toContain("Log 4.01");
    expect(html).toContain("The front door clicks shut.");
    expect(html).toContain("The survivors return.");
    expect(html).toContain('<span class="se-tag">Jake</span>');
    expect(html).toContain("se-player");
    expect(html).toContain('<span class="se-tag">Jamie</span>');
    expect(html).not.toContain("Make it rain");
    expect(html).not.toContain("Narrator:");
    expect(html).toContain('id="story-message-a1"');
    expect(html).toContain('id="story-chapter-start-c4"');
  });
});

describe("skins with your accent theme", () => {
  it("keeps the skin's own accent unless asked", () => {
    const own = buildThemeCssVariables({ themeKey: "copper", customAccent: "#000000", skinKey: "neon" });
    expect(own["--accent-rgb"]).toBe("255 62 165");
    const mine = buildThemeCssVariables({ themeKey: "copper", customAccent: "#000000", skinKey: "neon", useThemeAccent: true });
    expect(mine["--accent-rgb"]).toBe("196 122 44");
    expect(mine["--app-rgb"]).toBe("11 7 22");
  });

  it("darkens a pale accent on paper so it stays readable", () => {
    expect(resolveAccentHex({ themeKey: "topaz", customAccent: "#000000", skinKey: "manuscript", useThemeAccent: true })).not.toBe("#F59E0B");
    expect(readableAccentOn("#6E2424", "#D9C59C", "light")).toBe("#6E2424");
    expect(resolveAccentHex({ themeKey: "custom", customAccent: "#123456", skinKey: "default", useThemeAccent: true })).toBe("#123456");
  });
});

describe("player lines written by the AI", () => {
  it("recognises the player by scene name, full name, alias or first name", () => {
    const names = ["Jamie Peralta", "J-Dog"];
    expect(isPlayerSpeaker("Jamie", names)).toBe(true);
    expect(isPlayerSpeaker("jamie peralta", names)).toBe(true);
    expect(isPlayerSpeaker("J-Dog", names)).toBe(true);
    expect(isPlayerSpeaker("Mac", names)).toBe(false);
    expect(isPlayerSpeaker("Peralta", names)).toBe(false);
  });

  it("styles them as the player, marked as AI-voiced", () => {
    const html = renderToStaticMarkup(
      <StorySkinTranscript
        skin="neon"
        playerName="Jamie"
        playerNames={["Jamie Peralta"]}
        messages={[{ id: "a", storyId: "s", role: "assistant", content: 'Mac: "Science."\n\nJamie: "Physics."', timestamp: "2026-12-13T15:28:00.000Z" }]}
      />,
    );
    expect(html).toMatch(/se-entry se-speech" data-hue="\d"><span class="se-tag">Mac/);
    expect(html).toContain('se-entry se-player" data-voiced="ai"><span class="se-tag">Jamie</span>');
  });
});
