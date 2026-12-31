import { describe, expect, it } from "vitest";
import { buildQuickSetupPrompt, isQuickSetupEmpty, parseQuickSetup, parseQuickSetupReply, quickSetupIndexEntries, quickSetupMoneyState } from "../storyQuickSetup";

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

  it("reads a reply with fences or a stray speech mark, and refuses half a setup", () => {
    expect(parseQuickSetupReply("```json\n" + JSON.stringify(raw) + "\n```").items).toHaveLength(1);
    expect(parseQuickSetupReply('{"items":[{"name":"Sign","description":"Says "Keep out" in red"}]}').items[0]!.description).toBe('Says "Keep out" in red');
    expect(() => parseQuickSetupReply(JSON.stringify(raw), true)).toThrow("too long");
    expect(() => parseQuickSetupReply(JSON.stringify(raw).slice(0, 200))).toThrow("garbled");
  });

  it("keeps every room, belonging and price of a very big setup", () => {
    const many = <T,>(n: number, make: (i: number) => T) => Array.from({ length: n }, (_, i) => make(i));
    const draft = parseQuickSetupReply(JSON.stringify({
      locations: [{ name: "Big House", description: "Huge", rooms: many(60, (i) => ({ name: `Room ${i}`, description: "A room" })) }],
      items: many(40, (i) => ({ name: `Thing ${i}`, description: "A thing" })),
      money: { wallets: [{ name: "Owner", balance: "$10,000,000,000", isPlayer: true }], prices: many(90, (i) => ({ label: `Price ${i}`, amount: i + 1 })) },
      start: { weekday: "Saturday", date: "2026-06-27" },
    }));
    const { locations, items } = quickSetupIndexEntries(draft);
    expect(locations[0]!.rooms).toHaveLength(60);
    expect(items).toHaveLength(40);
    const money = quickSetupMoneyState(draft, "Owner")!;
    expect(money.prices).toHaveLength(90);
    expect(money.wallets[0]!.balance).toBe(10_000_000_000);
    expect(draft.start).toBeTruthy();
  });

  it("pays a transfer to the right wallet when names are shortened", () => {
    const setup = (wallets: object[], to: string, from = "Household Funds") =>
      quickSetupMoneyState(parseQuickSetup({ money: { wallets, recurring: [{ wallet: from, to, label: "Allowance", amount: -50 }] } }), "Theo Marsh")!;
    const house = { name: "Household Funds", balance: 900 };
    const names = (state: ReturnType<typeof setup>) => {
      const name = (id?: string) => state.wallets.find((w) => w.id === id)?.name;
      return [name(state.recurring[0]!.walletId), name(state.recurring[0]!.toWalletId)];
    };
    expect(names(setup([{ name: "Theo Marsh", balance: 5, isPlayer: true }, house], "Theo"))).toEqual(["Household Funds", "Theo Marsh"]);
    expect(names(setup([{ name: "Theo", balance: 5, isPlayer: true }, house], "Theo"))).toEqual(["Household Funds", "Theo Marsh"]);
    expect(names(setup([{ name: "Me", balance: 5, isPlayer: true }, house], "Me"))).toEqual(["Household Funds", "Theo Marsh"]);
    expect(names(setup([house, { name: "Nora", balance: 5 }], "Nora Marsh", "Household"))).toEqual(["Household Funds", "Nora"]);
    // Two people it could be, or somebody with no wallet: no guess.
    expect(names(setup([house, { name: "Sam Hill", balance: 1 }, { name: "Sam Reed", balance: 1 }], "Sam"))[1]).toBeUndefined();
    expect(names(setup([house], "The landlord"))[1]).toBeUndefined();
  });

  it("keeps the floor a room is on", () => {
    const rooms = parseQuickSetup({ locations: [{ name: "House", rooms: [
      { name: "Cinema", floor: "second floor", description: "Home cinema." },
      { name: "Cellar", floor: "Basement" },
      { name: "Den", floor: "Ground floor", description: "On the ground floor, by the stairs." },
      { name: "Hall", description: "Main entrance." },
    ] }] }).locations[0]!.rooms;
    expect(rooms.map((r) => r.description)).toEqual(["Second floor. Home cinema.", "Basement.", "On the ground floor, by the stairs.", "Main entrance."]);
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

describe("transfers", () => {
  it("quick setup keeps a transfer as one payment between two wallets, and paying it moves the money", async () => {
    const { payRecurring, buildPaydayNote } = await import("../storyMoney");
    const draft = parseQuickSetup({
      money: {
        currencySymbol: "$",
        wallets: [{ name: "Jamie", balance: 1000, isPlayer: true }, { name: "Joint savings", balance: 5000 }],
        recurring: [{ wallet: "Jamie", to: "Joint savings", label: "Savings transfer", amount: 750 }],
      },
    });
    const money = quickSetupMoneyState(draft, "Jamie")!;
    expect(money.recurring).toHaveLength(1);
    const transfer = money.recurring[0]!;
    expect(transfer).toMatchObject({ walletId: money.wallets[0]!.id, toWalletId: money.wallets[1]!.id, amount: -750 });

    const paid = payRecurring(money, transfer.id, { source: "payday", messageId: "note" });
    expect(paid.wallets.map((w) => w.balance)).toEqual([250, 5750]);
    expect(paid.ledger.filter((e) => e.recurringId === transfer.id)).toHaveLength(2);
    expect(buildPaydayNote(paid, transfer)).toContain("moved from Jamie to Joint savings");
  });
});
