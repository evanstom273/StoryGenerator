import type {
  EntityId,
  StoryMessage,
  StoryCurrencyDenomination,
  StoryMoneyEntry,
  StoryMoneyEntrySource,
  StoryMoneyState,
  StoryPendingCharge,
  StoryRecurringPayment,
  StoryWallet,
} from "../types/models";
import { createEntityId } from "./ids";

/**
 * Experimental per-story money: wallets, a ledger, pending charges and paydays.
 *
 * Unlike the old RP mode (a second AI call after every reply), the money check only
 * runs when a turn or reply actually talks about money (see mentionsMoney), and every
 * story-sourced entry is tied to the reply it came from so deleting or regenerating
 * that reply gives the money back.
 */

/** Paydays the story mentions within this many messages of the last payout are ignored. */
export const PAYDAY_REPEAT_WINDOW = 6;
/** Most recent replies checked per sync (older ones are left alone). */
const MAX_CANDIDATES_PER_SYNC = 3;
const MAX_LEDGER = 400;
/** Transcript notes written by the payday button start with this. */
export const MONEY_NOTE_PREFIX = "Money:";

export function createMoneyState(playerName: string, currencySymbol = "£", now = new Date().toISOString()): StoryMoneyState {
  return {
    enabled: true,
    enabledAt: now,
    currencySymbol,
    wallets: [{ id: createEntityId("wallet"), name: playerName, balance: 0, isPlayer: true }],
    ledger: [],
    recurring: [],
    pending: [],
    processed: {},
  };
}

export function roundMoney(amount: number): number {
  return Math.round(amount * 100) / 100;
}

export type MoneyCurrency = Pick<
  StoryMoneyState,
  "currencySymbol" | "currencyName" | "currencyNameSingular" | "wholeNumbers" | "denominations"
>;

export const CURRENCY_PRESETS: Array<{ label: string; denominations: StoryCurrencyDenomination[] }> = [
  {
    label: "Galleons, Sickles, Knuts",
    denominations: [
      { name: "Galleons", singular: "Galleon", per: 17 },
      { name: "Sickles", singular: "Sickle", per: 29 },
      { name: "Knuts", singular: "Knut" },
    ],
  },
  {
    label: "Gold, Silver, Copper",
    denominations: [
      { name: "Gold", per: 10 },
      { name: "Silver", per: 10 },
      { name: "Copper" },
    ],
  },
  {
    label: "Pounds, Shillings, Pence (old)",
    denominations: [
      { name: "Pounds", singular: "Pound", per: 20 },
      { name: "Shillings", singular: "Shilling", per: 12 },
      { name: "Pence", singular: "Penny" },
    ],
  },
];

function asCurrency(currency: MoneyCurrency | string): MoneyCurrency {
  return typeof currency === "string" ? { currencySymbol: currency } : currency;
}

/** The coins in use (largest first) when the currency has several, else null. */
export function activeDenominations(currency: MoneyCurrency | string): StoryCurrencyDenomination[] | null {
  const list = asCurrency(currency).denominations?.filter((d) => d.name.trim());
  return list && list.length >= 2 ? list : null;
}

/** Each coin's worth in the smallest coin, largest first (Galleon 493, Sickle 29, Knut 1). */
export function denominationValues(denominations: StoryCurrencyDenomination[]): number[] {
  const values = new Array<number>(denominations.length).fill(1);
  for (let index = denominations.length - 2; index >= 0; index -= 1) {
    const per = Math.max(1, Math.round(denominations[index]!.per ?? 1));
    values[index] = values[index + 1]! * per;
  }
  return values;
}

/** Whole-number currencies (named "whole numbers", or several coins) never deal in fractions. */
export function isWholeNumberCurrency(currency: MoneyCurrency | string): boolean {
  const c = asCurrency(currency);
  return Boolean(c.wholeNumbers || activeDenominations(c));
}

export function roundForCurrency(amount: number, currency: MoneyCurrency | string): number {
  return isWholeNumberCurrency(currency) ? Math.round(amount) : roundMoney(amount);
}

/** What to call the currency in labels and prompts: "£", "Septims" or "Galleons / Sickles / Knuts". */
export function currencyLabel(currency: MoneyCurrency | string): string {
  const c = asCurrency(currency);
  const coins = activeDenominations(c);
  if (coins) return coins.map((d) => d.name.trim()).join(" / ");
  return c.currencyName?.trim() || c.currencySymbol;
}

