import { currentCalendar } from "../../lib/storySchedule";
import { useEffect, useMemo, useRef, useState } from "react";
import { useStoryEngine } from "../../app/providers/StoryEngineProvider";
import { Button } from "../ui/Button";
import { Panel } from "../ui/Panel";
import { Badge } from "../ui/Badge";
import { OVERLAY_BACKDROP_CLASS } from "../../app/ui/motion";
import { cn } from "../../utils/cn";
import { formatDateTime } from "../../lib/dates";
import { calculatePendingMessages } from "../../lib/storyIndexManager";
import {
  StoryIndexBelongings,
  StoryIndexBetsSection,
  StoryIndexHealthSection,
  StoryIndexKnowledgeSection,
  StoryIndexLocations,
  StoryIndexRunningBits,
  StoryIndexThreadsSection,
} from "./StoryIndexLocations";
import { StoryScoreboards } from "./StoryScoreboards";
import { RelationshipNicknames } from "./RelationshipNicknames";
import { applyNicknameEdit } from "../../lib/relationshipNicknames";
import type {
  IndexingCadence,
  StoryIndex,
  StoryIndexCharacter,
} from "../../types/models";

interface StoryIndexSectionProps {
  storyId: string;
  onSectionOpen?: (section: HTMLDivElement) => void;
}

