const NUMBER_WORD_SPEAKER_DENY = [
  "Zero", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine",
  "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen",
  "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety",
] as const;

const DENIED_SPEAKER_LABELS = new Set([
  "He", "She", "They", "It", "We", "You", "I", "His", "Her", "Their", "Its",
  "The", "A", "An", "And", "But", "Or", "So", "Then", "Now", "Later", "Meanwhile",
  "Outside", "Inside", "Suddenly", "Time", "Note", "Warning", "However", "Therefore",
  "Eventually", "Finally", "Scene", "Chapter", "Part", "First", "Next", "Narrator",
  "As", "With", "After", "Before", "While", "When", "Once", "Until", "From", "Into",
  "Through", "Against", "Between", "Without", "Sun", "Moon", "Rain", "Snow", "Wind",
  "Storm", "Thunder", "Lightning", "Morning", "Evening", "Dawn", "Dusk", "Day", "Night",
  "Midnight", "Noon", "Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday",
  "Saturday", "January", "February", "March", "April", "May", "June", "July", "August",
  "September", "October", "November", "December", "Spring", "Summer", "Autumn", "Fall",
  "Winter", "Weather", "Sky", "Clouds", "Fog", "Mist", "Darkness", "Silence",
  ...NUMBER_WORD_SPEAKER_DENY,
]);

export function isDeniedSpeakerLabel(value: string | null | undefined): boolean {
  if (!value?.trim()) return true;
  const trimmed = value.trim();
  const first = trimmed.split(/\s+/)[0] ?? "";
  return DENIED_SPEAKER_LABELS.has(trimmed) || DENIED_SPEAKER_LABELS.has(first);
}

/** "The Doctor" -> "Doctor": a leading article is never part of how someone is named. */
export function withoutLeadingArticle(value: string): string {
  return value.trim().replace(/^(?:the|a|an)\s+(?=\S)/i, "");
}

export function isPossessiveSpeakerLabel(value: string | null | undefined): boolean {
  return /^[A-Z][a-zA-Z''-]*['']s$/i.test(value?.trim() ?? "");
}

/** Titles and roles that are part of how someone is labelled ("Nurse Gwen", "Officer Dan", "Dr. Henderson"). */
const TITLE_OR_ROLE = new RegExp(
  "^(?:dr|mr|mrs|ms|mx|prof|sgt|lt|capt|cpt|cmdr|det|insp|supt|off|rev|fr|sr|jr|st|gen|col|maj|adm|hon|pvt|cpl|pte" +
    "|doctor|nurse|officer|detective|sergeant|lieutenant|captain|commander|chief|deputy|sheriff|agent|inspector|constable|trooper|marshal|ranger|warden|guard" +
    "|professor|teacher|coach|principal|dean|judge|mayor|senator|governor|president|director|manager|boss|ms|madam|sir|lady|lord|dame" +
    "|father|mother|sister|brother|uncle|aunt|auntie|grandma|grandpa|granny|nana|papa|mama|cousin|reverend|pastor|rabbi|imam|paramedic|medic|ems|firefighter|pilot|private|corporal|major|colonel|general|admiral)\\.?$",
  "i",
);

/**
 * The label a speaker is shown under. A full name shortens to the first name
 * ("Jake Peralta" -> "Jake"), a leading article goes ("The Doctor" -> "Doctor"), but titles and descriptive labels stay whole
 * ("Nurse Gwen", "Officer Dan", "Dr. Henderson", "Older officer", "Paramedic 2"),
 * so two different people never collapse into one "Officer".
 */
export function normalizeSceneSpeakerLabel(value: string | null | undefined): string {
  const trimmed = value?.trim() ?? "";
  if (!trimmed || isPossessiveSpeakerLabel(trimmed)) return trimmed;
  const nickname = trimmed.match(/^([^\s"']+)\s+["'][^"']+["']\s+/);
  if (nickname?.[1]) return nickname[1];
  // "The Doctor", "The Master": the article is never the name (and "The" can't be a speaker).
  const named = withoutLeadingArticle(trimmed);
  const words = named.split(/\s+/);
  if (words.length === 1) return named;
  const descriptive = words.slice(1).some((word) => /^[a-z0-9]/.test(word));
  if (TITLE_OR_ROLE.test(words[0]!) || descriptive) return words.join(" ");
  return words[0] ?? trimmed;
}

export function normalizeEmbeddedNicknameMentions(value: string): string {
  return value.replace(/\b([A-Z][a-z]+)\s+["'][^"']+["']\s+([A-Z][a-z]+)\b/g, "$1 $2");
}

export function normalizeSpeakerNamesInTranscript(value: string): string {
  return value
    .split(/(\r?\n)/)
    .map((part) => {
      if (/^\r?\n$/.test(part)) return part;
      const match = part.match(/^\s*([^:*\n]{1,120}):([\s\S]*)$/);
      if (!match) return normalizeEmbeddedNicknameMentions(part);
      const label = normalizeSceneSpeakerLabel(match[1]);
      return `${label}:${normalizeEmbeddedNicknameMentions(match[2])}`;
    })
    .join("");
}

export function resolvePlayerSceneLabelForRepairs(
  playerName?: string | null,
  playerSceneName?: string | null,
): string | null {
  const scene = normalizeSceneSpeakerLabel(playerSceneName);
  if (scene && !isDeniedSpeakerLabel(scene)) return scene;
  const legal = normalizeSceneSpeakerLabel(playerName);
  return legal && !isDeniedSpeakerLabel(legal) ? legal : null;
}


/** Titles written with a full stop ("Dr. Henderson"); that stop never ends a sentence. */
export const TITLE_ABBREVIATIONS = "Dr|Mr|Mrs|Ms|Mx|Prof|Sgt|Lt|Capt|Cpt|Cmdr|Det|Insp|Supt|Off|Rev|Fr|Sr|Jr|St|Gen|Col|Maj|Adm|Hon|Pres|Gov|Sen|Rep|Amb|Pvt|Cpl|Pte";

const SPLIT_TITLE = new RegExp(
	`([^\\n]*?\\S)?[ \\t]*\\b(${TITLE_ABBREVIATIONS})\\.[ \\t]*\\n+[ \\t]*([A-Z][\\w'’-]*(?:[ \\t]+[A-Z][\\w'’-]*){0,2})[ \\t]*:`,
	"g",
);

/**
 * Repairs speaker labels split at a title's full stop ("Dr.\n\nHenderson:" back to
 * "Dr. Henderson:"), including a stray "Dr." left at the end of the line before.
 */
export function rejoinSplitTitleLabels(text: string): string {
	if (!/\.[ \t]*\n/.test(text)) return text;
	return text.replace(SPLIT_TITLE, (_full, before: string | undefined, title: string, name: string) =>
		before ? `${before}\n\n${title}. ${name}:` : `${title}. ${name}:`,
	);
}
