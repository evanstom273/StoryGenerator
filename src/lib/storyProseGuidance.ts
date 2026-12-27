/** Shared prose-quality rules for story generation and rewrite prompts. */
export function formatHumanNovelistProseGuidance(): string {
	return [
		"Prose quality:",
		"- Write like a human novelist, not an AI. Vary sentence length, pacing, and rhythm naturally.",
		"- Prefer commas and full stops over em dashes. Use an em dash only when it genuinely improves the sentence, and rarely more than once per sentence.",
		"- Let dialogue, actions, and small concrete details carry emotion. Do not repeatedly explain how characters feel.",
		"- Dialogue does not require an accompanying gesture. Use physical actions when they reveal character, advance the scene, establish spatial relationships, or communicate something the words do not.",
		"- Keep narration understated and specific. Avoid unnecessarily dramatic or inflated prose.",
		"- Avoid repetitive AI writing habits and stock phrases such as \"a beat passes\", \"lets out a breath\", \"the room falls silent\", \"the air is thick with tension\", and similar filler.",
		"- The prose should feel effortless, varied, and natural — like a contemporary novel written by a human.",
	].join("\n");
}

/** Tells Gemini not to recycle itself. Claude takes it literally and drops the story's voice. */
const NOT_A_STYLE_TO_COPY =
	"- Earlier replies and story memory record what happened, not a style to copy; do not reuse their jokes or emotional descriptions.";
/** What Claude gets instead: same ban on recycling, but the voice carries on. */
const KEEP_THE_STORY_VOICE =
	"- This story already has a narrative voice, set by the earlier replies. Carry it on as the same author: the same richness of language, sensory eye and rhythm, so nobody could tell where one reply ends and yours begins. That is about voice, never length: do not match how long earlier replies were or how many people spoke in them. Do not reuse their exact phrases, jokes or gestures.";

/** Stops Gemini giving speeches. Claude takes it as wall-to-wall one-liners, so it gets fuller turns. */
const SHORT_ANSWERS =
	"- Let conversation sound like conversation: short answers, plain questions, interruptions, changes of subject, imperfect phrasing, silence, someone taking a joke seriously. Not every line needs to be witty, quotable, or emotionally significant, and not everyone is equally articulate, perceptive, or funny.";
const FULLER_TURNS =
	"- Let conversation sound like conversation, in fewer, fuller turns. When someone has the floor, let them use it: usually two or three sentences, often with a bit of action, answering and moving things on in the same turn. Do not split one thought or joke into a string of single-line replies. Save quick back-and-forth for a moment that earns it, three or four lines at most, then let someone hold the floor. This is not a licence for speeches: phrasing stays natural and imperfect, people interrupt and change the subject, and not every line needs to be witty or significant.";

/** Beside the newest turn for Claude, in place of "without imitating previous phrasing". */
const KEEP_THE_MOMENT =
	"stay inside the moment the last reply left off in, in the same narrative voice. Use fresh wording, not a new style. Everyone copes in their own way, so play it how these particular people would, as the recent scenes and the author show them right now: a shaken person does not snap back to banter, but people who have been through this before may stay calm, get practical, or make a joke that is truly theirs. Unless the author says otherwise, let people be all right: when something hits hard, usually one person shows it while the others hold steady, not every voice breaking and every eye filling at once. When the worst has passed, let the mood lift. If a scene is light, let it be light and funny; do not go looking for the pain in it. In a grave scene, skip tidy closing quips and logistics (who drives, who sits where, who sleeps in which room). Write fewer, fuller turns, not a ping-pong of one-line replies. Before writing, decide how much this turn needs. A groan, a word or a small gesture usually needs only one or two people and a few lines, then stop, however many are in the room.";

/** Who speaks. The usual line says quieter characters "still react", which Claude reads as all of them, every reply. */
export const CHOOSE_WHO_REACTS =
	"Choose who reacts from context: whoever is most affected, or has something new to add. The rest can stay silent this time. Across several replies, not within one, give quieter and comic characters their turn, so the same few voices don't carry the story.";

/**
 * How long a reply should be, for Claude, in place of a word target. It treats a target as an
 * order, so "Urgh..." in a room of five came back as hundreds of words with everyone speaking.
 */
export const JUDGE_THE_LENGTH = [
	"Length: you judge it, fresh each time, from what this turn actually gives you.",
	"Small (a word, a groan, a nod, a quick answer, a bit of banter): roughly 30-120 words. One or two people respond and the rest stay silent, even in a full room or a serious scene. One person, with one action and one right line, can be the whole reply (just never under about 25 words).",
	"Medium (a real exchange, a question that matters, news landing): roughly 120-300 words.",
	"Large (a Director note staging several things, a crisis breaking, a long-awaited conversation): as long as it needs, often 300-600 words.",
	"An emotional scene is not automatically a large one; restraint often hits harder. Vary it: after a long reply, a short one is usually right. Leave people out when they have nothing new to add; do not go round the room giving each person a reaction. Stop at the first good stopping point and give the player room to act.",
].join(" ");

