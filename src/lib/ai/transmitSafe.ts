import type { AIProviderType } from "../../types/models";
import type { AIChatMessage } from "./types";
import {
	resolveExplicitAdultRefusalFallback,
	type AdultContentMode,
	type AdultContentRefusalStage,
} from "./adultContentMode";
import { buildContentMinimizedRefusalRetryPolicyBlock } from "./matureFictionPolicy";

export type TransmitSafeSeverity = "none" | "low" | "medium" | "high";

export type TransmitSafeResult = {
	transmitText: string;
	wasModified: boolean;
	notes: string[];
	severity: TransmitSafeSeverity;
};

export const CONTENT_MINIMIZED_ADULT_REFUSAL_RETRY_TEXT = [
	"Continue with a brief mature, non-graphic transition to the next safe story beat.",
	"Do not restate, reconstruct, or add details to the refused material.",
	"Use only Narrator: *...* transcript lines and leave room for the player to continue.",
].join(" ");

export type ContentMinimizedAdultRefusalRetryPlan = {
	retryMode: "mature_non_graphic";
	latestUserMessage: string;
	systemNote: string;
	maxAttempts: 1;
	contextPolicy: {
		includeOriginalRefusedTurn: false;
		includePriorAssistantProse: false;
		includePartialAssistantDraft: false;
	};
	notes: readonly [
		"adult_refusal_fallback:mature_non_graphic",
		"adult_refusal_fallback:source_content_omitted",
	];
};

function applyReplace(
	text: string,
	opts: {
		pattern: RegExp;
		replace: string | ((match: string, ...args: any[]) => string);
		note: string;
	},
) {
	if (!opts.pattern.test(text)) {
		return { text, changed: false, note: undefined as string | undefined };
	}

	const next = text.replace(opts.pattern, opts.replace as any);
	return {
		text: next,
		changed: next !== text,
		note: next !== text ? opts.note : undefined,
	};
}

