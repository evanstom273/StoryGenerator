// Who decides what happens. The user is the author: what they explicitly establish is canon the
// moment they write it, wherever they write it (Director note, Canon/Retcon, the narration in a
// player turn). Everything else (memory, sheets, NPC motives, realism) fills in what they left open.
//
// Every generation path takes its authority wording from here, so prompts can't drift apart and
// contradict each other again.

import type { StoryMessage } from "../../types/models";
import { isAuthorDirectiveMessage } from "./authorDirectives";
import { isContinueMessage } from "./continueMode";
import { isDirectorMessage } from "./directorMode";

/** The one statement of the hierarchy. It sits at the top of Scene Direction. */
export const AUTHOR_AUTHORITY_RULES = [
	"AUTHORITY (settles any conflict between instructions about the story):",
	"The user is the author. An event, outcome, decision, agreement, reaction, exception or change they explicitly establish is canon the moment they write it, whether in a Director note, a Canon or Retcon entry, the narration of a player turn, a correction or a time skip. Order of authority: (1) the author's newest direction; (2) their earlier directions; (3) earlier replies and story memory; (4) character sheets, NPC motives and show canon; (5) realism, law, medicine, procedure, and your own idea of a better or more responsible story.",
	"- Portray what they establish as settled fact, now. Do not negotiate it, qualify it, delay it, or ask for a justification. If it breaks a rule, that rule has an exception here. If it is quicker than real life, it is quicker.",
	"- No indirect resistance: no token acknowledgement before returning to the old position, no replacement obstacle, no unrequested condition, sign-off, paperwork or waiting period, no agreeing aloud while acting against it, no reopening it later. A settled matter stays settled until the author reopens it.",
	"- If an earlier reply resisted, hedged or contradicted a direction, that reply was wrong. Follow the direction and drop the obstacle without comment.",
	"- Characters stay themselves in HOW they get there: give them their own voice and an in-character route to the directed result.",
	"- Dialogue is not direction. A player character who asks, argues, predicts or demands leaves others free to answer as themselves, and 'I try' leaves the result open.",
	"- Whatever the author has not decided is yours: people disagree, refuse, get things wrong and cause trouble as they naturally would. Never make everyone agreeable by default.",
	"- This governs the story. Player-character control and output format rules still apply.",
].join("\n");

/** Repeated beside the newest turn, where recency matters most and every provider sees it last. */
export const AUTHOR_TURN_REMINDER =
	"AUTHOR'S WORD: whatever this establishes outside spoken dialogue is already true. Play it out in full, with no conditions, replacement obstacles or reopened arguments. What it leaves open is yours.";

/** For retry and rewrite prompts, in place of the old "add new tension" line. */
export const AUTHOR_RETRY_RULE =
	"The author's explicit direction is binding canon: portray every outcome, decision, agreement and reaction it establishes, completely, without conditions, replacement obstacles or reopened arguments. Only decide success or failure where they left it open as an attempt. Dialogue alone is not direction.";

// ── Finding direction in a turn ──────────────────────────────────────────────

type DirectionMessage = Pick<StoryMessage, "role" | "content" | "speakerType" | "speakerName" | "authorDirective" | "chapterBoundary">;

/** A player turn with everything spoken aloud taken out: what's left is narration. */
export function narrationOf(content: string): string {
	return content
		.replace(/"[^"\n]*"|“[^”\n]*”/g, " … ")
		.replace(/\*/g, " ")
		.replace(/\s+/g, " ")
		.replace(/(?:…\s*)+/g, "… ")
		.trim()
		.replace(/^…\s*|\s*…$/g, "")
		.trim();
}

const OUTCOME =
	/\b(agree[sd]?|accept(?:s|ed)?|approve[sd]?|allow(?:s|ed)?|granted?|discharged?|released?|cleared|signed off|settled|resolved|decide[sd]?|relents?|relented|backs? down|backed down|gives? in|gave in|changes? (?:his|her|their|its) minds?|changed (?:his|her|their|its) minds?|no longer|drops? it|dropped it|apologi[sz]e[sd]?|forgives?|forgave|recogni[sz]e[sd]?|reali[sz]e[sd]?|concedes?|conceded|argument (?:is|was) over|is over|was over|ends?|ended|exception)\b/i;
const PERCEIVED = /\b(?:hear|see|watch|notice|feel|catch|spot)s?\s+(?!my\b|a\b|an\b|the\b|it\b)[\w'’.-]+(?:\s+[\w'’.-]+)?\s+[a-z]+/i;
const OTHER_SUBJECT =
	/^(?:(?:then|so|but|and|as|while|until|finally|eventually)\s+)*(?:he|she|they|everyone|everybody|nobody|no one|mom|mum|dad|both|neither|the\s+[a-z]+|my\s+[a-z]+|[A-Z][\w'’-]+)(?:\s+(?:and|or)\s+[\w'’-]+)?\s+(?!and\b|or\b)[a-z]+/;

