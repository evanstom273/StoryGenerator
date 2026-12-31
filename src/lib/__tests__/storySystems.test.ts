import { describe, expect, it } from "vitest";
import {
  betTally,
  buildSystemsPromptSections,
  deriveSystemThreads,
  formatSystemsForStoryAI,
  mergeBets,
  mergeHealth,
  mergePhone,
  mergeScoreboards,
  parseSystemsExtraction,
  payOutBets,
  phoneTurnText,
  phoneNames,
  renamePhoneChats,
} from "../storySystems";
import { applyEntry, createMoneyState } from "../storyMoney";
import { carryPinnedLocations } from "../storyIndexManager";
import { applyExtractionToIndex, buildIndexingPrompt } from "../ai/storyIndexingPipeline";
import { moneyFromStakes } from "../../components/story/StoryIndexLocations";
import type { PlayerCharacter, StoryIndex, StoryIndexBet, StoryMoneyState } from "../../types/models";

const now = "2026-12-13T12:00:00.000Z";

describe("parseSystemsExtraction", () => {
  it("reads bets, boards, health and texts, dropping junk", () => {
    const parsed = parseSystemsExtraction({
      bets: [{ name: "Hot dogs", parties: ["Jamie", "Mac"], stakes: "$5", amount: "5", status: "won", winner: "Mac", loser: "Jamie" }, { nope: 1 }],
      scoreboards: [{ name: "Halloween Heist", results: [{ winner: "Amy", note: "Amy won" }, { note: "no winner" }] }],
      health: [{ person: "Jamie", name: "Type 1 diabetes", kind: "Condition", readings: [{ value: "112 mg/dL", note: "before lunch" }] }, { name: "no person" }],
      phone: [{ members: ["Jamie", "Mac"], messages: [{ from: "Mac", text: "where r u" }, { from: "", text: "x" }] }, { members: ["Jamie"], messages: [] }],
    });
    expect(parsed.bets).toHaveLength(1);
    expect(parsed.bets![0]).toMatchObject({ status: "settled", amount: 5, winner: "Mac" });
    expect(parsed.scoreboards![0]!.results).toHaveLength(1);
    expect(parsed.health).toHaveLength(1);
    expect(parsed.health![0]!.kind).toBe("condition");
    expect(parsed.phone).toHaveLength(1);
    expect(parsed.phone![0]!.messages).toHaveLength(1);
  });
});

describe("bets", () => {
  it("settles a bet once and makes a thread for a non-money stake", () => {
    const open = mergeBets([], [{ name: "Who blinks first", parties: ["Jamie", "Ellie"], stakes: "a week of washing up", status: "open" }], ["m1"], now);
    expect(open[0]!.status).toBe("open");
    const settled = mergeBets(open, [{ name: "Who blinks first", status: "settled", winner: "Ellie", loser: "Jamie" }], ["m2"], now);
    expect(settled[0]).toMatchObject({ status: "settled", winner: "Ellie", loser: "Jamie" });

    const threads = deriveSystemThreads({ before: { bets: open }, after: { bets: settled }, threads: [], messageIds: ["m2"], now });
    expect(threads).toHaveLength(1);
    expect(threads[0]).toMatchObject({ name: "Jamie owes Ellie: a week of washing up", kind: "debt", status: "open" });

    // Already settled before: no second thread.
    expect(deriveSystemThreads({ before: { bets: settled }, after: { bets: settled }, threads: [], messageIds: ["m3"], now })).toHaveLength(0);
  });

  it("doesn't make a thread for a money bet (the wallets handle it)", () => {
    const settled = mergeBets([], [{ name: "Hot dogs", parties: ["Jamie", "Mac"], stakes: "$5", amount: 5, status: "settled", winner: "Mac", loser: "Jamie" }], ["m1"], now);
    expect(deriveSystemThreads({ before: {}, after: { bets: settled }, threads: [], messageIds: ["m1"], now })).toHaveLength(0);
  });

  it("tallies wins and losses", () => {
    const bets = [
      { status: "settled", winner: "Mac", loser: "Jamie" },
      { status: "settled", winner: "Mac Peralta", loser: "Ellie" },
      { status: "open" },
    ] as StoryIndexBet[];
    expect(betTally(bets)[0]).toMatchObject({ name: "Mac", won: 2, lost: 0 });
  });

  it("reads money stakes typed by hand", () => {
    expect(moneyFromStakes("$5")).toBe(5);
    expect(moneyFromStakes("£2.50")).toBe(2.5);
    expect(moneyFromStakes("20 bucks")).toBe(20);
    expect(moneyFromStakes("a week of washing up")).toBeUndefined();
  });
});

