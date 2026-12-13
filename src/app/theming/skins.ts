/**
 * Skins change the whole look of StoryEngine: palette, fonts, shapes and the
 * way the story transcript is laid out. The "default" skin is the original
 * look and keeps the accent and accessibility themes; every other skin brings
 * its own fixed colours.
 */

export type SkinKey =
  | "default"
  | "manuscript"
  | "caseFile"
  | "starship"
  | "grimoire"
  | "retro"
  | "neon";

export type SkinTone = "dark" | "light";

export type SkinPalette = {
  accent: string;
  bg: string;
  bgElevated: string;
  surface: string;
  surfaceMuted: string;
  surfaceStrong: string;
  border: string;
  text: string;
  textSoft: string;
  textMuted: string;
};

export type SkinDefinition = {
  key: SkinKey;
  name: string;
  description: string;
  tone: SkinTone;
  /** Absent for the default skin, which uses the accent theme instead. */
  palette?: SkinPalette;
  fonts?: {
    /** Interface text. */
    body: string;
    /** Headings, labels and speaker tags. */
    display: string;
    /** Story prose in the transcript. */
    story: string;
  };
  /** Google Fonts css2 family query, e.g. "EB+Garamond:ital,wght@0,400;1,400". */
  googleFonts?: string[];
  /** Small preview swatch for pickers: background, surface, accent, text. */
  swatch: [string, string, string, string];
};

const SERIF_FALLBACK = "Georgia, 'Times New Roman', serif";
const MONO_FALLBACK = "'Courier New', ui-monospace, monospace";
const SANS_FALLBACK = "ui-sans-serif, system-ui, -apple-system, 'Segoe UI', sans-serif";

