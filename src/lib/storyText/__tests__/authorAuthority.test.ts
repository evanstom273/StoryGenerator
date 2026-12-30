import { describe, expect, it } from "vitest";
import { buildStoryChatContext } from "../../ai/contextBuilder";
import { buildIndexingPrompt } from "../../ai/storyIndexingPipeline";
import { resolveStreamTranscript } from "../../ai/streamTranscriptResolution";
import type { PlayerCharacter, Story, StoryIndex, StoryMessage, Universe } from "../../../types/models";
import {
	AUTHOR_AUTHORITY_RULES,
	AUTHOR_RETRY_RULE,
	AUTHOR_TURN_REMINDER,
	INDEXING_AUTHORITY_RULES,
	MAX_DIRECTION_RETRIES,
	buildDirectionCheckPrompt,
	carriesAuthorDirection,
	createDirectionChecker,
	formatDirectionRetry,
	narrationOf,
	parseDirectionCheck,
	shouldCheckDirection,
	standingDirections,
	type DirectionProblem,
} from "../authorAuthority";

const NOW = "2026-12-26T10:00:00.000Z";
const universe: Universe = { id: "u", name: "Brooklyn 99", description: "", wikiUrl: "", importedLore: [], importedCharacters: [], importedLocations: [], importedRelationships: [], createdAt: NOW };
const story: Story = { id: "s", title: "Test", universeId: "u", playerCharacterId: "p", currentSummary: "", createdAt: NOW, updatedAt: NOW };
const player: PlayerCharacter = { id: "p", name: "Jamie Peralta", age: "15", gender: "Male", species: "Human", pronouns: "he/him", appearance: "", personality: "", background: "", goals: "", notes: "", universeId: "u", createdAt: NOW };

let clock = 0;
const entry = (content: string, extra: Partial<StoryMessage> = {}): StoryMessage => {
	clock += 1;
	return { id: `m${clock}`, storyId: "s", role: "user", speakerType: "player", speakerName: "Jamie", content, timestamp: new Date(Date.parse(NOW) + clock * 60_000).toISOString(), ...extra };
};
const director = (content: string) => entry(content, { speakerType: "director", speakerName: "Director" });
const canon = (kind: "canon" | "retcon" | "secret", content: string) => entry(content, { speakerType: "author", speakerName: kind[0]!.toUpperCase() + kind.slice(1), authorDirective: { kind } });
const reply = (content: string) => entry(content, { role: "assistant", speakerType: undefined, speakerName: undefined });

const build = (turn: StoryMessage, history: StoryMessage[] = [], extra: Partial<Parameters<typeof buildStoryChatContext>[0]> = {}) =>
	buildStoryChatContext({
		story, universe, playerCharacter: player, imports: [],
		recentMessages: history.slice(-30), directionHistory: history,
		latestUserMessage: turn.content, latestUserMessageSpeakerType: turn.speakerType, latestUserMessageSpeakerName: turn.speakerName,
		...extra,
	});
const text = (messages: Array<{ content: string }>) => messages.map((m) => m.content).join("\n\n");

/** Runs replies through the app's real retry loop, with the check's verdict given per reply. */
async function play(replies: string[], verdict: (reply: string) => DirectionProblem[] | Error) {
	const prompts: string[] = [];
	let checks = 0;
	let problems: DirectionProblem[] = [];
	const checker = createDirectionChecker(async (candidate) => {
		checks += 1;
		const result = verdict(candidate);
		if (result instanceof Error) throw result;
		return result;
	});
	const queue = replies.slice(1);
	const outcome = await resolveStreamTranscript({
		initialText: replies[0]!,
		maxLocalRepairPasses: 1,
		validateCandidate: async (candidate, context) => {
			problems = await checker(candidate, context.providerAttempt, context.providerAttempt >= context.maxProviderAttempts);
			return { valid: !problems.length, text: candidate };
		},
		rewriteCandidate: async () => {
			prompts.push(formatDirectionRetry(problems));
			return queue.shift() ?? replies.at(-1)!;
		},
	});
	return { outcome, prompts, checks };
}

const discharged = director("*Jamie is fully discharged from hospital. He goes home with Jake and Amy.*");

