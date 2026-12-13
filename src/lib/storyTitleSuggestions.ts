/**
 * Story title suggestions. The AI is asked for a batch of titles, each from a
 * different angle, while being told every title it has already suggested and
 * every title already in the library. The create page then hands them out one
 * per click, so "Regenerate" moves through fresh ideas instead of bouncing
 * between the same two or three.
 */

const RECENT_KEY = "story-engine:title-suggestions:recent";
const RECENT_LIMIT = 80;

/** Different ways into a title; each batch uses a random handful of these. */
export const TITLE_ANGLES = [
  "a short line of dialogue someone in this story might actually say",
  "a specific object, food or possession that could matter in the story",
  "a specific place, room or street in this setting",
  "a twist on a common idiom, saying or phrase",
  "an episode-style title, the way this show or book series names its episodes",
  "the central relationship between two of the characters",
  "the protagonist's situation or problem, said plainly",
  "a single striking word or two",
  "something wry or funny that undercuts the drama",
  "a time, day, season or deadline",
  "a rule, a promise or a secret",
  "a question the story is asking",
] as const;

export function pickTitleAngles(count: number, random: () => number = Math.random): string[] {
  const pool = [...TITLE_ANGLES];
  for (let index = pool.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(random() * (index + 1));
    [pool[index], pool[swap]] = [pool[swap]!, pool[index]!];
  }
  return pool.slice(0, Math.max(1, Math.min(count, pool.length)));
}

/** "The Harbour Job!" and "harbour job" are the same suggestion. */
export function titleKey(title: string): string {
  return title
    .toLowerCase()
    .replace(/[‘’“”"'`]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .replace(/^(the|a|an) /, "")
    .trim();
}

/** Turns the model's reply into clean titles: one per line, no numbering, quotes or labels. */
export function parseTitleCandidates(text: string): string[] {
  const seen = new Set<string>();
  const titles: string[] = [];
  for (const rawLine of text.split(/\r?\n/)) {
    let line = rawLine.trim();
    if (!line) continue;
    line = line
      .replace(/^(?:[-*•]|\d{1,2}[.):])\s*/, "")
      .replace(/^\*\*(.+)\*\*$/, "$1")
      .replace(/^title\s*\d*\s*:\s*/i, "")
      .replace(/\s+[-–—]\s+\(?(?:angle|from)\b.*$/i, "")
      .replace(/\s*\((?:angle|from)[^)]*\)\s*$/i, "")
      .replace(/^["'“”‘’]+|["'“”‘’]+$/g, "")
      .trim();
    if (!line || line.length > 120 || /^(here are|titles?:|sure\b)/i.test(line)) continue;
    const key = titleKey(line);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    titles.push(line);
  }
  return titles;
}

/** Drops anything already suggested or already used as a story title. */
export function freshTitles(candidates: string[], avoid: Iterable<string>): string[] {
  const avoidKeys = new Set<string>();
  for (const title of avoid) {
    const key = titleKey(title);
    if (key) avoidKeys.add(key);
  }
  return candidates.filter((title) => !avoidKeys.has(titleKey(title)));
}

export function loadRecentTitleSuggestions(): string[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]");
    return Array.isArray(parsed) ? parsed.filter((value): value is string => typeof value === "string") : [];
  } catch {
    return [];
  }
}

export function rememberTitleSuggestions(titles: string[]) {
  if (!titles.length) return;
  const keys = new Set(titles.map(titleKey));
  const merged = [...titles, ...loadRecentTitleSuggestions().filter((title) => !keys.has(titleKey(title)))];
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(merged.slice(0, RECENT_LIMIT)));
  } catch {}
}

/** Identifies the story being set up, so a queue of ideas is thrown away when the setup changes. */
export function titleContextKey(input: {
  universeIds: string[];
  playerCharacterName?: string;
  importedCharacterIds?: string[];
  openingPrompt?: string;
}): string {
  return JSON.stringify([
    [...input.universeIds].sort(),
    input.playerCharacterName?.trim() ?? "",
    [...(input.importedCharacterIds ?? [])].sort(),
    input.openingPrompt?.trim() ?? "",
  ]);
}
