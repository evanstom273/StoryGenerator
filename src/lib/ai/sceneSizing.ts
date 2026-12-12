export type SceneDepth = "light" | "standard" | "major";

export interface SceneWordTarget {
  minWords: number;
  maxWords: number;
}

const MAJOR_KEYWORDS = [
  "dead",
  "death",
  "killed",
  "murder",
  "confession",
  "reveal",
  "arrest",
  "betrayal",
  "explosion",
  "shooting",
  "gun",
  "blood",
  "kidnap",
  "hostage",
  "divorce",
  "break up",
  "breakup",
  "crying",
  "funeral",
  "panic",
  "heart attack",
  "weapon",
  "firearm",
  "sidearm",
  "killer",
  "ambush",
];

const LIGHT_OPENERS = [
  "how",
  "what",
  "why",
  "where",
  "when",
  "who",
  "you okay",
  "you ok",
  "are you",
  "is ",
  "did ",
  "do ",
  "can ",
  "could ",
  "would ",
];

function normalize(value: string) {
  return value.trim().toLowerCase();
}

export type SceneSizingOptions = {
  /** The latest generated reply, so a scene that is already tense stays tense when the player's line is short. */
  recentSceneText?: string;
  /** Non-player characters currently present and able to speak. */
  presentCastCount?: number;
};

/** A busy scene is never "light": a short question still has a room full of people to react. */
const LIGHT_SCENE_MAX_CAST = 2;
/** Casts bigger than this get extra room, so the last few present characters are not squeezed out. */
const BASE_CAST_SIZE = 3;
const MAX_EXTRA_CAST = 5;
const EXTRA_MIN_WORDS_PER_CHARACTER = 30;
const EXTRA_MAX_WORDS_PER_CHARACTER = 100;

function hasMajorKeyword(text: string): boolean {
  return MAJOR_KEYWORDS.some((keyword) => text.includes(keyword));
}

export function inferSceneDepth(latestUserMessage: string, options: SceneSizingOptions = {}): SceneDepth {
  const text = normalize(latestUserMessage);
  const recentSceneText = normalize(options.recentSceneText ?? "");
  if (hasMajorKeyword(text) || (recentSceneText && hasMajorKeyword(recentSceneText))) {
    return "major";
  }
  if (!text) {
    return "standard";
  }

  const isQuestion = text.endsWith("?") || text.includes("?");
  const isShort = text.split(/\s+/).filter(Boolean).length <= 18;
  const startsLikeLight = LIGHT_OPENERS.some((starter) => text.startsWith(starter));
  const busyScene = (options.presentCastCount ?? 0) > LIGHT_SCENE_MAX_CAST;

  if (isShort && (isQuestion || startsLikeLight) && !busyScene) {
    return "light";
  }

  return "standard";
}

function baseSceneWordTarget(depth: SceneDepth): SceneWordTarget {
  switch (depth) {
    case "light":
      return { minWords: 50, maxWords: 200 };
    case "major":
      return { minWords: 300, maxWords: 1100 };
    case "standard":
    default:
      return { minWords: 150, maxWords: 500 };
  }
}

export function getSceneWordTarget(depth: SceneDepth, presentCastCount = 0): SceneWordTarget {
  const base = baseSceneWordTarget(depth);
  const extra = Math.min(MAX_EXTRA_CAST, Math.max(0, Math.floor(presentCastCount) - BASE_CAST_SIZE));
  return {
    minWords: base.minWords + extra * EXTRA_MIN_WORDS_PER_CHARACTER,
    maxWords: base.maxWords + extra * EXTRA_MAX_WORDS_PER_CHARACTER,
  };
}

/** The newest generated reply's text, from messages in chronological order. */
export function latestAssistantContent(
  messages: ReadonlyArray<{ role: string; content: string }> | undefined,
): string {
  if (!messages) return "";
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index];
    if (message?.role === "assistant") return message.content ?? "";
  }
  return "";
}