/** "1 Galleon = 17 Sickles; 1 Sickle = 29 Knuts" for prompts and settings. */
export function describeExchange(currency: MoneyCurrency | string): string {
  const coins = activeDenominations(currency);
  if (!coins) return "";
  return coins
    .slice(0, -1)
    .map((coin, index) => `1 ${coin.singular?.trim() || coin.name.trim()} = ${Math.max(1, Math.round(coin.per ?? 1))} ${coins[index + 1]!.name.trim()}`)
    .join("; ");
}

export function formatMoney(
  amount: number,
  currency: MoneyCurrency | string,
  opts: { signed?: boolean; compact?: boolean } = {},
): string {
  const c = asCurrency(currency);
  const rounded = roundForCurrency(amount, c);
  const abs = Math.abs(rounded);
  const sign = rounded < 0 ? "−" : opts.signed && rounded > 0 ? "+" : "";
  const coins = activeDenominations(c);
  if (coins) {
    const values = denominationValues(coins);
    let remaining = abs;
    const parts: string[] = [];
    coins.forEach((coin, index) => {
      const count = Math.floor(remaining / values[index]!);
      remaining -= count * values[index]!;
      if (!count) return;
      const name = count === 1 ? coin.singular?.trim() || coin.name.trim() : coin.name.trim();
      parts.push(opts.compact ? `${count.toLocaleString("en-GB")}${coin.name.trim().charAt(0).toLowerCase()}` : `${count.toLocaleString("en-GB")} ${name}`);
    });
    if (!parts.length) {
      const smallest = coins[coins.length - 1]!;
      parts.push(opts.compact ? `0${smallest.name.trim().charAt(0).toLowerCase()}` : `0 ${smallest.name.trim()}`);
    }
    return `${sign}${parts.join(opts.compact ? " " : ", ")}`;
  }
  const body = abs.toLocaleString("en-GB", {
    minimumFractionDigits: Number.isInteger(abs) ? 0 : 2,
    maximumFractionDigits: c.wholeNumbers ? 0 : 2,
  });
  const name = c.currencyName?.trim();
  if (name) {
    const word = abs === 1 ? c.currencyNameSingular?.trim() || name : name;
    return `${sign}${body} ${word}`;
  }
  return `${sign}${c.currencySymbol}${body}`;
}

/**
 * Reads an amount the way you'd type or say it: "8.50", "£8.50", "50 septims",
 * "2 galleons 5 sickles", "2g 5s 3k". Returns it in the currency's stored unit
 * (the smallest coin when there are several), or null if there's no number.
 */
export function parseMoneyAmount(input: string | number, currency: MoneyCurrency | string): number | null {
  if (typeof input === "number") return Number.isFinite(input) ? roundForCurrency(input, currency) : null;
  const text = input.trim();
  if (!text) return null;
  const negative = /^[-−]/.test(text);
  const coins = activeDenominations(currency);
  if (coins) {
    const values = denominationValues(coins);
    const tokens = [...text.matchAll(/(\d[\d,]*(?:\.\d+)?)\s*([a-z]+)?/gi)];
    if (!tokens.length) return null;
    let total = 0;
    for (const token of tokens) {
      const count = Number(token[1]!.replace(/,/g, ""));
      const word = token[2]?.toLowerCase();
      let index = word
        ? coins.findIndex((coin) => [coin.name, coin.singular ?? ""].some((n) => n.trim() && n.trim().toLowerCase().startsWith(word)))
        : -1;
      if (index < 0 && word) index = coins.findIndex((coin) => coin.name.trim().toLowerCase().startsWith(word.charAt(0)));
      if (index < 0) index = 0; // a bare number means the biggest coin
      total += count * values[index]!;
    }
    return Math.round(negative ? -total : total);
  }
  const value = Number(text.replace(/[^0-9.]/g, ""));
  if (!Number.isFinite(value) || !/\d/.test(text)) return null;
  return roundForCurrency(negative ? -value : value, currency);
}

export function playerWallet(state: StoryMoneyState): StoryWallet | undefined {
  return state.wallets.find((wallet) => wallet.isPlayer) ?? state.wallets[0];
}

function fnv(text: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(36);
}