export function StoryIndexSection({ storyId, onSectionOpen }: StoryIndexSectionProps) {
  const {
    storyIndexes,
    stories,
    updateStory,
    aiSettings,
    getStoryIndex,
    messages,
    updateStoryIndex,
    fullReindexStory,
    clearStoryIndex,
    rebuildStatus,
    backgroundJobs,
    getPlayerCharacterById,
    saveStoryIndexLocations,
    saveStoryIndexItems,
    saveStoryIndexRunningBits,
    saveStoryIndexEntries,
  } = useStoryEngine();

  const story = useMemo(
    () => stories.find((s) => s.id === storyId),
    [stories, storyId],
  );
  // Story Schedule: threads and bets can be given a day when it's on.
  const scheduleDay = story?.experiments?.schedule && story.schedule ? currentCalendar(story.schedule).day : undefined;

  const playerCharacter = useMemo(
    () => (story?.playerCharacterId && getPlayerCharacterById ? getPlayerCharacterById(story.playerCharacterId) : undefined),
    [story?.playerCharacterId, getPlayerCharacterById],
  );

  const providerIndex = useMemo(
    () => storyIndexes.find((i) => i.storyId === storyId) ?? null,
    [storyIndexes, storyId],
  );

  const [localIndex, setLocalIndex] = useState<StoryIndex | null>(null);
  const index = providerIndex ?? localIndex;

  type SectionKey = "characters" | "relationships" | "locations" | "items" | "knowledge" | "threads" | "bits" | "bets" | "scoreboards" | "health" | "chapters";
  const [openSections, setOpenSections] = useState<Record<SectionKey, boolean>>({
    characters: false,
    relationships: false,
    locations: false,
    items: false,
    knowledge: false,
    threads: false,
    bits: false,
    bets: false,
    scoreboards: false,
    health: false,
    chapters: false,
  });

  const charactersSectionRef = useRef<HTMLDivElement>(null);
  const relationshipsSectionRef = useRef<HTMLDivElement>(null);
  const locationsSectionRef = useRef<HTMLDivElement>(null);
  const itemsSectionRef = useRef<HTMLDivElement>(null);
  const bitsSectionRef = useRef<HTMLDivElement>(null);
  const knowledgeSectionRef = useRef<HTMLDivElement>(null);
  const threadsSectionRef = useRef<HTMLDivElement>(null);
  const betsSectionRef = useRef<HTMLDivElement>(null);
  const scoreboardsSectionRef = useRef<HTMLDivElement>(null);
  const healthSectionRef = useRef<HTMLDivElement>(null);
  const chaptersSectionRef = useRef<HTMLDivElement>(null);

  const sectionRefs = {
    characters: charactersSectionRef,
    relationships: relationshipsSectionRef,
    locations: locationsSectionRef,
    items: itemsSectionRef,
    bits: bitsSectionRef,
    knowledge: knowledgeSectionRef,
    threads: threadsSectionRef,
    bets: betsSectionRef,
    scoreboards: scoreboardsSectionRef,
    health: healthSectionRef,
    chapters: chaptersSectionRef,
  };

  const toggleSection = (section: SectionKey) => {
    setOpenSections((prev) => {
      const nextOpen = !prev[section];
      if (nextOpen) {
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            const sectionElement = sectionRefs[section].current;
            if (sectionElement) {
              onSectionOpen?.(sectionElement);
            }
          });
        });
      }
      return { ...prev, [section]: nextOpen };
    });
  };

  const [openRecords, setOpenRecords] = useState<Set<string>>(() => new Set());

  // The lists used to be their own 420px scroll boxes inside the drawer, which trapped
  // wheel/touch scrolling and made later sections (chapters especially) hard to reach.
  // The drawer is now the single scroll container, so records just ask it to scroll.
  const toggleRecord = (recordKey: string, record: HTMLDivElement | null) => {
    setOpenRecords((prev) => {
      const next = new Set(prev);
      if (next.has(recordKey)) {
        next.delete(recordKey);
      } else {
        next.add(recordKey);
        if (record) {
          requestAnimationFrame(() => {
            requestAnimationFrame(() => onSectionOpen?.(record));
          });
        }
      }
      return next;
    });
  };

  const allExpanded = Object.values(openSections).every(Boolean);

  const toggleAllSections = () => {
    const next = !allExpanded;
    setOpenSections({
      characters: next,
      relationships: next,
      locations: next,
      items: next,
      bits: next,
      knowledge: next,
      threads: next,
      bets: next,
      scoreboards: next,
      health: next,
      chapters: next,
    });
  };
  const [confirmFullReindex, setConfirmFullReindex] = useState(false);
  const [confirmClearIndex, setConfirmClearIndex] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [completionMessage, setCompletionMessage] = useState<string | null>(null);

  useEffect(() => {
    if (
      rebuildStatus?.storyId !== storyId ||
      rebuildStatus.phase !== "done" ||
      !rebuildStatus.message
    ) {
      return;
    }

    setCompletionMessage(rebuildStatus.message);
    const timer = window.setTimeout(() => setCompletionMessage(null), 3500);
    return () => window.clearTimeout(timer);
  }, [rebuildStatus?.storyId, rebuildStatus?.phase, rebuildStatus?.message, storyId]);

  const currentCadence: IndexingCadence =
    story?.indexingCadence ?? aiSettings?.indexingCadence ?? "every_5_messages";

  const storyMessages = useMemo(
    () => messages.filter((m) => m.storyId === storyId),
    [messages, storyId],
  );

  const refreshIndex = async () => {
    try {
      const idx = await getStoryIndex(storyId);
      setLocalIndex(idx);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    void refreshIndex();
  }, [storyId, messages]);

  const pendingMessages = useMemo(
    () => calculatePendingMessages(storyMessages, index),
    [storyMessages, index],
  );

  const cadenceProgressText = useMemo(() => {
    const count = pendingMessages.length;
    switch (currentCadence) {
      case "every_message":
        return count > 0 ? `${count} pending (triggers after each message)` : "Triggers after each message";
      case "every_5_messages": {
        const remaining = Math.max(0, 5 - count);
        return `${count} / 5 unindexed (${remaining === 0 ? "Ready to index" : `${remaining} more until auto-index`})`;
      }
      case "every_10_messages": {
        const remaining = Math.max(0, 10 - count);
        return `${count} / 10 unindexed (${remaining === 0 ? "Ready to index" : `${remaining} more until auto-index`})`;
      }
      case "every_15_messages": {
        const remaining = Math.max(0, 15 - count);
        return `${count} / 15 unindexed (${remaining === 0 ? "Ready to index" : `${remaining} more until auto-index`})`;
      }
      case "every_20_messages": {
        const remaining = Math.max(0, 20 - count);
        return `${count} / 20 unindexed (${remaining === 0 ? "Ready to index" : `${remaining} more until auto-index`})`;
      }
      case "every_chapter":
        return `${count} pending unindexed (triggers at chapter boundary)`;
      default:
        return `${count} pending unindexed`;
    }
  }, [pendingMessages.length, currentCadence]);

  const isIndexingActive = useMemo(() => {
    if (
      rebuildStatus &&
      rebuildStatus.storyId === storyId &&
      (rebuildStatus.phase === "loading" || rebuildStatus.phase === "extracting")
    ) {
      return true;
    }
    const bgJob = backgroundJobs.find(
      (job) =>
        job.type === "story_index" &&
        job.storyId === storyId &&
        (job.status === "queued" || job.status === "running"),
    );
    return Boolean(bgJob) || isProcessing;
  }, [rebuildStatus, backgroundJobs, storyId, isProcessing]);

  const characterMap = useMemo(() => {
    const map = new Map<string, StoryIndexCharacter>();
    for (const char of index?.characters ?? []) {
      map.set(char.id, char);
    }
    return map;
  }, [index?.characters]);

  async function handleCadenceChange(nextCadence: IndexingCadence) {
    if (story) {
      await updateStory(story.id, { indexingCadence: nextCadence });
    }
  }

  async function handleUpdateIndex() {
    setActionError(null);
    setIsProcessing(true);
    try {
      const updated = await updateStoryIndex(storyId);
      setLocalIndex(updated);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Failed to update index.");
    } finally {
      setIsProcessing(false);
    }
  }

  async function handleFullReindex() {
    setConfirmFullReindex(false);
    setActionError(null);
    setIsProcessing(true);
    try {
      const updated = await fullReindexStory(storyId);
      setLocalIndex(updated);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Failed to rebuild index.");
    } finally {
      setIsProcessing(false);
    }
  }

  async function handleClearIndex() {
    setConfirmClearIndex(false);
    setActionError(null);
    setIsProcessing(true);
    try {
      await clearStoryIndex(storyId);
      setLocalIndex(null);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Failed to clear index.");
    } finally {
      setIsProcessing(false);
    }
  }

  const characters = index?.characters ?? [];
  const relationships = index?.relationships ?? [];
  const chapterSummaries = index?.chapterSummaries ?? [];
  const locations = index?.locations ?? [];
  const items = index?.items ?? [];
  const runningBits = index?.runningBits ?? [];
  const knowledge = index?.knowledge ?? [];
  const threads = index?.threads ?? [];

  return (
    <div className="space-y-4">
      {/* Compact Index Controls */}
      <div className="rounded-[10px] border border-divider/[0.3] bg-panel-muted/40 p-3 space-y-2.5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 space-y-0.5">
            <div className="flex flex-wrap items-center gap-2">
              <div className="text-xs font-semibold text-ink">Story Index</div>
              {isIndexingActive ? (
                <Badge variant="accent" className="animate-pulse">
                  {rebuildStatus?.storyId === storyId && rebuildStatus.totalMessages > 0
                    ? `Indexing (${rebuildStatus.processedMessages}/${rebuildStatus.totalMessages})`
                    : "Indexing in progress…"}
                </Badge>
              ) : pendingMessages.length > 0 ? (
                <Badge variant="warning">{pendingMessages.length} pending</Badge>
              ) : (
                <Badge variant="success">Up to date</Badge>
              )}
            </div>
            <div className="text-[10px] leading-snug text-ink-muted">
              {/* lastIndexedAt only moves when the indexer runs; updatedAt also moves on hand edits (e.g. saving a place). */}
              {index && (index.lastIndexedAt || index.indexedMessageCount > 0)
                ? `Last indexed ${formatDateTime(index.lastIndexedAt ?? index.updatedAt)} · ${index.indexedMessageCount} messages`
                : "No index built yet for this story."}
            </div>
          </div>

          <select
            aria-label="Automatic Indexing Cadence"
            className="max-w-[150px] shrink-0 rounded-[6px] border border-divider/60 bg-panel px-2 py-1.5 text-[11px] text-ink focus:border-accent focus:outline-none focus:ring-1 focus:ring-accent"
            value={currentCadence}
            onChange={(e) => void handleCadenceChange(e.target.value as IndexingCadence)}
            title="Configure how frequently unindexed messages trigger an automatic index update"
          >
            <option value="every_message">Every message</option>
            <option value="every_5_messages">Every 5 messages</option>
            <option value="every_10_messages">Every 10 messages</option>
            <option value="every_15_messages">Every 15 messages</option>
            <option value="every_20_messages">Every 20 messages</option>
            <option value="every_chapter">Every chapter</option>
          </select>
        </div>

        <div className="border-t border-divider/[0.18] pt-2 text-[10px] text-ink-muted">
          {cadenceProgressText}
        </div>

        {/* Live indexing progress bar */}
        {rebuildStatus?.storyId === storyId &&
          (rebuildStatus.phase === "extracting" || rebuildStatus.phase === "loading") && (
            <div className="rounded-[8px] border border-accent/20 bg-accent/5 p-2.5 space-y-1.5">
              <div className="flex items-center justify-between text-xs text-accent-soft font-medium">
                <span>{rebuildStatus.message || "Indexing in progress..."}</span>
                {rebuildStatus.totalMessages > 0 && (
                  <span>
                    {rebuildStatus.processedMessages} / {rebuildStatus.totalMessages} (
                    {Math.round((rebuildStatus.processedMessages / rebuildStatus.totalMessages) * 100)}%)
                  </span>
                )}
              </div>
              {rebuildStatus.totalMessages > 0 && (
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-panel-muted/80">
                  <div
                    className="h-full bg-accent transition-all duration-300 rounded-full"
                    style={{
                      width: `${Math.min(
                        100,
                        Math.round(
                          (rebuildStatus.processedMessages / rebuildStatus.totalMessages) * 100,
                        ),
                      )}%`,
                    }}
                  />
                </div>
              )}
            </div>
          )}

        {completionMessage && (
          <div className="rounded-[7px] border border-emerald-500/20 bg-emerald-500/5 px-2.5 py-2 text-[11px] text-emerald-300">
            {completionMessage}
          </div>
        )}

        {actionError && (
          <div className="rounded-[7px] border border-rose-500/30 bg-rose-500/10 px-2.5 py-2 text-[11px] text-rose-300">
            {actionError}
          </div>
        )}

        <div className="flex items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant="secondary"
            className="flex-1 justify-center"
            disabled={isIndexingActive || pendingMessages.length === 0}
            onClick={handleUpdateIndex}
            title="Process pending story messages"
          >
            Update Index
          </Button>

          <details className="group relative">
            <summary className="flex cursor-pointer list-none items-center gap-1.5 rounded-[7px] border border-divider/50 bg-panel px-3 py-2 text-xs font-medium text-ink transition hover:bg-panel-muted/40 [&::-webkit-details-marker]:hidden">
              Advanced
              <span className="text-[10px] text-ink-muted transition-transform group-open:rotate-180">▼</span>
            </summary>
            <div className="absolute right-0 top-full z-20 mt-2 w-44 rounded-[9px] border border-divider/50 bg-app-elevated p-1.5 shadow-xl">
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="w-full justify-start"
                disabled={isIndexingActive}
                onClick={() => setConfirmFullReindex(true)}
                title="Rebuild entire story index from transcript"
              >
                Full Re-index
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="w-full justify-start text-rose-400 hover:text-rose-300 hover:bg-rose-500/10"
                disabled={isIndexingActive || !index}
                onClick={() => setConfirmClearIndex(true)}
                title="Remove derived index without touching transcripts"
              >
                Clear Index
              </Button>
            </div>
          </details>
        </div>
      </div>

      {/* Collapsible Sections Header */}
      <div className="flex items-center justify-between px-1 pt-1">
        <span className="text-[10px] font-bold uppercase tracking-[0.2em] text-ink-muted">
          Story State
        </span>
        <button
          type="button"
          onClick={toggleAllSections}
          className="text-[11px] font-medium text-accent-soft hover:text-accent transition-colors"
        >
          {allExpanded ? "Collapse All" : "Expand All"}
        </button>
      </div>

      {/* Collapsible Sections */}
      <div className="space-y-2">
        {/* Characters Section */}
        <div ref={charactersSectionRef} className="rounded-[10px] border border-divider/[0.35] bg-app-elevated overflow-hidden">
          <button
            type="button"
            onClick={() => toggleSection("characters")}
            aria-expanded={openSections.characters}
            className="flex w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left transition hover:bg-panel-muted/20"
          >
            <div className="flex items-center gap-2.5">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="text-accent-soft">
                <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
                <circle cx="9" cy="7" r="4" />
                <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
                <path d="M16 3.13a4 4 0 0 1 0 7.75" />
              </svg>
              <span className="text-xs font-semibold text-ink">Characters ({characters.length})</span>
            </div>
            <span className={cn("text-xs text-ink-muted transition-transform duration-200", openSections.characters ? "rotate-0" : "-rotate-90")}>
              ▼
            </span>
          </button>
          {openSections.characters && (
            <div className="border-t border-divider/[0.25] divide-y divide-divider/[0.18]">
              {characters.length === 0 ? (
                <div className="py-6 text-center text-xs text-ink-muted">
                  No canonical characters indexed yet. Click "Update Index" to extract characters from the story transcript.
                </div>
              ) : (
                characters.map((char) => {
                  const recordKey = `character:${char.id}`;
                  const isOpen = openRecords.has(recordKey);
                  return (
                    <div
                      key={char.id}
                      className="text-xs transition hover:bg-panel-muted/15 overflow-hidden"
                    >
                      <button
                        type="button"
                        onClick={(event) =>
                          toggleRecord(
                            recordKey,
                            event.currentTarget.parentElement as HTMLDivElement | null,
                          )
                        }
                        aria-expanded={isOpen}
                        className="flex w-full items-start justify-between gap-3 px-3 py-2.5 text-left transition hover:bg-panel-muted/20"
                      >
                        <div className="min-w-0 flex-1 space-y-1.5">
                          <div className="font-semibold text-ink text-sm">{char.canonicalName}</div>
                          {char.status && (
                            <div className="text-[11px] leading-snug text-ink-muted line-clamp-2">
                              {char.status}
                            </div>
                          )}
                        </div>
                        <span className={cn("mt-0.5 shrink-0 text-xs text-ink-muted transition-transform duration-200", isOpen ? "rotate-0" : "-rotate-90")}>
                          ▼
                        </span>
                      </button>

                      {isOpen && (
                        <div className="border-t border-divider/[0.15] px-3 pb-3 pt-2 space-y-1.5">
                          {(char.aliases.length > 0 || char.pronouns) && (
                            <div className="text-[11px] text-ink-muted">
                              {char.aliases.length > 0 && (
                                <><span className="text-ink/60">Aliases:</span> {char.aliases.join(", ")}</>
                              )}
                              {char.aliases.length > 0 && char.pronouns ? " · " : ""}
                              {char.pronouns && (
                                <><span className="text-ink/60">Pronouns:</span> {char.pronouns}</>
                              )}
                            </div>
                          )}

                          {char.description && (
                            <div className="text-ink/90 text-[11px] leading-relaxed">
                              {char.description}
                            </div>
                          )}

                          {char.developments.length > 0 && (
                            <div className="space-y-1 pt-1 border-t border-divider/[0.15]">
                              <div className="text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                                Developments:
                              </div>
                              <ul className="list-disc pl-4 space-y-0.5 text-[11px] text-ink/80">
                                {char.developments.map((dev, idx) => (
                                  <li key={idx}>{dev}</li>
                                ))}
                              </ul>
                            </div>
                          )}

                          <div className="pt-1 text-[10px] text-ink-muted">
                            Provenance: {char.provenance.length} source message{char.provenance.length === 1 ? "" : "s"}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          )}
        </div>

        {/* Relationships Section */}
        <div ref={relationshipsSectionRef} className="rounded-[10px] border border-divider/[0.35] bg-app-elevated overflow-hidden">
          <button
            type="button"
            onClick={() => toggleSection("relationships")}
            aria-expanded={openSections.relationships}
            className="flex w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left transition hover:bg-panel-muted/20"
          >
            <div className="flex items-center gap-2.5">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="text-accent-soft">
                <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
                <circle cx="9" cy="7" r="4" />
                <line x1="19" y1="8" x2="19" y2="14" />
                <line x1="22" y1="11" x2="16" y2="11" />
              </svg>
              <span className="text-xs font-semibold text-ink">Relationships ({relationships.length})</span>
            </div>
            <span className={cn("text-xs text-ink-muted transition-transform duration-200", openSections.relationships ? "rotate-0" : "-rotate-90")}>
              ▼
            </span>
          </button>
          {openSections.relationships && (
            <div className="border-t border-divider/[0.25] divide-y divide-divider/[0.18]">
              {relationships.length === 0 ? (
                <div className="py-6 text-center text-xs text-ink-muted">
                  No relationships indexed yet.
                </div>
              ) : (
                relationships.map((rel, idx) => {
                  const charA = characterMap.get(rel.characterIdA);
                  const charB = characterMap.get(rel.characterIdB);
                  // Indexed canonical names reflect the character's current story identity.
                  // Fall back to the static character sheet only when the index has no record.
                  const nameA = charA?.canonicalName ?? (rel.characterIdA === playerCharacter?.id ? playerCharacter.name : undefined) ?? rel.characterIdA;
                  const nameB = charB?.canonicalName ?? (rel.characterIdB === playerCharacter?.id ? playerCharacter.name : undefined) ?? rel.characterIdB;

                  const recordKey = `relationship:${rel.id ?? `${rel.characterIdA}-${rel.characterIdB}-${idx}`}`;
                  const isOpen = openRecords.has(recordKey);

                  return (
                    <div
                      key={`${rel.characterIdA}-${rel.characterIdB}-${idx}`}
                      className="text-xs transition hover:bg-panel-muted/15 overflow-hidden"
                    >
                      <button
                        type="button"
                        onClick={(event) =>
                          toggleRecord(
                            recordKey,
                            event.currentTarget.parentElement as HTMLDivElement | null,
                          )
                        }
                        aria-expanded={isOpen}
                        className="flex w-full items-start justify-between gap-3 px-3 py-2.5 text-left transition hover:bg-panel-muted/20"
                      >
                        <div className="min-w-0 flex-1 space-y-1.5">
                          <div className="font-semibold text-ink">
                            {nameA} & {nameB}
                          </div>
                          {rel.state && (
                            <div className="text-[11px] leading-snug text-ink-muted line-clamp-2">
                              {rel.state}
                            </div>
                          )}
                        </div>
                        <span className={cn("mt-0.5 shrink-0 text-xs text-ink-muted transition-transform duration-200", isOpen ? "rotate-0" : "-rotate-90")}>
                          ▼
                        </span>
                      </button>

                      {isOpen && (
                        <div className="border-t border-divider/[0.15] px-3 pb-3 pt-2 space-y-1.5">
                          <div className="text-ink/90 text-[11px]">{rel.nature}</div>

                          <RelationshipNicknames
                            nicknames={rel.nicknames ?? []}
                            onSave={async (nicknames) => {
                              const saved = await saveStoryIndexEntries(storyId, {
                                relationships: relationships.map((candidate) =>
                                  candidate.id === rel.id && candidate.characterIdA === rel.characterIdA && candidate.characterIdB === rel.characterIdB
                                    ? applyNicknameEdit(candidate, nicknames)
                                    : candidate,
                                ),
                              });
                              setLocalIndex(saved);
                            }}
                          />

                          {rel.developments.length > 0 && (
                            <div className="space-y-0.5 pt-1 border-t border-divider/[0.15]">
                              <div className="text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                                Key Developments:
                              </div>
                              <ul className="list-disc pl-4 space-y-0.5 text-[11px] text-ink/80">
                                {rel.developments.map((dev, dIdx) => (
                                  <li key={dIdx}>{dev}</li>
                                ))}
                              </ul>
                            </div>
                          )}

                          <div className="pt-1 text-[10px] text-ink-muted">
                            Provenance: {rel.provenance.length} source message{rel.provenance.length === 1 ? "" : "s"}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          )}
        </div>

        {/* Locations Section */}
        <StoryIndexLocations
          ref={locationsSectionRef}
          entries={locations}
          open={openSections.locations}
          onToggle={() => toggleSection("locations")}
          onRecordOpen={(record) => onSectionOpen?.(record)}
          onSave={async (next) => {
            const saved = await saveStoryIndexLocations(storyId, next);
            setLocalIndex(saved);
          }}
        />

        {/* Belongings Section */}
        <StoryIndexBelongings
          ref={itemsSectionRef}
          entries={items}
          open={openSections.items}
          onToggle={() => toggleSection("items")}
          onRecordOpen={(record) => onSectionOpen?.(record)}
          onSave={async (next) => {
            const saved = await saveStoryIndexItems(storyId, next);
            setLocalIndex(saved);
          }}
        />

        {/* Who Knows Section */}
        <StoryIndexKnowledgeSection
          ref={knowledgeSectionRef}
          entries={knowledge}
          open={openSections.knowledge}
          onToggle={() => toggleSection("knowledge")}
          onRecordOpen={(record) => onSectionOpen?.(record)}
          onSave={async (next) => {
            const saved = await saveStoryIndexEntries(storyId, { knowledge: next });
            setLocalIndex(saved);
          }}
        />

        {/* Open Threads Section */}
        <StoryIndexThreadsSection
          scheduleDay={scheduleDay}
          ref={threadsSectionRef}
          entries={threads}
          open={openSections.threads}
          onToggle={() => toggleSection("threads")}
          onRecordOpen={(record) => onSectionOpen?.(record)}
          onSave={async (next) => {
            const saved = await saveStoryIndexEntries(storyId, { threads: next });
            setLocalIndex(saved);
          }}
        />

        {story?.experiments?.health ? (
          <StoryIndexHealthSection
            ref={healthSectionRef}
            entries={index?.health ?? []}
            open={openSections.health}
            onToggle={() => toggleSection("health")}
            onRecordOpen={(record) => onSectionOpen?.(record)}
            onSave={async (next) => {
              const saved = await saveStoryIndexEntries(storyId, { health: next });
              setLocalIndex(saved);
            }}
          />
        ) : null}

        {story?.experiments?.bets ? (
          <StoryIndexBetsSection
            scheduleDay={scheduleDay}
            ref={betsSectionRef}
            entries={index?.bets ?? []}
            open={openSections.bets}
            onToggle={() => toggleSection("bets")}
            onRecordOpen={(record) => onSectionOpen?.(record)}
            onSave={async (next) => {
              const saved = await saveStoryIndexEntries(storyId, { bets: next });
              setLocalIndex(saved);
            }}
          />
        ) : null}

        {story?.experiments?.scoreboards ? (
          <StoryScoreboards
            ref={scoreboardsSectionRef}
            entries={index?.scoreboards ?? []}
            bets={story.experiments.bets ? index?.bets ?? [] : undefined}
            open={openSections.scoreboards}
            onToggle={() => toggleSection("scoreboards")}
            onSave={async (next) => {
              const saved = await saveStoryIndexEntries(storyId, { scoreboards: next });
              setLocalIndex(saved);
            }}
          />
        ) : null}

        {/* Running Bits Section */}
        <StoryIndexRunningBits
          ref={bitsSectionRef}
          entries={runningBits}
          open={openSections.bits}
          onToggle={() => toggleSection("bits")}
          onRecordOpen={(record) => onSectionOpen?.(record)}
          onSave={async (next) => {
            const saved = await saveStoryIndexRunningBits(storyId, next);
            setLocalIndex(saved);
          }}
        />

        {/* Chapter Summaries Section */}
        <div ref={chaptersSectionRef} className="rounded-[10px] border border-divider/[0.35] bg-app-elevated overflow-hidden">
          <button
            type="button"
            onClick={() => toggleSection("chapters")}
            aria-expanded={openSections.chapters}
            className="flex w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left transition hover:bg-panel-muted/20"
          >
            <div className="flex items-center gap-2.5">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="text-accent-soft">
                <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
                <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" />
              </svg>
              <span className="text-xs font-semibold text-ink">Chapter Summaries ({chapterSummaries.length})</span>
            </div>
            <span className={cn("text-xs text-ink-muted transition-transform duration-200", openSections.chapters ? "rotate-0" : "-rotate-90")}>
              ▼
            </span>
          </button>
          {openSections.chapters && (
            <div className="border-t border-divider/[0.25] divide-y divide-divider/[0.18]">
              {chapterSummaries.length === 0 ? (
                <div className="py-6 text-center text-xs text-ink-muted">
                  No chapter summaries indexed yet.
                </div>
              ) : (
                chapterSummaries.map((summary) => {
                  const recordKey = `chapter:${summary.originStoryId ?? storyId}:${summary.chapterId}`;
                  const isOpen = openRecords.has(recordKey);
                  return (
                    <div
                      key={`${summary.originStoryId ?? storyId}:${summary.chapterId}`}
                      className="text-xs transition hover:bg-panel-muted/15 overflow-hidden"
                    >
                      <button
                        type="button"
                        onClick={(event) =>
                          toggleRecord(
                            recordKey,
                            event.currentTarget.parentElement as HTMLDivElement | null,
                          )
                        }
                        aria-expanded={isOpen}
                        className="flex w-full items-center justify-between gap-3 px-3 py-2.5 text-left transition hover:bg-panel-muted/20"
                      >
                        <span className="min-w-0 font-semibold text-ink text-sm truncate">
                          {summary.originStoryTitle ? `${summary.originStoryTitle} · ${summary.chapterLabel}` : `${story?.title ?? "Current Story"} · ${summary.chapterLabel}`}
                        </span>
                        <div className="flex shrink-0 items-center gap-2">
                          <span className="text-[10px] text-ink-muted">
                            {summary.sourceMessageIds.length} message{summary.sourceMessageIds.length === 1 ? "" : "s"}
                          </span>
                          <span className={cn("text-xs text-ink-muted transition-transform duration-200", isOpen ? "rotate-0" : "-rotate-90")}>
                            ▼
                          </span>
                        </div>
                      </button>

                      {isOpen && (
                        <div className="border-t border-divider/[0.15] px-3 pb-3 pt-2">
                          <p className="text-ink/90 text-[11px] leading-relaxed whitespace-pre-wrap">
                            {summary.summary}
                          </p>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          )}
        </div>
      </div>

      {/* Full Re-index Confirmation Modal */}
      {confirmFullReindex && (
        <div
          className={cn(OVERLAY_BACKDROP_CLASS, "fixed inset-0 z-[80] flex items-center justify-center p-4")}
          onClick={() => setConfirmFullReindex(false)}
        >
          <Panel
            variant="flat"
            padding="lg"
            className="max-w-md w-full space-y-4"
            role="dialog"
            aria-modal="true"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="text-sm font-bold uppercase tracking-[0.2em] text-accent-soft">
              Confirm Full Re-index
            </div>
            <div className="text-xs text-ink/90 space-y-2 leading-relaxed">
              <p>
                This will reprocess the entire story transcript from message 1 through the current position in a staging buffer, reconstructing Characters, Relationships, Locations, Belongings, and Detailed Chapter Summaries. Places and belongings you pinned by hand are kept.
              </p>
              <p className="text-ink-muted">
                The existing index will only be replaced upon complete success. Your authoritative story transcript, chapters, and character sheets will remain completely untouched.
              </p>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="ghost" size="sm" onClick={() => setConfirmFullReindex(false)}>
                Cancel
              </Button>
              <Button size="sm" onClick={handleFullReindex}>
                Proceed with Re-index
              </Button>
            </div>
          </Panel>
        </div>
      )}

      {/* Clear Index Confirmation Modal */}
      {confirmClearIndex && (
        <div
          className={cn(OVERLAY_BACKDROP_CLASS, "fixed inset-0 z-[80] flex items-center justify-center p-4")}
          onClick={() => setConfirmClearIndex(false)}
        >
          <Panel
            variant="flat"
            padding="lg"
            className="max-w-md w-full space-y-4"
            role="dialog"
            aria-modal="true"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="text-sm font-bold uppercase tracking-[0.2em] text-rose-400">
              Clear Derived Index
            </div>
            <div className="text-xs text-ink/90 space-y-2 leading-relaxed">
              <p>
                Are you sure you want to clear the derived indexing data for this story?
              </p>
              <p className="text-ink-muted">
                This removes indexed memory (characters, relationships, locations and belongings including ones you added, chapter summaries) and resets indexing progress. It will <strong>NOT</strong> delete or alter any messages, chapters, player character data, or universe data. You can re-index the story at any time.
              </p>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="ghost" size="sm" onClick={() => setConfirmClearIndex(false)}>
                Cancel
              </Button>
              <Button
                size="sm"
                className="bg-rose-600 hover:bg-rose-500 text-[#fff]"
                onClick={handleClearIndex}
              >
                Clear Index
              </Button>
            </div>
          </Panel>
        </div>
      )}
    </div>
  );
}
