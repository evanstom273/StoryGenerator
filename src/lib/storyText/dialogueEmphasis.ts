/**
 * Asterisks mean one thing in Story Engine: an action. Models also use them the Markdown
 * way, to stress a word or mark a title inside speech ("A *castle*?", "a *Die Hard* apron").
 * This drops those asterisks and keeps the words. Actions are never touched, including one
 * the model wrongly left inside the quote marks ("Fine. *He sighs.* Go on, then.").
 */

const CLOSING_QUOTE: Record<string, string> = { '"': '"', "“": "”" };
const EMPHASIS = /(\*{1,3})(?=[^\s*])([^*\n]*[^\s*])\1/g;
/** Third-person verbs that open a bare action: "sighs", "laughing softly". */
const BARE_ACTION = /^(?!(?:this|his|hers|yes|is|was|its|us|as|has|does|always|things?|nothing|something|anything|everything)\b)[a-z]+(?:s|ing)\b/;
const PRONOUN_ACTION = /^(?:He|She|They|It|His|Her|Their|Its)\s+\S/;

function isAction(inner: string, before: string): boolean {
	const startsSentence = !before.trim() || /[.!?…,—-]\s*$/.test(before);
	if (!startsSentence) return false;
	return BARE_ACTION.test(inner) || PRONOUN_ACTION.test(inner) || /\s\S*\.$/.test(inner);
}

function stripInSpeech(speech: string, closed: boolean): string {
	return speech.replace(EMPHASIS, (match, _stars: string, inner: string, offset: number) => {
		// A quote that never closes may have run on into an action, so only short ones go.
		if (!closed && inner.trim().split(/\s+/).length > 3) return match;
		return isAction(inner, speech.slice(0, offset)) ? match : inner;
	});
}

function stripLine(line: string): string {
	let output = "";
	let cursor = 0;
	while (cursor < line.length) {
		const char = line[cursor]!;
		if (char === "*") {
			// An action runs to its closing asterisk; quote marks inside it are not speech.
			const end = line.indexOf("*", cursor + 1);
			const next = end < 0 ? cursor + 1 : end + 1;
			output += line.slice(cursor, next);
			cursor = next;
			continue;
		}
		const closing = CLOSING_QUOTE[char];
		if (closing) {
			const end = line.indexOf(closing, cursor + 1);
			const stop = end < 0 ? line.length : end;
			output += char + stripInSpeech(line.slice(cursor + 1, stop), end >= 0);
			if (end >= 0) output += closing;
			cursor = stop + 1;
			continue;
		}
		output += char;
		cursor += 1;
	}
	return output;
}

export function stripDialogueEmphasis(text: string): string {
	if (!text.includes("*")) return text;
	return text.split("\n").map(stripLine).join("\n");
}
