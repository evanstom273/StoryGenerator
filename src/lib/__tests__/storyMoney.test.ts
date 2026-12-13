import { describe, expect, it } from "vitest";
import {
  CURRENCY_PRESETS,
  applyEntry,
  describeExchange,
  parseMoneyAmount,
  applyMoneyExtraction,
  buildMoneyExtractionPrompt,
  buildPaydayNote,
  carryMoneyIntoSequel,
  createMoneyState,
  findMoneyCandidates,
  formatMoney,
  formatMoneyForPrompt,
  markProcessed,
  mentionsMoney,
  paidRecently,
  parseMoneyExtraction,
  payRecurring,
  reconcileMoneyWithMessages,
  remapMoneyForBranch,
  setWalletBalance,
  turnMentionsAmount,
  undoEntry,
} from "../storyMoney";
import type { StoryMessage, StoryMoneyState } from "../../types/models";

const T0 = "2026-12-13T10:00:00.000Z";
const at = (minutes: number) => new Date(Date.parse(T0) + minutes * 60_000).toISOString();

function msg(id: string, role: StoryMessage["role"], content: string, minute: number, extra: Partial<StoryMessage> = {}): StoryMessage {
  return { id, storyId: "s1", role, content, timestamp: at(minute), ...extra };
}

function baseState(): StoryMoneyState {
  let state = createMoneyState("Jamie", "£", T0);
  state = setWalletBalance(state, state.wallets[0]!.id, 40, T0);
  state = { ...state, wallets: [...state.wallets, { id: "w-family", name: "Family joint account", balance: 2000 }] };
  state = { ...state, recurring: [{ id: "r-allowance", walletId: state.wallets[0]!.id, label: "Allowance", amount: 20 }] };
  return state;
}

const jamie = (state: StoryMoneyState) => state.wallets[0]!;