describe("payOutBets", () => {
  const apply = (state: StoryMoneyState, entry: { walletId: string; amount: number; reason: string }) => applyEntry(state, { ...entry, source: "manual" });
  const base = () => {
    const money = createMoneyState("Jamie", "$");
    return { ...money, wallets: [...money.wallets, { id: "w-mac", name: "Mac", balance: 0 }] };
  };
  const bet = { id: "b1", name: "Hot dogs", aliases: [], parties: ["Jamie", "Mac"], stakes: "$5", amount: 5, status: "settled", winner: "Mac", loser: "Jamie", description: "", developments: [], provenance: [], updatedAt: now } as StoryIndexBet;

  it("moves the money once", () => {
    const once = payOutBets(base(), [bet], apply);
    expect(once.wallets.find((w) => w.name === "Mac")!.balance).toBe(5);
    expect(once.wallets.find((w) => w.isPlayer)!.balance).toBe(-5);
    const twice = payOutBets(once, [bet], apply);
    expect(twice).toBe(once);
  });

  it("doesn't pay twice when the money system already saw the cash change hands", () => {
    let money = base();
    money = applyEntry(money, { walletId: "w-mac", amount: 5, reason: "Jamie paid up", source: "story", messageId: "m9" });
    const after = payOutBets(money, [bet], apply);
    expect(after.wallets.find((w) => w.name === "Mac")!.balance).toBe(5);
    expect(after.betsPaid?.[Object.keys(after.betsPaid!)[0]!]).toEqual([]);
  });
});