export function messageHash(message: Pick<StoryMessage, "content">): string {
  return fnv(message.content.trim());
}

export function applyEntry(
  state: StoryMoneyState,
  entry: { walletId: EntityId; amount: number; reason: string; source: StoryMoneyEntrySource; messageId?: EntityId; recurringId?: EntityId; occurrence?: string },
  now = new Date().toISOString(),
): StoryMoneyState {
  const wallet = state.wallets.find((candidate) => candidate.id === entry.walletId);
  const amount = roundForCurrency(entry.amount, state);
  if (!wallet || !amount) return state;
  const balanceAfter = roundMoney(wallet.balance + amount);
  const record: StoryMoneyEntry = {
    id: createEntityId("money"),
    walletId: wallet.id,
    amount,
    balanceAfter,
    reason: entry.reason.trim() || (amount > 0 ? "Money in" : "Money out"),
    source: entry.source,
    ...(entry.messageId ? { messageId: entry.messageId } : {}),
    ...(entry.recurringId ? { recurringId: entry.recurringId } : {}),
    ...(entry.occurrence ? { occurrence: entry.occurrence } : {}),
    at: now,
  };
  return {
    ...state,
    wallets: state.wallets.map((candidate) => (candidate.id === wallet.id ? { ...candidate, balance: balanceAfter } : candidate)),
    ledger: [record, ...state.ledger].slice(0, MAX_LEDGER),
  };
}

/** Reverses an entry's effect on its wallet and marks it undone (it stays in the history, struck through). */
export function undoEntry(state: StoryMoneyState, entryId: EntityId, now = new Date().toISOString()): StoryMoneyState {
  const entry = state.ledger.find((candidate) => candidate.id === entryId);
  if (!entry || entry.undoneAt) return state;
  return {
    ...state,
    wallets: state.wallets.map((wallet) =>
      wallet.id === entry.walletId ? { ...wallet, balance: roundMoney(wallet.balance - entry.amount) } : wallet,
    ),
    ledger: state.ledger.map((candidate) => (candidate.id === entryId ? { ...candidate, undoneAt: now } : candidate)),
  };
}

/** Sets a wallet to an exact balance, recorded as a manual adjustment. */
export function setWalletBalance(state: StoryMoneyState, walletId: EntityId, balance: number, now = new Date().toISOString()): StoryMoneyState {
  const wallet = state.wallets.find((candidate) => candidate.id === walletId);
  if (!wallet) return state;
  return applyEntry(state, { walletId, amount: roundForCurrency(balance, state) - wallet.balance, reason: "Balance set by hand", source: "manual" }, now);
}

export function payRecurring(
  state: StoryMoneyState,
  recurringId: EntityId,
  opts: { source: "payday" | "story"; messageId?: EntityId; latestMessageId?: EntityId; amount?: number; now?: string; occurrence?: string },
): StoryMoneyState {
  const recurring = state.recurring.find((candidate) => candidate.id === recurringId);
  if (!recurring) return state;
  const now = opts.now ?? new Date().toISOString();
  const amount = typeof opts.amount === "number" && opts.amount !== 0 ? opts.amount : recurring.amount;
  const to = recurring.toWalletId ? state.wallets.find((w) => w.id === recurring.toWalletId) : undefined;
  let next = applyEntry(
    state,
    { walletId: recurring.walletId, amount: to ? -Math.abs(amount) : amount, reason: recurring.label, source: opts.source, messageId: opts.messageId, recurringId, occurrence: opts.occurrence },
    now,
  );
  // A transfer moves the money: what leaves one wallet goes into the other.
  if (to) {
    next = applyEntry(
      next,
      { walletId: to.id, amount: Math.abs(amount), reason: recurring.label, source: opts.source, messageId: opts.messageId, recurringId, occurrence: opts.occurrence },
      now,
    );
  }
  return {
    ...next,
    recurring: next.recurring.map((candidate) =>
      candidate.id === recurringId
        ? {
            ...candidate,
            lastPaidAt: now,
            lastPaidAtMessageId: opts.latestMessageId ?? opts.messageId ?? candidate.lastPaidAtMessageId,
            ...(opts.occurrence
              ? { paidOccurrences: [...(candidate.paidOccurrences ?? []).filter((key) => key !== opts.occurrence), opts.occurrence].slice(-200) }
              : {}),
          }
        : candidate,
    ),
  };
}