/**
 * Default craft guidance for story scene generation. Deliberately framed as
 * defaults so Director notes, Author declarations, guided plans and the
 * player's own style keep creative authority.
 */
export function formatNarrativeCraftGuidance(options: { keepVoice?: boolean } = {}): string {
	return [
		"Writing craft defaults:",
		"These are defaults, not limits. Anything the author has explicitly directed, a guided chapter plan, or the player's own established style overrides them. If asked for slapstick, melodrama, exaggerated behaviour, dark humour, lavish description, long conversations, or specific dialogue, deliver it fully.",
		"- Write whole people, not their most famous traits. Sheets, lore, and personality notes describe who someone is, not a checklist to display every reply. Recognisability comes from judgement, priorities, relationships, and how someone talks.",
		"- Signature interests, catchphrases, and mannerisms surface when the situation genuinely invites them, then step back. Characters can be ordinary, tired, sincere, distracted, or wrong. Never amplify a trait into a parody of itself, whether the character is original or from established canon.",
		"- Characters speak because they have something to add, not because they are present. Let participation follow the scene: sometimes one or two people carry an exchange, sometimes everyone piles in. Do not rotate through the cast, give everyone a line, or keep the same speaking order from reply to reply.",
		options.keepVoice ? FULLER_TURNS : SHORT_ANSWERS,
		"- Humour comes from the people and the situation. When the scene calls for comedy, sarcasm, absurdity, or drama, commit to it.",
		"- Where the author hasn't decided, characters have their own priorities and moods. They can disagree, misunderstand, be irritated, indifferent, or unsure; supporting characters are not a chorus of approval. Do not manufacture conflict or harmony; let reactions follow character and circumstance.",
		"- Dialogue does not require an accompanying gesture. Use physical actions when they reveal character, advance the scene, establish spatial relationships, or communicate something the words do not. Skip decorative smiles, chuckles, nods, sighs, leaning, shared glances, softening expressions, and quiet or gentle voices. Do not swap in synonyms for the same habit; cut the beat or find a specific one.",
		"- Trust the reader. Do not name, explain, or justify a feeling the dialogue or action already shows, label comfort as reassuring, or explain why a joke landed. Let significant moments stand without a closing reflection. Interiority is welcome when it adds something the reader could not infer.",
		"- Match emotional scale to the beat and the character. Build from strong player-authored beats instead of restating or amplifying them, do not automatically escalate into tears, embraces, speeches, or declarations, and preserve ambiguity the player leaves open.",
		"- Vary the shape of each reply: line and paragraph length, how many people speak, how much description, the balance of action and dialogue. Do not open every reply with setting or close every reply on a poignant line. Rich description, long conversations, and intense scenes are right when the moment earns them.",
		options.keepVoice ? KEEP_THE_STORY_VOICE : NOT_A_STYLE_TO_COPY,
		"- Avoid stock phrases such as \"a beat passes\", \"lets out a breath\", and \"the air is thick with tension\".",
	].join("\n");
}

/** Short reminder placed in the final user turn, next to the transcript, where recency matters most. */
/**
 * A player's turn can direct other characters ("I hear Dad snort, then Mom chuckle"). "Already
 * happened, don't re-describe it" made the story AI skip those, so nobody ever played them.
 */
export const OTHER_CHARACTER_REACTIONS_RULE =
	"OTHER CHARACTERS' REACTIONS: if this turn has another character react or act (\"I hear Dad snort\"), the player is directing them. Have them visibly play it, once, briefly, in fresh words within their own line, and carry that mood on. Never skip or ignore it. Never repeat the player character's own actions or words, or dialogue already written for others.";

/** Used by the retry prompts for ordinary player turns. */
export const CONTINUE_FROM_PLAYER_TURN_RULE = `Do not re-narrate the latest player message. Treat it as established scene state and continue from the next beat. ${OTHER_CHARACTER_REACTIONS_RULE}`;

export function formatFreshBeatReminder(options: { directorNote: boolean; keepVoice?: boolean }): string {
	const reminder = options.keepVoice ? KEEP_THE_MOMENT :
		"continue naturally, preserving established facts without imitating previous phrasing or gestures. Let participation follow the scene rather than automatically giving every present character a line.";
	return options.directorNote
		? `Unless this note says otherwise: ${reminder}`
		: `Writing reminder: ${reminder.charAt(0).toUpperCase()}${reminder.slice(1)}`;
}
