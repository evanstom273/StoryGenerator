import { forwardRef, useState } from "react";
import { Button } from "../ui/Button";
import { Badge } from "../ui/Badge";
import { cn } from "../../utils/cn";
import { createEntityId } from "../../lib/ids";
import { betTally } from "../../lib/storySystems";
import type { StoryIndexBet, StoryIndexScoreboard } from "../../types/models";

const inputClass =
  "w-full rounded-[6px] border border-divider/60 bg-panel px-2 py-1.5 text-[12px] text-ink placeholder:text-ink-muted/70 focus:border-accent focus:outline-none focus:ring-1 focus:ring-accent";

interface Props {
  entries: StoryIndexScoreboard[];
  /** Settled bets, for the bets record (when Bets is on). */
  bets?: StoryIndexBet[];
  open: boolean;
  onToggle: () => void;
  onSave: (entries: StoryIndexScoreboard[]) => Promise<void>;
}

type Draft = { id?: string; name: string; rule: string; players: string };

/**
 * Story State → Scoreboards: the bets record, recurring contests StoryEngine found,
 * and boards made by hand. Points can be nudged by hand; doing so pins the board.
 */
export const StoryScoreboards = forwardRef<HTMLDivElement, Props>(function StoryScoreboards({ entries, bets, open, onToggle, onSave }, ref) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const tally = bets ? betTally(bets) : [];
  const count = entries.length + (tally.length ? 1 : 0);

  const persist = async (next: StoryIndexScoreboard[]) => {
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

  const update = (board: StoryIndexScoreboard) =>
    persist(entries.map((candidate) => (candidate.id === board.id ? { ...board, pinned: true, updatedAt: new Date().toISOString() } : candidate)));

  const nudge = (board: StoryIndexScoreboard, name: string, by: number) =>
    void update({ ...board, scores: board.scores.map((score) => (score.name === name ? { ...score, points: Math.max(0, score.points + by) } : score)) });

  const saveDraft = async () => {
    if (!draft?.name.trim()) return;
    const existing = draft.id ? entries.find((board) => board.id === draft.id) : undefined;
    const players = Array.from(new Set(draft.players.split(/[\n,]/).map((p) => p.trim()).filter(Boolean)));
    const scores = [
      ...(existing?.scores ?? []).filter((score) => players.some((p) => p.toLowerCase() === score.name.toLowerCase()) || score.points > 0),
      ...players.filter((p) => !(existing?.scores ?? []).some((score) => score.name.toLowerCase() === p.toLowerCase())).map((name) => ({ name, points: 0 })),
    ];
    const board: StoryIndexScoreboard = {
      id: existing?.id ?? createEntityId("board"),
      name: draft.name.trim(),
      aliases: existing?.aliases ?? [],
      kind: existing?.kind ?? "custom",
      ...(draft.rule.trim() ? { rule: draft.rule.trim() } : {}),
      scores,
      history: existing?.history ?? [],
      developments: existing?.developments ?? [],
      provenance: existing?.provenance ?? [],
      pinned: true,
      updatedAt: new Date().toISOString(),
    };
    const next = existing ? entries.map((candidate) => (candidate.id === board.id ? board : candidate)) : [...entries, board];
    if (await persist(next)) setDraft(null);
  };

  const form = () =>
    draft && (
      <div className="space-y-2 bg-panel-muted/20 px-3 py-3">
        <input className={inputClass} value={draft.name} placeholder="Board name (Halloween Heist, Noice counter)" onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
        <input className={inputClass} value={draft.rule} placeholder="What earns a point (optional): every time Jake says 'noice'" onChange={(e) => setDraft({ ...draft, rule: e.target.value })} />
        <textarea className={cn(inputClass, "min-h-[52px]")} value={draft.players} placeholder={"Players, one per line\nJake\nAmy"} onChange={(e) => setDraft({ ...draft, players: e.target.value })} />
        <div className="flex justify-end gap-2">
          <Button type="button" size="sm" variant="ghost" disabled={saving} onClick={() => setDraft(null)}>
            Cancel
          </Button>
          <Button type="button" size="sm" disabled={saving || !draft.name.trim()} onClick={() => void saveDraft()}>
            {saving ? "Saving…" : "Save board"}
          </Button>
        </div>
        <p className="text-[10px] leading-snug text-ink-muted">Boards you make or edit are pinned. StoryEngine still adds points when the story awards them.</p>
      </div>
    );

  return (
    <div ref={ref} className="rounded-[10px] border border-divider/[0.35] bg-app-elevated overflow-hidden">
      <button type="button" onClick={onToggle} aria-expanded={open} className="flex w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left transition hover:bg-panel-muted/20">
        <div className="flex items-center gap-2.5">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="text-accent-soft">
            <path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0V4z" />
            <path d="M17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3" />
          </svg>
          <span className="text-xs font-semibold text-ink">Scoreboards ({count})</span>
        </div>
        <span className={cn("text-xs text-ink-muted transition-transform duration-200", open ? "rotate-0" : "-rotate-90")}>▼</span>
      </button>

      {open && (
        <div className="border-t border-divider/[0.25] divide-y divide-divider/[0.18]">
          {error && <div className="bg-rose-500/10 px-3 py-2 text-[11px] text-rose-300">{error}</div>}
          {count === 0 && !draft && (
            <div className="px-3 py-5 text-center text-xs text-ink-muted">
              No scores yet. Recurring contests (heists, game nights, prank wars) show up here, along with any board you make.
            </div>
          )}

          {tally.length ? (
            <div className="px-3 py-2.5 text-xs">
              <div className="mb-1.5 flex items-center gap-1.5">
                <span className="text-sm font-semibold text-ink">Bets</span>
                <Badge variant="neutral">won · lost</Badge>
              </div>
              <ScoreRows rows={tally.map((row) => ({ name: row.name, value: `${row.won} · ${row.lost}` }))} />
            </div>
          ) : null}

          {entries.map((board) => {
            if (draft?.id === board.id) return <div key={board.id}>{form()}</div>;
            const sorted = [...board.scores].sort((a, b) => b.points - a.points);
            return (
              <div key={board.id} className="space-y-1.5 px-3 py-2.5 text-xs">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-sm font-semibold text-ink">{board.name}</span>
                  {board.kind === "custom" ? <Badge variant="neutral">yours</Badge> : null}
                  {board.pinned ? <Badge variant="neutral">pinned</Badge> : null}
                  <span className="ml-auto flex gap-1">
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => setDraft({ id: board.id, name: board.name, rule: board.rule ?? "", players: board.scores.map((s) => s.name).join("\n") })}
                    >
                      Edit
                    </Button>
                    {confirmDelete === board.id ? (
                      <Button type="button" size="sm" variant="secondary" className="text-rose-300" disabled={saving} onClick={() => void persist(entries.filter((b) => b.id !== board.id)).then(() => setConfirmDelete(null))}>
                        Delete?
                      </Button>
                    ) : (
                      <Button type="button" size="sm" variant="ghost" onClick={() => setConfirmDelete(board.id)}>
                        Delete
                      </Button>
                    )}
                  </span>
                </div>
                {board.rule ? <div className="text-[11px] text-ink-muted">Point for: {board.rule}</div> : null}
                {sorted.length ? (
                  <ol className="space-y-1">
                    {sorted.map((score, rank) => (
                      <li key={score.name} className="flex items-center gap-2">
                        <span className="w-4 text-right text-[11px] tabular-nums text-ink-muted">{rank + 1}</span>
                        <span className={cn("min-w-0 flex-1 truncate", rank === 0 && score.points > 0 ? "font-semibold text-ink" : "text-ink-soft")}>{score.name}</span>
                        <button type="button" aria-label={`Take a point off ${score.name}`} disabled={saving} onClick={() => nudge(board, score.name, -1)} className="h-6 w-6 rounded-[5px] border border-divider/50 text-ink-muted hover:text-ink">
                          −
                        </button>
                        <span className="w-6 text-center font-semibold tabular-nums text-ink">{score.points}</span>
                        <button type="button" aria-label={`Give ${score.name} a point`} disabled={saving} onClick={() => nudge(board, score.name, 1)} className="h-6 w-6 rounded-[5px] border border-divider/50 text-ink-muted hover:text-ink">
                          +
                        </button>
                      </li>
                    ))}
                  </ol>
                ) : (
                  <div className="text-[11px] text-ink-muted">No players yet.</div>
                )}
                {board.history.length ? (
                  <ul className="space-y-0.5 border-t border-divider/20 pt-1.5 text-[11px] text-ink-muted">
                    {board.history.slice(-5).reverse().map((line) => (
                      <li key={line}>• {line}</li>
                    ))}
                  </ul>
                ) : null}
              </div>
            );
          })}

          {draft && !draft.id ? form() : null}
          {!draft ? (
            <div className="px-3 py-2">
              <Button type="button" size="sm" variant="ghost" onClick={() => setDraft({ name: "", rule: "", players: "" })}>
                + Make a board
              </Button>
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
});

function ScoreRows({ rows }: { rows: Array<{ name: string; value: string }> }) {
  return (
    <ol className="space-y-1">
      {rows.map((row, rank) => (
        <li key={row.name} className="flex items-center gap-2">
          <span className="w-4 text-right text-[11px] tabular-nums text-ink-muted">{rank + 1}</span>
          <span className={cn("min-w-0 flex-1 truncate", rank === 0 ? "font-semibold text-ink" : "text-ink-soft")}>{row.name}</span>
          <span className="font-semibold tabular-nums text-ink">{row.value}</span>
        </li>
      ))}
    </ol>
  );
}
