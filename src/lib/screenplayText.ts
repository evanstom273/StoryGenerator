/** Wording helpers for the screenplay: turning "I sit" and "He waves" into lines about a named person. */

export type PersonPronouns = { subject: string; object: string; possessive: string; reflexive: string; own: string };

const HE: PersonPronouns = { subject: "he", object: "him", possessive: "his", reflexive: "himself", own: "his" };
const SHE: PersonPronouns = { subject: "she", object: "her", possessive: "her", reflexive: "herself", own: "hers" };
const THEY: PersonPronouns = { subject: "they", object: "them", possessive: "their", reflexive: "themselves", own: "theirs" };

export function resolvePronouns(pronouns?: string, gender?: string): PersonPronouns {
	const stated = (pronouns ?? "").trim().toLowerCase();
	if (/^he\b/.test(stated)) return HE;
	if (/^she\b/.test(stated)) return SHE;
	if (stated) return THEY;
	const sex = (gender ?? "").trim().toLowerCase();
	if (/^(male|man|boy|m)\b/.test(sex)) return HE;
	if (/^(female|woman|girl|f)\b/.test(sex)) return SHE;
	return THEY;
}

export function capitalise(text: string) {
	return text.charAt(0).toUpperCase() + text.slice(1);
}

export function possessiveName(name: string) {
	return /s$/i.test(name) ? `${name}'` : `${name}'s`;
}

const UNCHANGED = new Set(("can could will would shall should may might must cannot can't couldn't won't wouldn't shouldn't mustn't " +
	"was had did went came took got gave made said told saw heard felt knew thought ran sat stood lay left kept held brought found " +
	"began broke chose drew drove fell flew forgot grew hid let's lost met paid rang rose sang shook spoke threw woke wore wrote " +
	"didn't hadn't wasn't used").split(" "));
const IRREGULAR: Record<string, string> = { am: "is", are: "is", have: "has", do: "does", "don't": "doesn't", "haven't": "hasn't", go: "goes" };

/** "sit" -> "sits". Past tense and modal verbs are left alone. */
export function thirdPerson(verb: string): string {
	const lower = verb.toLowerCase();
	if (IRREGULAR[lower]) return IRREGULAR[lower];
	if (UNCHANGED.has(lower) || (/ed$/.test(lower) && !/^(need|feed|speed|proceed|succeed|heed|shed|bleed|breed|weed|embed)$/.test(lower))) return verb;
	if (/(s|x|z|ch|sh)$/.test(lower)) return `${verb}es`;
	if (/[^aeiou]y$/.test(lower)) return `${verb.slice(0, -1)}ies`;
	return `${verb}s`;
}

/** Verbs that can follow "and" or a comma and still belong to "I". Words that are usually nouns stay out. */
const FOLLOW_ON = new Set(("add answer ask bite blink blow breathe bring burst call carry catch check clap clear climb close collapse come continue cover crawl cross " +
	"cry curl decide disappear drag drop duck eat enter fall feel find flip flop fold follow freeze frown get give glance glare go grab grin groan " +
	"hand head hear hide hit hold hug hurry ignore jump keep kick kiss kneel know laugh lay lead lean leave let lie lift listen look lower make move " +
	"mumble mutter nod offer open pace pass pat pause pick place point pour pretend press pull push put raise reach read realise realize rest " +
	"return roll rub run rush say scoop scream see set shake shout show shrug shuffle shut sigh sip sit slam slide slip slump smile smirk sniff snort sob " +
	"stand stare start stay step stop stretch stroll swallow take talk tap tell think throw tilt tiptoe toss try turn type use wait wake walk wander watch wave " +
	"whisper wink wipe wrap write yawn yell").split(" "));

