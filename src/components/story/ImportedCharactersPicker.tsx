import { useMemo, useState } from "react";
import type { PlayerCharacter } from "../../types/models";
import { TextInput } from "../forms/Fields";
import { Badge } from "../ui/Badge";
import { Panel } from "../ui/Panel";
import { CharacterPreviewButton } from "../characters/CharacterSheetPreview";
import { CharacterVariantList } from "../characters/CharacterVariantList";
import { useStoryEngine } from "../../app/providers/StoryEngineProvider";
import { filterCharactersBySearch } from "../../lib/characterSearch";
import { buildLinkedCharactersMap, characterDisplayLabel } from "../../lib/characterVariants";

function getCharacterInitials(name: string) {
	const tokens = name.trim().split(/\s+/).filter(Boolean);
	if (!tokens.length) {
		return "?";
	}

	if (tokens.length === 1) {
		return tokens[0]!.slice(0, 2).toUpperCase();
	}

	return `${tokens[0]!.charAt(0)}${tokens[tokens.length - 1]!.charAt(0)}`.toUpperCase();
}

function getCharacterDetails(character: PlayerCharacter) {
	return [character.age ? `Age ${character.age}` : "", character.gender?.trim() ?? ""]
		.filter(Boolean)
		.join(" · ");
}

function getCharacterConcept(character: PlayerCharacter) {
	return character.characterConcept?.trim() || "No character concept written yet.";
}

function CharacterAvatar({ name }: { name: string }) {
	return (
		<div
			aria-hidden
			className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-divider/[0.45] bg-panel-muted/70 text-xs font-semibold uppercase tracking-[0.08em] text-accent-soft"
		>
			{getCharacterInitials(name)}
		</div>
	);
}