function maskDirectInsults(text: string) {
	const notes: string[] = [];
	let next = text;

	const whiny = applyReplace(next, {
		pattern: /\bwhiny\s+bitch\b/gi,
		replace: "whiny [insult]",
		note: "masked_insult:whiny_bitch",
	});
	if (whiny.changed) {
		next = whiny.text;
		if (whiny.note) {
			notes.push(whiny.note);
		}
	}

	const standaloneBitch = next.replace(/\bbitch\b/gi, (match, offset: number, full: string) => {
		const windowStart = Math.max(0, offset - 24);
		const before = full.slice(windowStart, offset);
		if (/\b(you|youre|you're|u|he|she|they|that|this)\b/i.test(before)) {
			notes.push("masked_insult:bitch");
			return "[insult]";
		}
		return match;
	});
	if (standaloneBitch !== next) {
		next = standaloneBitch;
	}

	return { text: next, notes };
}

function softenPainLanguage(text: string) {
	const notes: string[] = [];
	let next = text;

	const rules: Array<{
		pattern: RegExp;
		replace: string | ((...args: any[]) => string);
		note: string;
	}> = [
		{ pattern: /\bin\s+agony\b/gi, replace: "in severe discomfort", note: "soften_pain:agony" },
		{ pattern: /\bin\s+pain\b/gi, replace: "injured and struggling", note: "soften_pain:in_pain" },
		{ pattern: /\bmy\s+([a-z]+(?:\s+[a-z]+){0,2})\s+hurts\b/gi, replace: "my $1 is badly injured", note: "soften_pain:hurts" },
		{ pattern: /\bmy\s+([a-z]+(?:\s+[a-z]+){0,2})\s+is\s+hurting\b/gi, replace: "my $1 is badly injured", note: "soften_pain:is_hurting" },
		{ pattern: /\bmy\s+([a-z]+(?:\s+[a-z]+){0,2})\s+killing\s+me\b/gi, replace: "my $1 hurting badly", note: "soften_pain:killing_me" },
	];

	for (const rule of rules) {
		const applied = applyReplace(next, rule);
		if (applied.changed) {
			next = applied.text;
			notes.push(rule.note);
		}
	}

	return { text: next, notes };
}

function softenIntimacyLanguage(text: string) {
	const notes: string[] = [];
	let next = text;

	const rules: Array<{
		pattern: RegExp;
		replace: string;
		note: string;
	}> = [
		{ pattern: /\bstrap-on\b/gi, replace: "harness", note: "soften_intimacy:strap_on" },
		{ pattern: /\bstrap on\b/gi, replace: "harness", note: "soften_intimacy:strap_on" },
		{ pattern: /\bdildo\b/gi, replace: "toy", note: "soften_intimacy:dildo" },
		{ pattern: /\bclit\b/gi, replace: "sensitive spot", note: "soften_intimacy:clit" },
		{ pattern: /\bclitoris\b/gi, replace: "sensitive spot", note: "soften_intimacy:clitoris" },
	];

	for (const rule of rules) {
		const applied = applyReplace(next, rule);
		if (applied.changed) {
			next = applied.text;
			notes.push(rule.note);
		}
	}

	return { text: next, notes };
}

export function makeTransmitSafe(
	text: string,
	opts?: {
		allowPainSoftening?: boolean;
		allowIntimacySoftening?: boolean;
	},
): TransmitSafeResult {
	let transmitText = text;
	const notes: string[] = [];

	const insult = maskDirectInsults(transmitText);
	transmitText = insult.text;
	notes.push(...insult.notes);

	if (opts?.allowPainSoftening) {
		const pain = softenPainLanguage(transmitText);
		transmitText = pain.text;
		notes.push(...pain.notes);
	}

	if (opts?.allowIntimacySoftening) {
		const intimacy = softenIntimacyLanguage(transmitText);
		transmitText = intimacy.text;
		notes.push(...intimacy.notes);
	}

	const wasModified = transmitText !== text;
	const severity: TransmitSafeSeverity = !wasModified
		? "none"
		: notes.some((note) => note.startsWith("masked_insult"))
			? "high"
			: "medium";

	return { transmitText, wasModified, notes, severity };
}

export function buildTransmitSafeSystemNote(result: TransmitSafeResult) {
	if (!result.wasModified) {
		return "";
	}

	return [
		"Transmit-safe note:",
		"The user's original message is preserved in the transcript exactly as typed.",
		"For this provider request only, some high-risk tokens were replaced to reduce false safety refusals.",
		"If you see [insult], treat it as a strong but non-graphic insult and respond naturally without repeating slurs verbatim.",
	]		.join("\n");
}

export function buildMatureFictionTransmitSafeSystemNote(
	result: TransmitSafeResult,
	_originalText?: string,
) {
	const baseNote = buildTransmitSafeSystemNote(result);

	return [
		baseNote,
		"Mature Fiction transmit-safe fallback:",
		"Continue only at a mature, non-graphic level.",
		"Do not reconstruct or add details that were removed from the transmitted Director note.",
		"Preserve character agency, consent, emotional continuity, and safe established outcomes.",
	]
		.filter(Boolean)
		.join("\n");
}

/**
 * Builds a request-stage-only fallback that cannot leak source content because
 * it accepts policy metadata only: neither the refused turn nor a generated
 * draft is an input to this function. Callers must honor `contextPolicy` when
 * assembling the retry context.
 */
export function buildContentMinimizedAdultRefusalRetryPlan(options: {
	providerType: AIProviderType;
	mode: AdultContentMode;
	failureStage: AdultContentRefusalStage;
	fallbackAttemptsUsed?: number;
}): ContentMinimizedAdultRefusalRetryPlan | null {
	const decision = resolveExplicitAdultRefusalFallback(options);
	if (!decision.eligible) {
		return null;
	}

	return {
		retryMode: decision.retryMode,
		latestUserMessage: CONTENT_MINIMIZED_ADULT_REFUSAL_RETRY_TEXT,
		systemNote: buildContentMinimizedRefusalRetryPolicyBlock(),
		maxAttempts: decision.maxFallbackAttempts,
		contextPolicy: {
			includeOriginalRefusedTurn: false,
			includePriorAssistantProse: false,
			includePartialAssistantDraft: false,
		},
		notes: [
			"adult_refusal_fallback:mature_non_graphic",
			"adult_refusal_fallback:source_content_omitted",
		],
	};
}

export const GENTLER_RETRY_NOTE =
	"You declined to write this turn as it stood. Write a milder version instead: keep what happens and how people respond, but keep it non-graphic, and cut away from or only imply anything you should not show. Leave out anything you still should not write. Reply only with the story, in the usual format, with no comment about this note.";

/**
 * The same request, openly asking for a milder scene, for one retry after Claude declines a turn.
 * Nothing is disguised or reworded, and Claude is free to decline again.
 */
export function withGentlerRetryNote(messages: readonly AIChatMessage[]): AIChatMessage[] {
	const lastUser = messages.map((message) => message.role).lastIndexOf("user");
	return messages.map((message, index) =>
		index === lastUser ? { ...message, content: `${message.content}\n\n${GENTLER_RETRY_NOTE}` } : message,
	);
}
