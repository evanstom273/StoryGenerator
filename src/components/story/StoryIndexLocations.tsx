import { forwardRef, useState } from "react";
import { Button } from "../ui/Button";
import { Badge } from "../ui/Badge";
import { cn } from "../../utils/cn";
import { createEntityId } from "../../lib/ids";
import type { StoryIndexLocation } from "../../types/models";

interface StoryIndexLocationsProps {
  locations: StoryIndexLocation[];
  open: boolean;
  onToggle: () => void;
  onSave: (locations: StoryIndexLocation[]) => Promise<void>;
  /** Scrolls the drawer so a just-opened record is visible. */
  onRecordOpen?: (record: HTMLDivElement) => void;
}

interface Draft {
  id?: string;
  name: string;
  aliases: string;
  kind: string;
  associations: string;
  description: string;
  status: "current" | "former";
}

const EMPTY_DRAFT: Draft = { name: "", aliases: "", kind: "home", associations: "", description: "", status: "current" };

const inputClass =
  "w-full rounded-[6px] border border-divider/60 bg-panel px-2 py-1.5 text-[12px] text-ink placeholder:text-ink-muted/70 focus:border-accent focus:outline-none focus:ring-1 focus:ring-accent";

function splitList(text: string, separator: RegExp): string[] {
  return Array.from(new Set(text.split(separator).map((item) => item.trim()).filter(Boolean)));
}

function toDraft(location: StoryIndexLocation): Draft {
  return {
    id: location.id,
    name: location.name,
    aliases: location.aliases.join(", "),
    kind: location.kind ?? "",
    associations: location.associations.join("\n"),
    description: location.description,
    status: location.status,
  };
}