describe("scoreboards, health and phone", () => {
  it("adds points once per result", () => {
    const first = mergeScoreboards([], [{ name: "Halloween Heist", players: ["Jake", "Amy"], results: [{ winner: "Amy", note: "Heist 2027: Amy won" }] }], ["m1"], now);
    const again = mergeScoreboards(first, [{ name: "Halloween Heist", results: [{ winner: "Amy", note: "Heist 2027: Amy won" }] }], ["m2"], now);
    expect(again[0]!.scores.find((s) => s.name === "Amy")!.points).toBe(1);
    expect(again[0]!.scores.find((s) => s.name === "Jake")!.points).toBe(0);
  });

  it("keeps readings in order without repeats and makes appointment threads", () => {
    const first = mergeHealth([], [{ person: "Jamie", name: "Type 1 diabetes", kind: "condition", readings: [{ value: "112 mg/dL", note: "before lunch" }] }], ["m1"], now, "Chapter I");
    const second = mergeHealth(first, [{ person: "Jamie", name: "type 1 diabetes", readings: [{ value: "112 mg/dL", note: "before lunch" }, { value: "68 mg/dL", note: "after PE" }] }], ["m2"], now, "Chapter I");
    expect(second).toHaveLength(1);
    expect(second[0]!.readings.map((r) => r.value)).toEqual(["112 mg/dL", "68 mg/dL"]);

    const withAppt = mergeHealth(second, [{ person: "Jamie", name: "Endo check-up", kind: "appointment", due: "Thursday at 4" }], ["m3"], now);
    const threads = deriveSystemThreads({ before: { health: second }, after: { health: withAppt }, threads: [], messageIds: ["m3"], now });
    expect(threads[0]).toMatchObject({ name: "Jamie: Endo check-up", kind: "appointment", due: "Thursday at 4" });
  });

  it("files texts into one chat per set of members and confirms ones sent from the phone", () => {
    const chats = mergePhone([], [{ members: ["Jamie", "Mac"], messages: [{ from: "Mac", text: "where r u" }] }], ["m1"], now);
    chats[0]!.messages.push({ id: "t-sent", from: "Jamie", text: "library", sentByPlayer: true });
    const next = mergePhone(chats, [{ members: ["Mac", "Jamie Peralta"], messages: [{ from: "Jamie", text: "Library" }, { from: "Mac", text: "ok omw" }] }], ["m2"], now);
    expect(next).toHaveLength(1);
    expect(next[0]!.messages.map((m) => m.text)).toEqual(["where r u", "library", "ok omw"]);
    expect(next[0]!.messages[1]!.sentByPlayer).toBeUndefined();
  });

  it("writes a phone turn the story can reply to", () => {
    expect(phoneTurnText("Jamie", { name: "", members: ["Jamie", "Mac"], isGroup: false }, "where are you")).toBe('Director: *Jamie texts Mac: ("where are you")*');
    expect(phoneTurnText("Jamie", { name: "", members: ["Jamie", "Amy Peralta", "Jake Peralta"], isGroup: true }, "dinner?")).toBe(
      'Director: *Jamie texts the group chat (Amy Peralta, Jake Peralta): ("dinner?")*',
    );
  });

  it("takes a phone text off when its turn is deleted, and spots exchanges worth checking", async () => {
    const { reconcileSentTexts, mentionsTexting, chatLabel } = await import("../storySystems");
    const chat = { id: "c", name: "", aliases: [], members: ["Jamie", "Amy Peralta", "Jake Peralta"], isGroup: true, developments: [], provenance: [], updatedAt: now,
      messages: [
        { id: "a", from: "Jamie", text: "CGM said 150", sentByPlayer: true },
        { id: "b", from: "Jamie", text: "CGM said 150", sentByPlayer: true },
        { id: "c", from: "Amy", text: "Thank you!" },
      ] };
    const kept = reconcileSentTexts([chat], [{ id: "turn-1", content: 'Director: *Jamie texts the group chat (Amy Peralta, Jake Peralta): ("CGM said 150")*' }]);
    expect(kept.chats[0]!.messages[0]!.messageId).toBe("turn-1");
    expect(kept.chats[0]!.messages.map((m) => m.id)).toEqual(["a", "c"]);
    const gone = reconcileSentTexts([chat], []);
    expect(gone.chats[0]!.messages.map((m) => m.id)).toEqual(["c"]);
    expect(mentionsTexting("a green speech bubble pops up on both their devices")).toBe(true);
    expect(mentionsTexting("Mac argues about the air fryer.")).toBe(false);
    expect(chatLabel(chat, "Jamie")).toBe("Amy, Jake");
  });
});

