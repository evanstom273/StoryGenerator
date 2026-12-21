import { describe, expect, it } from "vitest";
import {
  cloneSetup,
  duplicateSetupTemplate,
  emptySetup,
  findSetupConflicts,
  keptSetup,
  mergeSetup,
  newSetupTemplate,
  pickSections,
  setupFromStory,
  setupSections,
} from "../setupTemplates";
import type { QuickSetupDraft } from "../storyQuickSetup";
import type { Story, StoryIndex } from "../../types/models";

const house = (rooms: string[], description = "Three floors in Park Slope"): QuickSetupDraft["locations"][number] => ({
  name: "The Peralta house",
  kind: "home",
  description,
  associations: ["The Peraltas live here"],
  rooms: rooms.map((name) => ({ name, description: "" })),
  keep: true,
});

const home: QuickSetupDraft = {
  ...emptySetup(),
  locations: [house(["Kitchen", "Jamie's room"])],
  items: [{ name: "Jake's Camry", owner: "Jake", description: "2019, grey", keep: true }],
};
const finances: QuickSetupDraft = {
  ...emptySetup(),
  money: {
    currencySymbol: "$",
    wallets: [{ name: "Jamie", balance: 200, isPlayer: true }],
    recurring: [{ wallet: "Jamie", label: "Allowance", amount: 20, schedule: { kind: "weekly", weekday: 4, everyWeeks: 1 } }],
    prices: [{ label: "Pizza", amount: 18 }],
    keep: true,
  },
  start: { weekday: 0, keep: true },
};

describe("setup templates", () => {
  it("lists, picks and keeps sections", () => {
    const both = mergeSetup(home, finances).setup;
    expect(setupSections(both)).toEqual(["locations", "items", "money", "start"]);
    const houseOnly = pickSections(both, ["locations", "items"]);
    expect(setupSections(houseOnly)).toEqual(["locations", "items"]);
    const unticked = cloneSetup(both);
    unticked.items[0]!.keep = false;
    unticked.money!.keep = false;
    expect(setupSections(keptSetup(unticked))).toEqual(["locations", "start"]);
  });

  it("combines templates without clashes and copies rather than links", () => {
    const merged = mergeSetup(home, finances);
    expect(findSetupConflicts(home, finances)).toEqual([]);
    merged.setup.locations[0]!.name = "Changed";
    expect(home.locations[0]!.name).toBe("The Peralta house");
  });

  it("keeps what's there unless told otherwise, and can add missing rooms", () => {
    const bigger: QuickSetupDraft = { ...emptySetup(), locations: [house(["Kitchen", "Basement workshop"], "Bigger now")] };
    const conflicts = findSetupConflicts(home, bigger);
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0]!.choices).toEqual(["current", "new", "rooms"]);
    expect(mergeSetup(home, bigger).setup.locations[0]!.description).toBe("Three floors in Park Slope");
    expect(mergeSetup(home, bigger, { [conflicts[0]!.key]: "new" }).setup.locations[0]!.description).toBe("Bigger now");
    const rooms = mergeSetup(home, bigger, { [conflicts[0]!.key]: "rooms" }).setup.locations[0]!;
    expect(rooms.description).toBe("Three floors in Park Slope");
    expect(rooms.rooms.map((r) => r.name)).toEqual(["Kitchen", "Jamie's room", "Basement workshop"]);
    expect(findSetupConflicts(home, cloneSetup(home))).toEqual([]);
  });

  it("matches wallets, payments and prices, and keeps the first currency", () => {
    const other: QuickSetupDraft = {
      ...emptySetup(),
      money: {
        currencySymbol: "£",
        wallets: [{ name: "Jamie Peralta", balance: 900, isPlayer: true }, { name: "Savings", balance: 50, isPlayer: false }],
        recurring: [{ wallet: "Jamie", label: "allowance", amount: 30 }],
        prices: [{ label: "Pizza", amount: 18 }],
        keep: true,
      },
    };
    const conflicts = findSetupConflicts(finances, other);
    expect(conflicts.map((c) => c.key)).toEqual(["wallet:@player", "payment:jamie|allowance"]);
    const { setup, notes } = mergeSetup(finances, other, { "wallet:@player": "new" });
    expect(setup.money!.currencySymbol).toBe("$");
    expect(notes[0]).toContain("Kept $");
    expect(setup.money!.wallets.map((w) => `${w.name} ${w.balance}`)).toEqual(["Jamie Peralta 900", "Savings 50"]);
    expect(setup.money!.recurring).toHaveLength(1);
    expect(setup.money!.recurring[0]!.amount).toBe(20);
  });

  it("names duplicates and saves only what's ticked", () => {
    const template = newSetupTemplate("Home", { ...home, items: [{ ...home.items[0]!, keep: false }] });
    expect(template.setup.items).toEqual([]);
    expect(duplicateSetupTemplate(template, ["Home", "Home (copy)"]).name).toBe("Home (copy 2)");
  });

  it("takes a story's facts without its history", () => {
    const NOW = "2026-12-21T10:00:00.000Z";
    const story = {
      id: "s1", title: "At Home", universeId: "b99", playerCharacterId: "p1", currentSummary: "", createdAt: NOW, updatedAt: NOW,
      money: {
        enabled: true, enabledAt: NOW, currencySymbol: "$",
        wallets: [{ id: "w1", name: "Jamie", balance: 140, isPlayer: true }, { id: "w2", name: "Savings", balance: 10 }],
        ledger: [{ id: "e1", walletId: "w1", amount: -60, balanceAfter: 140, reason: "Pizza night", source: "story", at: NOW }],
        recurring: [{ id: "r1", walletId: "w1", toWalletId: "w2", label: "Saving", amount: -5 }],
        prices: [], pending: [], processed: {},
      },
    } as unknown as Story;
    const index = {
      storyId: "s1", indexedMessageCount: 10, updatedAt: NOW, chapterSummaries: [{ chapterLabel: "Chapter I", summary: "Stuff" }], characters: [], relationships: [],
      locations: [
        { id: "l1", name: "The Peralta house", aliases: [], description: "Home", associations: [], status: "current", developments: ["Painted"], provenance: [], moments: ["Jamie came out here"], rooms: [{ id: "r", name: "Kitchen", aliases: [], description: "Big", moments: ["Breakfast chaos"], developments: [], provenance: [], updatedAt: NOW }], updatedAt: NOW },
        { id: "l2", name: "Old flat", aliases: [], description: "", associations: [], status: "former", developments: [], provenance: [], updatedAt: NOW },
      ],
      items: [{ id: "i1", name: "Guitar", aliases: [], description: "Red", owner: "Jamie", status: "current", developments: ["Broke a string"], provenance: [], updatedAt: NOW }],
    } as unknown as StoryIndex;
    const setup = setupFromStory(story, index);
    expect(setup.locations).toHaveLength(1);
    expect(JSON.stringify(setup)).not.toMatch(/came out|Breakfast chaos|Painted|Broke a string|Pizza night/);
    expect(setup.locations[0]!.rooms).toEqual([{ name: "Kitchen", description: "Big" }]);
    expect(setup.money!.wallets).toEqual([{ name: "Jamie", balance: 140, isPlayer: true }, { name: "Savings", balance: 10, isPlayer: false }]);
    expect(setup.money!.recurring[0]).toEqual({ wallet: "Jamie", label: "Saving", amount: -5, to: "Savings" });
  });
});
