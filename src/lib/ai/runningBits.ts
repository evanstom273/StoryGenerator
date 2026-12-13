import type { StoryIndexRunningBit, StoryMessage } from "../../types/models";
import { parseSceneBlocks } from "../storyText/parseSceneBlocks";

/**
 * Running-bit tracker.
 *
 * Models latch onto a joke frame (Jake's tactical/cop-ops banter) and, because every
 * recent reply shows it, the whole cast starts talking that way. A general "don't reuse
 * jokes" rule loses to 30 messages of examples, so this names the specific bit instead:
 *
 * - within the last few replies, a free word-list scan of what characters actually SAY
 *   (narration is ignored, so a literal "perimeter fence" in description doesn't count);
 * - across chapters, the bits the indexer recorded (with whose bit it is).
 */

interface JokeRegister {
  label: string;
  /** Lowercase words/phrases; single words also match simple plurals. */
  terms: string[];
}

export const JOKE_REGISTERS: JokeRegister[] = [
  {
    label: "tactical / military-ops jargon",
    terms: [
      "tactical", "operation", "operative", "asset", "perimeter", "payload", "logistics", "intel",
      "field intelligence", "mission", "recon", "reconnaissance", "extraction", "deploy", "deployed", "hostile territory",
      "armed transport", "armed escort", "breach the", "sitrep", "debrief", "field expenses", "standing down", "stand down",
      "copy that", "roger that", "over and out", "rendezvous", "rations", "chain of command", "on my six", "secure the perimeter",
      "strike team", "classified", "the operation",
    ],
  },
  {
    label: "police-procedural jargon",
    terms: [
      "precinct", "suspect", "perp", "interrogation", "interrogate", "alibi", "warrant", "stakeout", "undercover",
      "case closed", "book him", "book her", "lineup", "rap sheet", "protocol", "in custody", "miranda", "jurisdiction",
      "precinct protocol", "official protocol",
    ],
  },
  {
    label: "corporate / bureaucratic jargon",
    terms: [
      "reimburse", "reimburses", "expenses", "fiscal", "quarterly", "stakeholder", "synergy", "memo", "compliance",
      "family department", "audit", "invoice", "subsidized", "subsidised", "stimulus", "disbursement", "net worth",
      "hazard pay", "per diem", "bailout", "logistics fee", "overhead",
    ],
  },
  {
    label: "legal / courtroom jargon",
    terms: ["objection", "overruled", "sustained", "verdict", "the jury", "counsel", "testify", "your honor", "your honour", "plead the fifth", "cross-examine", "exhibit a", "the defense", "the defence", "the prosecution"],
  },
  {
    label: "sports-commentary jargon",
    terms: ["play-by-play", "mvp", "overtime", "playbook", "touchdown", "slam dunk", "home run", "full-court press", "hail mary", "game plan", "the bench", "sudden death", "rookie", "the coach", "replay"],
  },
];

const RECENT_REPLIES = 8;
/** A register is a running bit when it shows up in at least this many of the recent replies... */
const MIN_REPLIES = 3;
/** ...and it's spread to at least this many speakers (or it's in MIN_REPLIES_SOLO replies from one). */
const MIN_SPEAKERS = 2;
const MIN_REPLIES_SOLO = 5;

const NON_CHARACTER_LABELS = new Set(["narrator", "narration", "director", "system", "author", "canon", "continue"]);

function escapeRegExp(text: string) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const REGISTER_PATTERNS = JOKE_REGISTERS.map((register) => ({
  label: register.label,
  patterns: register.terms.map((term) => ({
    term,
    regex: new RegExp(`(^|[^a-z])${escapeRegExp(term)}${term.includes(" ") ? "" : "s?"}(?![a-z])`, "i"),
  })),
}));

