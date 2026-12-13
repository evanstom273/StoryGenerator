import { describe, expect, it } from "vitest";
import { detectRunningBits, extractSpokenLines, formatRunningBitsNudge } from "../runningBits";
import type { StoryMessage } from "../../../types/models";

let minute = 0;
const reply = (content: string): StoryMessage => ({
  id: `a${minute}`,
  storyId: "s1",
  role: "assistant",
  content,
  timestamp: new Date(Date.UTC(2026, 11, 13, 12, minute++)).toISOString(),
});

// Real replies from "Skipped a Grade", chapters III–IV (trimmed).
const skippedAGrade = [
  reply(`Narrator: *The late-afternoon chill hits immediately as they clear the high school's double exit doors.*
Jamie: *He pulls his jacket collar up.* "Eighty-two. Still hovering near the floor."
Mac: "Sounds good. Dad just subsidized the operation anyway, so you're flush."`),
  reply(`Mac: *He leans over Jamie's shoulder.* "No way. The salted caramel one?"
Mac: "Buy two if they have another. You bring that through the front door, you're basically an international hero."`),
  reply(`Mac: "Look at you, blowing ninety-seven percent of your weekly net worth on the small dictator."
Mac: "If she cries from joy, I'm taking partial credit for perimeter scouting."`),
  reply(`Jake: *He steps out from the kitchen entryway.* "The survivors return. Mac, did you have to carry him up the stoop?"
Mac: "Walked under his own power. He's at full tactical functionality."
Jamie: "Hey, Mom. Blood sugar's totally fine now."`),
  reply(`Jake: "Clearly, our field intelligence was compromised. Jamie possesses superior supply-chain connections."
Mac: "Excuse me, I provided armed transport through hostile territory."
Jake: "Mac has a point. Asset protection is forty percent of the operation."`),
  reply(`Amy: "Take the ten dollars, Jamie. You bought emergency rations for your sister; the family department reimburses field expenses."
Jake: *He pockets his phone, grinning.* "Official precinct protocol. Never let a good deed bankrupt the operative."`),
  reply(`Mac: "Hold on, I hear the sweet sound of municipal bailouts. Don't I get a logistics fee for walking three blocks with the payload?"
Ellie: *She slides her pencil case an inch further over her chocolate bar.* "Don't touch the perimeter, Mac."`),
];

describe("running bits", () => {
  it("only reads what characters say, not narration or actions", () => {
    expect(extractSpokenLines(skippedAGrade[0]!.content)).toEqual([
      { speaker: "Jamie", speech: "Eighty-two. Still hovering near the floor." },
      { speaker: "Mac", speech: "Sounds good. Dad just subsidized the operation anyway, so you're flush." },
    ]);
  });

  it("spots the tactical bit spreading through the Peralta family", () => {
    const [bit] = detectRunningBits(skippedAGrade);
    expect(bit!.label).toBe("tactical / military-ops jargon");
    expect(bit!.replies).toBeGreaterThanOrEqual(5);
    expect(bit!.speakers.map((s) => s.name)).toEqual(expect.arrayContaining(["Mac", "Jake", "Amy", "Ellie"]));
    const nudge = formatRunningBitsNudge(detectRunningBits(skippedAGrade));
    expect(nudge).toContain("tactical / military-ops jargon as a joke");
    expect(nudge).toContain("keep it to the one person it genuinely suits");
    expect(nudge).not.toContain('"the operation"');
    // With the index knowing it's Jake's bit, the nudge says so instead of guessing.
    const withIndex = formatRunningBitsNudge(detectRunningBits(skippedAGrade), [
      { id: "b1", name: "Tactical/cop-ops banter", aliases: [], owner: "Jake", spreadTo: ["Mac", "Amy", "Ellie"], description: "\"perimeter\", \"asset protection\"", status: "rest", developments: [], provenance: [], updatedAt: "" },
    ]);
    expect(withIndex).toContain("it's Jake's, used lightly; nobody else picks it up");
    expect(withIndex).not.toContain("already picked up by");
  });

  it("ignores jargon when the scene is literally about it", () => {
    const stakeout = Array.from({ length: 5 }, () =>
      reply(`Narrator: *The stakeout van smells of cold coffee; the suspect's door hasn't moved in an hour.*
Rosa: "Suspect's still inside."
Jake: "Copy that. Warrant comes through at six."`),
    );
    expect(detectRunningBits(stakeout).map((b) => b.label)).not.toContain("police-procedural jargon");
  });

  it("stays quiet for normal conversation", () => {
    const normal = Array.from({ length: 6 }, () => reply(`Mac: "Pass the ketchup."\nJamie: "Only if you stop hogging the remote."`));
    expect(detectRunningBits(normal)).toEqual([]);
    expect(formatRunningBitsNudge([], [])).toBe("");
  });

  it("includes bits the index recorded across chapters, with whose they are", () => {
    const nudge = formatRunningBitsNudge([], [
      { id: "b1", name: "Tactical/cop-ops banter", aliases: [], owner: "Jake", spreadTo: ["Mac", "Amy"], description: "\"perimeter\", \"asset protection\"", status: "rest", developments: [], provenance: [], updatedAt: "" },
      { id: "b2", name: "Noted bit", aliases: [], spreadTo: [], description: "", status: "noted", developments: [], provenance: [], updatedAt: "" },
    ]);
    expect(nudge).toContain("Tactical/cop-ops banter: Jake's bit, already picked up by Mac, Amy");
    expect(nudge).not.toContain("Noted bit");
  });

  it("keeps the gags Lyra wants kept, and never rests them", () => {
    const alexGag = {
      id: "g1",
      name: "The squad discusses Alex while he does something mundane",
      aliases: [],
      owner: "Alex",
      kind: "situational" as const,
      spreadTo: [],
      description: "Squad slag him off in the bullpen; cut to Alex calmly eating a sandwich",
      status: "keep" as const,
      developments: [],
      provenance: [],
      updatedAt: "",
    };
    const nudge = formatRunningBitsNudge([], [alexGag]);
    expect(nudge).toContain("Running gags worth keeping (the author likes these):");
    expect(nudge).toContain("The squad discusses Alex while he does something mundane (Alex's): Squad slag him off");
    expect(nudge).toContain("vary the details each time and don't force it");
    expect(nudge).not.toContain("to rest");

    // A kept verbal bit isn't rested even when the word scan sees it everywhere.
    const keptBanter = { ...alexGag, id: "g2", name: "Tactical/cop-ops banter", owner: "Jake", kind: "verbal" as const, description: '"perimeter"' };
    expect(formatRunningBitsNudge(detectRunningBits(skippedAGrade), [keptBanter])).not.toContain("tactical / military-ops jargon as a joke");
  });
});
