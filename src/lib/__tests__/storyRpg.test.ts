import { describe, expect, it } from "vitest";
import type { StoryExperiments, StoryIndexHealth, StoryRpgState } from "../../types/models";
import {
  applyBoost,
  applyMechanics,
  buildMechanicsCheckPrompt,
  carryRpgIntoSequel,
  createMember,
  createRpgState,
  effectiveMax,
  formatRpgForStoryAI,
  levelForXp,
  mentionsMechanics,
  parseMechanicsCheck,
  parseQuickSetupRpg,
  partyBelongings,
  quickSetupRpgState,
  reconcileRpg,
  recordRpgChange,
  remapRpgForBranch,
  restChanges,
  rollBonuses,
  rollDamage,
  undoRpgEntry,
  unspentBoosts,
  xpForLevel,
} from "../storyRpg";

const now = "2026-12-15T00:00:00.000Z";
const ALL: StoryExperiments = { sheet: true, resources: true, inventory: true };

function fantasy(): StoryRpgState {
  const state = createRpgState("fantasy", "Jamie", now);
  const player = state.party[0]!;
  player.attributes.Strength = 2;
  player.skills["One-Handed"] = 1;
  player.inventory = [
    { id: "potion", name: "Healing potion", quantity: 2, category: "consumable", effect: [{ resource: "health", amount: 25 }] },
    { id: "sword", name: "Iron sword", quantity: 1, category: "weapon", equipped: true, bonus: { stat: "One-Handed", amount: 1 } },
    { id: "armour", name: "Iron armour", quantity: 1, category: "armour", equipped: true, armour: 5 },
    { id: "spare", name: "Spare shield", quantity: 1, category: "armour", armour: 9, container: "Chest at home", equipped: true },
  ];
  player.resources.health = { current: 50, max: 100 };
  return state;
}
const player = (state: StoryRpgState) => state.party[0]!;

describe("setting up", () => {
  it("templates give the player attributes at 0 and full resources", () => {
    const state = createRpgState("modern", "Tomàs", now);
    expect(state.attributes).toEqual(["Fitness", "Reflexes", "Smarts", "Nerve", "Charm"]);
    expect(player(state)).toMatchObject({ name: "Tomàs", isPlayer: true, xp: 0, attributes: { Fitness: 0 } });
    expect(Object.keys(player(state).resources)).toEqual(["health", "stamina"]);
    expect(createRpgState("nonsense", "X", now).template).toBe("blank");
  });
});

describe("changes and undo", () => {
  it("items stack, run out and come back exactly when undone", () => {
    let state = fantasy();
    const potion = player(state).inventory[0]!;
    state = recordRpgChange(state, { memberId: player(state).id, reason: "Drank", source: "story", messageId: "m1", item: { snapshot: potion, delta: -2 } }, now);
    expect(player(state).inventory.find((i) => i.id === "potion")).toBeUndefined();
    state = undoRpgEntry(state, state.history[0]!.id, now);
    expect(player(state).inventory.find((i) => i.id === "potion")).toMatchObject({ quantity: 2, effect: [{ resource: "health", amount: 25 }] });
  });

  it("resources clamp, and undo takes back only what actually applied", () => {
    let state = fantasy();
    state = recordRpgChange(state, { memberId: player(state).id, reason: "Big heal", source: "story", messageId: "m1", resource: { key: "health", delta: 80 } }, now);
    expect(player(state).resources.health!.current).toBe(100);
    expect(state.history[0]!.resource!.delta).toBe(50);
    state = undoRpgEntry(state, state.history[0]!.id, now);
    expect(player(state).resources.health!.current).toBe(50);
    // A change that does nothing isn't recorded.
    const full = recordRpgChange(createRpgState("fantasy", "J", now), { memberId: "x", reason: "", source: "story", resource: { key: "health", delta: 10 } }, now);
    expect(full.history).toHaveLength(0);
  });

  it("deleting a turn undoes its changes; editing or regenerating undoes the mechanics but keeps roll damage", () => {
    let state = fantasy();
    const id = player(state).id;
    state = recordRpgChange(state, { memberId: id, reason: "Hit", source: "roll", messageId: "turn", resource: { key: "health", delta: -10 } }, now);
    state = recordRpgChange(state, { memberId: id, reason: "Found", source: "story", messageId: "reply", item: { snapshot: { id: "ingot", name: "Iron ingot", quantity: 0, category: "material" }, delta: 3 } }, now);
    state = { ...state, processed: { reply: "h1" } };
    // Reply regenerated: the ingots go, the roll damage on the turn stays, and the reply is checked again.
    let result = reconcileRpg(state, new Map([["turn", "t"], ["reply", "h2"]]), now);
    expect(player(result.state).inventory.some((i) => i.name === "Iron ingot")).toBe(false);
    expect(player(result.state).resources.health!.current).toBe(40);
    expect(result.state.processed.reply).toBeUndefined();
    // Turn deleted: its damage goes too.
    result = reconcileRpg(result.state, new Map(), now);
    expect(player(result.state).resources.health!.current).toBe(50);
    // Nothing changed: nothing happens.
    expect(reconcileRpg(fantasy(), new Map(), now).changed).toBe(false);
  });
});