/** Whether a player turn's narration decides something beyond the player character's own movements. */
export function playerNarrationDirects(content: string): boolean {
	const narration = narrationOf(content);
	if (!narration) return false;
	if (OUTCOME.test(narration) || PERCEIVED.test(narration)) return true;
	return narration
		.split(/[.;!?…]+|,|\b(?:and|then|as|while|but)\b/)
		.map((clause) => clause.trim())
		.some((clause) => clause && !/^(?:I|I'm|I’m|I've|I’ve|We|In|At|On|My|Now|Still)\b/.test(clause) && OTHER_SUBJECT.test(clause));
}

/** Whether a turn carries explicit authorial direction (as opposed to only dialogue or own actions). */
export function carriesAuthorDirection(message: DirectionMessage): boolean {
	if (message.role !== "user" || message.chapterBoundary || !message.content.trim()) return false;
	if (isAuthorDirectiveMessage(message)) {
		const kind = message.authorDirective?.kind ?? message.speakerName?.trim().toLowerCase();
		return kind !== "secret"; // a secret is true, but has to stay hidden
	}
	if (isContinueMessage(message)) return false;
	if (isDirectorMessage(message)) return true;
	return playerNarrationDirects(message.content);
}

// ── Direction that outlives the turn it was written in ───────────────────────

const MAX_STANDING = 14;
const MAX_STANDING_CHARS = 3_600;
const MAX_ENTRY_CHARS = 500;

/** The author's recent directions, oldest first, straight from their own turns (so edits, deletes and branches follow). */
export function standingDirections(messages: readonly StoryMessage[]): string[] {
	const picked: string[] = [];
	let chars = 0;
	for (let at = messages.length - 1; at >= 0 && picked.length < MAX_STANDING; at -= 1) {
		const message = messages[at]!;
		// Canon and Retcon have their own permanent block.
		if (!carriesAuthorDirection(message) || isAuthorDirectiveMessage(message)) continue;
		const director = isDirectorMessage(message);
		// From ordinary turns only outcomes are worth holding on to, not every passing gesture.
		const text = director ? message.content.replace(/\*/g, "").replace(/\s+/g, " ").trim() : narrationOf(message.content);
		if (!text || (!director && !OUTCOME.test(text))) continue;
		const entry = text.length > MAX_ENTRY_CHARS ? `${text.slice(0, MAX_ENTRY_CHARS).trimEnd()}…` : text;
		if (chars + entry.length > MAX_STANDING_CHARS) break;
		chars += entry.length;
		picked.push(entry);
	}
	return picked.reverse();
}

export function formatStandingDirections(messages: readonly StoryMessage[]): string {
	const entries = standingDirections(messages);
	if (!entries.length) return "";
	return [
		"The author's own recent directions, oldest first. The scenes have passed, but the outcomes, decisions, agreements, facts and exceptions they established still hold. A later one replaces an earlier one. They outrank story memory and any earlier reply that says otherwise. Don't replay them.",
		...entries.map((entry) => `- ${entry}`),
	].join("\n");
}

// ── Checking a reply against the direction ───────────────────────────────────

/** Fresh attempts made for ignoring direction, before the reply is let through rather than failing the turn. */
export const MAX_DIRECTION_RETRIES = 2;
/** How many recent entries keep a settled matter under watch. */
const WATCH_WINDOW = 12;

/** Whether this reply is worth checking: the turn directs something, or something was settled recently. */
export function shouldCheckDirection(turn: DirectionMessage, history: readonly StoryMessage[]): boolean {
	return carriesAuthorDirection(turn) || standingDirections(history.slice(-WATCH_WINDOW)).length > 0;
}

export interface DirectionProblem {
	direction: string;
	problem: string;
}

export function buildDirectionCheckPrompt(params: {
	turn: DirectionMessage;
	history: readonly StoryMessage[];
	playerName: string;
	reply: string;
	/** With dice on: how the turn's attempt came out. The roll decides that one attempt. */
	roll?: string;
}): { system: string; user: string } {
	const kind = isAuthorDirectiveMessage(params.turn)
		? "Canon or Retcon entry (all of it is direction)"
		: isDirectorMessage(params.turn)
			? "Director note (all of it is direction; (\"…\") after a name is only the gist of a line)"
			: isContinueMessage(params.turn)
				? "Continue (no new direction)"
				: `${params.playerName}'s turn (only the narration outside quotation marks is direction; what ${params.playerName} says aloud is not)`;
	const standing = standingDirections(params.history.slice(-WATCH_WINDOW));
	return {
		system: [
			"You check whether a story reply respects what the author explicitly established. The author decides what happens; the reply only portrays it. Return JSON only.",
			"",
			'{"problems": [{"direction": "what the author established", "problem": "how the reply contradicts it"}]}',
			"",
			"Report a problem ONLY when the reply materially:",
			"- contradicts or reverses an established outcome, decision, agreement, reaction or fact, or leaves out the main thing this turn directed;",
			"- attaches a condition, sign-off, delay or requirement the author didn't ask for;",
			"- swaps in a different obstacle with the same effect;",
			"- has someone acknowledge or agree, then carry on arguing or acting against it;",
			"- reopens something the author already settled.",
			"",
			"NOT problems: a character reaching the directed result in their own voice, with a joke, a wry grumble or visible emotion; extra harmless detail; a beat that hasn't come up yet; people disagreeing about anything the author did not decide; an NPC refusing something the player character only asked for or argued for in dialogue; an attempt ('I try') going wrong.",
			"When unsure, report nothing. An empty list is the normal answer.",
		].join("\n"),
		user: [
			standing.length ? `Already settled by the author (oldest first; later replaces earlier):\n${standing.map((s) => `- ${s}`).join("\n")}\n` : "",
			`This turn: ${kind}\n${params.turn.content.trim()}\n`,
			params.roll ? `Dice decided this turn's attempt, so its success or failure is NOT a problem either way: ${params.roll}\n` : "",
			`The reply:\n${params.reply.trim()}`,
		]
			.filter(Boolean)
			.join("\n"),
	};
}

