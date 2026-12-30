import type { PlayerCharacterField } from "./characterGenerator";

/**
 * The concept picks the subjects. The guides used to ask for habits, possessions, school and
 * past events, so a one-line concept came back with hobbies the author then had to write around.
 * Asking for "shorter" instead got the concept's adjectives read back. Depth has to come from
 * working out what the traits are like in practice, which needs no new facts.
 */
export const CONCEPT_SCOPE_RULES = [
	"What may go in the written boxes (this outranks everything else here about what to write):",
	"The Character Concept decides what this sheet is about. Boxes the user has already filled in count as part of it. Known ties and linked sheets say who this character knows; what they say about those people is about them, not this character, except where it describes the two of them together (ages, birth order, how they get on), which should match. Go deeper on what the concept mentions, but never bring in a subject it doesn't. If it mentions a career or a past, you may fill in how that happened. If it doesn't mention hobbies, interests, possessions, routines, running jokes, a job, school or past events, leave them out completely.",
	"A personality trait is not a reason to invent a hobby, object or incident that shows it. Imported lore explains the setting; it is not a source of facts about this character.",
	"Leaving facts out does not mean being brief or vague. Never just repeat the concept's adjectives, in its words or in synonyms: the author already has those. Work out what each one is like in practice for this particular person: how it shows in the way they deal with people, where it goes too far or gets them into trouble, what becomes of it when they're upset, and how it comes out differently with each person they're close to. Every sentence should tell the author something about who they are that the concept only implied.",
	"Write this as how they tend to be, not as things that have happened. Tendencies, reactions, strengths and flaws that follow from the concept are wanted; new facts are not. Make them specific enough that the sentence wouldn't fit just anyone, and different from any linked character: don't reuse the phrasing or the observations in a linked sheet.",
	"Gaps in the facts are deliberate: the author fills them in while writing. Never point out that something is missing. An empty string is a good answer only where a box says so.",
].join("\n");

/** What belongs in each written box. Only the boxes being generated are sent. */
const FIELD_GUIDES: Partial<Record<PlayerCharacterField, string>> = {
	appearance:
		"appearance: 3-4 sentences. Build, hair, eyes and the general sort of clothes they wear, and how they carry themselves, so their personality shows in how they look. Keep any looks the concept gives; you may choose ordinary ones where it gives none, in keeping with any family whose looks are known. No objects they carry, and no scars or features with a story behind them, unless the concept has them.",
	personality:
		"personality: the fullest box for most characters: 7-10 sentences in two short paragraphs. First, how they come across and how their main traits work in practice, including at least one flaw that grows out of a strength. Then what's underneath: how they are with each person the concept says they're close to, one by one, and how they are when they're hurt, worried or cross. No incidents, pastimes or routines the concept doesn't have.",
	speechStyle:
		"speechStyle: how they talk, in 3-5 sentences: pace, vocabulary and the kind of humour, fitting their age; how it changes with the people they're closest to; and how it changes when something is wrong. Not a restatement of personality, and no invented catchphrases.",
	background:
		"background: as long as the concept gives it reason to be. If the concept mentions a career or a past, tell that part of their life in order, with what happened and why; stay on that subject. If it only gives family or relationships, write 2-3 sentences on their place among those people and what it has meant to them, with no events, and stop. If it gives neither, return an empty string.",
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
