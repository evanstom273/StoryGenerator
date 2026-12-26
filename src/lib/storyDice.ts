/**
 * Experimental dice and heat. Risky attempts get a 2d6 + bonus roll (10+ hit,
 * 7–9 mixed, 6- miss) judged by a small AI call before the reply; the roll is
 * stored on the player's turn so regenerating keeps it. Heat is a 0–5 wanted
 * level that crimes raise and laying low, a Pay 'n' Spray or money lower.
 */
import type { StoryHeatState, StoryRoll, StoryRollOutcome } from "../types/models";

export const MAX_HEAT = 5;

// ── Rolling ────────────────────────────────────────────────────────────────────

const ATTEMPT = /\b(try|tries|tried|trying|attempt\w*|sneak\w*|pick\w*|clon\w*|hack\w*|bluff\w*|lie|lies|lying|convinc\w*|persuad\w*|steal\w*|boost\w*|rob\w*|hold\w* up|break\w* in|broke in|fight\w*|punch\w*|swing\w*|tase\w*|shoot\w*|dodg\w*|duck\w*|run\w*|sprint\w*|flee\w*|escap\w*|chase\w*|outrun\w*|lose them|floor\w*|swerv\w*|weav\w*|cut\w* the wheel|drift\w*|jump\w*|climb\w*|hide|hides|hiding|slip\w*|grab\w*|disarm\w*|disabl\w*|bypass\w*|jimm\w*|slim jim|pickpocket\w*|distract\w*|talk\w* (?:his|her|their|my) way|charm\w*|threat\w*|intimidat\w*)\b/i;

/** A turn that might be a risky attempt (most turns aren't, and skip the judge call). */
export function looksLikeAttempt(text: string): boolean {
  return ATTEMPT.test(text);
}

export function roll2d6(random: () => number = defaultRandom): [number, number] {
  const die = () => 1 + Math.floor(random() * 6);
  return [die(), die()];
}

function defaultRandom(): number {
  if (typeof crypto !== "undefined" && "getRandomValues" in crypto) {
    const buf = new Uint32Array(1);
    crypto.getRandomValues(buf);
    return buf[0]! / 2 ** 32;
  }
  return Math.random();
}

export function outcomeFor(total: number): StoryRollOutcome {
  if (total >= 10) return "hit";
  if (total >= 7) return "mixed";
  return "miss";
}

/** High heat makes anything the police could notice harder. */
export function heatPenalty(heat: number | undefined): number {
  if (!heat || heat < 3) return 0;
  return heat >= 5 ? 2 : 1;
}

export interface DiceJudgement {
  risky: boolean;
  attempt: string;
  modifier: number;
  reason: string;
  /** The police could notice or are involved (heat penalty applies). */
  policeMatter: boolean;
  /** RPG character sheet: the attribute and skill the attempt uses (the bonus is then worked out). */
  attribute?: string;
  skill?: string;
  /** RPG resources: how badly failing could hurt the character physically. */
  danger?: "none" | "light" | "heavy" | "severe";
}