describe("levels", () => {
  it("XP sets the level, health grows with it, and boosts are picked", () => {
    expect([xpForLevel(2), xpForLevel(3), xpForLevel(4)]).toEqual([100, 300, 600]);
    expect([levelForXp(99), levelForXp(100), levelForXp(650)]).toEqual([1, 2, 4]);
    let state = fantasy();
    state = recordRpgChange(state, { memberId: player(state).id, reason: "Quest", source: "story", messageId: "m1", xp: 300 }, now);
    expect(levelForXp(player(state).xp)).toBe(3);
    expect(effectiveMax(player(state), "health")).toBe(110);
    expect(unspentBoosts(player(state))).toBe(2);
    state = applyBoost(state, player(state).id, "Strength");
    state = applyBoost(state, player(state).id, "Sneak");
    expect(player(state).attributes.Strength).toBe(3);
    expect(player(state).skills.Sneak).toBe(1);
    expect(unspentBoosts(player(state))).toBe(0);
    expect(applyBoost(state, player(state).id, "Strength")).toBe(state);
  });
});

describe("dice", () => {
  it("the bonus is attribute + skill + equipped gear + health modifiers, worked out not guessed", () => {
    const state = fantasy();
    const health = [{ id: "h", person: "Jamie", name: "Exhausted", aliases: [], kind: "condition", description: "", status: "active", rollModifier: -1, readings: [], developments: [], provenance: [], updatedAt: now } as unknown as StoryIndexHealth];
    const bonuses = rollBonuses(state, player(state), { attribute: "strength", skill: "One-Handed" }, health);
    expect(bonuses).toEqual([
      { label: "Strength", amount: 2 },
      { label: "One-Handed", amount: 1 },
      { label: "Iron sword", amount: 1 },
      { label: "Exhausted", amount: -1 },
    ]);
    // Gear in a chest doesn't count.
    expect(rollBonuses(state, player(state), { skill: "Block" })).toEqual([{ label: "Block", amount: 0 }]);
  });

  it("damage is set by the roll and softened by worn armour", () => {
    const member = player(fantasy());
    expect(rollDamage(member, "hit", "heavy")).toBeNull();
    expect(rollDamage(member, "miss", "none")).toBeNull();
    expect(rollDamage(member, "mixed", "heavy")).toEqual({ amount: 5, armour: 5 }); // 10% of 100, −5 armour
    expect(rollDamage(member, "miss", "heavy")).toEqual({ amount: 20, armour: 5 });
    expect(rollDamage(member, "miss", "severe")).toEqual({ amount: 35, armour: 5 });
  });
});