describe("what counts as the author's direction", () => {
	it("takes narration, not dialogue, from a player turn", () => {
		expect(narrationOf('*Amy nods, finally agreeing.* "Thank you, Mom." *I hug her.*')).toBe("Amy nods, finally agreeing. … I hug her.");
	});

	it("(6) finds direction for other people in an ordinary turn", () => {
		for (const turn of [
			'*I hear Dad snort next to me, then hear Mom chuckle.*',
			'"Please?" *Amy sighs and finally agrees to let me go home.*',
			'*The doctor signs the papers.* "Cheers."',
			"*Mom realises she hasn't been listening to me, and the argument is over.*",
			"*I'm discharged with no conditions.*",
		]) expect(carriesAuthorDirection(entry(turn)), turn).toBe(true);
	});

	it("(11) doesn't treat dialogue, or his own movements, as direction", () => {
		for (const turn of [
			'"You have to agree with me, Mom! Discharge me now, the argument is over!"',
			'*I fold my arms.* "Amy agrees with me. Don\'t you?"',
			"*I sit up, wincing, and look at the window.*",
		]) expect(carriesAuthorDirection(entry(turn)), turn).toBe(false);
		expect(standingDirections([entry('"The doctor agreed to discharge me."')])).toEqual([]);
	});

	it("covers Director notes, Canon and Retcon, but keeps secrets out of it", () => {
		expect(carriesAuthorDirection(discharged)).toBe(true);
		expect(carriesAuthorDirection(canon("canon", "The process takes one day."))).toBe(true);
		expect(carriesAuthorDirection(canon("retcon", "Jamie was never on probation."))).toBe(true);
		expect(carriesAuthorDirection(canon("secret", "Amy already signed it."))).toBe(false);
		expect(carriesAuthorDirection(reply("Amy: \"I agree.\""))).toBe(false);
	});
});

describe("the prompt has one hierarchy, and nothing argues with it", () => {
	const modes: Array<[string, StoryMessage]> = [
		["director", discharged],
		["player", entry('*Amy agrees.* "Thanks, Mom."')],
		["continue", entry("continue", { speakerType: "continue", speakerName: "Continue" })],
		["canon", canon("canon", "The adoption took one day.")],
		["retcon", canon("retcon", "There was never a hearing.")],
	];

	it.each(modes)("%s turns state it once and carry none of the old get-outs", (_mode, turn) => {
		const all = text(build(turn));
		expect(all.split(AUTHOR_AUTHORITY_RULES.split("\n")[0]!).length - 1).toBe(1);
		for (const old of [
			"automatic canon facts", "Canon comes from what actually happens", "the Director note itself does not",
			"unless it directly violates", "established world constraints", "complications, or new pressure. Prefer",
			"or 'Yes, but...' over", "for the next scene only", "staging guidance for this reply only",
		]) expect(all, old).not.toContain(old);
	});

	it("puts the reminder in the newest turn, which every provider sends last", () => {
		for (const [mode, turn] of modes) {
			const last = build(turn).at(-1)!;
			expect(last.role).toBe("user");
			if (mode === "continue") expect(last.content).toContain("don't reopen it");
			else expect(last.content, mode).toContain(AUTHOR_TURN_REMINDER);
		}
	});

	it("is the same for every provider", () => {
		const prompts = (["gemini", "anthropic", "openai", "openrouter"] as const).map((providerType) => text(build(discharged, [], { providerType })));
		for (const prompt of prompts) {
			expect(prompt).toContain(AUTHOR_AUTHORITY_RULES);
			expect(prompt).toContain(AUTHOR_TURN_REMINDER);
		}
	});

	it("takes what the player character says as fact, and builds on it", () => {
		const all = text(build(entry('"I can\'t find my web shooters, and I\'m going on patrol."')));
		expect(all).toContain("says aloud as fact is true too, however daft");
		expect(all).toContain("never about whether it's real");
		expect(all).toContain("lying or joking, people can see through it");
		expect(all).toContain("claiming someone agreed leaves others free");
		expect(all).toContain("then build on it with something new that fits the mood they set");
		for (const old of ["Dialogue is not direction", "Dialogue alone is not direction", "must ask clarifying questions", "outside spoken dialogue"]) expect(all, old).not.toContain(old);
		expect(AUTHOR_RETRY_RULE).not.toContain("Dialogue alone");
		expect(INDEXING_AUTHORITY_RULES).toContain("says aloud as fact in a PLAYER TURN");
	});

	it("(4)(5) lets the author make exceptions and compress time", () => {
		const all = text(build(director("*Two days later, the six-month approval has gone through.*"), [], { directorIntent: { timeSkip: { amount: 2, unit: "days" } } }));
		expect(all).toContain("that rule has an exception here");
		expect(all).toContain("Do not stretch it to a realistic duration");
	});

	it("(10) keeps people independent wherever the author hasn't decided", () => {
		const all = text(build(entry('"Can I go home?"')));
		expect(all).toContain("Never make everyone agreeable by default");
		expect(all).toContain("They can disagree, misunderstand, be irritated");
	});

	it("sends a Canon entry as the author's word, not as something the player said", () => {
		const last = build(canon("canon", "The adoption took one day.")).at(-1)!.content;
		expect(last).toContain("Author's Canon entry");
		expect(last).not.toContain("Player (");
		const secret = build(canon("secret", "Amy signed it.")).at(-1)!.content;
		expect(secret).toContain("keep it concealed");
	});

	it("dice decide the rolled attempt, not everything else", () => {
		const all = text(build(discharged, [], { story: { ...story, experiments: { dice: true } }, latestUserRoll: { attempt: "sneak out", dice: [1, 1], bonus: 0, total: 2, outcome: "miss" } as never }));
		expect(all).toContain("The roll decides this one attempt and nothing else");
		expect(all).toContain("The author still decides what they explicitly establish");
	});
});