export function buildDiceJudgePrompt(params: {
  characterName: string;
  characterSheet: string;
  recentStory: string;
  turn: string;
  forced: boolean;
  heat?: number;
  /** RPG character sheet: the stats to pick from (the AI picks, the app does the maths). */
  sheet?: { attributes: string[]; skills: string[] };
  /** RPG resources: also judge how much failing could hurt. */
  askDanger?: boolean;
}): { system: string; user: string } {
  const sheet = params.sheet;
  return {
    system: "You judge whether a story turn is a risky attempt that needs a dice roll. Return strict JSON only.",
    user: [
      `Player character: ${params.characterName}.`,
      "",
      "### Their character sheet",
      params.characterSheet || "(none)",
      "",
      "### The story just before",
      params.recentStory || "(start of story)",
      "",
      "### The new turn",
      params.turn,
      "",
      params.heat ? `Current police heat: ${params.heat}/5.` : "",
      "### Rules",
      params.forced
        ? "- The player asked for a roll, so this IS a roll: work out what's being attempted."
        : "- risky is true only when the turn attempts something whose success is genuinely uncertain and failing would matter: picking or cloning a lock, stealing, escaping or chasing, fighting, bluffing or persuading someone resistant, sneaking past someone. Ordinary actions, talking, moving around, and anything that just sets a scene are NOT risky. A Director note that stages an attempt (\"he tries the cloner\") counts; one that only sets the scene doesn't. Being attacked, jumped or ambushed, or a fight breaking out, IS risky even when a Director note stages it: the character has to get through it somehow (roll for how they handle it).",
      "- attempt: what's being tried, in a few words (\"Clone the Comet's key fob\").",
      sheet
        ? `- The character has a sheet, so DON'T judge their ability: pick the attribute (one of: ${sheet.attributes.join(", ") || "none"}) and the skill (one of: ${sheet.skills.join(", ") || "none"}) the attempt uses, or omit one that doesn't fit. modifier is ONLY the situation, -1 (bad conditions, outnumbered) to +1 (good conditions, a clever setup), usually 0. reason: one short line about the situation, or empty.`
        : "- modifier from -2 to +2 from the character's skills and the situation (+2 their speciality, +1 good at it or good conditions, 0 average, -1 weak at it or bad conditions, -2 badly out of their depth). reason: one short line saying why (\"Key cloning is his speciality: +2\").",
      "- policeMatter: true if police are involved or could notice (a chase, a robbery, a theft in public).",
      params.askDanger
        ? '- danger: how badly failing could physically hurt them: "none" (talking, sneaking where nobody fights back, picking a lock), "light" (a scuffle, a fall, a shove), "heavy" (a real fight, anyone with a weapon, a dangerous jump), "severe" (a dragon, a gunfight, a burning building). Any fight is at least "light".'
        : "",
      "",
      `Return: { "risky": true, "attempt": "...", "modifier": 0, "reason": "...", "policeMatter": false${sheet ? ', "attribute": "...", "skill": "..."' : ""}${params.askDanger ? ', "danger": "none | light | heavy | severe"' : ""} }`,
    ]
      .filter((line) => line !== "")
      .join("\n"),
  };
}

export function parseDiceJudgement(text: string): DiceJudgement | null {
  try {
    const raw = JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1)) as Record<string, unknown>;
    const modifier = Math.max(-2, Math.min(2, Math.round(Number(raw.modifier) || 0)));
    return {
      risky: raw.risky === true,
      attempt: typeof raw.attempt === "string" ? raw.attempt.trim().slice(0, 120) : "",
      modifier,
      reason: typeof raw.reason === "string" ? raw.reason.trim().slice(0, 200) : "",
      policeMatter: raw.policeMatter === true,
      ...(typeof raw.attribute === "string" && raw.attribute.trim() ? { attribute: raw.attribute.trim() } : {}),
      ...(typeof raw.skill === "string" && raw.skill.trim() ? { skill: raw.skill.trim() } : {}),
      ...(raw.danger === "light" || raw.danger === "heavy" || raw.danger === "severe" || raw.danger === "none" ? { danger: raw.danger } : {}),
    };
  } catch {
    return null;
  }
}

export function makeRoll(
  judgement: DiceJudgement,
  heat: number | undefined,
  forced: boolean,
  now = new Date().toISOString(),
  random?: () => number,
  /** RPG character sheet: the worked-out bonuses (the judge's modifier is then only the situation, ±1). */
  sheetBonuses?: Array<{ label: string; amount: number }>,
): StoryRoll {
  const dice = roll2d6(random);
  const penalty = judgement.policeMatter ? heatPenalty(heat) : 0;
  const bonuses = sheetBonuses
    ? [...sheetBonuses, ...(judgement.modifier ? [{ label: "Situation", amount: Math.max(-1, Math.min(1, judgement.modifier)) }] : [])]
    : undefined;
  const modifier = bonuses ? bonuses.reduce((sum, bonus) => sum + bonus.amount, 0) : judgement.modifier;
  const total = dice[0] + dice[1] + modifier - penalty;
  return {
    attempt: judgement.attempt || "The attempt",
    dice,
    modifier,
    ...(bonuses ? { bonuses } : {}),
    ...(judgement.danger ? { danger: judgement.danger } : {}),
    ...(judgement.reason ? { reason: judgement.reason } : {}),
    ...(penalty ? { heatPenalty: penalty } : {}),
    total,
    outcome: outcomeFor(total),
    ...(forced ? { forced: true } : {}),
    rolledAt: now,
  };
}