/** "+£20 for Jamie", or for a transfer "£750 from Jamie to Joint savings". */
export function describeRecurring(state: StoryMoneyState, recurring: StoryRecurringPayment): string {
  const name = (id: EntityId | undefined) => state.wallets.find((w) => w.id === id)?.name ?? "?";
  return recurring.toWalletId
    ? `${formatMoney(Math.abs(recurring.amount), state)} from ${name(recurring.walletId)} to ${name(recurring.toWalletId)}`
    : `${formatMoney(recurring.amount, state, { signed: true })} for ${name(recurring.walletId)}`;
}

/** True when a recurring payment was paid within PAYDAY_REPEAT_WINDOW messages of `messageId`. */
export function paidRecently(recurring: StoryRecurringPayment, messages: StoryMessage[], messageId: EntityId): boolean {
  if (!recurring.lastPaidAtMessageId) return false;
  const paidAt = messages.findIndex((message) => message.id === recurring.lastPaidAtMessageId);
  const current = messages.findIndex((message) => message.id === messageId);
  if (paidAt < 0 || current < 0) return false;
  return current - paidAt <= PAYDAY_REPEAT_WINDOW;
}

export function buildPaydayNote(state: StoryMoneyState, recurring: StoryRecurringPayment): string {
  const wallet = state.wallets.find((candidate) => candidate.id === recurring.walletId);
  const to = recurring.toWalletId ? state.wallets.find((candidate) => candidate.id === recurring.toWalletId) : undefined;
  if (to) {
    return `${MONEY_NOTE_PREFIX} ${recurring.label} (${formatMoney(Math.abs(recurring.amount), state)}) moved from ${wallet?.name ?? "the wallet"} to ${to.name}.${wallet ? ` ${wallet.name} now has ${formatMoney(wallet.balance, state)};` : ""} ${to.name} now has ${formatMoney(to.balance, state)}.`;
  }
  const direction = recurring.amount >= 0 ? "went into" : "came out of";
  return `${MONEY_NOTE_PREFIX} ${recurring.label} (${formatMoney(recurring.amount, state, { signed: true })}) ${direction} ${wallet?.name ?? "the wallet"}${wallet ? `. ${wallet.name} now has ${formatMoney(wallet.balance, state)}` : ""}.`;
}

export function isMoneyNote(message: Pick<StoryMessage, "role" | "content">): boolean {
  return message.role === "system" && message.content.trim().startsWith(MONEY_NOTE_PREFIX);
}