describe("direction outlives its turn", () => {
	it("(3) stays in force after it scrolls out of the 30 entries sent", () => {
		const history = [discharged, ...Array.from({ length: 40 }, (_, i) => (i % 2 ? entry('"Okay."') : reply('Amy: "But the discharge conditions…"')))];
		const all = text(build(entry('"Are we going?"'), history));
		expect(all).toContain("Settled by the Author");
		expect(all).toContain("Jamie is fully discharged from hospital");
		expect(all).toContain("outrank story memory and any earlier reply");
	});

	it("(7) keeps corrections in order, so the newest wins", () => {
		const list = standingDirections([director("*The hearing is on Friday.*"), reply('Judge: "Six months."'), director("*There is no hearing. It was settled this morning.*")]);
		expect(list).toEqual(["The hearing is on Friday.", "There is no hearing. It was settled this morning."]);
	});

	it("keeps a directed mood going, over the character's usual personality", () => {
		const all = text(build(entry('"We... we go home..."'), [director("*It's House. He's not himself, at all. It's not his usual arrogance.*")]));
		expect(all).toContain("He's not himself, at all");
		expect(all).toContain("a mood, manner or state");
		expect(all).toContain("outranks that character's usual personality");
	});

	it("follows the turns themselves, so a deleted direction stops counting", () => {
		expect(standingDirections([discharged])).toHaveLength(1);
		expect(standingDirections([])).toEqual([]);
	});

	it("reads a Canon or Retcon straight away, even if the saved state hasn't caught up", () => {
		const all = text(build(entry('"Morning."'), [canon("retcon", "Jamie was never on probation.")], { storyState: null }));
		expect(all).toContain("Author Declarations");
		expect(all).toContain("Jamie was never on probation.");
	});

	it("(9) ranks above the index", () => {
		const index = { storyId: "s", indexedMessageCount: 1, updatedAt: NOW, chapterSummaries: [], characters: [], relationships: [], threads: [{ id: "t", name: "Jamie's discharge conditions", status: "open", aliases: [], involves: ["Jamie Peralta"], developments: [], provenance: [], updatedAt: NOW }] } as unknown as StoryIndex;
		const all = text(build(entry('"Morning."'), [discharged], { storyIndex: index }));
		expect(all).toContain("The author's directions and the recent transcript override them");
		expect(all).toContain("One the author has settled is closed, even if it's still listed");
	});
});

describe("the index records the author's version", () => {
	it("(7)(9) tells the author's words apart from generated replies and closes what they settled", () => {
		const prompt = buildIndexingPrompt({
			storyTitle: "Test", chapterLabel: "Chapter IX", playerCharacter: player,
			newMessages: [discharged, reply('Doctor: "Only if you return daily for six months."'), entry('*Amy agrees.* "Thanks."'), canon("retcon", "There is no hearing.")],
			existingCharacters: [], existingRelationships: [],
		} as unknown as Parameters<typeof buildIndexingPrompt>[0]);
		expect(prompt).toContain("AUTHOR (Director note): *Jamie is fully discharged");
		expect(prompt).toContain('PLAYER TURN (Jamie): *Amy agrees.*');
		expect(prompt).toContain("AUTHOR (Retcon): There is no hearing.");
		expect(prompt).not.toContain("AUTHOR (Director note): Doctor");
		expect(prompt).toContain("record only the author's version");
		expect(prompt).toContain('status "resolved" for the thread');
		expect(prompt).toContain("WHAT HAPPENS IN THE STORY IS LITERALLY REAL");
		expect(prompt).toContain("put it in that character's reveal field");
		expect(prompt).toContain('"reveal":');
	});
});