function fixClause(clause: string): string {
	return clause.replace(/(\b(?:and|but) (?:then )?|\bthen |, (?:(?:and|but) )?(?:then )?)([a-z]+)\b/g, (match, join: string, word: string, offset: number) => {
		const next = clause.slice(offset + match.length);
		if (!FOLLOW_ON.has(word) || /^(?:'s\b|\s+(?:is|are|was|were)\b)/.test(next)) return match;
		// "I try to sit and talk": the second verb belongs to "to", not to "I".
		const before = clause.slice(0, offset);
		const to = before.match(/\bto ([a-z]+)\b[^,]*$/);
		if (to && FOLLOW_ON.has(to[1]!)) return match;
		return join + thirdPerson(word);
	});
}

export function isFirstPerson(text: string) {
	return /\b(?:I|I'm|I've|I'll|I'd|me|my|myself|we|we're|us|our)\b/i.test(text.replace(/[’]/g, "'"));
}

/** "I hide the letter behind me." -> "Jamie hides the letter behind him." Quoted words are left as they are. */
export function firstToThirdPerson(input: string, name: string, who: PersonPronouns): string {
	const text = input.replace(/’/g, "'");
	const plural = who.subject === "they";
	let named = false;
	const subject = () => {
		if (named) return who.subject;
		named = true;
		return name;
	};
	const parts = text.split(/("[^"]*"|“[^”]*”)/);
	const converted = parts.map((part, index) => {
		if (index % 2) return part;
		// One "I" clause at a time, so follow-on verbs are only changed when "I" is doing them.
		return part.split(/(?<=[.!?…])(?=\s)/).map((sentence) => {
			const pieces = sentence.split(/\b(?=I(?:'[a-z]+)?\b)/);
			return pieces.map((piece) => {
				const match = piece.match(/^I('m|'ve|'ll|'d)?(?![\w'-])((?:\s+[a-z]+ly|\s+(?:just|then|still|also|almost|even|never|always))*)(\s+)?([a-z']+)?/);
				if (!match) return piece;
				const [whole, short, adverbs = "", gap = "", verb = ""] = match;
				const pronounNow = named;
				const lead = subject();
				const they = plural && pronounNow;
				let rest = piece.slice(whole.length);
				let head: string;
				if (short) {
					const word = short === "'m" ? (they ? "are" : "is") : short === "'ve" ? (they ? "have" : "has") : short === "'ll" ? "will" : "would";
					head = `${lead} ${word}${adverbs}${gap}${verb}`;
				} else {
					const changed = !verb ? "" : they ? (verb === "am" ? "are" : verb) : thirdPerson(verb);
					head = `${lead}${adverbs}${gap}${changed}`;
					if (!they) rest = fixClause(rest);
				}
				return head + rest;
			}).join("");
		}).join("");
	});
	return converted.map((part, index) => index % 2 ? part : part
		.replace(/\bmyself\b/gi, who.reflexive)
		.replace(/\bmine\b/g, who.own)
		.replace(/\bmy\b/gi, (word) => named || word === "my" ? who.possessive : possessiveName(name))
		.replace(/\bme\b/g, who.object)
		.replace(/\bwe're\b/gi, "they are")
		.replace(/\bwe\b/gi, "they")
		.replace(/\bourselves\b/gi, "themselves")
		.replace(/\bours\b/gi, "theirs")
		.replace(/\bour\b/gi, "their")
		.replace(/\bus\b/g, "them"))
		.join("")
		.replace(/(^\s*|(?<!\.\.)[.!?]\s+)([a-z])/g, (_match, before: string, letter: string) => before + letter.toUpperCase());
}

/** "He waves." -> "Jake waves."; "Her shoulders drop." -> "Ellie's shoulders drop." */
export function nameTheSubject(action: string, name: string, who: PersonPronouns | null): string {
	const match = action.match(/^(He|She|They|His|Her|Their)\b(?!['’](?!s\b|re\b|ve\b|d\b|ll\b))/);
	if (!match) {
		// "The pan pipes cut out and she lifts a finger": name the first "she", if nobody else has come up.
		const later = who && who.subject !== "they" ? action.match(new RegExp(`^([^.!?]*?)\\b${who.subject}\\b`)) : null;
		if (!later || /\s\p{Lu}/u.test(later[1]!) || action.startsWith(name)) return action;
		return later[1] + name + action.slice(later[0].length);
	}
	const word = match[1]!.toLowerCase();
	if (who && word !== who.subject && word !== who.possessive) return action;
	const rest = action.slice(match[0].length);
	if (word === "his" || word === "her" || word === "their") return possessiveName(name) + rest;
	if (word !== "they") return name + rest;
	if (/^['’]re\b/.test(rest)) return `${name} is${rest.slice(3)}`;
	if (/^['’]ve\b/.test(rest)) return `${name} has${rest.slice(3)}`;
	return name + rest.replace(/^(\s+)([a-z']+)/, (_whole, gap: string, verb: string) => gap + thirdPerson(verb));
}