describe("prompt and memory", () => {
  it("only asks the indexer for systems that are switched on", () => {
    const off = buildSystemsPromptSections(undefined, null);
    expect(off.guidance).toHaveLength(0);
    const on = buildSystemsPromptSections({ phone: true }, null);
    expect(on.guidance.join("\n")).toContain("### Phone:");
    expect(on.schema.join("\n")).toContain('"phone"');
    expect(on.guidance.join("\n")).not.toContain("### Bets:");

    const player = { id: "p", name: "Jamie", aliases: [] } as unknown as PlayerCharacter;
    const prompt = buildIndexingPrompt({
      storyTitle: "T",
      playerCharacter: player,
      chapterLabel: "Chapter I",
      existingCharacters: [],
      existingRelationships: [],
      newMessages: [],
      experiments: { bets: true },
    });
    expect(prompt).toContain("### Bets:");
    expect(prompt).toContain('"bets": [');
  });

  it("marks texts as private in the story AI's memory", () => {
    const index = {
      storyId: "s",
      chapterSummaries: [],
      characters: [],
      relationships: [],
      indexedMessageCount: 0,
      updatedAt: now,
      phone: mergePhone([], [{ members: ["Amy", "Rosa"], messages: [{ from: "Amy", text: "don't tell Jake" }] }], ["m1"], now),
    } as StoryIndex;
    const block = formatSystemsForStoryAI(index, { phone: true });
    expect(block).toContain("PRIVATE");
    expect(block).toContain("Amy: don't tell Jake");
    expect(formatSystemsForStoryAI(index, {})).toBe("");
  });

  it("applies systems through the indexer and keeps pinned boards' wording with live scores", () => {
    const player = { id: "p", name: "Jamie", aliases: [] } as unknown as PlayerCharacter;
    const base = applyExtractionToIndex({
      extraction: { scoreboards: [{ name: "Noice counter", players: ["Jake"], results: [{ winner: "Jake", note: "Jake said noice at breakfast" }] }] },
      existingIndex: null,
      storyId: "s",
      chapterLabel: "Chapter I",
      messageIds: ["m1"],
      playerCharacter: player,
    });
    expect(base.scoreboards![0]!.scores[0]).toMatchObject({ name: "Jake", points: 1 });

    const pinned: StoryIndex = { ...base, scoreboards: [{ ...base.scoreboards![0]!, name: "Noice-o-meter", rule: "Jake says noice", pinned: true }] };
    const staged = applyExtractionToIndex({
      extraction: { scoreboards: [{ name: "Noice-o-meter", results: [{ winner: "Jake", note: "Noice at dinner" }] }] },
      existingIndex: pinned,
      storyId: "s",
      chapterLabel: "Chapter I",
      messageIds: ["m2"],
      playerCharacter: player,
    });
    const saved = carryPinnedLocations(staged, pinned);
    expect(saved.scoreboards![0]).toMatchObject({ name: "Noice-o-meter", rule: "Jake says noice" });
    expect(saved.scoreboards![0]!.scores[0]!.points).toBe(2);
  });
});

describe("starting cast", () => {
  it("seeds imported and linked sheets as not yet appeared, without duplicating", async () => {
    const { seedSetupCharacters, NOT_YET_APPEARED, processIndexingBatch } = await import("../ai/storyIndexingPipeline");
    const sheet = (id: string, name: string, extra: Partial<PlayerCharacter> = {}) => ({ id, name, aliases: [], ...extra }) as unknown as PlayerCharacter;
    const empty = { storyId: "s", chapterSummaries: [], characters: [], relationships: [], indexedMessageCount: 0, updatedAt: now } as StoryIndex;
    const seeded = seedSetupCharacters(empty, [sheet("pc-mac", "Mac Peralta", { aliases: ["Mac"], background: "Jamie's older brother." })]);
    expect(seeded.characters[0]).toMatchObject({ id: "pc-mac", canonicalName: "Mac Peralta", status: NOT_YET_APPEARED, description: "Jamie's older brother." });
    expect(seedSetupCharacters(seeded, [sheet("other-id", "Mac")]).characters).toHaveLength(1);

    let sentPrompt = "";
    const provider = {
      generateResponse: async (req: { messages: Array<{ content: string }> }) => {
        sentPrompt = req.messages[1]!.content;
        return { content: JSON.stringify({ chapterSummary: "Lunch.", characters: [{ matchedId: "pc-mac", name: "Mac Peralta", status: "At lunch with Jamie" }] }) };
      },
    };
    const index = await processIndexingBatch({
      story: { id: "s", title: "T" } as never,
      playerCharacter: sheet("pc-jamie", "Jamie Peralta"),
      chapterLabel: "Chapter I",
      messages: [{ id: "m1", storyId: "s", role: "assistant", content: "Mac sat down.", timestamp: now } as never],
      existingIndex: null,
      provider: provider as never,
      model: "x",
      setupSheets: [sheet("pc-mac", "Mac Peralta")],
      setupContext: "Player character sheet:\nName: Jamie Peralta\nBackground: Son of Jake Peralta and Amy Santiago.",
    });
    expect(sentPrompt).toContain("ID: pc-mac");
    expect(sentPrompt).toContain("STARTING CAST");
    expect(index.characters.find((c) => c.id === "pc-mac")!.status).toBe("At lunch with Jamie");
    expect(index.characters.filter((c) => c.canonicalName === "Mac Peralta")).toHaveLength(1);
  });

  it("gives the indexer the player's own character to update from the first chapter", async () => {
    const { processIndexingBatch } = await import("../ai/storyIndexingPipeline");
    const nell = { id: "pc-nell", name: "Nell Harker", aliases: [], pronouns: "She/her", characterConcept: "A lighthouse keeper's daughter." } as unknown as PlayerCharacter;
    const run = async (characters: unknown[], existingIndex: StoryIndex | null = null) => {
      let sentPrompt = "";
      const index = await processIndexingBatch({
        story: { id: "s", title: "T" } as never,
        playerCharacter: nell,
        chapterLabel: "Chapter I",
        messages: [{ id: "m1", storyId: "s", role: "user", content: "*I sit on the rocks and say nothing.*", timestamp: now } as never],
        existingIndex,
        provider: { generateResponse: async (req: { messages: Array<{ content: string }> }) => {
          sentPrompt = req.messages[1]!.content;
          return { content: JSON.stringify({ chapterSummary: "Nell sat alone.", characters }) };
        } } as never,
        model: "x",
      });
      return { index, sentPrompt };
    };

    const first = await run([{ matchedId: "pc-nell", name: "Nell Harker", status: "Alone on the rocks", developments: ["Sat by the sea without speaking."] }]);
    expect(first.sentPrompt).toContain('ID: pc-nell | Name: "Nell Harker"');
    expect(first.sentPrompt).toContain('ALWAYS include the player character, "Nell Harker"');
    expect(first.index.characters).toHaveLength(1);
    expect(first.index.characters[0]).toMatchObject({ id: "pc-nell", status: "Alone on the rocks", developments: ["Sat by the sea without speaking."] });

    // Already in the index: kept as is, not added twice or reset.
    const second = await run([], first.index);
    expect(second.index.characters).toHaveLength(1);
    expect(second.index.characters[0]!.status).toBe("Alone on the rocks");
  });
});