describe("only a reply that fights the author is thrown back", () => {
	const conditional = 'Doctor: "You can\'t leave unless you agree to come back every day."';
	const obstacle = 'Amy: "I agree. But the insurance form isn\'t signed, so you can\'t leave."';
	const clean = 'Doctor: "You\'re free to go, Jamie."\n\nJake: "Shotgun picking the music."';
	const judge = (candidate: string): DirectionProblem[] =>
		candidate === conditional
			? [{ direction: "Jamie is fully discharged", problem: "adds a daily-return condition" }]
			: candidate === obstacle
				? [{ direction: "Jamie goes home", problem: "a new insurance obstacle stops him leaving" }]
				: [];

	it("(1)(2)(8)(12) rewrites it once, saying exactly what was wrong", async () => {
		for (const bad of [conditional, obstacle]) {
			const { outcome, prompts } = await play([bad, clean], judge);
			expect(outcome.ok && outcome.text).toBe(clean);
			expect(outcome.attemptsUsed).toBe(2);
			expect(prompts[0]).toContain(judge(bad)[0]!.problem);
			expect(prompts[0]).toContain(AUTHOR_RETRY_RULE);
		}
	});

	it("never costs more than one extra attempt, and a broken check lets the reply through", async () => {
		const stubborn = await play([conditional, obstacle, clean], judge);
		expect(stubborn.outcome.ok && stubborn.outcome.text).toBe(obstacle);
		expect(stubborn.outcome.attemptsUsed).toBe(1 + MAX_DIRECTION_RETRIES);
		expect(MAX_DIRECTION_RETRIES).toBe(1);
		const same = await play([conditional, conditional], judge);
		expect(same.outcome.ok).toBe(true);
		expect(same.outcome.attemptsUsed).toBe(2);
		const broken = await play([conditional], () => new Error("offline"));
		expect(broken.outcome.attemptsUsed).toBe(1);
	});

	it("stops when cancelled instead of saving the reply", async () => {
		const abort = new AbortController();
		const checker = createDirectionChecker(async () => { abort.abort(); throw new Error("aborted"); }, abort.signal);
		await expect(checker(clean, 1, false)).rejects.toThrow("aborted");
	});

	it("asks about replies that push back on a decision", () => {
		expect(shouldCheckDirection(discharged, [], conditional)).toBe(true);
		expect(shouldCheckDirection(entry('*Amy finally agrees.* "Thanks."'), [], 'Amy: "I still think you need to stay."')).toBe(true);
		expect(shouldCheckDirection(entry('"Ready?"'), [discharged, reply(clean)], obstacle)).toBe(true);
	});

	it("doesn't even ask about ordinary turns (real ones that were being regenerated)", () => {
		const key = director("*Robert goes to get the spare key.*");
		const fetching = 'Robert: *He turns away from the door.* "I\'m getting the key."\n\nAllison: "Jamie, your dad\'s going downstairs for the key. You don\'t have to carry this by yourself."';
		expect(shouldCheckDirection(key, [], fetching)).toBe(false);
		expect(shouldCheckDirection(entry('"Gasp... Gasp... Gasp..."'), [key, reply(fetching)], 'Allison: "You don\'t have to hide from us."')).toBe(false);
		expect(shouldCheckDirection(entry("*I slowly begin to match their breathing.*"), [key], 'Robert: "Good lad. You need to keep it right there."')).toBe(false);
		expect(shouldCheckDirection(
			entry('*I watch as the doctor signs the paperwork.* "Doc, question?" *I grin. She smiles, giving me something insanely hard.*'), [],
			'Dr. Henderson: *She pauses with the ballpoint hovering over the final release line.* "A hard one, huh?"\n\nMac: "We\'re going to be trapped here until Tuesday."',
		)).toBe(false);
		expect(shouldCheckDirection(
			entry('"Mac, quick... hit your head or something." *All of us laugh, even Dr. Henderson.*'), [],
			'Mac: "Yeah, absolutely not happening."\n\nDr. Henderson: "Just keep him off any obstacle courses."',
		)).toBe(false);
		// A decision, but nobody pushes back.
		expect(shouldCheckDirection(discharged, [], clean)).toBe(false);
		// Only asked for out loud.
		expect(shouldCheckDirection(entry('"Let me go home!"'), [], 'Amy: "No, you can\'t."')).toBe(false);
	});

	it("only believes the check when it names a real fight and quotes the reply", () => {
		const fight = (extra: object) => JSON.stringify({ fights: [{ decision: "Jamie is discharged", how: "condition", quote: "unless you agree to come back every day", problem: "Adds a condition", ...extra }] });
		expect(parseDirectionCheck(fight({}), conditional)).toHaveLength(1);
		expect(parseDirectionCheck("```json\n" + fight({}) + "\n```", conditional)).toHaveLength(1);
		expect(parseDirectionCheck(fight({ how: "missing" }), conditional)).toEqual([]);
		expect(parseDirectionCheck(fight({ quote: "you must stay here forever" }), conditional)).toEqual([]);
		expect(parseDirectionCheck(fight({ quote: "" }), conditional)).toEqual([]);
		expect(parseDirectionCheck("not json", conditional)).toEqual([]);
	});

	it("tells the check to leave small differences alone", () => {
		const prompt = buildDirectionCheckPrompt({ turn: entry('"Agree with me!"'), history: [discharged], playerName: "Jamie", reply: obstacle });
		expect(prompt.user).toContain("Jamie is fully discharged from hospital");
		expect(prompt.system).toContain("NEVER report: something missing");
		expect(prompt.system).toContain("If in any doubt");
	});
});
