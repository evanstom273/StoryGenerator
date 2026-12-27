import type { PlayerCharacterField } from "./characterGenerator";

/**
 * What a good answer looks like in each written box of a character sheet, with the
 * shape of sheets Lyra likes. Shapes are notes, not sentences: finished examples got copied.
 * Only the boxes being generated are sent.
 */
const FIELD_GUIDES: Partial<Record<PlayerCharacterField, string>> = {
	appearance: [
		"appearance: 3-4 sentences. Build, hair, eyes and face, then what they actually wear and one or two things they always have on them. Include a detail that hints at their life, not a list of flattering adjectives.",
		"Shape: build and how they carry it / hair, eyes, face / usual clothes, one item clearly worn for years / the thing always on them / one feature that tells you something about their past or who raised them.",
	].join("\n"),
	personality: [
		"personality: 4-6 sentences. Show each trait through what they do, not by naming it. Say how they are with the people closest to them, what sets them off, and at least one real flaw or contradiction.",
		"Shape: how they treat strangers / what they do when someone they love is struggling (a specific act) / what they'd rather be doing / what makes them lose their temper / the flaw, and who it annoys most.",
	].join("\n"),
	speechStyle:
		"speechStyle: how they talk, in one or two sentences: rhythm, vocabulary, humour, verbal habits, what they never say. Make it specific to this person and distinct from the people around them (canon characters included), not a restatement of personality.",
	background: [
		"background: the fullest box, 6-10 sentences in one or two paragraphs. Tell their life in order, with the age or year at each turning point. For every big change say what happened, why, and what it changed. Never skip over a stage with a vague line like \"after leaving the service he became an investigator\": say why they left and how they got there. Give at least two specific events, and finish with where they are now and how they came to know the people in the concept. Fit it to who they are: a career for an adult, family, home and school for a child.",
		"Shape (adult): [where they started, and why that] > [age] first real step up [the exact thing they did to earn it] > [age] the next one [a different event, where, what it took] > [age] a choice that went against the obvious path [the reason] > today [who they work with, how that started].",
		"Shape (young person): [home and who's in it, what it's like] > [age] something that shaped them [what happened; it can be small or happy, and never a tragedy the concept doesn't mention] > [age] a change at school or at home [what it meant for them] > something they stubbornly stick to [and how people react] > today [school, who they spend their time with].",
	].join("\n"),
	notes: [
		"notes: 3-5 sentences of small, usable facts that aren't in the other boxes: habits, possessions, routines, running jokes, places they go. Each one should be something a scene could use. Never write advice about how to use the character (\"useful as a hook for...\") or repeat the background.",
		"Shape: an object and where it's kept / a routine other people have noticed / a small thing that reliably upsets them / a running joke with one named person from the concept / something they're oddly particular about.",
	].join("\n"),
};

export function formatCharacterFieldGuides(fields?: PlayerCharacterField[]): string {
	const guides = Object.entries(FIELD_GUIDES)
		.filter(([field]) => !fields?.length || fields.includes(field as PlayerCharacterField))
		.map(([, guide]) => guide);
	if (!guides.length) return "";
	return [
		"What a good answer looks like in each box:",
		...guides,
		"The shapes show what to cover and how specific to be. Fill them with new facts that fit THIS character's concept, universe and age: never copy their note form; write proper sentences. Everything the concept says stays true, and nothing invented may contradict it or change who they're close to.",
		"Avoid stock details that turn up on every character: \"the closest thing they have to a family\" or any found-family line, a spare key to someone's place, a mysterious scar they won't talk about, black coffee. If the concept asks for one, use it; otherwise choose something only this person would have.",
	].join("\n");
}