describe("phone order and members", () => {
  it("shows texts in story order and counts Jamie and Jamie Peralta once", async () => {
    const { orderTexts, transcriptLocator } = await import("../storySystems");
    const chats = mergePhone(
      [{ id: "c", name: "", aliases: [], members: ["Jamie", "Amy Peralta", "Jake Peralta"], isGroup: true, developments: [], provenance: [], updatedAt: now,
        messages: [{ id: "x", from: "Amy Peralta", text: "Thank you for the update!" }, { id: "y", from: "Jamie", text: "CGM said 150" }] }],
      [{ matchedId: "c", members: ["Jamie Peralta", "Amy Peralta"], messages: [{ from: "Jamie Peralta", text: "CGM said 150" }] }],
      ["r1"],
      now,
    );
    expect(chats[0]!.members).toEqual(["Jamie Peralta", "Amy Peralta", "Jake Peralta"]);
    const transcript = [
      { id: "t1", content: 'Director: *Jamie texts the group chat: ("CGM said 150")*' },
      { id: "t2", content: "Amy's text: 'Thank you for the update!'" },
    ];
    const ordered = orderTexts(chats[0]!.messages, new Map(transcript.map((m, at) => [m.id, at] as const)), transcriptLocator(transcript));
    expect(ordered.map((m) => m.from)).toEqual(["Jamie", "Amy Peralta"]);
  });
});

