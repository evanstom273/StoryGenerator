import { describeDueOn, parseDueText } from "../../lib/storySchedule";
import type { StoryDueOn } from "../../types/models";
import { forwardRef, useState, type ReactNode } from "react";
import { Button } from "../ui/Button";
import { Badge } from "../ui/Badge";
import { cn } from "../../utils/cn";
import { createEntityId } from "../../lib/ids";
import { PlaceRooms } from "./PlaceRooms";
import type {
  StoryIndexBet,
  StoryIndexHealth,
  StoryIndexItem,
  StoryIndexKnowledge,
  StoryIndexLocation,
  StoryIndexRunningBit,
  StoryIndexThread,
} from "../../types/models";

/**
 * Shared list for the hand-editable Story Index sections (Locations, Belongings).
 * Entries the indexer found can be pinned/edited; pinned entries keep Lyra's wording.
 */

interface PinnableEntry {
  id: string;
  name: string;
  aliases: string[];
  description: string;
  status: string;
  developments: string[];
  provenance: string[];
  pinned?: boolean;
  updatedAt: string;
}

type FieldKind = "text" | "list" | "toggle";

interface FieldSpec<T> {
  key: keyof T & string;
  label: string;
  kind: FieldKind;
  placeholder?: string;
  multiline?: boolean;
  /** Shown under the name in the collapsed row. */
  summary?: boolean;
  narrow?: boolean;
  datalist?: string[];
  /** Pre-filled value when adding a new entry. */
  defaultValue?: string;
  /** Already shown as the row's tag, so not repeated in the details. */
  inTag?: boolean;
}

interface SectionConfig<T extends PinnableEntry> {
  title: string;
  idPrefix: string;
  icon: ReactNode;
  emptyText: string;
  addLabel: string;
  saveLabel: string;
  namePlaceholder: string;
  aliasPlaceholder: string;
  descriptionPlaceholder: string;
  /** First one is the default for entries added by hand. */
  statuses: readonly T["status"][];
  inactiveStatus: T["status"];
  inactiveBadge: string;
  pinnedNote: string;
  fields: FieldSpec<T>[];
  /** Small grey tag next to the name (e.g. a location's kind). */
  tag?: (entry: T) => string | undefined;
  /** Extra content in an open entry (a place's rooms). */
  renderExtra?: (entry: T, save: (next: T) => Promise<boolean>, saving: boolean) => ReactNode;
  /** Last touch on a hand-saved entry (e.g. a bet's money amount from its stakes). */
  finalize?: (entry: Record<string, unknown>) => void;
  /** Story Schedule: entries can have a day they're due. */
  schedulable?: boolean;
}

interface SectionProps<T extends PinnableEntry> {
  entries: T[];
  open: boolean;
  onToggle: () => void;
  onSave: (entries: T[]) => Promise<void>;
  onRecordOpen?: (record: HTMLDivElement) => void;
  /** Story Schedule: today's story day, when it's on (threads and bets can then have a day). */
  scheduleDay?: number;
}

/** Draft key for a thread's or bet's scheduled day (Story Schedule). */
const DUE_KEY = "__dueOn";

const inputClass =
  "w-full rounded-[6px] border border-divider/60 bg-panel px-2 py-1.5 text-[12px] text-ink placeholder:text-ink-muted/70 focus:border-accent focus:outline-none focus:ring-1 focus:ring-accent";

type Draft = { id?: string; name: string; aliases: string; description: string; status: string; [field: string]: string | undefined };

function splitList(text: string, separator: RegExp): string[] {
  return Array.from(new Set(text.split(separator).map((item) => item.trim()).filter(Boolean)));
}

