import type { PlayerCharacterField } from "./characterGenerator";

/**
 * The concept picks the subjects. The guides used to ask for habits, possessions, school and
 * past events, so a one-line concept came back with hobbies the author then had to write around.
 */
export const CONCEPT_SCOPE_RULES = [
	"What may go in the written boxes (this outranks everything else here about what to write):",
	"The Character Concept decides what this sheet is about. Boxes the user has already filled in count as part of it. Known ties and linked sheets say who this character knows; what they say about those people is about them, not this character. Go deeper on what they mention, but never bring in a subject they don't. If they mention a career or a past, you may fill in how that happened. If they don't mention hobbies, interests, possessions, routines, running jokes, a job, school or past events, leave them out completely.",
	"A personality trait is not a reason to invent a hobby, object or incident that shows it. Imported lore explains the setting; it is not a source of facts about this character.",
	"Shorter is better, and gaps are deliberate: the author fills them in while writing. Never pad, and never point out that something is missing. An empty string is a good answer where a box says so.",
].join("\n");

/** What belongs in each written box. Only the boxes being generated are sent. */
const FIELD_GUIDES: Partial<Record<PlayerCharacterField, string>> = {
	appearance:
		"appearance: 1-3 sentences. Build, hair, eyes and the general sort of clothes they wear. Keep any looks the concept gives; you may choose simple, ordinary ones where it gives none. No objects they carry, and no scars or features with a story behind them, unless the concept has them.",
	personality:
		"personality: 2-4 sentences. Temperament, how they treat people, how they are with anyone the concept says they're close to, and how they act when happy, cross or upset, as far as the concept suggests it. Describe what they're like; no invented incidents, habits or pastimes.",
	speechStyle:
		"speechStyle: how they talk, in one or two sentences: rhythm, vocabulary and humour, fitting their age. Not a restatement of personality, and no invented catchphrases.",
	background:
		"background: as long as the concept gives it reason to be. If the concept mentions a career or a past, tell that part of their life in order, with what happened and why; stay on that subject. If it only gives family or relationships, say those plainly in a sentence or two and stop. If it gives neither, return an empty string.",
	notes:
		"notes: an empty string, unless the concept states a fact that doesn't belong in any other box. Then give just that fact. Never invent one, and never write advice about how to use the character.",
};

export function formatCharacterFieldGuides(fields?: PlayerCharacterField[]): string {
	const guides = Object.entries(FIELD_GUIDES)
		.filter(([field]) => !fields?.length || fields.includes(field as PlayerCharacterField))
		.map(([, guide]) => guide);
	if (!guides.length) return "";
	return [CONCEPT_SCOPE_RULES, "What belongs in each box:", ...guides].join("\n");
}