describe("locked room layout", () => {
  it("keeps exactly the locked rooms through a full rebuild, with moments from the rebuild", () => {
    const room = (id: string, name: string, extra: Record<string, unknown> = {}) => ({ id, name, aliases: [], description: `${name} as Lyra wrote it`, moments: [], developments: [], provenance: [], updatedAt: now, ...extra });
    const place = (rooms: ReturnType<typeof room>[], extra: Record<string, unknown> = {}) => ({
      id: "loc-b", name: "The Peralta Brownstone", aliases: [], kind: "home", description: "", associations: [], status: "current" as const, developments: [], provenance: [], pinned: true, updatedAt: now, rooms, ...extra,
    });
    const base = { storyId: "s", chapterSummaries: [], characters: [], relationships: [], indexedMessageCount: 0, updatedAt: now } as StoryIndex;
    const latest = { ...base, locations: [place([room("r1", "Kitchen"), room("r2", "Detached Garage")], { roomsLocked: true })] } as StoryIndex;

    const seeded = carryPinnedLocations(base, latest, "seed");
    expect(seeded.locations![0]!.rooms!.map((r) => r.name)).toEqual(["Kitchen", "Detached Garage"]);
    expect(seeded.locations![0]!.rooms![0]!.pinned).toBeUndefined();

    const rebuilt = { ...base, locations: [place([room("r1", "Kitchen", { description: "indexer wording", moments: ["Amy made pancakes"] }), room("r9", "Attic")])] } as StoryIndex;
    const saved = carryPinnedLocations(rebuilt, latest, "rebuild");
    const rooms = saved.locations![0]!.rooms!;
    expect(rooms.map((r) => r.name)).toEqual(["Kitchen", "Detached Garage"]);
    expect(rooms[0]).toMatchObject({ description: "Kitchen as Lyra wrote it", moments: ["Amy made pancakes"] });
    expect(saved.locations![0]!.roomsLocked).toBe(true);

    // Normal updates can still add rooms.
    const updated = carryPinnedLocations(rebuilt, latest, "update");
    expect(updated.locations![0]!.rooms!.some((r) => r.name === "Attic")).toBe(true);
  });
});

