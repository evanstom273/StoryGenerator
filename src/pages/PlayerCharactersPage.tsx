import { Link } from "react-router-dom";
import { useMemo, useState } from "react";
import { PageHeader } from "../components/PageHeader";
import { EmptyState } from "../components/EmptyState";
import { CharacterVariantList } from "../components/characters/CharacterVariantList";
import { CharacterPreviewButton } from "../components/characters/CharacterSheetPreview";
import { TextInput } from "../components/forms/Fields";
import { filterCharactersBySearch } from "../lib/characterSearch";
import type { CharacterSortMode } from "../lib/characterVariants";
import { buttonClasses } from "../components/ui/Button";
import { useStoryEngine } from "../app/providers/StoryEngineProvider";
import { characterMatchesUniverses } from "../lib/universeIds";

export function PlayerCharactersPage() {
  const { playerCharacters, stories, getUniverseById, universes } = useStoryEngine();
  const [sortMode, setSortMode] = useState<CharacterSortMode>("recent");
  const [universeFilter, setUniverseFilter] = useState<string>("all");
  const [search, setSearch] = useState("");

  const libraryCharacters = playerCharacters.filter(
    (character) => (character.scope ?? "library") === "library",
  );

  const filteredCharacters = useMemo(() => {
    const items =
      universeFilter === "all"
        ? libraryCharacters
        : libraryCharacters.filter((character) => characterMatchesUniverses(character, [universeFilter]));
    return filterCharactersBySearch(items, search, stories);
  }, [libraryCharacters, search, stories, universeFilter]);

  return (
    <div className="space-y-8">
      <PageHeader
        eyebrow="Player Characters"
        title="Original characters the user will play"
        description="Player characters belong to a universe and anchor each campaign. Canon characters are no longer managed here as fixed upfront participants."
        actions={
          <Link to="/player-characters/new" className={buttonClasses()}>
            Create Player Character
          </Link>
        }
      />

      {libraryCharacters.length ? (
        <>
          <div className="grid gap-3 rounded-xl border border-divider/[0.6] bg-app px-[18px] py-[15px] md:grid-cols-2">
            <label className="space-y-2 md:col-span-2">
              <div className="text-xs font-semibold uppercase tracking-[0.22em] text-ink-muted">
                Search
              </div>
              <TextInput
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="e.g. jamie marine, cystic fibrosis or a story title"
                aria-label="Search characters"
              />
            </label>
            <label className="space-y-2">
              <div className="text-xs font-semibold uppercase tracking-[0.22em] text-ink-muted">
                Universe
              </div>
              <select
                className="w-full rounded-[8px] border border-divider bg-panel-muted px-3 py-2.5 text-sm text-ink outline-none transition focus:border-accent/[0.4] focus:ring-2 focus:ring-accent/[0.15]"
                value={universeFilter}
                onChange={(event) => setUniverseFilter(event.target.value)}
              >
                <option value="all">All universes</option>
                {universes.map((universe) => (
                  <option key={universe.id} value={universe.id}>
                    {universe.name}
                  </option>
                ))}
              </select>
            </label>

            <label className="space-y-2">
              <div className="text-xs font-semibold uppercase tracking-[0.22em] text-ink-muted">
                Sort
              </div>
              <select
                className="w-full rounded-[8px] border border-divider bg-panel-muted px-3 py-2.5 text-sm text-ink outline-none transition focus:border-accent/[0.4] focus:ring-2 focus:ring-accent/[0.15]"
                value={sortMode}
                onChange={(event) => setSortMode(event.target.value as CharacterSortMode)}
              >
                <option value="recent">Recently used</option>
                <option value="created">Recently created</option>
                <option value="alpha">Alphabetical</option>
              </select>
            </label>
          </div>

          <CharacterVariantList
            characters={filteredCharacters}
            allCharacters={playerCharacters}
            stories={stories}
            sort={sortMode}
            expandAll={Boolean(search.trim())}
            linkTo={(character) => `/player-characters/${character.id}`}
            renderCorner={(character) => <CharacterPreviewButton character={character} />}
            renderMeta={
              universeFilter === "all"
                ? (character) => getUniverseById(character.universeId)?.name ?? "Unknown universe"
                : undefined
            }
            emptyText="No characters match that search."
            listClassName=""
          />
        </>
      ) : (
        <EmptyState
          title="No player characters yet"
          description="Create the original character the user will control inside a specific fictional universe."
          action={
            <Link to="/player-characters/new" className={buttonClasses()}>
              Create Player Character
            </Link>
          }
        />
      )}
    </div>
  );
}
