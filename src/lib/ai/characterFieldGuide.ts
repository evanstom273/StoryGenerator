import type { PlayerCharacterField } from "./characterGenerator";

/**
 * What a good answer looks like in each written box of a character sheet, with examples
 * taken from sheets Lyra likes. Only the boxes being generated are sent.
 */
const FIELD_GUIDES: Partial<Record<PlayerCharacterField, string>> = {
	appearance: [
		"appearance: 3-4 sentences. Build, hair, eyes and face, then what they actually wear and one or two things they always have on them. Include a detail that hints at their life (a scar, a worn-out jacket, neat handwriting), not a list of flattering adjectives.",
		'Example: "He has a lanky, still-growing build and favours worn-in sneakers and vintage graphic tees, with a surprisingly organised binder tucked under his arm. He carries himself with his father\'s loose slouch, but the focused gaze is unmistakably his mother\'s."',
	].join("\n"),
	personality: [
		"personality: 4-6 sentences. Show each trait through what they do, not by naming it. Say how they are with the people closest to them, what sets them off, and at least one real flaw or contradiction.",
		'Example: "He is far happier using his gifts to help a struggling classmate or design theatrical props for his sister than to show off. He is quick to sense when someone is stressed or left out, stepping in with quiet reassurance or an impromptu pizza run."',
	].join("\n"),
	speechStyle:
		"speechStyle: how they talk, in one or two sentences: rhythm, vocabulary, humour, verbal habits, what they never say. Make it specific to this person and distinct from the people around them (canon characters included), not a restatement of personality.",
	background: [
		"background: the fullest box, 6-10 sentences in one or two paragraphs. Tell their life in order, with the age or year at each turning point. For every big change say what happened, why, and what it changed. Never skip over a stage with a vague line like \"after leaving the service he became an investigator\": say why they left and how they got there. Give at least two specific events, and finish with where they are now and how they came to know the people in the concept. Fit it to who they are: a career for an adult, family, home and school for a child.",
		'Example (adult): "He joined the department the moment he was eligible, a 21-year-old rookie on the beat. Within two years he solved a string of commercial burglaries nobody else had connected, which earned him his detective\'s shield at 23. At 24 he made second grade after dismantling an illegal firearms ring, and at 26 he became the youngest first grade in the department\'s modern history. He has since turned down every transfer to a bigger division, because this squad is the closest thing he has to a family."',
		'Example (young person): "Born in the countryside, he had an idyllic early childhood until his parents died in a car accident when he was ten. His aunt took him in straight away, moved him to the city and raised him as her own. He still supports his late father\'s football team and refuses to switch, which has earned him years of affectionate teasing from everyone at her club."',
	].join("\n"),
	notes: [
		"notes: 3-5 sentences of small, usable facts that aren't in the other boxes: habits, possessions, routines, running jokes, places they go. Each one should be something a scene could use. Never write advice about how to use the character (\"useful as a hook for...\") or repeat the background.",
		'Example: "Keeps a spare key to his neighbours\' place on his ring and often crashes on their sofa to study. The quickest way to upset him is a scratchy clothing tag. He reorganises the snack cupboard by how crunchy things sound."',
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
		"The examples show the level of detail only. They are other people: never reuse their events, jobs, ages, relationships or wording. Invent details that fit THIS character's concept, universe and age. Everything the concept says stays true, and nothing invented may contradict it or change who they're close to.",
	].join("\n");
}