const MONEY_WORDS =
  /[£$€¥]|\b\d+(?:\.\d+)?\s?(?:p|pence|quid|bucks?|dollars?|pounds?|euros?|cents?|grand)\b|\b(?:pay|pays|paid|paying|payment|cost|costs|price|priced|buy|buys|bought|buying|purchase[ds]?|spend|spends|spent|owe[ds]?|owing|lend|lent|borrow(?:ed)?|cash|money|wallet|purse|tip|tipped|allowance|pocket money|wages?|salary|payday|paycheck|paycheque|rent|bills|the bill|refund(?:ed)?|fees?|afford|expensive|broke|skint|savings|bank|debit|credit card|venmo|transfer(?:red)?|deposit(?:ed)?|withdr[ae]w|atm|invoice|receipt|checkout|till|cashier|sold|sell|sells|selling|winnings|lottery|bribe|that'?ll be|comes to|how much|keep the change|on the house|hundred|thousand|grand|payout|paid out|wire[ds]?|account|balance|landed|cleared|tab)\b/i;

/** Cheap gate so most replies never trigger a money call. */
export function mentionsMoney(text: string, extraWords: string[] = []): boolean {
  if (MONEY_WORDS.test(text)) return true;
  const lower = text.toLowerCase();
  return extraWords.some((word) => word.trim().length > 2 && lower.includes(word.trim().toLowerCase()));
}

export interface MoneyCandidate {
  message: StoryMessage;
  /** The user turns (player lines, Director notes) leading into this reply. */
  turnText: string;
}

/**
 * Brings the ledger in line with the transcript:
 * - story entries whose reply was deleted, regenerated or edited are undone (edited ones are re-checked);
 * - payday entries whose transcript note was deleted are undone;
 * - pending charges from replies that no longer exist are dropped.
 */
export function reconcileMoneyWithMessages(
  state: StoryMoneyState,
  messages: StoryMessage[],
  now = new Date().toISOString(),
): { state: StoryMoneyState; changed: boolean } {
  const byId = new Map(messages.map((message) => [message.id, message]));
  let next = state;
  let changed = false;

  const staleMessageIds = new Set<string>();
  for (const [messageId, hash] of Object.entries(state.processed)) {
    const message = byId.get(messageId);
    if (!message || messageHash(message) !== hash) staleMessageIds.add(messageId);
  }

  for (const entry of state.ledger) {
    if (entry.undoneAt || !entry.messageId) continue;
    const gone = !byId.has(entry.messageId);
    const edited = entry.source === "story" && staleMessageIds.has(entry.messageId);
    if (gone || edited) {
      next = undoEntry(next, entry.id, now);
      changed = true;
    }
  }

  if (staleMessageIds.size) {
    const processed = { ...next.processed };
    for (const id of staleMessageIds) delete processed[id];
    next = { ...next, processed };
    changed = true;
  }

  const pending = next.pending.filter((charge) => byId.has(charge.messageId) && !staleMessageIds.has(charge.messageId));
  if (pending.length !== next.pending.length) {
    next = { ...next, pending };
    changed = true;
  }

  return { state: next, changed };
}

/** Assistant replies since money was switched on that haven't been checked yet (newest few only). */
export function findMoneyCandidates(state: StoryMoneyState, messages: StoryMessage[]): MoneyCandidate[] {
  const enabledAt = Date.parse(state.enabledAt);
  const candidates: MoneyCandidate[] = [];
  for (let index = 0; index < messages.length; index += 1) {
    const message = messages[index]!;
    if (message.role !== "assistant") continue;
    if (Number.isFinite(enabledAt) && Date.parse(message.timestamp) <= enabledAt) continue;
    if (state.processed[message.id] === messageHash(message)) continue;
    const turn: string[] = [];
    for (let back = index - 1; back >= 0; back -= 1) {
      const previous = messages[back]!;
      if (previous.role === "assistant") break;
      if (previous.role === "user") turn.unshift(`${previous.speakerName || previous.speakerType || "Player"}: ${previous.content}`);
    }
    candidates.push({ message, turnText: turn.join("\n") });
  }
  return candidates.slice(-MAX_CANDIDATES_PER_SYNC);
}

export function markProcessed(state: StoryMoneyState, message: StoryMessage, messages: StoryMessage[]): StoryMoneyState {
  const live = new Set(messages.map((candidate) => candidate.id));
  const processed: Record<string, string> = {};
  for (const [id, hash] of Object.entries(state.processed)) if (live.has(id)) processed[id] = hash;
  processed[message.id] = messageHash(message);
  return { ...state, processed };
}

export interface MoneyExtraction {
  transactions: Array<{ wallet: string; amount: number; reason: string }>;
  pending: Array<{ wallet: string; description: string; amount: number }>;
  settlePending: string[];
  dropPending: string[];
  paydays: Array<{ recurringId: string; amount?: number }>;
}

export function buildMoneyExtractionPrompt(
  state: StoryMoneyState,
  candidate: MoneyCandidate,
  recentlyPaidIds: Set<string>,
): { system: string; user: string } {
  const sym = state;
  const wallets = state.wallets.map((w) => `- ${w.name}: ${formatMoney(w.balance, sym)}${w.isPlayer ? " (player character)" : ""}`).join("\n");
  const pending = state.pending.length
    ? state.pending.map((p) => `- id ${p.id}: ${p.description}, ${formatMoney(p.amount, sym)} from ${state.wallets.find((w) => w.id === p.walletId)?.name ?? "?"}`).join("\n")
    : "None";
  const recurring = state.recurring.length
    ? state.recurring
        .map(
          (r) =>
            `- id ${r.id}: ${r.label}, ${describeRecurring(state, r)}${r.schedule ? " (SCHEDULED: runs automatically, never pay here)" : recentlyPaidIds.has(r.id) ? " (ALREADY PAID just now: never pay again)" : ""}`,
        )
        .join("\n")
    : "None set up";

  const system = [
    "You track money in an interactive story. Read the turn and the reply, and report ONLY money that actually changed hands, as JSON.",
    "Rules:",
    "- A transaction is money that actually moved for one of the wallets listed: paying for something, being given or lent cash, wages received, a refund. Amounts are signed: negative leaves the wallet, positive comes in.",
    "- Use the exact amount the story states (\"eight-fifty\" = 8.5). If money clearly moved but no amount is said, estimate a realistic amount for the setting and its currency.",
    "- A price that's quoted but not paid yet goes in pending, not transactions. When a listed pending charge is paid, put its id in settlePending (and add the transaction). If the purchase is abandoned, put its id in dropPending.",
    "- If the story says a listed regular payment has arrived or gone out (\"my allowance has gone in\", \"three days later, payday\", \"rent came out\"), add it to paydays with its id. Leave amount out to pay the listed amount. Only include a different amount when the TURN (the player's or Director's own words) states it; a different figure that appears only in the Reply is not authoritative, so ignore it. Never pay one marked ALREADY PAID.",
    "- The player's own turn counts as much as the reply: if their turn says money arrived, was paid or was spent (in first person, \"I check my phone, the eighty-five hundred lands\", or as a Director note), that's a transaction. Spelled-out amounts count (\"eighty-five hundred\" = 8500, \"two grand\" = 2000).",
    "- Usual prices: if the story has one of the listed usual-price things happen (\"he resprays the car\" for a Pay 'n' Spray) and nobody names a different price, charge the usual price. A price the story or the player states overrides it.",
    "- Wallet names must match the list. Ignore money that only other characters (not listed) spend, hypotheticals, prices people merely talk about, and anything already reflected in the balances.",
    "- Usually nothing changes: then return empty arrays.",
    'Return exactly: {"transactions":[{"wallet":"","amount":0,"reason":""}],"pending":[{"wallet":"","description":"","amount":0}],"settlePending":[],"dropPending":[],"paydays":[{"recurringId":"","amount":0}]}',
  ].join("\n");

  const user = [
    `Currency: ${describeCurrencyForPrompt(state)}`,
    "Wallets:",
    wallets,
    "Pending (quoted, not yet paid):",
    pending,
    "Regular payments:",
    recurring,
    "Usual prices:",
    (state.prices ?? []).length ? (state.prices ?? []).map((price) => `- ${price.label}: ${formatMoney(price.amount, sym)}`).join("\n") : "None set",
    "",
    "Turn:",
    candidate.turnText.trim() || "(none)",
    "",
    "Reply:",
    candidate.message.content,
  ].join("\n");

  return { system, user };
}

function describeCurrencyForPrompt(state: MoneyCurrency): string {
  const coins = activeDenominations(state);
  if (coins) {
    const values = denominationValues(coins);
    const example = formatMoney(-(2 * values[0]! + 5 * values[1]!), state);
    return `${currencyLabel(state)} (${describeExchange(state)}). Write amounts as text in these coins, e.g. "${example}".`;
  }
  if (state.currencyName?.trim()) {
    return `${state.currencyName.trim()} (written after the number, e.g. "${formatMoney(50, state)}")${state.wholeNumbers ? "; whole numbers only, no fractions" : ""}`;
  }
  return state.currencySymbol;
}

function toNumber(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") {
    const parsed = Number(value.replace(/[^0-9.\-]/g, ""));
    if (Number.isFinite(parsed)) return parsed;
  }
  return undefined;
}