function PinnableSection<T extends PinnableEntry>(
  { config, entries, open, onToggle, onSave, onRecordOpen, scheduleDay }: SectionProps<T> & { config: SectionConfig<T> },
  ref: React.ForwardedRef<HTMLDivElement>,
) {
  const [openIds, setOpenIds] = useState<Set<string>>(() => new Set());
  const [draft, setDraft] = useState<Draft | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const ordered = [
    ...entries.filter((entry) => entry.status !== config.inactiveStatus),
    ...entries.filter((entry) => entry.status === config.inactiveStatus),
  ];

  const emptyDraft = (): Draft => {
    const base: Draft = { name: "", aliases: "", description: "", status: config.statuses[0] };
    for (const field of config.fields) base[field.key] = field.defaultValue ?? "";
    if (config.schedulable) base[DUE_KEY] = "";
    return base;
  };

  const toDraft = (entry: T): Draft => {
    const base: Draft = {
      id: entry.id,
      name: entry.name,
      aliases: entry.aliases.join(", "),
      description: entry.description,
      status: entry.status,
    };
    for (const field of config.fields) {
      const value = entry[field.key] as unknown;
      base[field.key] = Array.isArray(value) ? value.join("\n") : typeof value === "string" ? value : typeof value === "number" ? String(value) : value === true ? "yes" : "";
    }
    if (config.schedulable) {
      const due = (entry as { dueOn?: StoryDueOn }).dueOn;
      base[DUE_KEY] = due ? describeDueOn(due) : "";
    }
    return base;
  };

  const persist = async (next: T[]) => {
    setSaving(true);
    setError(null);
    try {
      await onSave(next);
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't save.");
      return false;
    } finally {
      setSaving(false);
    }
  };

  const saveDraft = async () => {
    if (!draft || !draft.name.trim()) return;
    const existing = draft.id ? entries.find((entry) => entry.id === draft.id) : undefined;
    const name = draft.name.trim();
    const entry: Record<string, unknown> = {
      ...(existing ?? {}),
      id: existing?.id ?? createEntityId(config.idPrefix),
      name,
      aliases: splitList(draft.aliases, /,/).filter((alias) => alias.toLowerCase() !== name.toLowerCase()),
      description: draft.description.trim(),
      status: draft.status,
      developments: existing?.developments ?? [],
      provenance: existing?.provenance ?? [],
      pinned: true,
      updatedAt: new Date().toISOString(),
    };
    for (const field of config.fields) {
      const raw = draft[field.key] ?? "";
      if (field.kind === "list") entry[field.key] = splitList(raw, /\n/);
      else if (field.kind === "toggle") entry[field.key] = raw === "yes" ? true : undefined;
      else entry[field.key] = raw.trim() || undefined;
    }
    config.finalize?.(entry);
    if (config.schedulable && scheduleDay !== undefined) {
      const raw = (draft[DUE_KEY] ?? "").trim();
      const previous = (existing as { dueOn?: StoryDueOn } | undefined)?.dueOn;
      if (!raw) delete entry.dueOn;
      else if (!(previous && raw === describeDueOn(previous))) {
        const parsed = parseDueText(raw, scheduleDay);
        if (parsed) entry.dueOn = parsed;
      }
    }
    const next = existing
      ? entries.map((candidate) => (candidate.id === existing.id ? (entry as unknown as T) : candidate))
      : [...entries, entry as unknown as T];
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

  const fieldInput = (field: FieldSpec<T>) => {
    if (!draft) return null;
    const value: string = draft[field.key] ?? "";
    const set = (next: string) => setDraft({ ...draft, [field.key]: next });
    const listId = field.datalist ? `story-index-${field.key}-options` : undefined;
    if (field.kind === "toggle") {
      return (
        <label key={field.key} className="flex items-center gap-2 py-1">
          <input type="checkbox" checked={value === "yes"} onChange={(e) => set(e.target.checked ? "yes" : "")} />
          <span className="text-[11px] text-ink-muted">{field.label}</span>
        </label>
      );
    }
    return (
      <label key={field.key} className="block space-y-1">
        <span className="text-[10px] font-semibold uppercase tracking-wider text-ink-muted">{field.label}</span>
        {field.multiline ? (
          <textarea className={cn(inputClass, "min-h-[52px]")} value={value} placeholder={field.placeholder} onChange={(e) => set(e.target.value)} />
        ) : (
          <input className={cn(inputClass, field.narrow && "w-28")} value={value} list={listId} placeholder={field.placeholder} onChange={(e) => set(e.target.value)} />
        )}
        {field.datalist && listId ? (
          <datalist id={listId}>
            {field.datalist.map((option) => (
              <option key={option} value={option} />
            ))}
          </datalist>
        ) : null}
      </label>
    );
  };

  const narrowFields = config.fields.filter((field) => field.narrow);
  const wideFields = config.fields.filter((field) => !field.narrow);

  const renderForm = () =>
    draft && (
      <div className="space-y-2 border-t border-divider/[0.25] bg-panel-muted/20 px-3 py-3 text-xs">
        <label className="block space-y-1">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-ink-muted">Name</span>
          <input autoFocus className={inputClass} value={draft.name} placeholder={config.namePlaceholder} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
        </label>
        <div className={cn("grid gap-2", narrowFields.length ? "grid-cols-[1fr_auto]" : "grid-cols-1")}>
          <label className="block space-y-1">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-ink-muted">Also called</span>
            <input className={inputClass} value={draft.aliases} placeholder={config.aliasPlaceholder} onChange={(e) => setDraft({ ...draft, aliases: e.target.value })} />
          </label>
          {narrowFields.map(fieldInput)}
        </div>
        {wideFields.map(fieldInput)}
        {config.schedulable && scheduleDay !== undefined ? (
          <label className="block space-y-1">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-ink-muted">Due on (Story Schedule)</span>
            <input
              className={inputClass}
              value={draft[DUE_KEY] ?? ""}
              placeholder="Thursday, 25 June, tomorrow, in 3 days"
              onChange={(e) => setDraft({ ...draft, [DUE_KEY]: e.target.value })}
            />
            {(draft[DUE_KEY] ?? "").trim() && !parseDueText(draft[DUE_KEY] ?? "", scheduleDay) ? (
              <span className="block text-[10px] text-ink-muted">Couldn't read that day; it won't be saved.</span>
            ) : null}
          </label>
        ) : null}
        <label className="block space-y-1">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-ink-muted">Details</span>
          <textarea className={cn(inputClass, "min-h-[52px]")} value={draft.description} placeholder={config.descriptionPlaceholder} onChange={(e) => setDraft({ ...draft, description: e.target.value })} />
        </label>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex overflow-hidden rounded-[6px] border border-divider/60 text-[11px]">
            {config.statuses.map((status) => (
              <button
                key={status}
                type="button"
                onClick={() => setDraft({ ...draft, status })}
                className={cn("px-2.5 py-1 capitalize transition", draft.status === status ? "bg-accent/20 text-ink" : "text-ink-muted hover:bg-panel-muted/40")}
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
              {saving ? "Saving…" : config.saveLabel}
            </Button>
          </div>
        </div>
        <p className="text-[10px] leading-snug text-ink-muted">{config.pinnedNote}</p>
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
          {config.icon}
          <span className="text-xs font-semibold text-ink">
            {config.title} ({entries.length})
          </span>
        </div>
        <span className={cn("text-xs text-ink-muted transition-transform duration-200", open ? "rotate-0" : "-rotate-90")}>▼</span>
      </button>

      {open && (
        <div className="border-t border-divider/[0.25] divide-y divide-divider/[0.18]">
          {error && <div className="bg-rose-500/10 px-3 py-2 text-[11px] text-rose-300">{error}</div>}

          {ordered.length === 0 && !draft && <div className="px-3 py-5 text-center text-xs text-ink-muted">{config.emptyText}</div>}

          {ordered.map((entry) => {
            const isOpen = openIds.has(entry.id);
            if (draft?.id === entry.id) return <div key={entry.id}>{renderForm()}</div>;
            const tag = config.tag?.(entry);
            const summaryParts = config.fields
              .filter((field) => field.summary)
              .map((field) => entry[field.key] as unknown)
              .flatMap((value) => (Array.isArray(value) ? value : typeof value === "string" && value ? [value] : []));
            const detailFields = config.fields.filter((field) => !field.summary);
            return (
              <div key={entry.id} className={cn("text-xs transition hover:bg-panel-muted/15", entry.status === config.inactiveStatus && "opacity-70")}>
                <button
                  type="button"
                  onClick={(event) => toggleRecord(entry.id, event.currentTarget.parentElement as HTMLDivElement | null)}
                  aria-expanded={isOpen}
                  className="flex w-full items-start justify-between gap-3 px-3 py-2.5 text-left transition hover:bg-panel-muted/20"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-semibold text-ink text-sm">{entry.name}</span>
                      {tag && <Badge variant="neutral">{tag}</Badge>}
                      {entry.status === config.inactiveStatus && <Badge variant="warning">{config.inactiveBadge}</Badge>}
                      {entry.pinned && <Badge variant="accent">pinned</Badge>}
                    </div>
                    {summaryParts.length > 0 && <div className="text-[11px] leading-snug text-ink-muted line-clamp-2">{summaryParts.join(" · ")}</div>}
                  </div>
                  <span className={cn("mt-0.5 shrink-0 text-xs text-ink-muted transition-transform duration-200", isOpen ? "rotate-0" : "-rotate-90")}>▼</span>
                </button>

                {isOpen && (
                  <div className="border-t border-divider/[0.15] px-3 pb-3 pt-2 space-y-1.5">
                    {entry.aliases.length > 0 && (
                      <div className="text-[11px] text-ink-muted">
                        <span className="text-ink/60">Also called:</span> {entry.aliases.join(", ")}
                      </div>
                    )}
                    {detailFields.map((field) => {
                      const value = entry[field.key] as unknown;
                      const text = Array.isArray(value) ? value.join("; ") : typeof value === "string" ? value : typeof value === "number" ? String(value) : "";
                      if (!text || field.inTag) return null;
                      return (
                        <div key={field.key} className="text-[11px] text-ink-muted">
                          <span className="text-ink/60">{field.label}:</span> {text}
                        </div>
                      );
                    })}
                    {config.schedulable && (entry as { dueOn?: StoryDueOn }).dueOn ? (
                      <div className="text-[11px] text-ink-muted">
                        <span className="text-ink/60">Due on:</span> {describeDueOn((entry as { dueOn?: StoryDueOn }).dueOn!)}
                      </div>
                    ) : null}
                    {entry.description && <div className="text-ink/90 text-[11px] leading-relaxed">{entry.description}</div>}
                    {entry.developments.length > 0 && (
                      <div className="space-y-1 pt-1 border-t border-divider/[0.15]">
                        <div className="text-[10px] font-semibold uppercase tracking-wider text-ink-muted">Changes:</div>
                        <ul className="space-y-0.5 text-[11px] text-ink/80">
                          {entry.developments.map((dev, idx) => (
                            <li key={idx} className="group/change flex items-start gap-1.5">
                              <span aria-hidden className="mt-[7px] h-1 w-1 shrink-0 rounded-full bg-ink/50" />
                              <span className="min-w-0 flex-1">{dev}</span>
                              <button
                                type="button"
                                disabled={saving}
                                aria-label={`Remove change: ${dev}`}
                                title="Remove this change"
                                onClick={() =>
                                  void persist(
                                    entries.map((e) =>
                                      e.id === entry.id ? { ...e, developments: e.developments.filter((_, i) => i !== idx) } : e,
                                    ),
                                  )
                                }
                                className="-my-0.5 shrink-0 rounded px-1.5 text-[12px] leading-5 text-ink-muted/70 transition hover:bg-rose-500/10 hover:text-rose-300 disabled:opacity-40"
                              >
                                ×
                              </button>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                    {config.renderExtra?.(entry, (next) => persist(entries.map((e) => (e.id === entry.id ? next : e))), saving)}
                    <div className="flex flex-wrap items-center gap-2 pt-1.5">
                      <span className="text-[10px] text-ink-muted">
                        {entry.provenance.length ? `${entry.provenance.length} source message${entry.provenance.length === 1 ? "" : "s"}` : "Added by you"}
                      </span>
                      <div className="ml-auto flex flex-wrap gap-1.5">
                        {entry.pinned && entry.provenance.length > 0 && (
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            disabled={saving}
                            title="Let the indexer update this entry's details again"
                            onClick={() => void persist(entries.map((e) => (e.id === entry.id ? { ...e, pinned: false } : e)))}
                          >
                            Unpin
                          </Button>
                        )}
                        <Button type="button" size="sm" variant="secondary" disabled={saving} onClick={() => setDraft(toDraft(entry))}>
                          Edit
                        </Button>
                        {confirmDeleteId === entry.id ? (
                          <>
                            <Button
                              type="button"
                              size="sm"
                              className="bg-rose-600 hover:bg-rose-500 text-[#fff]"
                              disabled={saving}
                              onClick={() => {
                                setConfirmDeleteId(null);
                                void persist(entries.filter((e) => e.id !== entry.id));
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
                            onClick={() => setConfirmDeleteId(entry.id)}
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
                onClick={() => setDraft(emptyDraft())}
                disabled={Boolean(draft)}
                className="text-[11px] font-medium text-accent-soft transition-colors hover:text-accent disabled:opacity-50"
              >
                {config.addLabel}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

const PinnableSectionRef = forwardRef(PinnableSection) as <T extends PinnableEntry>(
  props: SectionProps<T> & { config: SectionConfig<T> } & { ref?: React.Ref<HTMLDivElement> },
) => ReturnType<typeof PinnableSection>;

const LOCATION_CONFIG: SectionConfig<StoryIndexLocation> = {
  title: "Locations",
  idPrefix: "loc",
  icon: (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="text-accent-soft">
      <path d="M3 10.5 12 3l9 7.5" />
      <path d="M5 9.5V21h14V9.5" />
      <path d="M10 21v-6h4v6" />
    </svg>
  ),
  emptyText: "No places yet. The indexer picks up homes, workplaces and regular haunts, or add one yourself so it sticks from the start.",
  addLabel: "+ Add a place",
  saveLabel: "Save place",
  namePlaceholder: "The Peralta Brownstone",
  aliasPlaceholder: "home, the brownstone",
  descriptionPlaceholder: "Three-storey brownstone in Park Slope; the kids share the top floor.",
  statuses: ["current", "former"],
  inactiveStatus: "former",
  inactiveBadge: "former",
  pinnedNote: "Places you save are pinned: StoryEngine treats them as this story's canon over the show's, and the indexer won't rewrite them.",
  tag: (entry) => entry.kind,
  renderExtra: (place, save, saving) => <PlaceRooms place={place} saving={saving} onChange={save} />,
  fields: [
    { key: "kind", label: "Kind", kind: "text", placeholder: "home", narrow: true, datalist: ["home", "workplace", "school", "hangout"], defaultValue: "home", inTag: true },
    { key: "associations", label: "Who lives or goes there (one per line)", kind: "list", multiline: true, summary: true, placeholder: "Jake and Amy Peralta live here with their kids" },
  ],
};

const ITEM_CONFIG: SectionConfig<StoryIndexItem> = {
  title: "Belongings",
  idPrefix: "item",
  icon: (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="text-accent-soft">
      <path d="M6 7h12l-1 13H7z" />
      <path d="M9 7V5a3 3 0 0 1 6 0v2" />
    </svg>
  ),
  emptyText: "No belongings yet. The indexer picks up things that matter (phones, rings, keys, a CGM), or add one yourself.",
  addLabel: "+ Add a belonging",
  saveLabel: "Save belonging",
  namePlaceholder: "Jamie's CGM",
  aliasPlaceholder: "sensor, the monitor",
  descriptionPlaceholder: "Dexcom on his left arm; alerts go to Jake and Amy's phones.",
  statuses: ["current", "gone"],
  inactiveStatus: "gone",
  inactiveBadge: "gone",
  pinnedNote: "Belongings you save are pinned: the indexer won't rewrite your wording, but it still updates who has it now.",
  fields: [
    { key: "owner", label: "Belongs to", kind: "text", summary: true, placeholder: "Jamie" },
    { key: "whereabouts", label: "Where it is now", kind: "text", summary: true, placeholder: "With Jamie" },
  ],
};

export const StoryIndexLocations = forwardRef<HTMLDivElement, SectionProps<StoryIndexLocation>>(
  function StoryIndexLocations(props, ref) {
    return <PinnableSectionRef<StoryIndexLocation> {...props} config={LOCATION_CONFIG} ref={ref} />;
  },
);

const RUNNING_BIT_CONFIG: SectionConfig<StoryIndexRunningBit> = {
  title: "Running bits",
  idPrefix: "bit",
  icon: (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="text-accent-soft">
      <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
      <path d="M8 10h.01M12 10h.01M16 10h.01" />
    </svg>
  ),
  emptyText: "No running bits yet. Recurring jokes, catchphrases and gags show up here. Mark the ones you love Keep and the AI uses them when a scene fits; mark the tired ones Rest.",
  addLabel: "+ Add a running bit",
  saveLabel: "Save bit",
  namePlaceholder: "The squad discusses Alex while he does something mundane",
  aliasPlaceholder: "cop jokes, mission talk",
  descriptionPlaceholder: "Squad slag him off in the bullpen; cut to Alex calmly eating a sandwich",
  statuses: ["keep", "rest", "noted"],
  inactiveStatus: "noted",
  inactiveBadge: "noted",
  pinnedNote: "Keep: a gag you like, used when a scene fits. Rest: spreading or stale, kept to its owner and used lightly. Noted: just recorded. The indexer never changes your choice.",
  tag: (entry) => (entry.status === "keep" ? "keep" : entry.status === "rest" || entry.status === "active" ? "rest" : undefined),
  fields: [
    { key: "owner", label: "Whose bit", kind: "text", summary: true, placeholder: "Alex, or the story" },
    { key: "spreadTo", label: "Also picked up by (one per line)", kind: "list", multiline: true, summary: true, placeholder: "Mac" },
  ],
};

export const StoryIndexRunningBits = forwardRef<HTMLDivElement, SectionProps<StoryIndexRunningBit>>(function StoryIndexRunningBits(props, ref) {
  return <PinnableSectionRef<StoryIndexRunningBit> {...props} config={RUNNING_BIT_CONFIG} ref={ref} />;
});

const KNOWLEDGE_CONFIG: SectionConfig<StoryIndexKnowledge> = {
  title: "Who knows",
  idPrefix: "know",
  icon: (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="text-accent-soft">
      <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  ),
  emptyText: "Nothing tracked yet. Secrets, surprises and things only some people saw show up here with who knows and who doesn't, so nobody \"just knows\" something they shouldn't.",
  addLabel: "+ Add something only some people know",
  saveLabel: "Save",
  namePlaceholder: "Ellie faked being sick to dodge the diorama",
  aliasPlaceholder: "the fake sick day",
  descriptionPlaceholder: "Any context worth keeping",
  statuses: ["secret", "out"],
  inactiveStatus: "out",
  inactiveBadge: "common knowledge",
  pinnedNote: "Saved entries are pinned: the indexer keeps your wording but still updates who knows as people find out.",
  fields: [
    { key: "knownBy", label: "Knows (one per line)", kind: "list", multiline: true, summary: true, placeholder: "Jake\nAmy" },
    { key: "unknownTo", label: "Doesn't know (one per line)", kind: "list", multiline: true, placeholder: "Mac" },
  ],
};

export const StoryIndexKnowledgeSection = forwardRef<HTMLDivElement, SectionProps<StoryIndexKnowledge>>(function StoryIndexKnowledgeSection(props, ref) {
  return <PinnableSectionRef<StoryIndexKnowledge> {...props} config={KNOWLEDGE_CONFIG} ref={ref} />;
});

const THREAD_CONFIG: SectionConfig<StoryIndexThread> = {
  schedulable: true,
  title: "Open threads",
  idPrefix: "thread",
  icon: (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="text-accent-soft">
      <path d="M9 11l3 3L22 4" />
      <path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11" />
    </svg>
  ),
  emptyText: "No open threads. Promises, plans and upcoming events the story sets up show up here until they're resolved.",
  addLabel: "+ Add a thread",
  saveLabel: "Save thread",
  namePlaceholder: "Ellie's recorder recital",
  aliasPlaceholder: "the recital",
  descriptionPlaceholder: "What was set up",
  statuses: ["open", "resolved"],
  inactiveStatus: "resolved",
  inactiveBadge: "resolved",
  pinnedNote: "Saved threads are pinned: your wording stays, but the indexer still marks it resolved when the story resolves it.",
  tag: (entry) => [entry.kind, entry.due].filter(Boolean).join(" · ") || undefined,
  fields: [
    { key: "kind", label: "Kind", kind: "text", narrow: true, placeholder: "event", datalist: ["promise", "plan", "event", "debt", "question", "conflict", "deadline"], inTag: true },
    { key: "due", label: "When", kind: "text", placeholder: "next Tuesday", inTag: true },
    { key: "involves", label: "Involves (one per line)", kind: "list", multiline: true, summary: true, placeholder: "Ellie\nJake\nAmy" },
  ],
};

export const StoryIndexThreadsSection = forwardRef<HTMLDivElement, SectionProps<StoryIndexThread>>(function StoryIndexThreadsSection(props, ref) {
  return <PinnableSectionRef<StoryIndexThread> {...props} config={THREAD_CONFIG} ref={ref} />;
});

/** "$5", "£20", "5 dollars" → 5. Anything else (washing up, a forfeit) isn't money. */
export function moneyFromStakes(stakes: string): number | undefined {
  const match = stakes.trim().match(/^(?:[£$€¥]\s*(\d+(?:\.\d+)?)|(\d+(?:\.\d+)?)\s*(?:dollars?|bucks?|quid|pounds?|euros?|p|pence|cents?)?)$/i);
  const value = Number(match?.[1] ?? match?.[2]);
  return Number.isFinite(value) && value > 0 ? value : undefined;
}

const BET_CONFIG: SectionConfig<StoryIndexBet> = {
  schedulable: true,
  title: "Bets",
  idPrefix: "bet",
  icon: (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="text-accent-soft">
      <rect x="3" y="3" width="18" height="18" rx="3" />
      <circle cx="8.5" cy="8.5" r="1.2" fill="currentColor" />
      <circle cx="15.5" cy="15.5" r="1.2" fill="currentColor" />
      <circle cx="12" cy="12" r="1.2" fill="currentColor" />
    </svg>
  ),
  emptyText: "No bets yet. Real wagers with agreed stakes show up here, and money bets pay out in the wallets when they're settled.",
  addLabel: "+ Add a bet",
  saveLabel: "Save bet",
  namePlaceholder: "Whether Mac can eat five hot dogs",
  aliasPlaceholder: "the hot dog bet",
  descriptionPlaceholder: "The terms",
  statuses: ["open", "settled", "off"],
  inactiveStatus: "off",
  inactiveBadge: "called off",
  pinnedNote: "Saved bets are pinned: your wording stays, but the indexer still settles it when the story does. A money stake (\"$5\") pays out between wallets if Money is on. Link it to a scoreboard and it settles itself when the winner's score gets there (anyone's, if there's no winner yet).",
  tag: (entry) =>
    entry.status === "settled"
      ? `${entry.winner ?? "?"} won`
      : entry.settleRepeat && entry.settledTimes
        ? `paid ×${entry.settledTimes}`
        : undefined,
  fields: [
    { key: "stakes", label: "Stakes", kind: "text", placeholder: "$5, or a week of washing up", summary: true },
    { key: "parties", label: "Between (one per line)", kind: "list", multiline: true, placeholder: "Jamie\nMac" },
    { key: "winner", label: "Winner", kind: "text", narrow: true, placeholder: "Mac" },
    { key: "loser", label: "Loser", kind: "text", narrow: true, placeholder: "Jamie" },
    { key: "settleBoard", label: "Settles on scoreboard (optional)", kind: "text", narrow: true, placeholder: "Mia's chores" },
    { key: "settlePoints", label: "…when the winner reaches", kind: "text", narrow: true, placeholder: "5" },
    { key: "settleRepeat", label: "Repeats: pays again every time the score passes another lot (5, 10, 15…)", kind: "toggle" },
  ],
  finalize: (entry) => {
    // A scoreboard link needs both a board and a points target.
    const board = typeof entry.settleBoard === "string" ? entry.settleBoard.trim() : "";
    const points = Number(String(entry.settlePoints ?? "").replace(/[^0-9.]/g, ""));
    if (board && Number.isFinite(points) && points > 0) {
      entry.settleBoard = board;
      entry.settlePoints = points;
    } else {
      delete entry.settleBoard;
      delete entry.settlePoints;
      delete entry.settleRepeat;
    }
    const amount = moneyFromStakes(String(entry.stakes ?? ""));
    if (amount) entry.amount = amount;
    else delete entry.amount;
    if (!entry.stakes) entry.stakes = "";
    if (!Array.isArray(entry.parties)) entry.parties = [];
    const parties = entry.parties as string[];
    for (const who of [entry.winner, entry.loser]) {
      if (typeof who === "string" && who && !parties.some((p) => p.toLowerCase() === who.toLowerCase())) parties.push(who);
    }
  },
};

export const StoryIndexBetsSection = forwardRef<HTMLDivElement, SectionProps<StoryIndexBet>>(function StoryIndexBetsSection(props, ref) {
  return <PinnableSectionRef<StoryIndexBet> {...props} config={BET_CONFIG} ref={ref} />;
});

function HealthReadings({ entry, save, saving }: { entry: StoryIndexHealth; save: (next: StoryIndexHealth) => Promise<boolean>; saving: boolean }) {
  const [value, setValue] = useState("");
  const [note, setNote] = useState("");
  const readings = entry.readings ?? [];
  const add = async () => {
    if (!value.trim()) return;
    if (await save({ ...entry, readings: [...readings, { value: value.trim(), ...(note.trim() ? { note: note.trim() } : {}) }], pinned: true })) {
      setValue("");
      setNote("");
    }
  };
  if (entry.kind !== "condition" && !readings.length) return null;
  return (
    <div className="space-y-1.5 border-t border-divider/30 pt-2">
      <div className="text-[10px] font-semibold uppercase tracking-wider text-ink-muted">Readings</div>
      {readings.length ? (
        <ol className="space-y-0.5">
          {readings.slice().reverse().map((reading, at) => {
            const index = readings.length - 1 - at;
            return (
              <li key={`${index}-${reading.value}`} className="group flex items-baseline gap-2 text-[11px]">
                <span className="font-semibold tabular-nums text-ink">{reading.value}</span>
                <span className="min-w-0 flex-1 truncate text-ink-muted">{[reading.note, reading.chapter].filter(Boolean).join(" · ")}</span>
                <button
                  type="button"
                  aria-label="Remove reading"
                  disabled={saving}
                  onClick={() => void save({ ...entry, readings: readings.filter((_, i) => i !== index), pinned: true })}
                  className="text-ink-muted/60 hover:text-danger"
                >
                  ×
                </button>
              </li>
            );
          })}
        </ol>
      ) : (
        <div className="text-[11px] text-ink-muted">None yet. Numbers the story gives (blood sugar, oxygen, temperature) land here.</div>
      )}
      <div className="flex gap-1.5">
        <input className={cn(inputClass, "w-28")} value={value} placeholder="112 mg/dL" onChange={(e) => setValue(e.target.value)} />
        <input className={inputClass} value={note} placeholder="before lunch" onChange={(e) => setNote(e.target.value)} onKeyDown={(e) => e.key === "Enter" && void add()} />
        <Button size="sm" variant="secondary" disabled={saving || !value.trim()} onClick={() => void add()}>
          Add
        </Button>
      </div>
    </div>
  );
}

const HEALTH_CONFIG: SectionConfig<StoryIndexHealth> = {
  title: "Health",
  idPrefix: "health",
  icon: (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="text-accent-soft">
      <path d="M22 12h-4l-3 9L9 3l-3 9H2" />
    </svg>
  ),
  emptyText: "Nothing yet. Conditions, readings, meds and supplies, injuries, illnesses and appointments show up here for anyone with something going on.",
  addLabel: "+ Add a health record",
  saveLabel: "Save record",
  namePlaceholder: "Type 1 diabetes",
  aliasPlaceholder: "T1D",
  descriptionPlaceholder: "What's going on",
  statuses: ["active", "resolved"],
  inactiveStatus: "resolved",
  inactiveBadge: "resolved",
  pinnedNote: "Saved records are pinned and survive rebuilds: your wording stays, but new readings, appointment times and recoveries still come in from the story.",
  tag: (entry) => [entry.person, entry.kind !== "condition" ? entry.kind : undefined].filter(Boolean).join(" · ") || undefined,
  fields: [
    { key: "person", label: "Whose", kind: "text", narrow: true, placeholder: "Jamie", inTag: true },
    { key: "kind", label: "Kind", kind: "text", narrow: true, placeholder: "condition", defaultValue: "condition", datalist: ["condition", "injury", "illness", "medication", "appointment"], inTag: true },
    { key: "management", label: "Managed with", kind: "text", placeholder: "CGM and pump, carb counts at meals", summary: true },
    { key: "item", label: "Linked belonging", kind: "text", placeholder: "Jamie's CGM" },
    { key: "due", label: "When (appointments)", kind: "text", placeholder: "Thursday at 4" },
    { key: "rollModifier", label: "Roll modifier (RPG, while active)", kind: "text", narrow: true, placeholder: "-1" },
  ],
  renderExtra: (entry, save, saving) => <HealthReadings entry={entry} save={save} saving={saving} />,
  finalize: (entry) => {
    // RPG: a whole number added to this person's rolls while it's active (Exhausted: −1).
    const modifier = Math.round(Number(String(entry.rollModifier ?? "").replace(/[−–]/g, "-").replace(/[^0-9+-]/g, "")));
    if (Number.isFinite(modifier) && modifier !== 0) entry.rollModifier = modifier;
    else delete entry.rollModifier;
    const kinds = ["condition", "injury", "illness", "medication", "appointment"];
    const kind = String(entry.kind ?? "").toLowerCase();
    entry.kind = kinds.includes(kind) ? kind : "condition";
    if (!entry.person) entry.person = "Someone";
    if (!Array.isArray(entry.readings)) entry.readings = [];
  },
};

export const StoryIndexHealthSection = forwardRef<HTMLDivElement, SectionProps<StoryIndexHealth>>(function StoryIndexHealthSection(props, ref) {
  return <PinnableSectionRef<StoryIndexHealth> {...props} config={HEALTH_CONFIG} ref={ref} />;
});

export const StoryIndexBelongings = forwardRef<HTMLDivElement, SectionProps<StoryIndexItem>>(function StoryIndexBelongings(props, ref) {
  return <PinnableSectionRef<StoryIndexItem> {...props} config={ITEM_CONFIG} ref={ref} />;
});
