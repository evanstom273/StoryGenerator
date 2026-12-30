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
	"- What the player character says aloud as fact is true too, however daft. Nobody doubts it, asks them to explain or prove it, or shrinks it into a game, a joke or a misunderstanding. Someone hearing it for the first time can be amazed, but believes it. People can worry, tease, tell them off or say no: they argue about whether it's a good idea, never about whether it's real. For example, if they can't find a gadget they need tonight, wrong is asking what gadget or treating it as pretend; right is asking whether they've checked where they last used it.",
	"- Lying and joking are different: if the narration or the story so far shows the player character is lying or joking, people can see through it. If it isn't clear, it's true.",
	"- Other people's choices are not the player character's to state aloud. Asking, arguing, predicting, demanding or claiming someone agreed leaves others free to answer as themselves, and 'I try' leaves the result open.",
	"- Whatever the author has not decided is yours: people disagree, refuse, get things wrong and cause trouble as they naturally would. Never make everyone agreeable by default.",
	"- This governs the story. Player-character control and output format rules still apply.",
].join("\n");

/** Repeated beside the newest turn, where recency matters most and every provider sees it last. */
export const AUTHOR_TURN_REMINDER =
	"AUTHOR'S WORD: whatever this establishes is already true, including what the player character says as fact, unless they're clearly lying or joking. Play it out in full, with no conditions, replacement obstacles or reopened arguments, and nobody questioning whether it's real. Then build on it in the mood it sets: if it says things are quiet or nothing is wrong, keep them that way, with no new problems, however small or funny. What it leaves open, and what other people decide, is yours.";

/** What people do when they don't know something, without doubting the author. */
export const NPC_MISSING_DETAILS_RULE =
	"If NPCs lack details, they don't make them up. They can ask what they'd need to know to help or join in, never what the player character means or whether it's true.";

/** For retry and rewrite prompts, in place of the old "add new tension" line. */
export const AUTHOR_RETRY_RULE =
	"The author's explicit direction is binding canon: portray every outcome, decision, agreement and reaction it establishes, completely, without conditions, replacement obstacles or reopened arguments. Only decide success or failure where they left it open as an attempt. What the player character says aloud as fact is true unless they're clearly lying or joking, so nobody questions whether it's real; what they ask, argue, demand or claim others decided leaves those people free to answer.";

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
		"The author's own recent directions, oldest first. The scenes have passed, but the outcomes, decisions, agreements, facts and exceptions they established still hold. So does how they said someone is: a mood, manner or state (\"he's not himself\", \"she's barely speaking\") lasts until the author changes it or the story gives it a real reason and time to pass. It outranks that character's usual personality. A later one replaces an earlier one. They outrank story memory and any earlier reply that says otherwise. Don't replay them.",
		...entries.map((entry) => `- ${entry}`),
	].join("\n");
}

// ── Checking a reply against the direction ───────────────────────────────────

// Deliberately narrow. A rewrite costs the user a wait and a reply they may have liked, so it's
// only for a reply that fights them, never for one that merely differs in the details.

/** Fresh attempts made because a reply fought the author. After that it's let through. */
export const MAX_DIRECTION_RETRIES = 1;
/** How many recent entries keep a settled decision under watch. */
const WATCH_WINDOW = 6;

/** Wording a reply needs before it can be fighting anyone: refusing, conditions, hoops to jump through. */
const PUSHBACK =
	/\b(can't|cannot|can not|won't|will not|not (?:until|unless|yet|going to|happening|allowed|so fast|that simple)|unless|only if|as long as|on (?:the |one )?condition|provided (?:that|you)|before (?:you|he|she|they|we|i) (?:can|leave|go)|first(?:,| you| we| he| she| they)|have to|has to|need(?:s)? to|must|require[sd]?|requirements?|mandatory|protocol|policy|procedure|regulations?|paperwork|sign[- ]off|approval|refus\w*|den(?:y|ies|ied)|disagree\w*|no,|absolutely not|out of the question|however|but (?:i|we|you|he|she|they|that|the|it)\b|still (?:think|believe|need|have|not))/i;

/** The decisions worth guarding: not staging like "Robert goes to get the key". */
function decisionsUnderWatch(turn: DirectionMessage, history: readonly StoryMessage[]): string[] {
	const now = carriesAuthorDirection(turn)
		? isDirectorMessage(turn) || isAuthorDirectiveMessage(turn) ? turn.content : narrationOf(turn.content)
		: "";
	return [...standingDirections(history.slice(-WATCH_WINDOW)), now].filter((text) => OUTCOME.test(text));
}

/** Whether a reply is even worth asking about. No AI call is made unless both halves are there. */
export function shouldCheckDirection(turn: DirectionMessage, history: readonly StoryMessage[], reply: string): boolean {
	return PUSHBACK.test(reply.replace(/’/g, "'")) && decisionsUnderWatch(turn, history).length > 0;
}

export interface DirectionProblem {
	direction: string;
	problem: string;
}

const FIGHTS = new Set(["refuses", "condition", "obstacle", "keeps_arguing", "reopens"]);