export function parseMoneyExtraction(text: string, currency: MoneyCurrency | string = "£"): MoneyExtraction {
  const amountOf = (value: unknown) =>
    typeof value === "number" || typeof value === "string" ? parseMoneyAmount(value, currency) ?? undefined : toNumber(value);
  const empty: MoneyExtraction = { transactions: [], pending: [], settlePending: [], dropPending: [], paydays: [] };
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return empty;
  let obj: Record<string, unknown>;
  try {
    obj = JSON.parse(text.slice(start, end + 1)) as Record<string, unknown>;
  } catch {
    return empty;
  }
  const list = (value: unknown) => (Array.isArray(value) ? value.filter((v): v is Record<string, unknown> => Boolean(v && typeof v === "object")) : []);
  const ids = (value: unknown) => (Array.isArray(value) ? value.filter((v): v is string => typeof v === "string" && Boolean(v.trim())) : []);
  return {
    transactions: list(obj.transactions)
      .map((t) => ({ wallet: String(t.wallet ?? "").trim(), amount: amountOf(t.amount) ?? 0, reason: String(t.reason ?? "").trim() }))
      .filter((t) => t.wallet && t.amount !== 0),
    pending: list(obj.pending)
      .map((p) => ({ wallet: String(p.wallet ?? "").trim(), description: String(p.description ?? "").trim(), amount: Math.abs(amountOf(p.amount) ?? 0) }))
      .filter((p) => p.wallet && p.amount > 0),
    settlePending: ids(obj.settlePending),
    dropPending: ids(obj.dropPending),
    paydays: list(obj.paydays)
      .map((p) => ({ recurringId: String(p.recurringId ?? "").trim(), amount: amountOf(p.amount) }))
      .filter((p) => p.recurringId),
  };
}