export const skins: Record<SkinKey, SkinDefinition> = {
  default: {
    key: "default",
    name: "StoryEngine",
    description: "The original dark look. Works with every accent and the accessibility themes.",
    tone: "dark",
    swatch: ["#0A0A0A", "#1A1A1A", "#8B5CF6", "#F8FAFC"],
  },
  manuscript: {
    key: "manuscript",
    name: "Manuscript",
    description: "Old tea-stained parchment and a book serif. The story reads like typeset prose.",
    tone: "light",
    palette: {
      accent: "#6E2424",
      bg: "#D9C59C",
      bgElevated: "#D1BC90",
      surface: "#E2D0AA",
      surfaceMuted: "#D5C096",
      surfaceStrong: "#CDB78C",
      border: "#A88F64",
      text: "#2A1E12",
      textSoft: "#3A2B1C",
      textMuted: "#5A4530",
    },
    fonts: {
      body: `'EB Garamond', ${SERIF_FALLBACK}`,
      display: `'EB Garamond', ${SERIF_FALLBACK}`,
      story: `'EB Garamond', ${SERIF_FALLBACK}`,
    },
    googleFonts: ["EB+Garamond:ital,wght@0,400;0,500;0,600;0,700;1,400;1,500"],
    swatch: ["#D9C59C", "#E2D0AA", "#6E2424", "#2A1E12"],
  },
  caseFile: {
    key: "caseFile",
    name: "Case File",
    description: "Manila folder and a typewriter. Every turn is a typed report entry.",
    tone: "light",
    palette: {
      accent: "#A3271F",
      bg: "#E9DBB7",
      bgElevated: "#E2D2A9",
      surface: "#F2E7CA",
      surfaceMuted: "#E4D5AE",
      surfaceStrong: "#D8C594",
      border: "#8A7550",
      text: "#241D12",
      textSoft: "#352B1B",
      textMuted: "#594A2E",
    },
    fonts: {
      body: `'Courier Prime', ${MONO_FALLBACK}`,
      display: `'Special Elite', ${MONO_FALLBACK}`,
      story: `'Courier Prime', ${MONO_FALLBACK}`,
    },
    googleFonts: ["Courier+Prime:ital,wght@0,400;0,700;1,400", "Special+Elite"],
    swatch: ["#E9DBB7", "#F2E7CA", "#A3271F", "#241D12"],
  },
  starship: {
    key: "starship",
    name: "Starship",
    description: "Navy console panels and amber readouts. The story is a ship's log.",
    tone: "dark",
    palette: {
      accent: "#FFB347",
      bg: "#0A1230",
      bgElevated: "#0F1A3D",
      surface: "#16224A",
      surfaceMuted: "#121C40",
      surfaceStrong: "#1B2A5C",
      border: "#2F4A8F",
      text: "#E6ECFF",
      textSoft: "#C3CDF0",
      textMuted: "#8FA3D9",
    },
    fonts: {
      body: `'Exo 2', ${SANS_FALLBACK}`,
      display: `'Rajdhani', ${SANS_FALLBACK}`,
      story: `'Exo 2', ${SANS_FALLBACK}`,
    },
    googleFonts: ["Exo+2:ital,wght@0,400;0,500;0,600;0,700;1,400", "Rajdhani:wght@500;600;700"],
    swatch: ["#0A1230", "#16224A", "#FFB347", "#E6ECFF"],
  },
  grimoire: {
    key: "grimoire",
    name: "Grimoire",
    description: "Dark leather, gold trim and old print. Chapters open with an illuminated letter.",
    tone: "dark",
    palette: {
      accent: "#D4AD55",
      bg: "#150E08",
      bgElevated: "#1C140D",
      surface: "#241911",
      surfaceMuted: "#1E150E",
      surfaceStrong: "#2E2116",
      border: "#5C4520",
      text: "#EAD9B2",
      textSoft: "#D8C59A",
      textMuted: "#B29A6C",
    },
    fonts: {
      body: `'EB Garamond', ${SERIF_FALLBACK}`,
      display: `'IM Fell English SC', ${SERIF_FALLBACK}`,
      // IM Fell's straight quotes look like stray glyphs in long prose, so the
      // story itself is set in Garamond and the old print is kept for display.
      story: `'EB Garamond', ${SERIF_FALLBACK}`,
    },
    googleFonts: ["EB+Garamond:ital,wght@0,400;0,500;0,600;1,400", "IM+Fell+English+SC"],
    swatch: ["#150E08", "#241911", "#D4AD55", "#EAD9B2"],
  },
  retro: {
    key: "retro",
    name: "Retro Desktop",
    description: "Bevelled grey windows on a teal desktop. The story is a messenger chat.",
    tone: "light",
    palette: {
      accent: "#0A1F7A",
      bg: "#C3C3C3",
      bgElevated: "#CFCFCF",
      surface: "#D9D9D9",
      surfaceMuted: "#CBCBCB",
      surfaceStrong: "#B5B5B5",
      border: "#7A7A7A",
      text: "#000000",
      textSoft: "#151515",
      textMuted: "#3D3D3D",
    },
    fonts: {
      body: `'IBM Plex Mono', ${MONO_FALLBACK}`,
      display: `'Pixelify Sans', ${MONO_FALLBACK}`,
      story: `'IBM Plex Mono', ${MONO_FALLBACK}`,
    },
    googleFonts: ["IBM+Plex+Mono:ital,wght@0,400;0,500;0,600;1,400", "Pixelify+Sans:wght@400;600"],
    swatch: ["#0E7C7B", "#C3C3C3", "#0A1F7A", "#000000"],
  },
  neon: {
    key: "neon",
    name: "Neon",
    description: "Synthwave glow, hot pink and cyan. The story is a chat in the night.",
    tone: "dark",
    palette: {
      accent: "#FF3EA5",
      bg: "#0B0716",
      bgElevated: "#130A24",
      surface: "#1A1030",
      surfaceMuted: "#140C26",
      surfaceStrong: "#241640",
      border: "#3D2766",
      text: "#F1ECFF",
      textSoft: "#D9CCFF",
      textMuted: "#A99BD6",
    },
    fonts: {
      body: `'Space Grotesk', ${SANS_FALLBACK}`,
      display: `'Orbitron', ${SANS_FALLBACK}`,
      story: `'Space Grotesk', ${SANS_FALLBACK}`,
    },
    googleFonts: ["Space+Grotesk:wght@400;500;600;700", "Orbitron:wght@500;700;800"],
    swatch: ["#0B0716", "#1A1030", "#FF3EA5", "#F1ECFF"],
  },
};

export const SKIN_KEYS = Object.keys(skins) as SkinKey[];

export function isSkinKey(value: unknown): value is SkinKey {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(skins, value);
}

/** Story-level choice wins; anything unknown falls back to the app skin. */
export function resolveEffectiveSkin(appSkin: SkinKey, storySkin: string | null | undefined): SkinKey {
  return isSkinKey(storySkin) ? storySkin : appSkin;
}

export function googleFontsHref(skin: SkinDefinition): string | null {
  if (!skin.googleFonts?.length) return null;
  const families = skin.googleFonts.map((family) => `family=${family}`).join("&");
  return `https://fonts.googleapis.com/css2?${families}&display=swap`;
}

/** Labels the transcript uses for the scene/narration entry in each skin. */
export function skinNarrationTag(skin: SkinKey): string {
  switch (skin) {
    case "caseFile":
      return "Scene";
    case "starship":
      return "Log";
    default:
      return "";
  }
}
