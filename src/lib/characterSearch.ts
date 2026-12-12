import type { PlayerCharacter, Story } from "../types/models";
import { scoreFieldGroups } from "./librarySearch";

/**
 * Filters character sheets with the library search rules: every word must appear in
 * the sheet (name, aliases, any text field, identity) or in the title of a story the
 * character plays in. An empty query keeps everything in its original order.
 */
export function filterCharactersBySearch(
	characters: readonly PlayerCharacter[],
	query: string,
	stories: readonly Pick<Story, "title" | "playerCharacterId">[] = [],
): PlayerCharacter[] {
	if (!query.trim()) {
		return [...characters];
	}
	return characters.filter(
		(character) =>
			scoreFieldGroups(query, [
				{ values: [character.name, ...(character.aliases ?? [])], weight: 3 },
				{ values: [character.variantTag], weight: 2 },
				{
					values: [
						character.characterConcept,
						character.personality,
						character.background,
						character.appearance,
						character.goals,
						character.notes,
						character.age,
						character.gender,
						character.pronouns,
						character.species,
					],
					weight: 1,
				},
				{
					values: stories.filter((story) => story.playerCharacterId === character.id).map((story) => story.title),
					weight: 1,
				},
			]) > 0,
	);
}