describe("story money", () => {
  it("formats money like a person would write it", () => {
    expect(formatMoney(40, "£")).toBe("£40");
    expect(formatMoney(8.5, "£")).toBe("£8.50");
    expect(formatMoney(-3.2, "$")).toBe("−$3.20");
    expect(formatMoney(20, "£", { signed: true })).toBe("+£20");
    expect(formatMoney(1234.5, "£")).toBe("£1,234.50");
  });

  it("applies and undoes ledger entries", () => {
    let state = baseState();
    state = applyEntry(state, { walletId: jamie(state).id, amount: -8.5, reason: "Pizza", source: "story", messageId: "a1" }, T0);
    expect(jamie(state).balance).toBe(31.5);
    expect(state.ledger[0]).toMatchObject({ amount: -8.5, balanceAfter: 31.5, reason: "Pizza" });
    state = undoEntry(state, state.ledger[0]!.id, T0);
    expect(jamie(state).balance).toBe(40);
    expect(state.ledger[0]!.undoneAt).toBe(T0);
    expect(undoEntry(state, state.ledger[0]!.id)).toBe(state);
  });

  it("only flags turns that actually talk about money", () => {
    expect(mentionsMoney("That'll be eight-fifty, love.")).toBe(true);
    expect(mentionsMoney("I won't tell Bill.")).toBe(false);
    expect(mentionsMoney("Jamie pays for the pizza.")).toBe(true);
    expect(mentionsMoney("It cost £12")).toBe(true);
    expect(mentionsMoney("He gave me 20 quid")).toBe(true);
    expect(mentionsMoney("Mac tosses a napkin at Jamie.")).toBe(false);
    expect(mentionsMoney("Gran's birthday envelope arrived", ["envelope"])).toBe(true);
  });

  it("finds unchecked replies after money was switched on, with the turn that led to them", () => {
    const state = baseState();
    const messages = [
      msg("old", "assistant", "Before money was on", -5),
      msg("u1", "user", "I buy a slice", 1, { speakerName: "Jamie" }),
      msg("d1", "user", "Mac pays", 2, { speakerType: "director" }),
      msg("a1", "assistant", "The cashier rings it up.", 3),
    ];
    const candidates = findMoneyCandidates(state, messages);
    expect(candidates.map((c) => c.message.id)).toEqual(["a1"]);
    expect(candidates[0]!.turnText).toContain("Jamie: I buy a slice");
    expect(candidates[0]!.turnText).toContain("director: Mac pays");
    expect(findMoneyCandidates(markProcessed(state, messages[3]!, messages), messages)).toEqual([]);
  });

  it("parses the model's answer defensively", () => {
    const parsed = parseMoneyExtraction(
      'Sure: {"transactions":[{"wallet":"Jamie","amount":"-8.50","reason":"Pizza"},{"wallet":"","amount":3}],"pending":[{"wallet":"Jamie","description":"Hoodie","amount":-35}],"settlePending":["p1"],"dropPending":[],"paydays":[{"recurringId":"r-allowance"}]}',
    );
    expect(parsed.transactions).toEqual([{ wallet: "Jamie", amount: -8.5, reason: "Pizza" }]);
    expect(parsed.pending).toEqual([{ wallet: "Jamie", description: "Hoodie", amount: 35 }]);
    expect(parsed.settlePending).toEqual(["p1"]);
    expect(parsed.paydays).toEqual([{ recurringId: "r-allowance", amount: undefined }]);
    expect(parseMoneyExtraction("not json")).toEqual({ transactions: [], pending: [], settlePending: [], dropPending: [], paydays: [] });
  });

  it("applies an extraction: spending, quotes, and a story payday", () => {
    const state = baseState();
    const messages = [msg("u1", "user", "Oh, my allowance has gone in!", 1), msg("a1", "assistant", "Mac grins.", 2)];
    const candidate = { message: messages[1]!, turnText: "Jamie: Oh, my allowance has gone in!" };
    const next = applyMoneyExtraction(
      state,
      {
        transactions: [{ wallet: "jamie", amount: -4, reason: "Chips" }],
        pending: [{ wallet: "Family joint account", description: "Boiler repair", amount: 300 }],
        settlePending: [],
        dropPending: [],
        paydays: [{ recurringId: "r-allowance" }],
      },
      candidate,
      messages,
      T0,
    );
    expect(jamie(next).balance).toBe(56);
    expect(next.pending).toHaveLength(1);
    expect(next.pending[0]).toMatchObject({ description: "Boiler repair", amount: 300, messageId: "a1" });
    expect(next.recurring[0]!.lastPaidAtMessageId).toBe("a1");
    expect(next.processed.a1).toBeTruthy();
  });

  it("won't pay a payday twice when the story mentions one the button just paid", () => {
    let state = baseState();
    const messages = [
      msg("note", "system", "Money: Allowance", 1),
      msg("u1", "user", "Sweet, allowance is in", 2),
      msg("a1", "assistant", "Nice.", 3),
    ];
    state = payRecurring(state, "r-allowance", { source: "payday", messageId: "note", latestMessageId: "note", now: T0 });
    expect(jamie(state).balance).toBe(60);
    expect(paidRecently(state.recurring[0]!, messages, "a1")).toBe(true);
    const prompt = buildMoneyExtractionPrompt(state, { message: messages[2]!, turnText: "Jamie: Sweet, allowance is in" }, new Set(["r-allowance"]));
    expect(prompt.user).toContain("ALREADY PAID");
    const next = applyMoneyExtraction(
      state,
      { transactions: [], pending: [], settlePending: [], dropPending: [], paydays: [{ recurringId: "r-allowance" }] },
      { message: messages[2]!, turnText: "" },
      messages,
    );
    expect(jamie(next).balance).toBe(60);
  });

  it("writes a payday note for the transcript", () => {
    const state = payRecurring(baseState(), "r-allowance", { source: "payday", messageId: "n1" });
    expect(buildPaydayNote(state, state.recurring[0]!)).toBe("Money: Allowance (+£20) went into Jamie. Jamie now has £60.");
  });

  it("gives money back when its reply is deleted, and re-checks an edited reply", () => {
    let state = baseState();
    const messages = [msg("a1", "assistant", "Jamie buys chips for £4.", 1), msg("a2", "assistant", "They split a cab, £10 each.", 2)];
    state = applyEntry(state, { walletId: jamie(state).id, amount: -4, reason: "Chips", source: "story", messageId: "a1" });
    state = markProcessed(state, messages[0]!, messages);
    state = applyEntry(state, { walletId: jamie(state).id, amount: -10, reason: "Cab", source: "story", messageId: "a2" });
    state = markProcessed(state, messages[1]!, messages);
    expect(jamie(state).balance).toBe(26);

    // a2 regenerated with different text, a1 deleted
    const after = [{ ...messages[1]!, content: "They walk home instead." }];
    const { state: reconciled, changed } = reconcileMoneyWithMessages(state, after);
    expect(changed).toBe(true);
    expect(jamie(reconciled).balance).toBe(40);
    expect(reconciled.processed.a2).toBeUndefined();
    expect(findMoneyCandidates(reconciled, after).map((c) => c.message.id)).toEqual(["a2"]);
  });

  it("undoes a button payday when its transcript note is deleted", () => {
    let state = payRecurring(baseState(), "r-allowance", { source: "payday", messageId: "note1" });
    expect(jamie(state).balance).toBe(60);
    state = reconcileMoneyWithMessages(state, [msg("a1", "assistant", "hi", 1)]).state;
    expect(jamie(state).balance).toBe(40);
  });

  it("keeps money up to the branch point in a branch", () => {
    let state = baseState();
    state = applyEntry(state, { walletId: jamie(state).id, amount: -4, reason: "Chips", source: "story", messageId: "a1" });
    state = applyEntry(state, { walletId: jamie(state).id, amount: -10, reason: "Cab", source: "story", messageId: "a2" });
    const branched = remapMoneyForBranch(state, new Map([["a1", "b1"]]));
    expect(jamie(branched).balance).toBe(36);
    expect(branched.ledger.some((e) => e.messageId === "b1")).toBe(true);
    expect(branched.ledger.some((e) => e.messageId === "a2")).toBe(false);
  });

  it("starts a sequel with the same balances and payments but a fresh history", () => {
    const state = payRecurring(baseState(), "r-allowance", { source: "payday", messageId: "n1" });
    const sequel = carryMoneyIntoSequel(state, T0);
    expect(jamie(sequel).balance).toBe(60);
    expect(sequel.ledger).toEqual([]);
    expect(sequel.recurring[0]!.lastPaidAtMessageId).toBeUndefined();
  });

  it("tells the story model the real balances", () => {
    const text = formatMoneyForPrompt(baseState());
    expect(text).toContain("Jamie (player character): £40");
    expect(text).toContain("Family joint account: £2,000");
    expect(text).toContain("Characters can't spend money they don't have");
  });

  describe("currencies", () => {
    const wizard = { currencySymbol: "£", denominations: CURRENCY_PRESETS[0]!.denominations };

    it("writes named currencies after the number, with a singular", () => {
      const septims = { currencySymbol: "£", currencyName: "Septims", currencyNameSingular: "Septim", wholeNumbers: true };
      expect(formatMoney(50, septims)).toBe("50 Septims");
      expect(formatMoney(1, septims)).toBe("1 Septim");
      expect(formatMoney(12.6, septims)).toBe("13 Septims");
      expect(formatMoney(-200, { currencySymbol: "", currencyName: "Eddies" }, { signed: true })).toBe("−200 Eddies");
      expect(parseMoneyAmount("50 septims", septims)).toBe(50);
    });

    it("breaks coin amounts down and reads them back", () => {
      expect(describeExchange(wizard)).toBe("1 Galleon = 17 Sickles; 1 Sickle = 29 Knuts");
      const twoGalleonsFiveSickles = 2 * 493 + 5 * 29;
      expect(formatMoney(twoGalleonsFiveSickles + 1, wizard)).toBe("2 Galleons, 5 Sickles, 1 Knut");
      expect(formatMoney(twoGalleonsFiveSickles, wizard, { compact: true })).toBe("2g 5s");
      expect(formatMoney(0, wizard)).toBe("0 Knuts");
      expect(formatMoney(-29, wizard, { signed: true })).toBe("−1 Sickle");
      expect(parseMoneyAmount("2 galleons 5 sickles", wizard)).toBe(twoGalleonsFiveSickles);
      expect(parseMoneyAmount("2g 5s 1k", wizard)).toBe(twoGalleonsFiveSickles + 1);
      expect(parseMoneyAmount("3", wizard)).toBe(3 * 493);
      expect(parseMoneyAmount("-1 Galleon", wizard)).toBe(-493);
      expect(parseMoneyAmount("nothing", wizard)).toBeNull();
    });

    it("handles old British money", () => {
      const lsd = { currencySymbol: "£", denominations: CURRENCY_PRESETS[2]!.denominations };
      expect(formatMoney(240 + 12 + 1, lsd)).toBe("1 Pound, 1 Shilling, 1 Penny");
    });

    it("keeps symbol currencies working as before", () => {
      expect(parseMoneyAmount("£8.50", "£")).toBe(8.5);
      expect(parseMoneyAmount("-3", "$")).toBe(-3);
    });

    it("lets the money check answer in coins", () => {
      const state = { ...createMoneyState("Harry", "£", T0), denominations: CURRENCY_PRESETS[0]!.denominations };
      const parsed = parseMoneyExtraction('{"transactions":[{"wallet":"Harry","amount":"-1 Galleon 2 Sickles","reason":"Wand"}]}', state);
      expect(parsed.transactions[0]!.amount).toBe(-(493 + 58));
      const prompt = buildMoneyExtractionPrompt(state, { message: msg("a1", "assistant", "x", 1), turnText: "" }, new Set());
      expect(prompt.user).toContain("1 Galleon = 17 Sickles; 1 Sickle = 29 Knuts");
      expect(prompt.user).toContain('e.g. "−2 Galleons, 5 Sickles"');
    });
  });

  describe("payday amounts", () => {
    const run = (turnText: string, amount?: number) => {
      const state = baseState();
      const messages = [msg("u1", "user", turnText, 1), msg("a1", "assistant", 'Mac: "Twenty-five standard?" Jake: "Full disbursement."', 2)];
      return jamie(
        applyMoneyExtraction(
          state,
          { transactions: [], pending: [], settlePending: [], dropPending: [], paydays: [{ recurringId: "r-allowance", amount }] },
          { message: messages[1]!, turnText },
          messages,
        ),
      ).balance;
    };

    it("ignores an amount the story AI invented in its reply", () => {
      expect(run("Director: It's Friday, Jake sends the kids their allowance.", 25)).toBe(60);
    });

    it("uses a different amount when Lyra's own turn says it", () => {
      expect(run("Director: Jake sends the boys $25 this week as a bonus.", 25)).toBe(65);
      expect(run("Director: Jake gives Jamie twenty-five this week.", 25)).toBe(65);
    });

    it("matches amounts in digits, words and coins", () => {
      expect(turnMentionsAmount("an extra 12.50", 12.5, { currencySymbol: "£" })).toBe(true);
      expect(turnMentionsAmount("a hundred and five", 105, { currencySymbol: "£" })).toBe(true);
      expect(turnMentionsAmount("one hundred and five quid", 105, { currencySymbol: "£" })).toBe(true);
      expect(turnMentionsAmount("125 dollars", 25, { currencySymbol: "$" })).toBe(false);
      const wizard = { currencySymbol: "", denominations: CURRENCY_PRESETS[0]!.denominations };
      expect(turnMentionsAmount("Gran sends 2 Galleons and 5 Sickles", 2 * 493 + 5 * 29, wizard)).toBe(true);
      expect(turnMentionsAmount("Gran sends 2 Galleons", 2 * 493 + 5 * 29, wizard)).toBe(false);
    });

    it("tells the story model the regular payment amounts", () => {
      expect(formatMoneyForPrompt(baseState())).toContain("- Allowance: +£20 for Jamie");
    });
  });
});