describe("texts follow the transcript", () => {
  it("removes texts whose message is deleted or edited, and ties loose ones to their message", async () => {
    const { reconcileTexts } = await import("../storySystems");
    const chat = (messages: Array<Record<string, unknown>>) => ({ id: "c", name: "", aliases: [], members: ["Jamie", "Mac"], isGroup: false, developments: [], provenance: [], updatedAt: now, messages }) as never;
    const transcript = [
      { id: "t1", role: "user", content: 'Director: *Jamie texts Mac: ("where r u")*' },
      { id: "r1", role: "assistant", content: "Mac's reply pops up: 'library'." },
    ];
    // A loose text (from the indexer) gets tied to the message its words are in.
    const tied = reconcileTexts([chat([{ id: "a", from: "Mac", text: "library" }])], transcript);
    expect(tied.chats[0]!.messages[0]).toMatchObject({ messageId: "r1", quoted: true });

    // Deleting the reply takes the text with it, and an emptied chat goes too.
    const deleted = reconcileTexts(tied.chats, transcript.slice(0, 1));
    expect(deleted.chats).toHaveLength(0);

    // Editing the words out of the reply removes it.
    const edited = reconcileTexts(tied.chats, [transcript[0]!, { id: "r1", role: "assistant", content: "Mac doesn't reply." }]);
    expect(edited.chats).toHaveLength(0);

    // A paraphrased text (words not in the story) with no message is left alone.
    const loose = reconcileTexts([chat([{ id: "b", from: "Mac", text: "[asks where he is]" }])], transcript);
    expect(loose.changed).toBe(false);

    // Regenerating a reply drops the paraphrased texts read from the old version…
    const fromReply = [chat([{ id: "p", from: "Mac", text: "omw", messageId: "r1", messageRevision: 0 }])];
    const rerolled = reconcileTexts(fromReply, [transcript[0]!, { id: "r1", role: "assistant", content: "Mac leaves him on read.", revision: 1 }]);
    expect(rerolled.chats).toHaveLength(0);
    // …but keeps them while the reply is unchanged, and keeps texts the new version still has.
    expect(reconcileTexts(fromReply, [transcript[0]!, { id: "r1", role: "assistant", content: "Mac says he is on his way.", revision: 0 }]).changed).toBe(false);
    const kept = reconcileTexts(fromReply, [transcript[0]!, { id: "r1", role: "assistant", content: 'His phone buzzes. Mac: ("omw")', revision: 1 }]);
    expect(kept.chats[0]!.messages[0]).toMatchObject({ messageRevision: 1, quoted: true });
  });

  it("settles a bet linked to a scoreboard once the winner's score gets there", async () => {
    const { settleBetsFromScoreboards, payOutBets } = await import("../storySystems");
    const bet = { id: "b", name: "Mia's chores", aliases: [], parties: ["Rosa", "Mia"], stakes: "$20", amount: 20, status: "open" as const, winner: "Mia", loser: "Rosa", settleBoard: "mia's chores", settlePoints: 5, description: "", developments: [], provenance: [], updatedAt: now };
    const board = (points: number) => ({ id: "s", name: "Mia's chores", aliases: [], kind: "custom" as const, scores: [{ name: "Mia Sullivan-Diaz", points }], history: [], developments: [], provenance: [], updatedAt: now });

    const four = { bets: [bet], scoreboards: [board(4)] };
    expect(settleBetsFromScoreboards(four)).toBe(four);

    const settled = settleBetsFromScoreboards({ bets: [bet], scoreboards: [board(5)] }).bets![0]!;
    expect(settled).toMatchObject({ status: "settled", winner: "Mia" });
    expect(settled.developments.at(-1)).toContain("reached 5");

    // And it pays out between their accounts.
    const money = { enabled: true, enabledAt: now, currencySymbol: "$", wallets: [{ id: "r", name: "Rosa's personal account", balance: 100 }, { id: "m", name: "Mia's savings account", balance: 0 }], ledger: [], recurring: [], pending: [], processed: {} };
    const { applyEntry } = await import("../storyMoney");
    const paid = payOutBets(money, [settled], (state, entry) => applyEntry(state, { ...entry, source: "manual" }));
    expect(paid.wallets.map((w) => w.balance)).toEqual([80, 20]);

    // With no winner set, whoever gets there first wins.
    const open = settleBetsFromScoreboards({ bets: [{ ...bet, winner: undefined }], scoreboards: [board(6)] }).bets![0]!;
    expect(open.winner).toBe("Mia Sullivan-Diaz");
  });

  it("a repeating bet pays once for every lot of points and stays open", async () => {
    const { settleBetsFromScoreboards, payOutBets } = await import("../storySystems");
    const { applyEntry } = await import("../storyMoney");
    const bet = { id: "b", name: "Mia's chores", aliases: [], parties: ["Rosa", "Mia"], stakes: "$20", amount: 20, status: "open" as const, winner: "Mia", loser: "Rosa", settleBoard: "Mia's chores", settlePoints: 5, settleRepeat: true, description: "", developments: [], provenance: [], updatedAt: now };
    const board = (points: number) => ({ id: "s", name: "Mia's chores", aliases: [], kind: "custom" as const, scores: [{ name: "Mia Sullivan-Diaz", points }], history: [], developments: [], provenance: [], updatedAt: now });
    const pay = (money: Parameters<typeof payOutBets>[0], bets: Parameters<typeof payOutBets>[1]) => payOutBets(money, bets, (state, entry) => applyEntry(state, { ...entry, source: "manual" }));
    let money: Parameters<typeof payOutBets>[0] = { enabled: true, enabledAt: now, currencySymbol: "$", wallets: [{ id: "r", name: "Rosa's personal account", balance: 100 }, { id: "m", name: "Mia's savings account", balance: 0 }], ledger: [], recurring: [], pending: [], processed: {} };

    const at5 = settleBetsFromScoreboards({ bets: [bet], scoreboards: [board(5)] }).bets!;
    expect(at5[0]).toMatchObject({ status: "open", settledTimes: 1 });
    money = pay(money, at5);
    expect(money.wallets.map((w) => w.balance)).toEqual([80, 20]);
    // Paying again with nothing new changes nothing.
    expect(pay(money, at5)).toBe(money);

    const at12 = settleBetsFromScoreboards({ bets: at5, scoreboards: [board(12)] }).bets!;
    expect(at12[0]!.settledTimes).toBe(2);
    money = pay(money, at12);
    expect(money.wallets.map((w) => w.balance)).toEqual([60, 40]);

    const at15 = settleBetsFromScoreboards({ bets: at12, scoreboards: [board(15)] }).bets!;
    money = pay(money, at15);
    expect(money.wallets.map((w) => w.balance)).toEqual([40, 60]);
  });

  it("finds wallets named for their owner ('Mia's savings account')", async () => {
    const { walletFor } = await import("../storySystems");
    const wallets = [
      { id: "j", name: "Jamie Sullivan", balance: 0, isPlayer: true },
      { id: "rs", name: "Rosa’s savings pot", balance: 0 },
      { id: "rp", name: "Rosa's personal account", balance: 0 },
      { id: "joint", name: "Joint savings account", balance: 0 },
      { id: "m", name: "Mia's savings account", balance: 0 },
    ];
    expect(walletFor(wallets, "Jamie")?.id).toBe("j");
    expect(walletFor(wallets, "Mia")?.id).toBe("m");
    expect(walletFor(wallets, "Mia Sullivan-Diaz")?.id).toBe("m");
    expect(walletFor(wallets, "Rosa Diaz")?.id).toBe("rp");
    expect(walletFor(wallets, "Charles")).toBeUndefined();
  });

  it("leaves a regenerated reply's own texts out of the story prompt", async () => {
    const { withoutTextsFrom, formatSystemsForStoryAI } = await import("../storySystems");
    const index = {
      phone: [{ id: "c", name: "Home", aliases: [], members: ["Rosa", "Oscar"], isGroup: true, developments: [], provenance: [], updatedAt: now, messages: [
        { id: "a", from: "Rosa", text: "Told you he moved.", messageId: "r1" },
        { id: "b", from: "Oscar", text: "I did not mean to hit add.", messageId: "r2" },
      ] }],
    } as never;
    const prompt = formatSystemsForStoryAI(withoutTextsFrom(index, "r2"), { phone: true } as never);
    expect(prompt).toContain("Told you he moved.");
    expect(prompt).not.toContain("hit add");
  });
});

