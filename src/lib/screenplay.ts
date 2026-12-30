import type { StoryExportBundle, StoryIndexLocation, StoryMessage } from "../types/models";
import { resolvePlayerCharacterSceneName } from "./playerCharacterPrompt";
import { isAuthorDirectiveMessage } from "./storyText/authorDirectives";
import { resolveMessageChapterBoundary } from "./storyText/chapterNavigation";
import { isContinueMessage } from "./storyText/continueMode";
import { stripDialogueEmphasis } from "./storyText/dialogueEmphasis";
import { DIRECTOR_SPEAKER_LABEL, isDirectorMessage, resolveUserTranscriptSpeaker } from "./storyText/directorMode";
import { formatNarratorBlockForDisplay, parseSceneBlocks } from "./storyText/parseSceneBlocks";
import { capitalise, firstToThirdPerson, isFirstPerson, nameTheSubject, resolvePronouns, type PersonPronouns } from "./screenplayText";

/**
 * Turns a story into a TV-style script. It only rearranges what's already written: no AI call,
 * and nothing in the story changes. Director, Canon, Secret and Continue entries are instructions,
 * so they never appear; Director notes are only read for where and when a scene is.
 */

export type ScreenplayElementType = "chapter" | "scene" | "action" | "character" | "parenthetical" | "dialogue" | "end";
export type ScreenplayElement = { type: ScreenplayElementType; text: string };
export type Screenplay = { title: string; source: string; part?: string; cast: string[]; elements: ScreenplayElement[] };
export type ScreenplayChapter = { index: number; label: string };

function sortedMessages(bundle: StoryExportBundle) {
	return [...bundle.messages].sort((a, b) => a.timestamp.localeCompare(b.timestamp));
}

type Section = { label?: string; messages: StoryMessage[] };

/** Splits at chapter starts. Two chapters given the same number by mistake stay separate. */
function splitSections(bundle: StoryExportBundle): Section[] {
	const sections: Section[] = [{ messages: [] }];
	for (const message of sortedMessages(bundle)) {
		if (resolveMessageChapterBoundary(message)?.kind === "start") {
			sections.push({ label: resolveMessageChapterBoundary(message)!.label, messages: [] });
		} else {
			sections[sections.length - 1]!.messages.push(message);
		}
	}
	return sections.filter((section) => section.label || section.messages.length);
}

export function listScreenplayChapters(bundle: StoryExportBundle): ScreenplayChapter[] {
	return splitSections(bundle).map((section, index) => ({ index, label: section.label ?? "Opening" }));
}

// ---------------------------------------------------------------- where and when

