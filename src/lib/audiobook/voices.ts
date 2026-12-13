/**
 * Voices for the audiobook. Kokoro's are built in (graded by the model's
 * authors); ElevenLabs voices come from the person's own account.
 */

export type AudioEngine = "kokoro" | "elevenlabs";
export type VoiceGender = "female" | "male" | "unknown";

export type VoiceOption = {
  id: string;
  name: string;
  gender: VoiceGender;
  accent: "American" | "British" | string;
  /** Kokoro's quality grade, A best. */
  grade?: string;
};

/** The English Kokoro voices worth using, best first within each group. */
export const KOKORO_VOICES: VoiceOption[] = [
  { id: "af_heart", name: "Heart", gender: "female", accent: "American", grade: "A" },
  { id: "af_bella", name: "Bella", gender: "female", accent: "American", grade: "A-" },
  { id: "af_nicole", name: "Nicole", gender: "female", accent: "American", grade: "B-" },
  { id: "bf_emma", name: "Emma", gender: "female", accent: "British", grade: "B-" },
  { id: "af_aoede", name: "Aoede", gender: "female", accent: "American", grade: "C+" },
  { id: "af_kore", name: "Kore", gender: "female", accent: "American", grade: "C+" },
  { id: "af_sarah", name: "Sarah", gender: "female", accent: "American", grade: "C+" },
  { id: "bf_isabella", name: "Isabella", gender: "female", accent: "British", grade: "C" },
  { id: "af_sky", name: "Sky", gender: "female", accent: "American", grade: "C-" },
  { id: "am_michael", name: "Michael", gender: "male", accent: "American", grade: "C+" },
  { id: "am_fenrir", name: "Fenrir", gender: "male", accent: "American", grade: "C+" },
  { id: "am_puck", name: "Puck", gender: "male", accent: "American", grade: "C+" },
  { id: "bm_george", name: "George", gender: "male", accent: "British", grade: "C" },
  { id: "bm_fable", name: "Fable", gender: "male", accent: "British", grade: "C" },
  { id: "bm_lewis", name: "Lewis", gender: "male", accent: "British", grade: "D+" },
  { id: "am_echo", name: "Echo", gender: "male", accent: "American", grade: "D" },
  { id: "am_eric", name: "Eric", gender: "male", accent: "American", grade: "D" },
  { id: "am_liam", name: "Liam", gender: "male", accent: "American", grade: "D" },
];

export const DEFAULT_KOKORO_NARRATOR = "af_heart";

function hash(value: string) {
  let h = 2166136261;
  for (let i = 0; i < value.length; i += 1) {
    h ^= value.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * Picks a voice for each speaker: matched to their gender where known,
 * spread across the best voices, never the narrator's, and stable (the same
 * name always gets the same voice). Choices already made are kept.
 */
export function assignCast(
  speakers: string[],
  voices: VoiceOption[],
  options: { narrator: string; genderOf: (name: string) => VoiceGender; existing?: Record<string, string> },
): Record<string, string> {
  const cast: Record<string, string> = {};
  const available = voices.filter((voice) => voice.id !== options.narrator);
  const pool = (gender: VoiceGender) => {
    const matching = gender === "unknown" ? available : available.filter((voice) => voice.gender === gender);
    // Prefer the better half of the list so minor characters don't land on the weakest voices.
    const good = matching.slice(0, Math.max(3, Math.ceil(matching.length * 0.6)));
    return good.length ? good : available;
  };
  const used = new Set(Object.values(options.existing ?? {}));
  for (const speaker of speakers) {
    const kept = options.existing?.[speaker];
    if (kept && voices.some((voice) => voice.id === kept)) {
      cast[speaker] = kept;
      continue;
    }
    const candidates = pool(options.genderOf(speaker));
    if (!candidates.length) continue;
    const start = hash(speaker.toLowerCase()) % candidates.length;
    // Walk from the hashed start to the first voice nobody else in the cast has yet.
    let pick = candidates[start]!;
    for (let step = 0; step < candidates.length; step += 1) {
      const candidate = candidates[(start + step) % candidates.length]!;
      if (!used.has(candidate.id)) {
        pick = candidate;
        break;
      }
    }
    cast[speaker] = pick.id;
    used.add(pick.id);
  }
  return cast;
}

/** "he/him" → male, "she/her" → female. */
export function genderFromPronouns(pronouns?: string, gender?: string): VoiceGender {
  const text = `${pronouns ?? ""} ${gender ?? ""}`.toLowerCase();
  if (/\b(she|her|female|woman|girl)\b/.test(text)) return "female";
  if (/\b(he|him|male|man|boy)\b/.test(text)) return "male";
  return "unknown";
}

/*
 * A fallback for characters without a sheet: common English first names.
 * Only used to pick a starting voice; every voice can be changed in Listen.
 */
const FEMALE_NAMES = new Set(
  "amy rosa gina ellie ella emma olivia ava sophia sophie mia isabella charlotte amelia harper evelyn abigail emily elizabeth sofia avery scarlett grace chloe victoria riley aria lily aubrey zoey hannah lillian addison eleanor natalie luna savannah brooklyn leah zoe stella hazel audrey violet claire lucy anna caroline sarah sara madison kayla jessica jennifer lauren rachel rebecca rebekah megan katie kate katherine kathryn laura alice ruby molly poppy daisy freya isla ivy rose maya mary linda karen susan nancy lisa betty margaret sandra ashley donna michelle carol joanna kim kimberly melissa nicole stephanie heather helen samantha christina amanda allison alison bella beth bethany becky jess jo julia julie kelly kelsey lyra mackenzie maria marie monica naomi nina paige penny phoebe priya rita sally sharon shelby sienna tara tess tina vanessa wendy yasmin jade kelly lena cora jenna holly georgia esme imogen niamh orla erin sinead kara kira talla abbie abby mila ruth dorothy betsy gloria valerie vivian jasmine diana".split(" "),
);
const MALE_NAMES = new Set(
  "jake mac jamie charles terry raymond ray kevin hitchcock michael james john robert david william richard joseph thomas tom tommy christopher chris daniel dan danny matthew matt anthony mark donald steven steve paul andrew andy joshua josh kenneth kenny brian george edward ed eddie ronald timothy tim jason jeffrey jeff ryan jacob gary nicholas nick eric jonathan stephen larry justin scott brandon benjamin ben samuel sam gregory greg frank alexander alex patrick pat jack dennis jerry tyler aaron henry harry adam douglas doug nathan nate peter zachary zach kyle walter ethan noah liam oliver elijah lucas mason logan aiden caleb luke leo theo oscar archie alfie charlie freddie finn freddy harvey max toby louis lewis jude rory callum connor kieran declan sean shane marcus mike carl craig dean darren gavin ian keith lee neil phil philip ross simon stuart wayne jordan blake cole owen evan hugo jasper miles silas felix rhys dylan ted teddy bob bill billy joe joey hank holt oli ollie ethan jason".split(" "),
);

export function genderFromName(name: string): VoiceGender {
  const first = name.trim().toLowerCase().split(/\s+/)[0] ?? "";
  if (FEMALE_NAMES.has(first)) return "female";
  if (MALE_NAMES.has(first)) return "male";
  return "unknown";
}