describe("phone nicknames", () => {
  const characters = [
    { id: "pc", canonicalName: "James Welton-Davies", aliases: ["Jamie"] },
    { id: "r", canonicalName: "Rebecca Welton", aliases: ["Rebecca", "Aunt Becca", "Boss"] },
    { id: "t", canonicalName: "Jamie Tartt", aliases: ["Jamie", "Tartt"] },
    { id: "k", canonicalName: "Keeley Jones", aliases: ["Boss"] },
  ];
  const { me, resolve } = phoneNames(characters, { id: "pc", names: ["James Welton-Davies", "Jamie"] });
  const chat = (id: string, members: string[], texts: Array<[string, string]>) => ({
    id, name: "", aliases: [], members, isGroup: false, developments: [], provenance: [], updatedAt: "2026-01-01T00:00:00.000Z",
    messages: texts.map(([from, text], at) => ({ id: `${id}-${at}`, from, text })),
  });

  it("puts a nicknamed player's texts on their own phone, apart from Jamie Tartt", () => {
    expect(me).toBe("James Welton-Davies");
    expect(["Jamie", "Aunt Becca", "Jamie Tartt", "Tartt"].map(resolve)).toEqual(["James Welton-Davies", "Rebecca Welton", "Jamie Tartt", "Jamie Tartt"]);
    expect(resolve("Boss")).toBe("Boss");
  });

  it("joins the two halves of a chat that was split by nickname", () => {
    const chats = [
      chat("a", ["James Welton-Davies", "Rebecca Welton"], [["James Welton-Davies", "I'm at the cemetery x."]]),
      chat("b", ["Jamie", "Rebecca"], [["Jamie", "I'm at the cemetery x."], ["Rebecca", "Stay there, sweetheart."]]),
      chat("c", ["Jamie", "Jamie Tartt"], [["Jamie Tartt", "oi"]]),
    ];
    const joined = renamePhoneChats(chats, resolve);
    expect(joined.map((c) => c.members)).toEqual([["James Welton-Davies", "Rebecca Welton"], ["James Welton-Davies", "Jamie Tartt"]]);
    expect(joined[0]!.messages.map((m) => m.text)).toEqual(["I'm at the cemetery x.", "Stay there, sweetheart."]);
    expect(renamePhoneChats(joined, resolve)).toBe(joined);
    expect(phoneTurnText("Jamie", joined[1]!, "what", me)).toBe('Director: *Jamie texts Jamie Tartt: ("what")*');
  });
});
