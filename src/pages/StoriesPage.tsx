import { Link } from "react-router-dom";
import { useMemo, useState } from "react";
import { EmptyState } from "../components/EmptyState";
import { buttonClasses } from "../components/ui/Button";
import { StoryListRow } from "../components/story/StoryListRow";
import { useStoryEngine } from "../app/providers/StoryEngineProvider";
import { getUniverseIds } from "../lib/universeIds";
import { useUiPrefs } from "../app/ui/UiPrefsContext";
import { Button } from "../components/ui/Button";
import { VaultStoriesDialog } from "../components/vault/VaultDialogs";
import { cn } from "../utils/cn";

export function StoriesPage() {
  const {
    stories,
    universes,
    getPlayerCharacterById,
    getUniverseById,
  } = useStoryEngine();
  const { showArchivedStories } = useUiPrefs();

  const [statusFilter, setStatusFilter] = useState<"active" | "favorites" | "all">(
    showArchivedStories ? "all" : "active",
  );
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [vaultIds, setVaultIds] = useState<string[] | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const toggle = (id: string) =>
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const [sortMode, setSortMode] = useState<"updated" | "created" | "alpha">("updated");
  const [universeFilter, setUniverseFilter] = useState<string>("all");

  const filteredStories = useMemo(() => {
    let result = stories;

    if (statusFilter === "favorites") {
      result = result.filter((story) => Boolean(story.isFavorite));
    } else if (statusFilter !== "all") {
      // Archived stories wait on the Vault page to be moved out (Archive became the Vault).
      result = result.filter((story) => !story.isArchived);
    }

    if (universeFilter !== "all") {
      result = result.filter((story) => getUniverseIds(story).includes(universeFilter));
    }

    if (sortMode === "created") {
      result = [...result].sort(
        (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
      );
    } else if (sortMode === "alpha") {
      result = [...result].sort((a, b) => a.title.localeCompare(b.title));
    } else {
      result = [...result].sort(
        (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
      );
    }

    return result;
  }, [sortMode, statusFilter, stories, universeFilter]);

  return (
    <div className="space-y-8">
      {filteredStories.length ? (
        <section className="space-y-5">
          <div className="flex flex-col gap-4 border-b border-divider/[0.3] pb-5 md:flex-row md:items-end md:justify-between">
            <div>
              <div className="text-xs font-semibold uppercase tracking-[0.22em] text-accent-soft">
                Stories
              </div>
              <h1 className="mt-2 text-[28px] font-extrabold leading-tight tracking-[-0.03em] text-ink md:text-[34px]">
                Continue a story
              </h1>
              <p className="mt-2 max-w-2xl text-sm leading-6 text-ink-muted">
                Stories are your active channels. Pick one and keep writing.
              </p>
            </div>
            <div className="flex gap-2">
              <Button
                variant="secondary"
                onClick={() => {
                  setSelecting((current) => !current);
                  setSelected(new Set());
                }}
              >
                {selecting ? "Done" : "Select"}
              </Button>
              <Link to="/stories/new" className={buttonClasses()}>
                New Story
              </Link>
            </div>
          </div>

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
              <button
                type="button"
                className="text-[12px] font-medium text-accent-soft hover:text-accent"
                onClick={() =>
                  setSelected(selected.size === filteredStories.length ? new Set() : new Set(filteredStories.map((story) => story.id)))
                }
              >
                {selected.size === filteredStories.length ? "Select none" : "Select all shown"}
              </button>
              <Button size="sm" className="ml-auto" disabled={!selected.size} onClick={() => setVaultIds([...selected])}>
                Move {selected.size || ""} to Vault
              </Button>
            </div>
          ) : null}

          <div className="grid gap-3 rounded-xl border border-divider/[0.6] bg-app px-[18px] py-[15px] md:grid-cols-3">
            <label className="space-y-2">
              <div className="text-xs font-semibold uppercase tracking-[0.22em] text-ink-muted">
                Status
              </div>
              <select
                className="w-full rounded-[8px] border border-divider bg-panel-muted px-3 py-2.5 text-sm text-ink outline-none transition focus:border-accent/[0.4] focus:ring-2 focus:ring-accent/[0.15]"
                value={statusFilter}
                onChange={(event) => setStatusFilter(event.target.value as any)}
              >
                <option value="active">Active</option>
                <option value="favorites">Favorites</option>
                <option value="all">All</option>
              </select>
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
                onChange={(event) => setSortMode(event.target.value as any)}
              >
                <option value="updated">Recently updated</option>
                <option value="created">Recently created</option>
                <option value="alpha">Alphabetical</option>
              </select>
            </label>
          </div>

          <div className="space-y-2">
            {filteredStories.map((story) => (
              <div
                key={story.id}
                className={cn(selecting && "cursor-pointer")}
                onClickCapture={
                  selecting
                    ? (event) => {
                        // In Select mode a tap selects instead of opening the story.
                        event.preventDefault();
                        event.stopPropagation();
                        toggle(story.id);
                      }
                    : undefined
                }
              >
              <StoryListRow
                story={story}
                active={selecting && selected.has(story.id)}
                actions={
                  selecting ? (
                    <input type="checkbox" readOnly checked={selected.has(story.id)} aria-label={`Select ${story.title}`} className="mt-1" />
                  ) : undefined
                }
                universeName={getUniverseIds(story)
                  .map((universeId) => getUniverseById(universeId)?.name ?? "Unknown universe")
                  .join(", ")}
                playerCharacterName={
                  getPlayerCharacterById(story.playerCharacterId)?.name ?? "Unknown character"
                }
                to={`/stories/${story.id}`}
              />
              </div>
            ))}
          </div>
        </section>
      ) : (
        <EmptyState
          title="No stories yet"
          description="Create a story once you have a universe and a player character prepared."
          action={
            <Link to="/stories/new" className={buttonClasses()}>
              Create Story
            </Link>
          }
        />
      )}
      {vaultIds ? (
        <VaultStoriesDialog
          storyIds={vaultIds}
          onClose={() => setVaultIds(null)}
          onDone={(result) => {
            setSelecting(false);
            setSelected(new Set());
            setNotice(
              `Moved ${result.stories} stor${result.stories === 1 ? "y" : "ies"}${result.characters ? ` and ${result.characters} character${result.characters === 1 ? "" : "s"}` : ""} to the Vault.`,
            );
          }}
        />
      ) : null}
    </div>
  );
}