function findWallet(state: StoryMoneyState, name: string): StoryWallet | undefined {
  const key = name.trim().toLowerCase();
  return (
    state.wallets.find((wallet) => wallet.name.trim().toLowerCase() === key) ??
    state.wallets.find((wallet) => wallet.name.toLowerCase().includes(key) || key.includes(wallet.name.toLowerCase()))
  );
}

const SMALL_NUMBER_WORDS = [
  "zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten",
  "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen",
];
const TENS_WORDS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];

function numberWords(n: number): string[] {
  if (!Number.isInteger(n) || n < 0 || n >= 1000) return [];
  if (n < 20) return [SMALL_NUMBER_WORDS[n]!];
  if (n < 100) {
    const tens = TENS_WORDS[Math.floor(n / 10)]!;
    const unit = n % 10;
    return unit ? [`${tens}-${SMALL_NUMBER_WORDS[unit]}`, `${tens} ${SMALL_NUMBER_WORDS[unit]}`] : [tens];
  }
  const hundreds = `${SMALL_NUMBER_WORDS[Math.floor(n / 100)]} hundred`;
  const rest = n % 100;
  if (!rest) return n < 200 ? [hundreds, "a hundred"] : [hundreds];
  const forms = numberWords(rest).flatMap((words) => [`${hundreds} and ${words}`, `${hundreds} ${words}`]);
  return n < 200 ? [...forms, ...forms.map((form) => form.replace(/^one hundred/, "a hundred"))] : forms;
}

/** Whether the player's/Director's own turn states this amount (as digits or words). */
export function turnMentionsAmount(turnText: string, amount: number, currency: MoneyCurrency): boolean {
  const text = turnText.toLowerCase();
  if (!text.trim()) return false;
  const coins = activeDenominations(currency);
  const counts = coins
    ? (() => {
        const values = denominationValues(coins);
        let remaining = Math.abs(Math.round(amount));
        return values.map((value) => {
          const count = Math.floor(remaining / value);
          remaining -= count * value;
          return count;
        }).filter(Boolean);
      })()
    : [Math.abs(amount)];
  return counts.every((count) => {
    const digits = Number.isInteger(count) ? String(count) : count.toFixed(2);
    if (new RegExp(`(^|[^0-9.])${digits.replace(".", "\\.")}([^0-9]|$)`).test(text)) return true;
    if (Number.isInteger(count) && count >= 1000 && text.includes(count.toLocaleString("en-GB"))) return true;
    return numberWords(Math.round(count)).some((words) => new RegExp(`\\b${words}\\b`).test(text));
  });
}