export const OUTCOME_LABEL: Record<StoryRollOutcome, string> = {
  hit: "Success",
  mixed: "Success with a cost",
  miss: "Miss",
};

export function describeRoll(roll: StoryRoll): string {
  const parts = [`${roll.dice[0]}+${roll.dice[1]}`];
  if (roll.bonuses?.length) {
    for (const bonus of roll.bonuses) if (bonus.amount) parts.push(`${bonus.amount > 0 ? "+" : "−"}${Math.abs(bonus.amount)} ${bonus.label}`);
  } else if (roll.modifier) parts.push(`${roll.modifier > 0 ? "+" : "−"}${Math.abs(roll.modifier)}`);
  if (roll.heatPenalty) parts.push(`−${roll.heatPenalty} heat`);
  return `${parts.join(" ")} = ${roll.total}`;
}

/** What the story AI is told about the roll on the player's latest turn. */
export function formatRollForStoryAI(roll: StoryRoll): string {
  const meaning: Record<StoryRollOutcome, string> = {
    hit: "It works, cleanly. Play out the success; no new complication from this attempt.",
    mixed:
      "It works, BUT with a real cost or complication: a witness, damage, noise, a lost item, a time pressure, a harder choice, someone noticing. Make the cost concrete and lasting, not cosmetic.",
    miss:
      "It does NOT work, and things get worse: the attempt fails AND the situation escalates (an alarm, the police closing in, an injury, losing the car or money, getting caught). Real consequences that change the story's direction. Never kill the player character outright.",
  };
  return [
    `The player's attempt was rolled: ${roll.attempt}. Dice ${describeRoll(roll)} → ${OUTCOME_LABEL[roll.outcome].toUpperCase()}.`,
    roll.reason ? `(${roll.reason})` : "",
    meaning[roll.outcome],
    roll.damage
      ? `It hurt: they took a ${roll.outcome === "mixed" ? "light" : roll.danger === "severe" ? "severe" : "heavy"} hit (${roll.damage.amount} health${roll.damage.armour ? `, armour took ${roll.damage.armour}` : ""}). Show the injury in proportion; it's already counted.`
      : "",
    "The roll decides this one attempt and nothing else: every other fact, decision and reaction the turn establishes stands as written. The result is binding, but it serves the writer's story. If the player's or Director's turn already wrote how it ends, treat that as what they were hoping for: on a success it happens as written; on success with a cost it happens, with the cost; on a miss it does NOT happen as written. Keep their setup, their characters' choices and the spirit of the scene, but turn the ending against them.",
    "Keep consequences in proportion to the stakes and fail forward: a miss changes the situation and keeps the story moving, it doesn't punish the writer or derail their plans for good. Don't mention dice or numbers in the story.",
  ]
    .filter(Boolean)
    .join("\n");
}

/** With dice on, the story AI acts more like a game master. */
export const DICE_GM_GUIDANCE = [
  "Dice are on, so act like a game master, not just a narrator:",
  "- The author still decides what they explicitly establish: anything stated as already so (and not rolled) simply is. Everything below is for what they leave open.",
  "- Push back. Introduce your own complications: witnesses, owners coming back, timers, rival crews, NPCs with their own plans. Don't wait for the player to hand you trouble.",
  "- Don't hand out easy outs. Escape routes, convenient gaps and lucky breaks have to be earned by a roll, not just described into existence.",
  "- Keep consequences: damage, injuries, heat and losses carry over into later scenes.",
].join("\n");

// ── Heat ───────────────────────────────────────────────────────────────────────

export const HEAT_MEANING = [
  "Clean: nobody's looking for them.",
  "Noticed: a report's been made; patrols might keep half an eye out.",
  "Wanted: police are actively looking for a description or a vehicle.",
  "Hunted: multiple units searching the area; roadblocks and stops are likely.",
  "Manhunt: heavy police presence, helicopters, their face or plate is everywhere.",
  "Most wanted: an all-out search; being seen in public is extremely dangerous.",
];

export function clampHeat(level: number): number {
  return Math.max(0, Math.min(MAX_HEAT, Math.round(level)));
}