export const StoryIndexLocations = forwardRef<HTMLDivElement, StoryIndexLocationsProps>(
  function StoryIndexLocations({ locations, open, onToggle, onSave, onRecordOpen }, ref) {
    const [openIds, setOpenIds] = useState<Set<string>>(() => new Set());
    const [draft, setDraft] = useState<Draft | null>(null);
    const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const current = locations.filter((location) => location.status !== "former");
    const former = locations.filter((location) => location.status === "former");
    const ordered = [...current, ...former];

    const persist = async (next: StoryIndexLocation[]) => {
      setSaving(true);
      setError(null);
      try {
        await onSave(next);
        return true;
      } catch (err) {
        setError(err instanceof Error ? err.message : "Couldn't save places.");
        return false;
      } finally {
        setSaving(false);
      }
    };

    const saveDraft = async () => {
      if (!draft || !draft.name.trim()) return;
      const now = new Date().toISOString();
      const existing = draft.id ? locations.find((location) => location.id === draft.id) : undefined;
      const entry: StoryIndexLocation = {
        id: existing?.id ?? createEntityId("loc"),
        name: draft.name.trim(),
        aliases: splitList(draft.aliases, /,/).filter((alias) => alias.toLowerCase() !== draft.name.trim().toLowerCase()),
        kind: draft.kind.trim() || undefined,
        description: draft.description.trim(),
        associations: splitList(draft.associations, /\n/),
        status: draft.status,
        developments: existing?.developments ?? [],
        provenance: existing?.provenance ?? [],
        pinned: true,
        updatedAt: now,
      };
      const next = existing
        ? locations.map((location) => (location.id === entry.id ? entry : location))
        : [...locations, entry];
      if (await persist(next)) setDraft(null);
    };

    const toggleRecord = (id: string, record: HTMLDivElement | null) => {
      setOpenIds((prev) => {
        const next = new Set(prev);
        if (next.has(id)) {
          next.delete(id);
        } else {
          next.add(id);
          if (record) requestAnimationFrame(() => requestAnimationFrame(() => onRecordOpen?.(record)));
        }
        return next;
      });
    };

    const renderForm = () =>
      draft && (
        <div className="space-y-2 border-t border-divider/[0.25] bg-panel-muted/20 px-3 py-3 text-xs">
          <label className="block space-y-1">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-ink-muted">Place</span>
            <input
              autoFocus
              className={inputClass}
              value={draft.name}
              placeholder="The Peralta Brownstone"
              onChange={(e) => setDraft({ ...draft, name: e.target.value })}
            />
          </label>
          <div className="grid grid-cols-[1fr_auto] gap-2">
            <label className="block space-y-1">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-ink-muted">Also called</span>
              <input
                className={inputClass}
                value={draft.aliases}
                placeholder="home, the brownstone"
                onChange={(e) => setDraft({ ...draft, aliases: e.target.value })}
              />
            </label>
            <label className="block space-y-1">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-ink-muted">Kind</span>
              <input
                className={cn(inputClass, "w-28")}
                value={draft.kind}
                list="story-location-kinds"
                placeholder="home"
                onChange={(e) => setDraft({ ...draft, kind: e.target.value })}
              />
              <datalist id="story-location-kinds">
                <option value="home" />
                <option value="workplace" />
                <option value="school" />
                <option value="hangout" />
              </datalist>
            </label>
          </div>
          <label className="block space-y-1">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-ink-muted">Who lives or goes there (one per line)</span>
            <textarea
              className={cn(inputClass, "min-h-[52px]")}
              value={draft.associations}
              placeholder={"Jake and Amy Peralta live here with their kids"}
              onChange={(e) => setDraft({ ...draft, associations: e.target.value })}
            />
          </label>
          <label className="block space-y-1">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-ink-muted">Details</span>
            <textarea
              className={cn(inputClass, "min-h-[52px]")}
              value={draft.description}
              placeholder="Three-storey brownstone in Park Slope; the kids share the top floor."
              onChange={(e) => setDraft({ ...draft, description: e.target.value })}
            />
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex overflow-hidden rounded-[6px] border border-divider/60 text-[11px]">
              {(["current", "former"] as const).map((status) => (
                <button
                  key={status}
                  type="button"
                  onClick={() => setDraft({ ...draft, status })}
                  className={cn(
                    "px-2.5 py-1 capitalize transition",
                    draft.status === status ? "bg-accent/20 text-ink" : "text-ink-muted hover:bg-panel-muted/40",
                  )}
                >
                  {status}
                </button>
              ))}
            </div>
            <div className="ml-auto flex gap-2">
              <Button type="button" size="sm" variant="ghost" onClick={() => setDraft(null)} disabled={saving}>
                Cancel
              </Button>
              <Button type="button" size="sm" onClick={() => void saveDraft()} disabled={saving || !draft.name.trim()}>
                {saving ? "Saving…" : "Save place"}
              </Button>
            </div>
          </div>
          <p className="text-[10px] leading-snug text-ink-muted">
            Places you save are pinned: StoryEngine treats them as this story's canon over the show's, and the indexer won't rewrite them.
          </p>
        </div>
      );

    return (
      <div ref={ref} className="rounded-[10px] border border-divider/[0.35] bg-app-elevated overflow-hidden">
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={open}
          className="flex w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left transition hover:bg-panel-muted/20"
        >
          <div className="flex items-center gap-2.5">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="text-accent-soft">
              <path d="M3 10.5 12 3l9 7.5" />
              <path d="M5 9.5V21h14V9.5" />
              <path d="M10 21v-6h4v6" />
            </svg>
            <span className="text-xs font-semibold text-ink">Locations ({locations.length})</span>
          </div>
          <span className={cn("text-xs text-ink-muted transition-transform duration-200", open ? "rotate-0" : "-rotate-90")}>
            ▼
          </span>
        </button>

        {open && (
          <div className="border-t border-divider/[0.25] divide-y divide-divider/[0.18]">
            {error && (
              <div className="bg-rose-500/10 px-3 py-2 text-[11px] text-rose-300">{error}</div>
            )}

            {ordered.length === 0 && !draft && (
              <div className="px-3 py-5 text-center text-xs text-ink-muted">
                No places yet. The indexer picks up homes, workplaces and regular haunts, or add one yourself so it sticks from the start.
              </div>
            )}

            {ordered.map((location) => {
              const isOpen = openIds.has(location.id);
              if (draft?.id === location.id) return <div key={location.id}>{renderForm()}</div>;
              return (
                <div key={location.id} className={cn("text-xs transition hover:bg-panel-muted/15", location.status === "former" && "opacity-70")}>
                  <button
                    type="button"
                    onClick={(event) => toggleRecord(location.id, event.currentTarget.parentElement as HTMLDivElement | null)}
                    aria-expanded={isOpen}
                    className="flex w-full items-start justify-between gap-3 px-3 py-2.5 text-left transition hover:bg-panel-muted/20"
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-semibold text-ink text-sm">{location.name}</span>
                        {location.kind && <Badge variant="neutral">{location.kind}</Badge>}
                        {location.status === "former" && <Badge variant="warning">former</Badge>}
                        {location.pinned && <Badge variant="accent">pinned</Badge>}
                      </div>
                      {location.associations.length > 0 && (
                        <div className="text-[11px] leading-snug text-ink-muted line-clamp-2">
                          {location.associations.join(" · ")}
                        </div>
                      )}
                    </div>
                    <span className={cn("mt-0.5 shrink-0 text-xs text-ink-muted transition-transform duration-200", isOpen ? "rotate-0" : "-rotate-90")}>
                      ▼
                    </span>
                  </button>

                  {isOpen && (
                    <div className="border-t border-divider/[0.15] px-3 pb-3 pt-2 space-y-1.5">
                      {location.aliases.length > 0 && (
                        <div className="text-[11px] text-ink-muted">
                          <span className="text-ink/60">Also called:</span> {location.aliases.join(", ")}
                        </div>
                      )}
                      {location.description && (
                        <div className="text-ink/90 text-[11px] leading-relaxed">{location.description}</div>
                      )}
                      {location.developments.length > 0 && (
                        <div className="space-y-1 pt-1 border-t border-divider/[0.15]">
                          <div className="text-[10px] font-semibold uppercase tracking-wider text-ink-muted">Changes:</div>
                          <ul className="list-disc pl-4 space-y-0.5 text-[11px] text-ink/80">
                            {location.developments.map((dev, idx) => (
                              <li key={idx}>{dev}</li>
                            ))}
                          </ul>
                        </div>
                      )}
                      <div className="flex flex-wrap items-center gap-2 pt-1.5">
                        <span className="text-[10px] text-ink-muted">
                          {location.provenance.length
                            ? `${location.provenance.length} source message${location.provenance.length === 1 ? "" : "s"}`
                            : "Added by you"}
                        </span>
                        <div className="ml-auto flex flex-wrap gap-1.5">
                          {location.pinned && location.provenance.length > 0 && (
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              disabled={saving}
                              title="Let the indexer update this place's details again"
                              onClick={() =>
                                void persist(locations.map((l) => (l.id === location.id ? { ...l, pinned: false } : l)))
                              }
                            >
                              Unpin
                            </Button>
                          )}
                          <Button type="button" size="sm" variant="secondary" disabled={saving} onClick={() => setDraft(toDraft(location))}>
                            Edit
                          </Button>
                          {confirmDeleteId === location.id ? (
                            <>
                              <Button
                                type="button"
                                size="sm"
                                className="bg-rose-600 hover:bg-rose-500 text-white"
                                disabled={saving}
                                onClick={() => {
                                  setConfirmDeleteId(null);
                                  void persist(locations.filter((l) => l.id !== location.id));
                                }}
                              >
                                Delete
                              </Button>
                              <Button type="button" size="sm" variant="ghost" onClick={() => setConfirmDeleteId(null)}>
                                Keep
                              </Button>
                            </>
                          ) : (
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              className="text-rose-400 hover:text-rose-300"
                              disabled={saving}
                              onClick={() => setConfirmDeleteId(location.id)}
                            >
                              Delete
                            </Button>
                          )}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}

            {draft && !draft.id ? (
              renderForm()
            ) : (
              <div className="px-3 py-2">
                <button
                  type="button"
                  onClick={() => setDraft({ ...EMPTY_DRAFT })}
                  disabled={Boolean(draft)}
                  className="text-[11px] font-medium text-accent-soft transition-colors hover:text-accent disabled:opacity-50"
                >
                  + Add a place
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    );
  },
);
