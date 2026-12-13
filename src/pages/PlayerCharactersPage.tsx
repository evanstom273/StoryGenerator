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
import { Button } from "../components/ui/Button";
import { VaultCharactersDialog } from "../components/vault/VaultDialogs";

export function PlayerCharactersPage() {
  const { playerCharacters, stories, getUniverseById, universes } = useStoryEngine();
  const [sortMode, setSortMode] = useState<CharacterSortMode>("recent");
  const [universeFilter, setUniverseFilter] = useState<string>("all");
  const [search, setSearch] = useState("");
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [vaultIds, setVaultIds] = useState<string[] | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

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
          <div className="flex gap-2">
            {libraryCharacters.length ? (
              <Button
                variant="secondary"
                onClick={() => {
                  setSelecting((current) => !current);
                  setSelected(new Set());
                }}
              >
                {selecting ? "Done" : "Select"}
              </Button>
            ) : null}
            <Link to="/player-characters/new" className={buttonClasses()}>
              Create Player Character
            </Link>
          </div>
        }
      />

      {notice ? (
        <div className="rounded-xl border border-emerald-400/20 bg-emerald-400/10 px-4 py-3 text-sm text-emerald-100">
          {notice}{" "}
          <Link to="/vault" className="underline">
            Open the Vault
          </Link>
        </div>
      ) : null}

      {selecting ? (
        <div className="sticky top-14 z-20 flex flex-wrap items-center gap-2 rounded-xl border border-accent/30 bg-app-elevated/95 px-4 py-2.5 backdrop-blur">
          <span className="text-sm text-ink">{selected.size} selected</span>
          <span className="text-[11px] text-ink-muted">Tap sheets to select them. Groups open with a tap.</span>
          <Button size="sm" className="ml-auto" disabled={!selected.size} onClick={() => setVaultIds([...selected])}>
            Move {selected.size || ""} to Vault
          </Button>
        </div>
      ) : null}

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
            linkTo={selecting ? undefined : (character) => `/player-characters/${character.id}`}
            isSelected={selecting ? (character) => selected.has(character.id) : undefined}
            onPick={
              selecting
                ? (character) =>
                    setSelected((current) => {
                      const next = new Set(current);
                      if (next.has(character.id)) next.delete(character.id);
                      else next.add(character.id);
                      return next;
                    })
                : undefined
            }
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

      {vaultIds ? (
        <VaultCharactersDialog
          characterIds={vaultIds}
          onClose={() => setVaultIds(null)}
          onDone={(count) => {
            setSelecting(false);
            setSelected(new Set());
            setNotice(`Moved ${count} character${count === 1 ? "" : "s"} to the Vault.`);
          }}
        />
      ) : null}
    </div>
  );
}