export function ImportedCharactersPicker({
	selectedIds,
	onChange,
	universeIds,
	excludeCharacterId,
	disabled,
	getPlayerCharactersForUniverse,
	getUniverseById,
	getPlayerCharacterById,
	selectedHeading = "Imported",
	helpText = "Imported characters are added to AI context only. They are not auto-spawned into scenes.",
	emptyText = "No imported characters selected yet.",
	noUniverseText = "Select a universe first to browse importable library characters.",
}: {
	selectedHeading?: string;
	helpText?: string;
	emptyText?: string;
	noUniverseText?: string;
	selectedIds: string[];
	onChange: (nextIds: string[]) => void;
	universeIds: string[];
	excludeCharacterId?: string;
	disabled?: boolean;
	getPlayerCharactersForUniverse: (universeIds: string[]) => PlayerCharacter[];
	getUniverseById: (id: string) => { name: string } | undefined;
	getPlayerCharacterById: (id: string) => PlayerCharacter | undefined;
}) {
	const [search, setSearch] = useState("");
	const { playerCharacters, stories } = useStoryEngine();

	const libraryCharacters = useMemo(() => {
		if (!universeIds.length) {
			return [];
		}

		return getPlayerCharactersForUniverse(universeIds).filter(
			(character) => character.id !== excludeCharacterId,
		);
	}, [excludeCharacterId, getPlayerCharactersForUniverse, universeIds]);

	const selectedCharacters = useMemo(
		() =>
			selectedIds
				.map((id) => getPlayerCharacterById(id))
				.filter((character): character is PlayerCharacter => Boolean(character)),
		[getPlayerCharacterById, selectedIds],
	);

	// Selected IDs that no longer resolve (deleted sheet, or links carried in from an import).
	const missingIds = useMemo(
		() => selectedIds.filter((id) => !getPlayerCharacterById(id)),
		[getPlayerCharacterById, selectedIds],
	);

	const availableCharacters = useMemo(
		() => libraryCharacters.filter((character) => !selectedIds.includes(character.id)),
		[libraryCharacters, selectedIds],
	);

	const filteredCharacters = useMemo(
		() => filterCharactersBySearch(availableCharacters, search, stories),
		[availableCharacters, search, stories],
	);

	// Sheets linked to the excluded one (usually the player character), ready to add in one go.
	const linkedSuggestions = useMemo(() => {
		if (!excludeCharacterId) return [];
		const available = new Set(availableCharacters.map((character) => character.id));
		return (buildLinkedCharactersMap(playerCharacters).get(excludeCharacterId) ?? []).filter((character) =>
			available.has(character.id),
		);
	}, [availableCharacters, excludeCharacterId, playerCharacters]);
	const linkedFrom = excludeCharacterId ? getPlayerCharacterById(excludeCharacterId) : undefined;

	function addCharacter(characterId: string) {
		if (disabled || selectedIds.includes(characterId)) {
			return;
		}

		onChange([...selectedIds, characterId]);
		setSearch("");
	}

	function addCharacters(characterIds: string[]) {
		if (disabled) return;
		const next = characterIds.filter((id) => !selectedIds.includes(id));
		if (next.length) onChange([...selectedIds, ...next]);
	}

	function removeCharacter(characterId: string) {
		if (disabled) {
			return;
		}

		onChange(selectedIds.filter((id) => id !== characterId));
	}

	if (!universeIds.length) {
		return (
			<p className="text-sm text-ink-muted">{noUniverseText}</p>
		);
	}

	return (
		<div className="space-y-4">
			<div className="space-y-2">
				<TextInput
					value={search}
					disabled={disabled}
					placeholder="Search library characters…"
					onChange={(event) => setSearch(event.target.value)}
				/>
				<p className="text-[11px] text-ink-muted">{helpText}</p>
			</div>

			{selectedCharacters.length || missingIds.length ? (
				<div className="space-y-2">
					<p className="text-xs uppercase tracking-[0.18em] text-ink-muted">{selectedHeading}</p>
					<div className="space-y-2">
						{selectedCharacters.map((character) => {
							const universeName = getUniverseById(character.universeId)?.name ?? "Unknown universe";
							return (
								<Panel key={character.id} variant="flat" className="p-3">
									<div className="flex items-start gap-3">
										<CharacterAvatar name={character.name} />
										<div className="min-w-0 flex-1">
											<div className="flex flex-wrap items-center gap-2">
												<h4 className="text-sm font-semibold text-ink">{character.name}</h4>
												{character.variantTag?.trim() ? (
													<span className="rounded-full border border-accent/30 bg-accent/[0.10] px-2 py-0.5 text-[11px] font-semibold text-accent-soft">
														{character.variantTag.trim()}
													</span>
												) : null}
												<Badge>{universeName}</Badge>
											</div>
											{getCharacterDetails(character) ? (
												<p className="mt-1 text-xs font-medium text-accent-soft">
													{getCharacterDetails(character)}
												</p>
											) : null}
											<p className="mt-1 overflow-hidden text-xs leading-5 text-ink-muted [display:-webkit-box] [-webkit-box-orient:vertical] [-webkit-line-clamp:2]">
												{getCharacterConcept(character)}
											</p>
										</div>
										<CharacterPreviewButton character={character} />
										<button
											type="button"
											disabled={disabled}
											className="shrink-0 rounded-[8px] border border-divider px-2.5 py-1.5 text-xs font-medium text-ink-soft transition hover:bg-panel-muted disabled:cursor-not-allowed disabled:opacity-50"
											onClick={() => removeCharacter(character.id)}
										>
											Remove
										</button>
									</div>
								</Panel>
							);
						})}
						{missingIds.map((id) => (
							<Panel key={id} variant="flat" className="p-3">
								<div className="flex items-center gap-3">
									<div className="min-w-0 flex-1">
										<h4 className="text-sm font-semibold text-ink-muted">Missing sheet</h4>
										<p className="mt-1 truncate text-xs text-ink-muted">
											This character sheet no longer exists ({id}).
										</p>
									</div>
									<button
										type="button"
										disabled={disabled}
										className="shrink-0 rounded-[8px] border border-divider px-2.5 py-1.5 text-xs font-medium text-ink-soft transition hover:bg-panel-muted disabled:cursor-not-allowed disabled:opacity-50"
										onClick={() => removeCharacter(id)}
									>
										Remove
									</button>
								</div>
							</Panel>
						))}
					</div>
				</div>
			) : (
				<p className="text-sm text-ink-muted">{emptyText}</p>
			)}

			{linkedSuggestions.length && linkedFrom ? (
				<div className="rounded-[10px] border border-accent/25 bg-accent/[0.05] px-4 py-3">
					<div className="flex flex-wrap items-center justify-between gap-2">
						<p className="text-xs font-semibold text-ink">Linked to {characterDisplayLabel(linkedFrom)}</p>
						<button
							type="button"
							disabled={disabled}
							onClick={() => addCharacters(linkedSuggestions.map((character) => character.id))}
							className="rounded-[8px] border border-accent/40 px-2.5 py-1 text-xs font-semibold text-accent-soft transition hover:bg-accent/[0.10] disabled:cursor-not-allowed disabled:opacity-50"
						>
							Add {linkedSuggestions.length === 1 ? "it" : `all ${linkedSuggestions.length}`}
						</button>
					</div>
					<p className="mt-1 text-xs text-ink-muted">
						{linkedSuggestions.map((character) => characterDisplayLabel(character)).join(", ")}
					</p>
				</div>
			) : null}

			<div className="space-y-2">
				<p className="text-xs uppercase tracking-[0.18em] text-ink-muted">Library</p>
				{libraryCharacters.length ? (
					<CharacterVariantList
						characters={filteredCharacters}
						allCharacters={playerCharacters}
						stories={stories}
						expandAll={Boolean(search.trim())}
						onPick={(character) => addCharacter(character.id)}
						pickHint="Add"
						disabled={disabled}
						renderCorner={(character) => <CharacterPreviewButton character={character} />}
						renderMeta={
							universeIds.length > 1
								? (character) => getUniverseById(character.universeId)?.name ?? "Unknown universe"
								: undefined
						}
						emptyText="No library characters match your search."
						listClassName="max-h-72"
					/>
				) : (
					<p className="text-sm text-ink-muted">No library characters are available for the selected universe(s).</p>
				)}
			</div>
		</div>
	);
}