export function applyMoneyExtraction(
  state: StoryMoneyState,
  extraction: MoneyExtraction,
  candidate: MoneyCandidate,
  messages: StoryMessage[],
  now = new Date().toISOString(),
): StoryMoneyState {
  const messageId = candidate.message.id;
  let next = state;

  for (const transaction of extraction.transactions) {
    const wallet = findWallet(next, transaction.wallet);
    if (!wallet) continue;
    next = applyEntry(next, { walletId: wallet.id, amount: transaction.amount, reason: transaction.reason, source: "story", messageId }, now);
  }

  for (const payday of extraction.paydays) {
    const recurring = next.recurring.find((candidateRecurring) => candidateRecurring.id === payday.recurringId);
    // Scheduled payments run on the story's calendar, never from a mention.
    if (!recurring || recurring.schedule || paidRecently(recurring, messages, messageId)) continue;
    // Lyra sets the regular amounts. A different figure only counts when her own turn
    // says it; one the story AI made up in its reply ("twenty-five standard") doesn't.
    const override =
      typeof payday.amount === "number" && payday.amount !== recurring.amount && turnMentionsAmount(candidate.turnText, payday.amount, next)
        ? payday.amount
        : undefined;
    next = payRecurring(next, recurring.id, { source: "story", messageId, amount: override, now });
  }

  const remove = new Set([...extraction.settlePending, ...extraction.dropPending]);
  let pending: StoryPendingCharge[] = next.pending.filter((charge) => !remove.has(charge.id));
  for (const quote of extraction.pending) {
    const wallet = findWallet(next, quote.wallet);
    if (!wallet) continue;
    pending = [
      ...pending.filter((charge) => charge.description.toLowerCase() !== quote.description.toLowerCase()),
      { id: createEntityId("pending"), walletId: wallet.id, description: quote.description || "Purchase", amount: roundForCurrency(quote.amount, next), messageId, at: now },
    ];
  }
  return markProcessed({ ...next, pending }, candidate.message, messages);
}

/** The block the story model sees each turn while money is on. */
export function formatMoneyForPrompt(state: StoryMoneyState): string {
  if (!state.enabled || !state.wallets.length) return "";
  const sym = state;
  const lines = [
    ...state.wallets.map((wallet) => `- ${wallet.name}${wallet.isPlayer ? " (player character)" : ""}: ${formatMoney(wallet.balance, sym)}`),
    ...state.pending.map((charge) => `- Quoted, not paid yet: ${charge.description} ${formatMoney(charge.amount, sym)}`),
  ];
  const regular = state.recurring.map(
    (r) => `- ${r.label}: ${describeRecurring(sym, r)}`,
  );
  const prices = (state.prices ?? []).map((price) => `- ${price.label}: ${formatMoney(price.amount, sym)}`);
  return [
    ...lines,
    ...(regular.length
      ? ["Regular payments (these are the amounts; don't change them unless the player says so):", ...regular]
      : []),
    ...(prices.length ? ["Usual prices in this story (use these when they come up):", ...prices] : []),
    "These are the real balances. Characters can't spend money they don't have: a card can decline, someone can come up short or ask to borrow. Don't announce balances unless it's natural to the scene.",
  ].join("\n");
}

/**
 * A branch copies its story's money as it stood at the branch point: entries from
 * replies after the cut are undone, and everything else is re-pointed at the branch's
 * copies of the messages.
 */
export function remapMoneyForBranch(state: StoryMoneyState, idMap: Map<EntityId, EntityId>, now = new Date().toISOString()): StoryMoneyState {
  let next = state;
  for (const entry of state.ledger) {
    if (!entry.undoneAt && entry.messageId && !idMap.has(entry.messageId)) next = undoEntry(next, entry.id, now);
  }
  const processed: Record<string, string> = {};
  for (const [id, hash] of Object.entries(next.processed)) {
    const mapped = idMap.get(id);
    if (mapped) processed[mapped] = hash;
  }
  return {
    ...next,
    ledger: next.ledger
      .filter((entry) => !entry.messageId || idMap.has(entry.messageId))
      .map((entry) => (entry.messageId ? { ...entry, messageId: idMap.get(entry.messageId)! } : entry)),
    pending: next.pending.filter((charge) => idMap.has(charge.messageId)).map((charge) => ({ ...charge, messageId: idMap.get(charge.messageId)! })),
    recurring: next.recurring.map((recurring) => {
      const mapped = recurring.lastPaidAtMessageId ? idMap.get(recurring.lastPaidAtMessageId) : undefined;
      const { lastPaidAtMessageId: _old, ...rest } = recurring;
      return mapped ? { ...rest, lastPaidAtMessageId: mapped } : rest;
    }),
    processed,
  };
}

/** A sequel starts with the parent's balances and regular payments, and a fresh history. */
export function carryMoneyIntoSequel(state: StoryMoneyState, now = new Date().toISOString()): StoryMoneyState {
  return {
    ...state,
    enabledAt: now,
    ledger: [],
    pending: [],
    processed: {},
    recurring: state.recurring.map(({ lastPaidAtMessageId: _old, ...rest }) => rest),
  };
}