const TIME_JUMP = /\b(?:(?:minutes?|hours?|days?|weeks?|months?|years?) (?:later|pass(?:es)?|goes by|go by)|later that|(?:the )?(?:next|following) (?:morning|day|afternoon|evening|night|week|month|year)|(?:whole |rest of the )(?:day|night|morning|afternoon|evening|week) passes|it(?:'s| is) now|cut to|skip to|fast[- ]forward)\b/i;

const TIMES: Array<[RegExp, string]> = [
	[/\b(?:dawn|sunrise)\b/i, "DAWN"],
	[/\b(?:morning|breakfast)\b/i, "MORNING"],
	[/\b(?:afternoon|lunch(?:time)?|midday|noon)\b/i, "AFTERNOON"],
	[/\b(?:evening|dinner ?time|dusk|sunset)\b/i, "EVENING"],
	[/\b(?:night|midnight)\b/i, "NIGHT"],
];

function findTime(text: string): string {
	const clock = text.match(/\b(\d{1,2})(?:[:.]\d{2})?\s*(am|pm)\b/i);
	if (clock) {
		const hour = (Number(clock[1]) % 12) + (clock[2]!.toLowerCase() === "pm" ? 12 : 0);
		return hour < 5 ? "NIGHT" : hour < 12 ? "MORNING" : hour < 17 ? "AFTERNOON" : hour < 21 ? "EVENING" : "NIGHT";
	}
	const clean = text.replace(/\b(?:last|tomorrow|yesterday|previous|other|every|good) (?:night|morning|afternoon|evening)\b/gi, "");
	let best = { at: Infinity, label: "" };
	for (const [pattern, label] of TIMES) {
		const at = clean.search(pattern);
		if (at >= 0 && at < best.at) best = { at, label };
	}
	return best.label;
}

const OUTSIDE = /\b(?:patio|pool|garden|yard|backyard|driveway|street|road|park|beach|roof|rooftop|parking lot|car park|playground|field|forest|woods|alley|bridge|platform|balcony|porch|lawn|outside|grounds)\b/i;
const COMMON_ROOMS = ["kitchen", "living room", "dining room", "bedroom", "bathroom", "hallway", "hall", "garage", "garden", "patio", "driveway", "office",
	"bullpen", "break room", "interrogation room", "hospital room", "waiting room", "classroom", "cafeteria", "corridor", "street", "park", "beach", "rooftop", "parking lot", "car"];
/** "the patio doors" and "the dining table" don't put anybody on the patio. */
const NOT_THE_ROOM = "(?!['’]s)(?!\\s+(?:doors?|windows?|tables?|chairs?|floors?|lights?|counters?|islands?|sinks?|walls?|ceilings?|cabinets?|stairs)\\b)";

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Where the text first puts somebody in this place, or -1. "Loose" also takes a plain mention. */
function mention(text: string, term: string, loose = false): number {
	const words = escape(term);
	const placed = text.search(new RegExp(`\\b(?:in|inside|into|at|on|outside)\\s+(?:(?:the|a|an|his|her|their|my|our)\\s+)?(?:[A-Z][\\w'’]*\\s+)?${words}\\b${NOT_THE_ROOM}`, "i"));
	if (placed >= 0 || !loose) return placed;
	return text.search(new RegExp(`\\bthe\\s+(?:[A-Z][\\w'’]*\\s+)?${words}\\b${NOT_THE_ROOM}`, "i"));
}

function roomTerms(place: StoryIndexLocation) {
	const counts = new Map<string, number>();
	const rooms = (place.rooms ?? []).map((room) => {
		const terms = new Set<string>();
		for (const name of [room.name, ...room.aliases]) {
			terms.add(name.toLowerCase());
			for (const part of name.toLowerCase().split(/\s+and\s+/)) {
				const last = part.split(/\s+/).pop()!;
				if (last !== "room") terms.add(last);
				if (last === "hallway") terms.add("hall");
			}
		}
		for (const term of terms) counts.set(term, (counts.get(term) ?? 0) + 1);
		return { name: room.name, terms };
	});
	// "bedroom" says nothing in a house with four of them.
	return rooms.map((room) => ({ name: room.name, terms: [...room.terms].filter((term) => counts.get(term) === 1) }));
}

/** What people are doing can say which room it is. */
const DOING: Array<[RegExp, string]> = [
	[/\b(?:cooking|making (?:breakfast|lunch|dinner))\b/i, "kitchen"],
	[/\bsit(?:s|ting)? down to (?:eat|breakfast|lunch|dinner)\b/i, "dining room"],
];

type Spot = { place?: StoryIndexLocation; room?: string };

function findSpot(texts: string[], places: StoryIndexLocation[], previous: Spot): Spot {
	let place: StoryIndexLocation | undefined;
	for (const text of texts) {
		let best = Infinity;
		for (const candidate of places) {
			for (const term of [candidate.name, ...candidate.aliases]) {
				if (/^(?:the )?(?:home|house|work|school)$/i.test(term.trim())) continue;
				const at = mention(text, term.trim().replace(/^the /i, ""), true);
				if (at >= 0 && at < best) { best = at; place = candidate; }
			}
		}
		if (place) break;
	}
	const base = place ?? previous.place ?? places.find((candidate) => /home|house/i.test(candidate.kind ?? "")) ?? undefined;
	const rooms = base?.rooms?.length ? roomTerms(base) : COMMON_ROOMS.map((name) => ({ name, terms: [name] }));
	for (const text of texts) {
		let best = { at: Infinity, room: "" };
		for (const room of rooms) {
			for (const term of room.terms) {
				const at = mention(text, term);
				if (at >= 0 && at < best.at) best = { at, room: room.name };
			}
		}
		if (best.room) return { place: base, room: best.room };
		for (const [doing, where] of DOING) {
			const room = doing.test(text) ? rooms.find((item) => item.terms.includes(where)) : undefined;
			if (room) return { place: base, room: room.name };
		}
	}
	// Better to say only the house than to guess the wrong room.
	return { place: base };
}

function sceneHeading(spot: Spot, time: string, number: number): string {
	const where = [spot.place?.name, spot.room].filter(Boolean).join(" - ");
	if (!where) return [`SCENE ${number}`, time].filter(Boolean).join(" - ");
	const outside = OUTSIDE.test(spot.room ?? spot.place?.name ?? "");
	return `${outside ? "EXT." : "INT."} ${[where, time].filter(Boolean).join(" - ")}`.toUpperCase();
}

// ---------------------------------------------------------------- one speaker's block

type Piece = { kind: "speech" | "action"; text: string };

/** Speech is whatever's in quotation marks; anything else is something they do. */
function splitPieces(raw: string): Piece[] {
	const text = stripDialogueEmphasis(raw.replace(/\r\n/g, "\n"));
	if (!/["“*]/.test(text)) return text.trim() ? [{ kind: "speech", text: text.trim() }] : [];
	const pieces: Piece[] = [];
	const push = (kind: Piece["kind"], value: string) => {
		const clean = value.replace(/\*+/g, " ").replace(/\s+/g, " ").trim();
		if (/[\p{L}\p{N}]/u.test(clean) || (kind === "speech" && /[.…?!—-]/.test(clean))) pieces.push({ kind, text: clean });
	};
	const pattern = /\*([^*]+)\*|"([^"]*)(?:"|$)|“([^”]*)(?:”|$)/g;
	let cursor = 0;
	for (const match of text.matchAll(pattern)) {
		push("action", text.slice(cursor, match.index));
		if (match[1] !== undefined) push("action", match[1]);
		else push("speech", match[2] ?? match[3] ?? "");
		cursor = match.index! + match[0].length;
	}
	push("action", text.slice(cursor));
	return pieces;
}

const SPEECH_TAG = /^(?:(?:he|she|they|i)\s+)?(?:say|says|ask|asks|add|adds|reply|replies|answer|answers|continue|continues|finish|finishes)\b[\s,]*/i;

function asParenthetical(action: string): string | null {
	const text = action.replace(/[.…]+$/, "").trim();
	if (text.split(/\s+/).length > 8 || /[.!?]\s/.test(text)) return null;
	const pronoun = text.match(/^(?:he|she|they)(?:['’](?:s|re)|\s+(?:is|are))?\s+(.+)$/i);
	if (pronoun) {
		if (/^(?:already|been|got|had|has|have|was|were)\b/i.test(pronoun[1]!)) return null;
		return pronoun[1]!;
	}
	if (/^(?:from|in|on|at|to|with|without|still|half|barely|very|under|over|through|not|almost|softly|quietly|[a-z]+ly|[a-z]+ing)\b/i.test(text)) return text.charAt(0).toLowerCase() + text.slice(1);
	return null;
}

function closeSpeech(text: string) {
	return text.replace(/,$/, ".");
}

type Beat = { type: "action" | "parenthetical" | "dialogue"; text: string };

function blockToBeats(pieces: Piece[], name: string, pronouns: PersonPronouns | null, isPlayer: boolean): Beat[] {
	const beats: Beat[] = [];
	pieces.forEach((piece, index) => {
		const previous = beats[beats.length - 1];
		if (piece.kind === "speech") {
			if (previous?.type === "dialogue") {
				previous.text = `${/^\p{Lu}/u.test(piece.text) ? closeSpeech(previous.text) : previous.text} ${piece.text}`;
			} else {
				const line = [...beats].reverse().find((beat) => beat.type !== "parenthetical");
				if (line?.type === "dialogue" && /^\p{Lu}/u.test(piece.text)) line.text = closeSpeech(line.text);
				beats.push({ type: "dialogue", text: piece.text });
			}
			return;
		}
		const spokenBefore = index > 0 && pieces[index - 1]!.kind === "speech";
		const spokenAfter = pieces[index + 1]?.kind === "speech";
		let action = piece.text;
		let tagged = false;
		if (isPlayer && isFirstPerson(action)) {
			if (spokenBefore && /^I\s/.test(action)) tagged = SPEECH_TAG.test(action) && action.split(/\s+/).length <= 10;
			if (!tagged) action = firstToThirdPerson(action, name, pronouns ?? resolvePronouns());
		} else if (spokenBefore) tagged = SPEECH_TAG.test(action);
		if (tagged) {
			// "he says." adds nothing to a script; "she says, to nobody" does.
			const rest = action.replace(SPEECH_TAG, "").replace(/[.…]+$/, "").trim();
			if (!rest) return;
			if (rest.split(/\s+/).length <= 8 && !/[.!?]\s/.test(rest)) {
				const detail = isPlayer ? firstToThirdPerson(rest, name, pronouns ?? resolvePronouns()) : rest;
				const text = `(${detail.charAt(0).toLowerCase()}${detail.slice(1)})`;
				// It belongs to the line just spoken, so it goes above it.
				if (previous?.type === "dialogue") beats.splice(beats.length - 1, 0, { type: "parenthetical", text });
				else beats.push({ type: "parenthetical", text });
				return;
			}
		}
		const named = isPlayer ? action : nameTheSubject(capitalise(action), name, pronouns);
		const everyone = isPlayer && /^We\b/i.test(piece.text);
		const short = !everyone && (spokenAfter || (spokenBefore && /^[a-z]/.test(piece.text))) ? asParenthetical(isPlayer && /^I\b/.test(piece.text) && action.startsWith(`${name} `) ? `they ${action.slice(name.length + 1)}` : action) : null;
		if (short) {
			const text = `(${short})`;
			if (!spokenAfter && previous?.type === "dialogue") beats.splice(beats.length - 1, 0, { type: "parenthetical", text });
			else beats.push({ type: "parenthetical", text });
		} else beats.push({ type: "action", text: capitalise(named) });
	});
	for (const beat of beats) if (beat.type === "dialogue" && beat === beats.filter((item) => item.type === "dialogue").pop()) beat.text = closeSpeech(beat.text);
	return beats;
}

// ---------------------------------------------------------------- the whole script

export function buildScreenplay(bundle: StoryExportBundle, options: { chapterIndex?: number } = {}): Screenplay {
	const player = bundle.playerCharacter;
	const messages = sortedMessages(bundle);
	const playerScene = resolvePlayerCharacterSceneName(player, { recentMessages: messages }) || player.name;
	const indexed = bundle.storyIndex?.characters ?? [];
	const places = bundle.storyIndex?.locations ?? [];

	const pronounsFor = (name: string): PersonPronouns | null => {
		const wanted = name.toLowerCase();
		const isPlayer = wanted === playerScene.toLowerCase() || wanted === player.name.toLowerCase();
		const entry = indexed.find((item) => item.id === player.id && isPlayer)
			?? indexed.find((item) => [item.canonicalName, ...item.aliases].some((alias) => alias.toLowerCase() === wanted))
			?? indexed.find((item) => item.canonicalName.toLowerCase().split(/\s+/)[0] === wanted);
		if (entry?.pronouns) return resolvePronouns(entry.pronouns);
		return isPlayer ? resolvePronouns(player.pronouns, player.gender) : null;
	};
	const speakerOf = (message: StoryMessage) => resolveUserTranscriptSpeaker(message, { legalName: player.name, sceneName: playerScene });
	const isInstruction = (message: StoryMessage) => message.role === "system" || isAuthorDirectiveMessage(message) || isContinueMessage(message);
	/** A Director note, or a player turn that only moves the clock on ("The whole day passes. It's now 7pm"). */
	const isNote = (message: StoryMessage) => {
		if (message.role !== "user") return false;
		if (isDirectorMessage(message)) return true;
		const spoken = /["“][^"”]*\s[^"”]*\s[^"”]*["”]/.test(message.content);
		if (speakerOf(message) === DIRECTOR_SPEAKER_LABEL) return !spoken;
		return !/["“]/.test(message.content) && !/\bI\b/.test(message.content) && TIME_JUMP.test(message.content);
	};

	const elements: ScreenplayElement[] = [];
	const cast: string[] = [];
	const sections = splitSections(bundle);
	const chosen = options.chapterIndex === undefined ? sections : sections.slice(options.chapterIndex, options.chapterIndex + 1);
	let spot: Spot = {};
	let sceneNumber = 0;

	for (const section of chosen) {
		if (section.label) elements.push({ type: "chapter", text: section.label.toUpperCase() });
		let pendingNotes: string[] | null = [];
		let lastSpeaker = "";

		const openScene = (from: number) => {
			if (!pendingNotes) return;
			const prose = section.messages.slice(from, from + 2)
				.filter((message) => !isInstruction(message) && !isNote(message))
				.map((message) => message.role === "user"
					? splitPieces(message.content).filter((piece) => piece.kind === "action").map((piece) => piece.text).join(" ")
					: parseSceneBlocks(message.content).filter((block) => !block.speakerLabel || block.speakerLabel === "Narrator").slice(0, 2).map((block) => block.text).join(" "));
			const notes = [...pendingNotes].reverse();
			const texts = [...notes, ...prose].filter((text) => text.trim());
			spot = findSpot(texts, places, spot);
			const time = texts.map(findTime).find(Boolean) ?? "";
			sceneNumber += 1;
			elements.push({ type: "scene", text: sceneHeading(spot, time, sceneNumber) });
			pendingNotes = null;
			lastSpeaker = "";
		};

		const speak = (speaker: string, content: string, isPlayer: boolean) => {
			const beats = blockToBeats(splitPieces(content), speaker, pronounsFor(speaker), isPlayer);
			let cued = false;
			beats.forEach((beat, index) => {
				if (beat.type === "action") {
					elements.push({ type: "action", text: beat.text });
					cued = false;
					return;
				}
				// A direction with no line under it is just something they do.
				if (beat.type === "parenthetical" && !beats.slice(index + 1).some((next) => next.type === "dialogue")) {
					elements.push({ type: "action", text: `${speaker} ${beat.text.slice(1, -1)}.` });
					cued = false;
					return;
				}
				if (!cued) {
					elements.push({ type: "character", text: `${speaker.toUpperCase()}${lastSpeaker === speaker ? " (CONT'D)" : ""}` });
					lastSpeaker = speaker;
					cued = true;
					if (!cast.includes(speaker)) cast.push(speaker);
				}
				elements.push({ type: beat.type, text: beat.text });
			});
		};

		section.messages.forEach((message, index) => {
			const boundary = resolveMessageChapterBoundary(message);
			if (boundary) {
				elements.push({ type: "end", text: boundary.label === "The End" ? "THE END" : `END OF ${boundary.label.toUpperCase()}` });
				return;
			}
			if (isInstruction(message) || !message.content.trim()) return;
			if (isNote(message)) {
				const moves = message.directorIntent?.timeSkip || message.directorIntent?.sceneCut || TIME_JUMP.test(message.content);
				if (pendingNotes) pendingNotes.push(message.content.replace(/\*/g, ""));
				else if (moves) pendingNotes = [message.content.replace(/\*/g, "")];
				return;
			}
			openScene(index);
			if (message.role === "user") {
				const speaker = speakerOf(message);
				speak(speaker === DIRECTOR_SPEAKER_LABEL ? playerScene : speaker, message.content, true);
				return;
			}
			const fallback = message.speakerType === "narrator" ? "" : message.speakerName?.trim() ?? "";
			for (const block of parseSceneBlocks(message.content)) {
				const speaker = block.speakerLabel ?? fallback;
				if (speaker && !/^(?:narrator|assistant)$/i.test(speaker)) {
					speak(speaker, block.text, false);
					continue;
				}
				for (const paragraph of block.text.split(/\n\s*\n/)) {
					const text = formatNarratorBlockForDisplay(stripDialogueEmphasis(paragraph)).replace(/\s+/g, " ").trim();
					if (text) elements.push({ type: "action", text });
				}
			}
		});
	}

	return {
		title: bundle.story.title,
		source: bundle.universe.name,
		part: options.chapterIndex === undefined ? undefined : chosen[0]?.label ?? "Opening",
		cast,
		elements,
	};
}

/** Fountain: plain text anybody can read or edit, which screenwriting apps open as a proper script. */
export function serializeScreenplayFountain(script: Screenplay): string {
	const lines = [`Title: ${script.title}`, ...(script.part ? [`Episode: ${script.part}`] : []), `Source: ${script.source}`, ""];
	if (script.cast.length) lines.push(`Cast: ${script.cast.join(", ")}`, "");
	let inSpeech = false;
	for (const { type, text } of script.elements) {
		const speech = type === "parenthetical" || type === "dialogue";
		if (inSpeech && !speech) lines.push("");
		inSpeech = speech || type === "character";
		if (type === "chapter") lines.push(`# ${text}`, "");
		else if (type === "scene") lines.push(/^(?:INT|EXT)\./.test(text) ? text : `.${text}`, "");
		else if (type === "character") lines.push(/[A-Z]/.test(text) ? text : `@${text}`);
		else if (type === "end") lines.push(`> ${text} <`, "");
		else if (type === "action") lines.push(text === text.toUpperCase() ? `!${text}` : text, "");
		else lines.push(text);
	}
	return `${lines.join("\n").trimEnd()}\n`;
}