describe("the mechanics check", () => {
  it("only exchanges with item, health or quest words cost a call", () => {
    expect(mentionsMechanics("I take a healing potion from my satchel and drink it.")).toBe(true);
    expect(mentionsMechanics("Rosa rolls her eyes. \"Sure.\"")).toBe(false);
  });

  it("drinking a potion uses one and heals by its saved effect; finds add up; unknown things are ignored", () => {
    const state = fantasy();
    const raw = {
      use: [{ member: "Jamie", itemId: "potion", quantity: 1 }, { itemId: "nope" }],
      items: [
        { member: "Jamie", change: "add", name: "Iron ingot", quantity: 3, category: "material" },
        { member: "Jamie", change: "remove", name: "Dragon egg" },
        { member: "Stranger", change: "add", name: "Coin" },
      ],
      resources: [{ member: "Jamie", resource: "magicka", amount: -20, reason: "Cast a fireball" }],
      xp: [{ member: "Jamie", size: "medium", reason: "Cleared the camp" }],
      rest: { kind: "none" },
    };
    const { state: next, summary } = applyMechanics(state, parseMechanicsCheck(raw), { messageId: "reply", experiments: ALL, now });
    const p = player(next);
    expect(p.inventory.find((i) => i.id === "potion")!.quantity).toBe(1);
    expect(p.resources.health!.current).toBe(75);
    expect(p.inventory.find((i) => i.name === "Iron ingot")).toMatchObject({ quantity: 3, category: "material" });
    expect(p.resources.magicka!.current).toBe(80);
    expect(p.xp).toBe(25);
    expect(summary).toContain("Jamie used Healing potion");
    expect(next.history.every((entry) => entry.messageId === "reply")).toBe(true);
    // Switched-off systems are left alone.
    const itemsOnly = applyMechanics(state, parseMechanicsCheck(raw), { messageId: "reply", experiments: { inventory: true }, now });
    expect(player(itemsOnly.state).resources.health!.current).toBe(50);
    expect(player(itemsOnly.state).xp).toBe(0);
  });

  it("a full rest refills stamina and magicka and gives back half of max health", () => {
    let state = fantasy();
    const id = player(state).id;
    state = recordRpgChange(state, { memberId: id, reason: "Ran", source: "manual", resource: { key: "stamina", delta: -60 } }, now);
    expect(restChanges(state, player(state), "full")).toEqual([{ key: "health", delta: 50 }, { key: "stamina", delta: 60 }]);
    expect(restChanges(state, player(state), "short")).toEqual([{ key: "stamina", delta: 50 }]);
  });

  it("the check prompt and the AI's block only cover switched-on systems", () => {
    const state = fantasy();
    const prompt = buildMechanicsCheckPrompt({ state, experiments: { inventory: true }, turn: "", reply: "x", rolled: false });
    expect(prompt.system).toContain('"use"');
    expect(prompt.system).not.toContain('"xp"');
    expect(prompt.user).toContain("[potion] Healing potion ×2");
    const block = formatRpgForStoryAI(state, ALL);
    expect(block).toContain("Jamie (player character), level 1:");
    expect(block).toContain("Health 50/100");
    expect(block).toContain("Carrying: Healing potion ×2, Iron sword (equipped)");
    expect(block).toContain("In Chest at home: Spare shield");
    expect(block).toContain("coming up empty");
  });
});

describe("quick setup, belongings, branches and sequels", () => {
  it("quick setup builds the party with stats, resources and gear", () => {
    const setup = parseQuickSetupRpg({
      template: "fantasy",
      party: [
        { name: "Jamie", attributes: { Strength: 2, Agility: 1 }, skills: { Archery: 2 }, resources: { Health: 120 }, inventory: [{ name: "Hunting bow", category: "weapon", equipped: true, bonus: { stat: "Archery", amount: 1 } }, { name: "Arrows", quantity: 20 }] },
        { name: "Lydia", attributes: { Endurance: 2 }, inventory: [{ name: "Steel armor", category: "armor", equipped: true, armour: 6 }] },
      ],
    })!;
    const state = quickSetupRpgState(setup, "Jamie", now);
    expect(state.party.map((m) => [m.name, Boolean(m.isPlayer)])).toEqual([["Jamie", true], ["Lydia", false]]);
    expect(player(state).resources.health).toEqual({ current: 120, max: 120 });
    expect(player(state).attributes).toMatchObject({ Strength: 2, Agility: 1, Endurance: 0 });
    expect(player(state).inventory[1]).toMatchObject({ name: "Arrows", quantity: 20, category: "misc" });
    expect(state.party[1]!.inventory[0]).toMatchObject({ category: "armour", armour: 6, equipped: true });
    expect(parseQuickSetupRpg({ party: [] })).toBeNull();
  });

  it("offers the party's carried belongings to move into the inventory", () => {
    const state = fantasy();
    state.party.push(createMember(state, "Lydia"));
    const belonging = (name: string, owner: string, status: "current" | "gone" = "current") => ({ id: name, name, owner, aliases: [], description: "", status, developments: [], provenance: [], updatedAt: now });
    expect(partyBelongings(state, [belonging("Amulet", "Jamie"), belonging("Shield", "Lydia Ironside"), belonging("Cart", "Farengar"), belonging("Old ring", "Jamie", "gone")]).map((b) => b.name)).toEqual(["Amulet", "Shield"]);
  });

  it("branches keep changes from before the cut; sequels keep the party with a fresh history", () => {
    let state = fantasy();
    const id = player(state).id;
    state = recordRpgChange(state, { memberId: id, reason: "a", source: "story", messageId: "m1", xp: 10 }, now);
    state = recordRpgChange(state, { memberId: id, reason: "b", source: "story", messageId: "m2", xp: 20 }, now);
    const branched = remapRpgForBranch({ ...state, processed: { m1: "x", m2: "y" } }, new Map([["m1", "b1"]]), now);
    expect(player(branched).xp).toBe(10);
    expect(branched.history.map((e) => e.messageId)).toEqual(["b1"]);
    expect(branched.processed).toEqual({ b1: "x" });
    const sequel = carryRpgIntoSequel(state, now);
    expect(sequel.history).toEqual([]);
    expect(player(sequel).xp).toBe(30);
  });
});