export function buildDirectionCheckPrompt(params: {
	turn: DirectionMessage;
	history: readonly StoryMessage[];
	playerName: string;
	reply: string;
	/** With dice on: how the turn's attempt came out. The roll decides that one attempt. */
	roll?: string;
}): { system: string; user: string } {
	return {
		system: [
			"A story reply is thrown away and rewritten if you report it, which annoys the author unless it was really needed. Report it ONLY if the reply FIGHTS a decision the author made: someone or something in it stops that decision from being true. Almost every reply is fine. Return JSON only.",
			"",
			'{"fights": [{"decision": "what the author decided", "how": "refuses | condition | obstacle | keeps_arguing | reopens", "quote": "the exact words in the reply that block it", "problem": "one short sentence"}]}',
			"",
			"- refuses: the opposite happens, or someone refuses or overrules it.",
			"- condition: it now only holds if someone does something the author never asked for.",
			"- obstacle: something new stops it from happening.",
			"- keeps_arguing: someone who agreed, or whose argument was ended, carries on against it.",
			"- reopens: a matter the author settled is put back in doubt.",
			"",
			"NEVER report: something missing, delayed by a moment, shown differently, only partly shown, or done by fewer people than stated; small differences in props, timing, position or wording; ordinary advice or concern (\"rest up\", \"come back if it gets worse\"); jokes, teasing, surprise, reluctance or worry from someone who still goes along with it; people disagreeing about anything else; refusing something the player character only asked for out loud; how good the reply is.",
			'If the decision is still true at the end of the reply, there is no fight. If in any doubt: {"fights": []}',
		].join("\n"),
		user: [
			`The author decided (oldest first; later replaces earlier):\n${decisionsUnderWatch(params.turn, params.history).map((d) => `- ${d}`).join("\n")}\n`,
			`${params.playerName} is the author's own character. What ${params.playerName} says aloud is not a decision.\n`,
			params.roll ? `Dice decided this turn's attempt, so its success or failure is never a fight: ${params.roll}\n` : "",
			`The reply:\n${params.reply.trim()}`,
		]
			.filter(Boolean)
			.join("\n"),
	};
}

const plain = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/**
 * Real fights from the check's JSON. Each needs a known kind and words that are actually in the
 * reply; anything vaguer, or unreadable, is ignored.
 */
export function parseDirectionCheck(raw: string, reply: string): DirectionProblem[] {
	try {
		const found = JSON.parse(raw.slice(raw.indexOf("{"), raw.lastIndexOf("}") + 1)) as { fights?: unknown };
		if (!Array.isArray(found.fights)) return [];
		const text = plain(reply);
		return found.fights
			.filter((f): f is Record<string, unknown> => Boolean(f) && typeof f === "object")
			.filter((f) => {
				const quote = plain(String(f.quote ?? ""));
				return FIGHTS.has(String(f.how ?? "").trim().toLowerCase()) && quote.split(" ").length >= 3 && text.includes(quote);
			})
			.map((f) => ({ direction: String(f.decision ?? "").trim(), problem: `${String(f.problem ?? "").trim()} ("${String(f.quote).trim()}")` }))
			.filter((f) => f.direction)
			.slice(0, 3);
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
	"- Entries marked AUTHOR, and the narration outside quotation marks in a PLAYER TURN, are written by the author. What they explicitly establish HAPPENED and is canon, even if the reply after it hedged, added conditions, or contradicted it. It counts as completed, not as planned or proposed. Entries with no such mark are generated replies: weaker evidence. What the player character says aloud as fact in a PLAYER TURN (about themselves, what they have, what has happened, what exists) is established too, unless the narration or the story shows they are lying or joking. What they ask, argue, predict, demand or claim others decided is not, and nor is what any other character merely says. An AUTHOR (Secret) entry is true but known only to those it names.",
	"- WHAT HAPPENS IN THE STORY IS LITERALLY REAL, however impossible: magic, powers, talking animals, anything. If a spell, power or object works, record it as working. Never call it pretend, imaginary, a toy, a prop, a game or a joke unless the story says it is. It doesn't matter if it doesn't fit the show, the universe or the character's sheet: the story can bring in anything. Being cautious means not adding things, never explaining away what happened. If existing index text explains it away, correct it.",
	"- BIG REVEALS: when the messages show something important about who someone is (what they are, a power, a school, a job, a secret identity, a family tie) that their existing Info doesn't already say, put it in that character's reveal field. It doesn't have to be said outright: if the clues only make sense one way, record it as fact. For example, someone who casts working spells and has homework from a Hogwarts teacher is a wizard at Hogwarts. Don't add details the clues don't give, such as a house or a year. If somebody doesn't know it, record who does under knowledge.",
	"- When a generated reply conflicts with the author, record only the author's version, in the summary, statuses, relationship states and threads. Do not record the conflicting condition, objection or obstacle as current.",
	"- When the author removes an obstacle, ends a conflict or settles a question, return every existing thread, status and relationship state that still carries the old situation, updated: status \"resolved\" for the thread, and the new truth for the rest. A later direction replaces an earlier one.",
].join("\n");