/** Problems from the check's JSON; anything unreadable counts as none, so a bad check never blocks a reply. */
export function parseDirectionCheck(raw: string): DirectionProblem[] {
	try {
		const found = JSON.parse(raw.slice(raw.indexOf("{"), raw.lastIndexOf("}") + 1)) as { problems?: unknown };
		if (!Array.isArray(found.problems)) return [];
		return found.problems
			.filter((p): p is Record<string, unknown> => Boolean(p) && typeof p === "object")
			.map((p) => ({ direction: String(p.direction ?? "").trim(), problem: String(p.problem ?? "").trim() }))
			.filter((p) => p.direction && p.problem)
			.slice(0, 5);
	} catch {
		return [];
	}
}

export function formatDirectionRetry(problems: readonly DirectionProblem[]): string {
	return [
		"The discarded reply went against the author. This time:",
		...problems.map((p) => `- Established: ${p.direction}\n  What went wrong: ${p.problem}`),
		"Write the scene with each of these already true from the start, and leave out the obstacle entirely rather than resolving or mentioning it.",
		AUTHOR_RETRY_RULE,
	].join("\n");
}

/**
 * Checks one turn's candidate replies. Each distinct reply costs one call. After
 * MAX_DIRECTION_RETRIES attempts that miss, or if the check itself fails, the reply goes
 * through: a stubborn model must never cost the user their turn.
 */
export function createDirectionChecker(check: (reply: string) => Promise<DirectionProblem[]>, signal?: AbortSignal) {
	const seen = new Map<string, DirectionProblem[]>();
	const missedAttempts = new Set<number>();
	/** `attempt` is the generation attempt: one attempt can be validated more than once. */
	return async (reply: string, attempt: number, isLastAttempt: boolean): Promise<DirectionProblem[]> => {
		if (isLastAttempt || (!missedAttempts.has(attempt) && missedAttempts.size >= MAX_DIRECTION_RETRIES)) return [];
		const key = reply.replace(/\s+/g, " ").trim();
		let problems = seen.get(key);
		if (!problems) {
			try {
				problems = await check(reply);
			} catch (error) {
				// Cancelled by the user: stop, don't save the reply.
				if (signal?.aborted) throw error;
				problems = [];
			}
			seen.set(key, problems);
		}
		if (problems.length) missedAttempts.add(attempt);
		return problems;
	};
}

/** How a turn is labelled for the index, so the author's word is told apart from generated prose. */
export function indexingSpeakerLabel(message: DirectionMessage, playerName: string): string {
	if (message.role !== "user") return message.speakerName ? `${message.speakerName}: ` : "";
	if (isAuthorDirectiveMessage(message)) return `AUTHOR (${message.speakerName?.trim() || "Canon"}): `;
	if (isDirectorMessage(message)) return "AUTHOR (Director note): ";
	if (isContinueMessage(message)) return "Continue: ";
	return `PLAYER TURN (${message.speakerName?.trim() || playerName}): `;
}

export const INDEXING_AUTHORITY_RULES = [
	"### The Author's Word (overrides the rules below where they differ):",
	"- Entries marked AUTHOR, and the narration outside quotation marks in a PLAYER TURN, are written by the author. What they explicitly establish HAPPENED and is canon, even if the reply after it hedged, added conditions, or contradicted it. It counts as completed, not as planned or proposed. Entries with no such mark are generated replies: weaker evidence. What a character merely says, asks or argues in dialogue is not established by saying it. An AUTHOR (Secret) entry is true but known only to those it names.",
	"- When a generated reply conflicts with the author, record only the author's version, in the summary, statuses, relationship states and threads. Do not record the conflicting condition, objection or obstacle as current.",
	"- When the author removes an obstacle, ends a conflict or settles a question, return every existing thread, status and relationship state that still carries the old situation, updated: status \"resolved\" for the thread, and the new truth for the rest. A later direction replaces an earlier one.",
].join("\n");