describe("joins with dice, quick setup and the indexer", () => {
  it("with a sheet the roll bonus is the worked-out stats plus at most ±1 for the situation", async () => {
    const { makeRoll, describeRoll, formatRollForStoryAI } = await import("../storyDice");
    const judgement = { risky: true, attempt: "Force the door", modifier: 2, reason: "", policeMatter: false, attribute: "Strength", skill: "Athletics", danger: "heavy" as const };
    const roll = makeRoll(judgement, undefined, false, now, () => 0.5, [{ label: "Strength", amount: 2 }, { label: "Athletics", amount: 1 }]);
    expect(roll.dice).toEqual([4, 4]);
    expect(roll.bonuses).toEqual([{ label: "Strength", amount: 2 }, { label: "Athletics", amount: 1 }, { label: "Situation", amount: 1 }]);
    expect(roll.total).toBe(12);
    expect(describeRoll(roll)).toBe("4+4 +2 Strength +1 Athletics +1 Situation = 12");
    expect(formatRollForStoryAI({ ...roll, outcome: "miss", damage: { amount: 20, armour: 5 } })).toContain("they took a heavy hit (20 health, armour took 5)");
  });

  it("without a sheet, dice work exactly as before", async () => {
    const { makeRoll, buildDiceJudgePrompt } = await import("../storyDice");
    const roll = makeRoll({ risky: true, attempt: "Pick the lock", modifier: 2, reason: "His speciality", policeMatter: false }, undefined, false, now, () => 0.5);
    expect(roll.modifier).toBe(2);
    expect(roll.total).toBe(10);
    expect(roll.bonuses).toBeUndefined();
    expect(roll.damage).toBeUndefined();
    const plain = buildDiceJudgePrompt({ characterName: "J", characterSheet: "", recentStory: "", turn: "x", forced: false });
    expect(plain.user).toContain("modifier from -2 to +2");
    expect(plain.user).not.toContain("danger");
    const withSheet = buildDiceJudgePrompt({ characterName: "J", characterSheet: "", recentStory: "", turn: "x", forced: false, sheet: { attributes: ["Strength"], skills: ["Sneak"] }, askDanger: true });
    expect(withSheet.user).toContain("one of: Strength");
    expect(withSheet.user).toContain('"danger"');
  });

  it("quick setup reads the party, and keeps their gear out of Belongings", async () => {
    const { parseQuickSetup } = await import("../storyQuickSetup");
    const draft = parseQuickSetup({
      items: [{ name: "Whiterun gate key", owner: "Lydia" }],
      rpg: { template: "fantasy", party: [{ name: "Jamie", attributes: { Strength: 2 }, inventory: [{ name: "Healing potion", quantity: 3, category: "consumable", effect: [{ resource: "health", amount: 25 }] }] }] },
    });
    expect(draft.rpg).toMatchObject({ template: "fantasy", keep: true });
    expect(draft.rpg!.party[0]!.inventory[0]).toMatchObject({ name: "Healing potion", quantity: 3 });
    expect(parseQuickSetup({}).rpg).toBeNull();
  });

  it("the indexer is told to leave the party's things to the inventory, only when Inventory is on", async () => {
    const { buildSystemsPromptSections } = await import("../storySystems");
    expect(buildSystemsPromptSections({ inventory: true }, null, ["Jamie", "Lydia"]).guidance.join("\n")).toContain("The party (Jamie, Lydia)");
    expect(buildSystemsPromptSections({ bets: true }, null, ["Jamie"]).guidance.join("\n")).not.toContain("Inventory");
  });
});
