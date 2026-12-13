import { Link } from "react-router-dom";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useStoryEngine } from "../app/providers/StoryEngineProvider";
import { PageHeader } from "../components/PageHeader";
import { Badge } from "../components/ui/Badge";
import { Button } from "../components/ui/Button";
import { TextInput } from "../components/forms/Fields";
import { VaultCharactersDialog, VaultStoriesDialog } from "../components/vault/VaultDialogs";
import { formatDateTime } from "../lib/dates";
import { isCloudSyncEnabled } from "../lib/sync/syncConfig";
import { formatBytes, listVault, staleStories, unusedCharacters, type VaultCatalogEntry } from "../lib/vault";
import type { PlayerCharacter, Story } from "../types/models";
import { cn } from "../utils/cn";

function Section({ title, description, children, action }: { title: string; description?: string; children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <section className="space-y-3 rounded-xl border border-divider/[0.6] bg-app px-[18px] py-[15px]">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 className="text-[15px] font-bold text-ink">{title}</h2>
          {description ? <p className="mt-0.5 text-[12px] leading-snug text-ink-muted">{description}</p> : null}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

/** A checkable list of stories or characters, with one "Move N to Vault" button. */
function PickList<T extends { id: string }>({
  items,
  label,
  meta,
  onVault,
  extraAction,
}: {
  items: T[];
  label: (item: T) => string;
  meta: (item: T) => string;
  onVault: (ids: string[]) => void;
  extraAction?: (ids: string[]) => React.ReactNode;
}) {
  const [picked, setPicked] = useState<Set<string>>(() => new Set());
  const ids = [...picked].filter((id) => items.some((item) => item.id === id));
  const allPicked = items.length > 0 && ids.length === items.length;
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          className="text-[12px] font-medium text-accent-soft hover:text-accent"
          onClick={() => setPicked(allPicked ? new Set() : new Set(items.map((item) => item.id)))}
        >
          {allPicked ? "Select none" : "Select all"}
        </button>
        <div className="ml-auto flex gap-2">
          {extraAction?.(ids)}
          <Button size="sm" disabled={!ids.length} onClick={() => onVault(ids)}>
            Move {ids.length || ""} to Vault
          </Button>
        </div>
      </div>
      <div className="divide-y divide-divider/[0.2] rounded-[10px] border border-divider/[0.35]">
        {items.map((item) => (
          <label key={item.id} className="flex cursor-pointer items-center gap-3 px-3 py-2.5 hover:bg-panel-muted/30">
            <input
              type="checkbox"
              checked={picked.has(item.id)}
              onChange={(event) =>
                setPicked((current) => {
                  const next = new Set(current);
                  if (event.target.checked) next.add(item.id);
                  else next.delete(item.id);
                  return next;
                })
              }
            />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[13px] font-semibold text-ink">{label(item)}</span>
              <span className="block truncate text-[11px] text-ink-muted">{meta(item)}</span>
            </span>
          </label>
        ))}
      </div>
    </div>
  );
}

export function VaultPage() {
  const { stories, playerCharacters, getUniverseById, updateStory, restoreFromVault, deleteFromVault } = useStoryEngine();
  const enabled = isCloudSyncEnabled();
  const [entries, setEntries] = useState<VaultCatalogEntry[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [kind, setKind] = useState<"all" | "story" | "character">("all");
  const [libraryKind, setLibraryKind] = useState<"story" | "character">("story");
  const [librarySearch, setLibrarySearch] = useState("");
  const [storyDialog, setStoryDialog] = useState<string[] | null>(null);
  const [characterDialog, setCharacterDialog] = useState<string[] | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    if (!enabled) return;
    setLoadError(null);
    try {
      setEntries(await listVault());
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "Couldn't load the Vault.");
    }
  }, [enabled]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const universeNames = (ids: string[]) => ids.map((id) => getUniverseById(id)?.name ?? "Unknown universe").join(", ");
  const characterName = (id: string) => playerCharacters.find((character) => character.id === id)?.name ?? "Unknown character";
  const storyMeta = (story: Story) => `${universeNames(story.universeIds?.length ? story.universeIds : [story.universeId])} · ${characterName(story.playerCharacterId)} · last touched ${formatDateTime(story.updatedAt)}`;
  const characterMeta = (character: PlayerCharacter) =>
    [character.variantTag, universeNames(character.universeIds?.length ? character.universeIds : [character.universeId])].filter(Boolean).join(" · ");

  const archived = stories.filter((story) => story.isArchived);
  const libraryCharacters = playerCharacters.filter((character) => (character.scope ?? "library") === "library");
  const matches = (text: string) => {
    const words = librarySearch.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const lower = text.toLowerCase();
    return words.every((word) => lower.includes(word));
  };
  const libraryStories = [...stories]
    .sort((a, b) => a.title.localeCompare(b.title))
    .filter((story) => matches(`${story.title} ${storyMeta(story)}`));
  const libraryCharacterList = [...libraryCharacters]
    .sort((a, b) => a.name.localeCompare(b.name))
    .filter((character) => matches(`${character.name} ${characterMeta(character)}`));
  const stale = staleStories(stories.filter((story) => !story.isArchived));
  const unused = unusedCharacters(playerCharacters, stories);

  const shown = useMemo(() => {
    const words = search.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return (entries ?? []).filter((entry) => {
      if (kind !== "all" && entry.kind !== kind) return false;
      const text = `${entry.title} ${entry.summary} ${universeNames(entry.universeIds)}`.toLowerCase();
      return words.every((word) => text.includes(word));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entries, kind, search]);

  const restore = async (entry: VaultCatalogEntry) => {
    setBusyKey(entry.key);
    setNotice(null);
    try {
      const result = await restoreFromVault(entry.key);
      setNotice(
        [
          `"${result.title}" is back in your library.`,
          result.restoredCharacters.length ? `Also restored: ${result.restoredCharacters.join(", ")}.` : "",
          ...result.warnings,
        ]
          .filter(Boolean)
          .join(" "),
      );
      await refresh();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Couldn't restore that.");
    } finally {
      setBusyKey(null);
    }
  };

  const remove = async (entry: VaultCatalogEntry) => {
    setBusyKey(entry.key);
    try {
      await deleteFromVault(entry.key);
      setConfirmDelete(null);
      setNotice(`"${entry.title}" was deleted for good.`);
      await refresh();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Couldn't delete that.");
    } finally {
      setBusyKey(null);
    }
  };

  const afterVault = (text: string) => {
    setNotice(text);
    void refresh();
  };

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Vault"
        title="Tidy your library without losing anything"
        description="Stories and characters you move to the Vault leave this device and your lists, and wait in your StoryEngine cloud storage until you restore them. Vault copies never expire. ChatGPT and Claude can still read them through the AI connection."
      />

      {!enabled ? (
        <div className="rounded-xl border border-amber-400/30 bg-amber-400/10 px-4 py-3 text-sm text-amber-100">
          The Vault uses your StoryEngine cloud storage. Turn on cloud sync in{" "}
          <Link to="/settings" className="underline">
            Settings → Data
          </Link>{" "}
          to use it.
        </div>
      ) : null}

      {notice ? <div className="rounded-xl border border-emerald-400/20 bg-emerald-400/10 px-4 py-3 text-sm text-emerald-100">{notice}</div> : null}

      {enabled && archived.length ? (
        <Section title="Archived stories" description="Archive has been replaced by the Vault. These are still on this device; move them to the Vault, or bring them back to your library.">
          <PickList
            items={archived}
            label={(story) => story.title}
            meta={storyMeta}
            onVault={(ids) => setStoryDialog(ids)}
            extraAction={(ids) => (
              <Button
                size="sm"
                variant="secondary"
                disabled={!ids.length}
                onClick={() => {
                  void Promise.all(ids.map((id) => updateStory(id, { isArchived: false }))).then(() =>
                    setNotice(`${ids.length} stor${ids.length === 1 ? "y is" : "ies are"} back in your library.`),
                  );
                }}
              >
                Unarchive
              </Button>
            )}
          />
        </Section>
      ) : null}

      {enabled && (stale.length || unused.length) ? (
        <Section title="Suggestions" description="Things you might not need on this device any more.">
          {stale.length ? (
            <div className="space-y-2">
              <div className="text-[12px] font-semibold text-ink-soft">Stories not touched in 3+ months</div>
              <PickList items={stale} label={(story) => story.title} meta={storyMeta} onVault={(ids) => setStoryDialog(ids)} />
            </div>
          ) : null}
          {unused.length ? (
            <div className="space-y-2 pt-2">
              <div className="text-[12px] font-semibold text-ink-soft">Character sheets no story uses</div>
              <PickList items={unused} label={(character) => character.name} meta={characterMeta} onVault={(ids) => setCharacterDialog(ids)} />
            </div>
          ) : null}
        </Section>
      ) : null}

      {enabled && (stories.length || libraryCharacters.length) ? (
        <Section
          title="Everything in your library"
          description="Pick anything (or everything) to move to the Vault. Characters a library story still uses stay until their stories go too."
        >
          <div className="flex flex-col gap-2 sm:flex-row">
            <TextInput
              value={librarySearch}
              onChange={(event) => setLibrarySearch(event.target.value)}
              placeholder={libraryKind === "story" ? "Filter stories" : "Filter characters"}
              aria-label="Filter your library"
            />
            <div className="flex shrink-0 overflow-hidden rounded-[8px] border border-divider/60 text-[12px]">
              {(["story", "character"] as const).map((value) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => setLibraryKind(value)}
                  className={cn("px-3 py-2 transition", libraryKind === value ? "bg-accent/20 text-ink" : "text-ink-muted hover:bg-panel-muted/40")}
                >
                  {value === "story" ? `Stories (${stories.length})` : `Characters (${libraryCharacters.length})`}
                </button>
              ))}
            </div>
          </div>
          {libraryKind === "story" ? (
            libraryStories.length ? (
              <PickList
                key="library-stories"
                items={libraryStories}
                label={(story) => `${story.isFavorite ? "★ " : ""}${story.title}`}
                meta={storyMeta}
                onVault={(ids) => setStoryDialog(ids)}
              />
            ) : (
              <div className="py-3 text-center text-sm text-ink-muted">No stories match that.</div>
            )
          ) : libraryCharacterList.length ? (
            <PickList
              key="library-characters"
              items={libraryCharacterList}
              label={(character) => character.name}
              meta={characterMeta}
              onVault={(ids) => setCharacterDialog(ids)}
            />
          ) : (
            <div className="py-3 text-center text-sm text-ink-muted">No characters match that.</div>
          )}
        </Section>
      ) : null}

      {enabled ? (
        <Section
          title={`In the Vault${entries ? ` (${entries.length})` : ""}`}
          description="Restoring puts it back exactly as it was. A story brings its vaulted characters back with it."
        >
          {loadError ? <div className="text-sm text-rose-300">{loadError}</div> : null}
          <div className="flex flex-col gap-2 sm:flex-row">
            <TextInput value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search the Vault" aria-label="Search the Vault" />
            <div className="flex shrink-0 overflow-hidden rounded-[8px] border border-divider/60 text-[12px]">
              {(["all", "story", "character"] as const).map((value) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => setKind(value)}
                  className={cn("px-3 py-2 transition", kind === value ? "bg-accent/20 text-ink" : "text-ink-muted hover:bg-panel-muted/40")}
                >
                  {value === "all" ? "All" : value === "story" ? "Stories" : "Characters"}
                </button>
              ))}
            </div>
          </div>
          {entries === null && !loadError ? <div className="text-sm text-ink-muted">Loading…</div> : null}
          {entries && !shown.length ? (
            <div className="py-4 text-center text-sm text-ink-muted">
              {entries.length ? "Nothing matches that." : "The Vault is empty. Move stories and characters here from their pages, or from the suggestions above."}
            </div>
          ) : null}
          <div className="divide-y divide-divider/[0.2]">
            {shown.map((entry) => (
              <div key={entry.key} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="truncate text-[14px] font-semibold text-ink">{entry.title}</span>
                    <Badge variant="neutral">{entry.kind === "story" ? "story" : "character"}</Badge>
                  </div>
                  <div className="truncate text-[11px] text-ink-muted">
                    {[universeNames(entry.universeIds), entry.summary, `vaulted ${formatDateTime(entry.vaultedAt)}`, formatBytes(entry.size)].filter(Boolean).join(" · ")}
                  </div>
                </div>
                <div className="flex shrink-0 gap-2">
                  {confirmDelete === entry.key ? (
                    <>
                      <Button size="sm" className="bg-rose-600 text-[#fff] hover:bg-rose-500" disabled={busyKey === entry.key} onClick={() => void remove(entry)}>
                        Delete for good
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => setConfirmDelete(null)}>
                        Keep
                      </Button>
                    </>
                  ) : (
                    <>
                      <Button size="sm" variant="secondary" disabled={busyKey !== null} onClick={() => void restore(entry)}>
                        {busyKey === entry.key ? "Restoring…" : "Restore"}
                      </Button>
                      <Button size="sm" variant="ghost" className="text-rose-400 hover:text-rose-300" disabled={busyKey !== null} onClick={() => setConfirmDelete(entry.key)}>
                        Delete
                      </Button>
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
        </Section>
      ) : null}

      {!enabled ? null : (
        <p className="text-[11px] text-ink-muted">
          Tip: you can also move things from{" "}
          <Link to="/stories" className="underline">
            Stories
          </Link>{" "}
          and{" "}
          <Link to="/player-characters" className="underline">
            Player Characters
          </Link>{" "}
          (Select), from Story Settings, or from a character's page.
        </p>
      )}

      {storyDialog ? (
        <VaultStoriesDialog
          storyIds={storyDialog}
          onClose={() => setStoryDialog(null)}
          onDone={(result) =>
            afterVault(
              `Moved ${result.stories} stor${result.stories === 1 ? "y" : "ies"}${result.characters ? ` and ${result.characters} character${result.characters === 1 ? "" : "s"}` : ""} to the Vault.`,
            )
          }
        />
      ) : null}
      {characterDialog ? (
        <VaultCharactersDialog
          characterIds={characterDialog}
          onClose={() => setCharacterDialog(null)}
          onDone={(count) => afterVault(`Moved ${count} character${count === 1 ? "" : "s"} to the Vault.`)}
        />
      ) : null}
    </div>
  );
}
