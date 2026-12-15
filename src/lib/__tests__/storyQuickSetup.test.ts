import { describe, expect, it } from "vitest";
import { buildQuickSetupPrompt, isQuickSetupEmpty, parseQuickSetup, quickSetupIndexEntries, quickSetupMoneyState } from "../storyQuickSetup";

const raw = {
  locations: [
    { name: "Jamie's Apartment", kind: "home", description: "1-bed in Prospect Heights", associations: ["Jamie lives here"], rooms: [{ name: "Bedroom", description: "Gaming PC", owner: "Jamie" }, { name: "" }] },
    { name: "" },
  ],
  items: [{ name: "Jamie's Car", owner: "Jamie", description: "Grey 2022 Mazda3", whereabouts: "In the garage" }],
  money: {
    currencySymbol: "$",
    wallets: [{ name: "Jamie", balance: "2,400", isPlayer: true }, { name: "Rosa", balance: 500 }],
    recurring: [{ wallet: "Jamie", label: "Rent", amount: -1800 }, { wallet: "Rosa", label: "Wages", amount: 1950 }, { label: "Nothing", amount: 0 }],
    prices: [{ label: "Bodega coffee", amount: -3.5 }],
  },
};

describe("quick setup", () => {
  it("reads places, belongings and money, skipping blanks", () => {
    const draft = parseQuickSetup(raw);
    expect(draft.locations).toHaveLength(1);
    expect(draft.locations[0]!.rooms).toEqual([{ name: "Bedroom", description: "Gaming PC", owner: "Jamie" }]);
    expect(draft.items[0]).toMatchObject({ name: "Jamie's Car", whereabouts: "In the garage", keep: true });
    expect(draft.money?.wallets[0]).toEqual({ name: "Jamie", balance: 2400, isPlayer: true });
    expect(draft.money?.recurring).toHaveLength(2);
    expect(draft.money?.prices[0]!.amount).toBe(3.5);
    expect(isQuickSetupEmpty(parseQuickSetup({ money: null }))).toBe(true);
  });

  it("saves kept places and belongings pinned, and leaves unticked ones out", () => {
    const draft = parseQuickSetup(raw);
    draft.items[0]!.keep = false;
    const { locations, items } = quickSetupIndexEntries(draft);
    expect(items).toHaveLength(0);
    expect(locations[0]).toMatchObject({ name: "Jamie's Apartment", pinned: true, status: "current" });
    expect(locations[0]!.rooms![0]).toMatchObject({ name: "Bedroom", owner: "Jamie", pinned: true });
  });

  it("builds a money setup with the player's wallet first and payments on the right wallets", () => {
    const money = quickSetupMoneyState(parseQuickSetup(raw), "Jamie")!;
    expect(money.enabled).toBe(true);
    expect(money.currencySymbol).toBe("$");
    expect(money.wallets.map((w) => [w.name, w.balance, Boolean(w.isPlayer)])).toEqual([["Jamie", 2400, true], ["Rosa", 500, false]]);
    expect(money.recurring.find((r) => r.label === "Wages")!.walletId).toBe(money.wallets[1]!.id);
    expect(money.prices).toHaveLength(1);
    const unticked = parseQuickSetup(raw);
    unticked.money!.keep = false;
    expect(quickSetupMoneyState(unticked, "Jamie")).toBeNull();
  });

  it("names the player and the note in the prompt", () => {
    const prompt = buildQuickSetupPrompt({ playerName: "Jamie", otherNames: ["Rosa"], note: "Grey Mazda3." });
    expect(prompt.user).toContain("Player character: Jamie");
    expect(prompt.user).toContain("Rosa");
    expect(prompt.user).toContain("Grey Mazda3.");
  });
});
