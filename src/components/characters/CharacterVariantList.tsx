import { useMemo, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import type { PlayerCharacter, Story } from "../../types/models";
import {
	AGE_GROUP_LABELS,
	buildLastUsedMap,
	buildLinkedCharactersMap,
	buildStoryTitlesMap,
	characterAgeGroup,
	groupCharactersByName,
	resolveCharacterAge,
	type AgeGroup,
	type CharacterSortMode,
} from "../../lib/characterVariants";
import { cn } from "../../utils/cn";

type AgeFilter = AgeGroup | "all";

const AGE_FILTERS: AgeFilter[] = ["all", "kid", "teen", "adult"];
const MAX_LINKED_SHOWN = 3;
const MAX_STORIES_SHOWN = 2;
const MAX_GROUP_PREVIEW_TAGS = 3;

export interface CharacterVariantListProps {
	/** The sheets to show, already narrowed by universe, search or exclusions. */
	characters: readonly PlayerCharacter[];
	/** Every sheet, for "Goes with" links (linked sheets may be outside the list). */
	allCharacters: readonly PlayerCharacter[];
	stories: readonly Story[];
	/** Open every same-name group, e.g. while a search is narrowing the list. */
	expandAll?: boolean;
	sort?: CharacterSortMode;
	isSelected?: (character: PlayerCharacter) => boolean;
	/** Row click. Ignored when `linkTo` is set. */
	onPick?: (character: PlayerCharacter) => void;
	/** Rows navigate instead of selecting. */
	linkTo?: (character: PlayerCharacter) => string;
	/** Small hint at the end of a row, e.g. "Add". */
	pickHint?: string;
	/** Something pinned to the row's top-right corner, e.g. a Preview button. */
	renderCorner?: (character: PlayerCharacter) => ReactNode;
	/** Extra line under the details, e.g. the universe. */
	renderMeta?: (character: PlayerCharacter) => ReactNode;
	disabled?: boolean;
	emptyText?: string;
	/** Tailwind class limiting the list height; the chips stay visible. */
	listClassName?: string;
}

function formatAge(character: PlayerCharacter): string {
	const field = character.age?.trim();
	if (field) return /^\d/.test(field) ? `Age ${field}` : field;
	const age = resolveCharacterAge(character);
	return age !== undefined ? `About ${age}` : "";
}

function formatList(items: string[], max: number): string {
	const shown = items.slice(0, max).join(", ");
	return items.length > max ? `${shown} +${items.length - max}` : shown;
}

export function CharacterVariantList({
	characters,
	allCharacters,
	stories,
	expandAll = false,
	sort = "recent",
	isSelected,
	onPick,
	linkTo,
	pickHint,
	renderCorner,
	renderMeta,
	disabled,
	emptyText = "No characters match.",
	listClassName = "max-h-80",
}: CharacterVariantListProps) {
	const [ageFilter, setAgeFilter] = useState<AgeFilter>("all");
	const [openGroups, setOpenGroups] = useState<Set<string>>(() => new Set());

	const lastUsed = useMemo(() => buildLastUsedMap(stories), [stories]);
	const storyTitles = useMemo(() => buildStoryTitlesMap(stories), [stories]);
	const linked = useMemo(() => buildLinkedCharactersMap(allCharacters), [allCharacters]);

	const ageCounts = useMemo(() => {
		const counts: Record<AgeFilter, number> = { all: characters.length, kid: 0, teen: 0, adult: 0 };
		for (const character of characters) {
			const group = characterAgeGroup(character);
			if (group) counts[group] += 1;
		}
		return counts;
	}, [characters]);

	const visible = useMemo(
		() => (ageFilter === "all" ? characters : characters.filter((character) => characterAgeGroup(character) === ageFilter)),
		[ageFilter, characters],
	);
	const groups = useMemo(() => groupCharactersByName(visible, lastUsed, sort), [lastUsed, sort, visible]);

	const toggleGroup = (key: string) =>
		setOpenGroups((current) => {
			const next = new Set(current);
			if (next.has(key)) next.delete(key);
			else next.add(key);
			return next;
		});

	const showChips = AGE_FILTERS.some((filter) => filter !== "all" && ageCounts[filter] > 0);

	const renderRow = (character: PlayerCharacter, nested: boolean) => {
		const selected = isSelected?.(character) ?? false;
		const tag = character.variantTag?.trim();
		const details = [formatAge(character), character.gender?.trim() ?? ""].filter(Boolean).join(" · ");
		const titles = storyTitles.get(character.id) ?? [];
		const goesWith = (linked.get(character.id) ?? []).map((other) =>
			other.variantTag?.trim() ? `${other.name} · ${other.variantTag.trim()}` : other.name,
		);
		const concept = character.characterConcept?.trim() || character.background?.trim() || "";
		const corner = renderCorner?.(character);

		const body = (
			<>
				<span className="flex flex-wrap items-center gap-x-2 gap-y-1">
					<span className="text-sm font-semibold text-ink">{character.name}</span>
					{tag ? (
						<span className="rounded-full border border-accent/30 bg-accent/[0.10] px-2 py-0.5 text-[11px] font-semibold text-accent-soft">
							{tag}
						</span>
					) : null}
				</span>
				{details ? <span className="mt-1 block text-xs font-medium text-accent-soft">{details}</span> : null}
				{renderMeta ? <span className="mt-1 block text-xs text-ink-muted">{renderMeta(character)}</span> : null}
				{!tag && concept ? (
					<span className="mt-1 block overflow-hidden text-xs leading-5 text-ink-muted [display:-webkit-box] [-webkit-box-orient:vertical] [-webkit-line-clamp:2]">
						{concept}
					</span>
				) : null}
				{titles.length ? (
					<span className="mt-1 block truncate text-xs text-ink-muted">In: {formatList(titles, MAX_STORIES_SHOWN)}</span>
				) : null}
				{goesWith.length ? (
					<span className="mt-1 block text-xs text-ink-muted">
						Goes with: <span className="text-ink-soft">{formatList(goesWith, MAX_LINKED_SHOWN)}</span>
					</span>
				) : null}
			</>
		);

		const rowClass = cn(
			"block w-full rounded-[10px] border py-3 pl-4 text-left transition disabled:cursor-not-allowed disabled:opacity-60",
			corner || pickHint ? "pr-28" : "pr-4",
			selected
				? "border-accent/50 bg-accent/[0.10]"
				: "border-divider/[0.45] bg-panel-muted/40 hover:border-accent/[0.35] hover:bg-panel-muted/70",
			nested && "bg-panel-muted/25",
		);

		return (
			<div key={character.id} className="relative">
				{linkTo ? (
					<Link to={linkTo(character)} className={rowClass}>
						{body}
					</Link>
				) : (
					<button
						type="button"
						aria-pressed={isSelected ? selected : undefined}
						disabled={disabled}
						onClick={() => onPick?.(character)}
						className={rowClass}
					>
						{body}
						{pickHint ? (
							<span className="absolute bottom-3 right-4 text-xs font-medium text-accent-soft">{pickHint}</span>
						) : null}
					</button>
				)}
				{corner ? <div className="absolute right-3 top-3">{corner}</div> : null}
			</div>
		);
	};

	return (
		<div className="space-y-2">
			{showChips ? (
				<div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter by age">
					{AGE_FILTERS.filter((filter) => filter === "all" || ageCounts[filter] > 0).map((filter) => (
						<button
							key={filter}
							type="button"
							aria-pressed={ageFilter === filter}
							onClick={() => setAgeFilter(filter)}
							className={cn(
								"rounded-full border px-2.5 py-1 text-[11px] font-semibold transition",
								ageFilter === filter
									? "border-accent/50 bg-accent/[0.12] text-accent-soft"
									: "border-divider/[0.45] text-ink-muted hover:border-accent/[0.35] hover:text-ink",
							)}
						>
							{filter === "all" ? "All" : AGE_GROUP_LABELS[filter]} ({ageCounts[filter]})
						</button>
					))}
				</div>
			) : null}

			{groups.length ? (
				<div className={cn("space-y-2 overflow-y-auto pr-1", listClassName)}>
					{groups.map((group) => {
						if (group.characters.length === 1) return renderRow(group.characters[0]!, false);
						const hasSelected = group.characters.some((character) => isSelected?.(character));
						const open = expandAll || hasSelected || openGroups.has(group.key);
						const previewTags = group.characters
							.map((character) => character.variantTag?.trim())
							.filter((tag): tag is string => Boolean(tag));
						return (
							<div key={group.key} className="space-y-2">
								<button
									type="button"
									aria-expanded={open}
									onClick={() => toggleGroup(group.key)}
									className={cn(
										"flex w-full items-center gap-3 rounded-[10px] border px-4 py-3 text-left transition",
										hasSelected
											? "border-accent/40 bg-accent/[0.06]"
											: "border-divider/[0.45] bg-panel-muted/40 hover:border-accent/[0.35] hover:bg-panel-muted/70",
									)}
								>
									<span className="min-w-0 flex-1">
										<span className="flex flex-wrap items-center gap-2">
											<span className="text-sm font-semibold text-ink">{group.name}</span>
											<span className="rounded-full bg-panel-muted px-2 py-0.5 text-[11px] font-semibold text-ink-muted">
												{group.characters.length} versions
											</span>
										</span>
										{!open && previewTags.length ? (
											<span className="mt-1 block truncate text-xs text-ink-muted">
												{formatList(previewTags, MAX_GROUP_PREVIEW_TAGS)}
											</span>
										) : null}
									</span>
									<svg
										aria-hidden
										width="14"
										height="14"
										viewBox="0 0 24 24"
										fill="none"
										stroke="currentColor"
										strokeWidth="2"
										strokeLinecap="round"
										strokeLinejoin="round"
										className={cn("shrink-0 text-ink-muted transition-transform", open && "rotate-90")}
									>
										<path d="m9 18 6-6-6-6" />
									</svg>
								</button>
								{open ? (
									<div className="space-y-2 border-l border-divider/[0.45] pl-3">
										{group.characters.map((character) => renderRow(character, true))}
									</div>
								) : null}
							</div>
						);
					})}
				</div>
			) : (
				<div className="rounded-[10px] border border-divider/[0.45] bg-panel-muted/40 px-4 py-3 text-sm text-ink-muted">
					{ageFilter !== "all" && characters.length ? `No ${AGE_GROUP_LABELS[ageFilter].toLowerCase()} characters here.` : emptyText}
				</div>
			)}
		</div>
	);
}
