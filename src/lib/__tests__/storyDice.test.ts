import { describe, expect, it } from "vitest";
import {
  describeRoll,
  formatRollForStoryAI,
  heatPenalty,
  looksLikeAttempt,
  makeRoll,
  mentionsHeat,
  outcomeFor,
  parseDiceJudgement,
  parseHeatCheck,
  reconcileHeat,
  setHeat,
} from "../storyDice";

const seq = (...values: number[]) => {
  let i = 0;
  return () => values[i++ % values.length]!;
};

describe("dice", () => {
  it("maps totals to hit / mixed / miss", () => {
    expect(outcomeFor(12)).toBe("hit");
    expect(outcomeFor(10)).toBe("hit");
    expect(outcomeFor(9)).toBe("mixed");
    expect(outcomeFor(7)).toBe("mixed");
    expect(outcomeFor(6)).toBe("miss");
  });

  it("spots attempts and skips ordinary turns", () => {
    expect(looksLikeAttempt("He holds the cloner to the handle and tries to sniff the relay")).toBe(true);
    expect(looksLikeAttempt("I floor it and cut hard to the right")).toBe(true);
    expect(looksLikeAttempt("Tomàs makes a coffee and checks his bank balance")).toBe(false);
  });

  it("rolls 2d6 plus the bonus, with the heat penalty only for police matters", () => {
    // 0.5 -> 4, 0.99 -> 6
    const judgement = { risky: true, attempt: "Clone the fob", modifier: 2, reason: "His speciality", policeMatter: true };
    const roll = makeRoll(judgement, 4, false, "t", seq(0.5, 0.99));
    expect(roll.dice).toEqual([4, 6]);
    expect(roll.heatPenalty).toBe(1);
    expect(roll.total).toBe(11);
    expect(roll.outcome).toBe("hit");
    expect(describeRoll(roll)).toBe("4+6 +2 −1 heat = 11");
    const calm = makeRoll({ ...judgement, policeMatter: false }, 5, false, "t", seq(0, 0));
    expect(calm.heatPenalty).toBeUndefined();
    expect(calm.total).toBe(4);
    expect(calm.outcome).toBe("miss");
    expect(heatPenalty(2)).toBe(0);
    expect(heatPenalty(5)).toBe(2);
  });

  it("parses the judge and clamps the bonus", () => {
    const parsed = parseDiceJudgement('Here: {"risky": true, "attempt": "Outrun the cruiser", "modifier": 5, "reason": "Fast car", "policeMatter": true}');
    expect(parsed).toMatchObject({ risky: true, modifier: 2, policeMatter: true });
    expect(parseDiceJudgement("nope")).toBeNull();
  });

  it("tells the story AI the result is binding", () => {
    const roll = makeRoll({ risky: true, attempt: "Bluff the clerk", modifier: 0, reason: "", policeMatter: false }, 0, false, "t", seq(0, 0));
    const text = formatRollForStoryAI(roll);
    expect(text).toContain("MISS");
    expect(text).toContain("binding");
  });
});

describe("heat", () => {
  it("records changes and clamps to 0-5", () => {
    const up = setHeat(undefined, 7, "Chased", "story", "r1", "t");
    expect(up.level).toBe(5);
    expect(up.history[0]).toMatchObject({ from: 0, to: 5, messageId: "r1" });
    expect(setHeat(up, -3, "Hand", "manual").level).toBe(0);
  });

  it("undoes heat from a deleted or edited reply", () => {
    const heat = { ...setHeat(undefined, 2, "Chased", "story", "r1", "t"), processed: { r1: "hash-a" } };
    expect(reconcileHeat(heat, new Map([["r1", "hash-a"]])).changed).toBe(false);
    const gone = reconcileHeat(heat, new Map());
    expect(gone.heat.level).toBe(0);
    expect(gone.heat.history[0]!.undoneAt).toBeTruthy();
    expect(reconcileHeat(heat, new Map([["r1", "hash-b"]])).heat.level).toBe(0);
  });

  it("only checks replies that mention police or crime", () => {
    expect(mentionsHeat("A VCPD cruiser hits its siren")).toBe(true);
    expect(mentionsHeat("He pulls into the Pay 'n' Spray")).toBe(true);
    expect(mentionsHeat("He makes pasta and watches TV")).toBe(false);
    expect(parseHeatCheck('{"change": 2, "reason": "Chased"}')).toEqual({ change: 2, reason: "Chased" });
  });
});

describe("money fixes", () => {
  it("notices spelled-out amounts in first-person turns and lists usual prices", async () => {
    const { mentionsMoney, buildMoneyExtractionPrompt, createMoneyState, formatMoneyForPrompt } = await import("../storyMoney");
    expect(mentionsMoney("*I check my phone, the fully eighty-five hundred lands.*")).toBe(true);
    const state = { ...createMoneyState("Tomàs", "$"), prices: [{ id: "p1", label: "Pay 'n' Spray", amount: 150 }] };
    const prompt = buildMoneyExtractionPrompt(state, { message: { id: "r", storyId: "s", role: "assistant", content: "The Comet rolls out midnight blue.", timestamp: "t" }, turnText: "Director: Tomàs resprays the car" }, new Set());
    expect(prompt.user).toContain("- Pay 'n' Spray: $150");
    expect(prompt.system).toContain("charge the usual price");
    expect(prompt.system).toContain("The player's own turn counts");
    expect(formatMoneyForPrompt(state)).toContain("Pay 'n' Spray: $150");
  });
});