export function formatHeatForStoryAI(heat: StoryHeatState | undefined): string {
  if (!heat) return "";
  const level = clampHeat(heat.level);
  const last = heat.history[0];
  return [
    `Police heat: ${level}/5 (${HEAT_MEANING[level]})`,
    last?.reason ? `Last change: ${last.reason}.` : "",
    level >= 2 ? "Let the police presence match this level in scenes where they could plausibly show up." : "",
  ]
    .filter(Boolean)
    .join("\n");
}

export function setHeat(heat: StoryHeatState | undefined, level: number, reason: string, source: "story" | "manual", messageId?: string, now = new Date().toISOString()): StoryHeatState {
  const next = clampHeat(level);
  const previous = heat?.level ?? 0;
  if (next === previous && heat) return heat;
  return {
    level: next,
    history: [{ from: previous, to: next, reason, source, ...(messageId ? { messageId } : {}), at: now }, ...(heat?.history ?? [])].slice(0, 50),
    processed: heat?.processed ?? {},
  };
}

const HEAT_WORDS = /\b(police|cops?|cruiser|patrol|siren|vcpd|lcpd|sheriff|trooper|wanted|arrest\w*|cuff\w*|steal\w*|stole|stolen|boost\w*|rob\w*|robbery|heist|theft|crime|witness\w*|cctv|camera|pay ?'?n'? ?spray|respray|paint job|ditch\w*|chop shop|lay(?:ing)? low|lie low|hide out|hideout|bribe\w*|lawyer|days? later|weeks? later|next day|next morning)\b/i;

export function mentionsHeat(text: string): boolean {
  return HEAT_WORDS.test(text);
}

export function buildHeatCheckPrompt(params: { heat: number; turn: string; reply: string; roll?: StoryRoll }): { system: string; user: string } {
  return {
    system: "You track a crime story's police heat (a 0-5 wanted level). Return strict JSON only.",
    user: [
      `Current heat: ${params.heat}/5. Levels: ${HEAT_MEANING.map((m, i) => `${i} = ${m}`).join(" ")}`,
      params.roll ? `The player's attempt this turn rolled: ${OUTCOME_LABEL[params.roll.outcome]}.` : "",
      "",
      "### The player's turn",
      params.turn || "(none)",
      "",
      "### The story's reply",
      params.reply,
      "",
      "### Rules",
      "- Raise heat for crimes the police know about or could trace: a reported theft (+1), being seen or chased by police (+1 or +2), a robbery or violence (+1 or +2), being identified (+1).",
      "- Lower heat for: time passing while lying low (about -1 per day without new crimes), a Pay 'n' Spray or ditching/changing the car (clears heat tied to that car, often -1 or -2), paying someone off (-1).",
      "- No change if nothing relevant happened. Only count what actually happened in this exchange.",
      "",
      'Return: { "change": 0, "reason": "Short reason, e.g. Chased by a VCPD cruiser after the Comet was reported" }',
    ]
      .filter((line) => line !== "")
      .join("\n"),
  };
}

export function parseHeatCheck(text: string): { change: number; reason: string } | null {
  try {
    const raw = JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1)) as Record<string, unknown>;
    const change = Math.max(-5, Math.min(5, Math.round(Number(raw.change) || 0)));
    return { change, reason: typeof raw.reason === "string" ? raw.reason.trim().slice(0, 200) : "" };
  } catch {
    return null;
  }
}

/**
 * Heat changes follow their messages like money: deleting or regenerating a reply
 * undoes the change it made.
 */
export function reconcileHeat(heat: StoryHeatState, liveMessageHashes: Map<string, string>): { heat: StoryHeatState; changed: boolean } {
  let level = heat.level;
  let changed = false;
  const history = heat.history.map((entry) => {
    if (entry.source !== "story" || !entry.messageId || entry.undoneAt) return entry;
    const hash = liveMessageHashes.get(entry.messageId);
    if (hash !== undefined && heat.processed[entry.messageId] === hash) return entry;
    level -= entry.to - entry.from;
    changed = true;
    return { ...entry, undoneAt: new Date().toISOString() };
  });
  if (!changed) return { heat, changed };
  const processed = { ...heat.processed };
  for (const entry of history) if (entry.undoneAt && entry.messageId) delete processed[entry.messageId];
  return { heat: { ...heat, level: clampHeat(level), history, processed }, changed };
}