/** What each named character says in one reply: quoted speech only, not actions or narration. */
export function extractSpokenLines(content: string): Array<{ speaker: string; speech: string }> {
  const lines: Array<{ speaker: string; speech: string }> = [];
  for (const block of parseSceneBlocks(content)) {
    const speaker = block.speakerLabel?.trim();
    if (!speaker || NON_CHARACTER_LABELS.has(speaker.toLowerCase())) continue;
    const quoted = [...block.text.matchAll(/["“]([^"”]+)["”]/g)].map((match) => match[1]!.trim()).filter(Boolean);
    if (quoted.length) lines.push({ speaker, speech: quoted.join(" ") });
  }
  return lines;
}

/** Narration and action text of one reply: everything except quoted speech. */
function narrationText(content: string): string {
  return parseSceneBlocks(content)
    .map((block) => block.text.replace(/["“][^"”]*["”]/g, " "))
    .join(" ");
}

export interface DetectedRunningBit {
  label: string;
  /** Replies (of the recent window) where it came up. */
  replies: number;
  windowSize: number;
  /** Speakers and how many replies each used it in, most first. */
  speakers: Array<{ name: string; replies: number }>;
  /** Who used it first in the window. */
  firstSpeaker: string;
  /** Distinct terms used, for the nudge's examples. */
  terms: string[];
}

export function detectRunningBits(messages: StoryMessage[], windowSize = RECENT_REPLIES): DetectedRunningBit[] {
  const replies = messages.filter((message) => message.role === "assistant").slice(-windowSize);
  if (replies.length < MIN_REPLIES) return [];
  const found: DetectedRunningBit[] = [];

  for (const register of REGISTER_PATTERNS) {
    let replyCount = 0;
    const perSpeaker = new Map<string, number>();
    const terms: string[] = [];
    let firstSpeaker = "";
    for (const reply of replies) {
      // Literal scene: the narration itself uses this jargon (an actual stakeout, an
      // actual precinct), so characters using it isn't a running joke.
      const narration = narrationText(reply.content);
      if (register.patterns.some(({ regex }) => regex.test(narration))) continue;
      let inReply = false;
      const speakersThisReply = new Set<string>();
      for (const { speaker, speech } of extractSpokenLines(reply.content)) {
        for (const { term, regex } of register.patterns) {
          if (!regex.test(speech)) continue;
          inReply = true;
          speakersThisReply.add(speaker);
          if (!firstSpeaker) firstSpeaker = speaker;
          if (!terms.includes(term)) terms.push(term);
        }
      }
      if (inReply) replyCount += 1;
      for (const speaker of speakersThisReply) perSpeaker.set(speaker, (perSpeaker.get(speaker) ?? 0) + 1);
    }
    const speakers = [...perSpeaker.entries()].map(([name, count]) => ({ name, replies: count })).sort((a, b) => b.replies - a.replies);
    const spreading = replyCount >= MIN_REPLIES && speakers.length >= MIN_SPEAKERS;
    const hammering = replyCount >= MIN_REPLIES_SOLO;
    if (spreading || hammering) {
      found.push({ label: register.label, replies: replyCount, windowSize: replies.length, speakers, firstSpeaker, terms });
    }
  }
  return found.sort((a, b) => b.replies - a.replies);
}

function distinctTerms(terms: string[]): string[] {
  // "operation" and "the operation" are the same word to a reader.
  return terms.filter((term, index) => !terms.some((other, otherIndex) => otherIndex !== index && other !== term && term.includes(other)));
}

/** The indexed bit (if any) that a word-list detection is about, matched on shared words. */
function matchIndexedBit(bit: DetectedRunningBit, indexed: StoryIndexRunningBit[]): StoryIndexRunningBit | undefined {
  return indexed.find((candidate) => {
    const text = `${candidate.name} ${candidate.aliases.join(" ")} ${candidate.description}`.toLowerCase();
    return bit.terms.some((term) => text.includes(term)) || text.includes(bit.label.split(" ")[0]!);
  });
}

/** Indexes from 4.8.0 used "active"/"retired"; map them onto rest/noted. */
export function runningBitStatus(bit: Pick<StoryIndexRunningBit, "status">): "keep" | "rest" | "noted" {
  if (bit.status === "keep") return "keep";
  if (bit.status === "rest" || bit.status === "active") return "rest";
  return "noted";
}

/**
 * The short, specific note placed in the final turn. Combines what's piling up right
 * now with the bits the index has recorded across the story: gags Lyra wants kept,
 * and bits that should be rested.
 */
export function formatRunningBitsNudge(detected: DetectedRunningBit[], indexed: StoryIndexRunningBit[] = []): string {
  const keep = indexed.filter((bit) => runningBitStatus(bit) === "keep");
  const rest = indexed.filter((bit) => runningBitStatus(bit) === "rest");
  const covered = new Set<string>();
  const restLines: string[] = [];
  for (const bit of detected.slice(0, 3)) {
    const match = matchIndexedBit(bit, indexed);
    // A gag Lyra has marked "keep" is never rested, however often it comes up.
    if (match && runningBitStatus(match) === "keep") continue;
    if (match) covered.add(match.id);
    const who = bit.speakers.map((s) => `${s.name} ${s.replies}×`).join(", ");
    const examples = distinctTerms(bit.terms).slice(0, 6).map((t) => `"${t}"`).join(", ");
    const owner = match?.owner
      ? `If it comes back at all, it's ${match.owner}'s, used lightly; nobody else picks it up.`
      : "If it comes back at all, keep it to the one person it genuinely suits, used lightly.";
    restLines.push(`- ${bit.label} as a joke: in ${bit.replies} of the last ${bit.windowSize} replies (${who}; e.g. ${examples}). Rest it. ${owner}`);
  }
  for (const bit of rest.filter((candidate) => !covered.has(candidate.id)).slice(0, 4)) {
    if (bit.kind === "topic") {
      restLines.push(
        `- ${bit.name}${bit.owner ? ` (about ${bit.owner})` : ""}${bit.description ? `: ${bit.description}` : ""}. Stop making it the punchline. The subject itself can still come up and matter in the story; just don't joke about it for now.`,
      );
      continue;
    }
    const spread = bit.spreadTo.filter((name) => name && name.toLowerCase() !== (bit.owner ?? "").toLowerCase());
    restLines.push(
      `- ${bit.name}${bit.owner ? `: ${bit.owner}'s bit` : ""}${spread.length ? `, already picked up by ${spread.join(", ")}` : ""}${bit.description ? ` (${bit.description})` : ""}. Don't spread it further or lean on it.`,
    );
  }
  const keepLines = keep.slice(0, 4).map(
    (bit) => `- ${bit.name}${bit.owner && bit.owner.toLowerCase() !== "the story" ? ` (${bit.owner}'s)` : ""}${bit.description ? `: ${bit.description}` : ""}`,
  );

  const sections: string[] = [];
  if (keepLines.length) {
    sections.push(
      [
        "Running gags worth keeping (the author likes these):",
        ...keepLines,
        "Use one when a scene naturally sets it up; vary the details each time and don't force it into every scene.",
      ].join("\n"),
    );
  }
  if (restLines.length) {
    sections.push(
      [
        "Running bits to rest (a joke is spreading through the cast):",
        ...restLines,
        "Give each person their own kind of humour, or none. If the scene is literally about this (a real operation, a real case), ignore this note.",
      ].join("\n"),
    );
  }
  return sections.join("\n\n");
}
