import { useMemo, useState } from "react";
import { useStoryEngine } from "../../app/providers/StoryEngineProvider";
import { OVERLAY_BACKDROP_CLASS } from "../../app/ui/motion";
import { charactersFreedByVaulting, characterVaultBlocker } from "../../lib/vault";
import { cn } from "../../utils/cn";
import { Button } from "../ui/Button";
import { Panel } from "../ui/Panel";

function DialogShell({ title, children, onClose }: { title: string; children: React.ReactNode; onClose: () => void }) {
  return (
    <div className={cn(OVERLAY_BACKDROP_CLASS, "fixed inset-0 z-[90] flex items-center justify-center p-4")} onClick={onClose}>
      <Panel
        variant="flat"
        padding="lg"
        className="max-h-[85vh] w-full max-w-md space-y-4 overflow-y-auto"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(event: React.MouseEvent) => event.stopPropagation()}
      >
        <div className="text-[10px] font-bold uppercase tracking-[0.22em] text-accent-soft">{title}</div>
        {children}
      </Panel>
    </div>
  );
}

const VAULT_EXPLAINER =
  "Vaulted stories and characters leave this device and your library, and are kept in your StoryEngine cloud storage until you restore them. Nothing is removed until the vault copy has been uploaded and checked.";

/** Moves stories to the Vault, offering the characters only those stories use. */
export function VaultStoriesDialog({
  storyIds,
  onClose,
  onDone,
}: {
  storyIds: string[];
  onClose: () => void;
  onDone?: (result: { stories: number; characters: number }) => void;
}) {
  const { stories, playerCharacters, vaultStories } = useStoryEngine();
  const leaving = stories.filter((story) => storyIds.includes(story.id));
  const freed = useMemo(
    () =>
      charactersFreedByVaulting(storyIds, stories)
        .map((id) => playerCharacters.find((character) => character.id === id))
        .filter((character): character is NonNullable<typeof character> => Boolean(character)),
    [playerCharacters, stories, storyIds],
  );
  const [ticked, setTicked] = useState<Set<string>>(() => new Set());
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const run = async () => {
    setBusy(true);
    setError(null);
    try {
      const result = await vaultStories(storyIds, [...ticked], (done, total) => setProgress(`Uploading and checking ${done} of ${total}…`));
      onDone?.(result);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't move to the Vault.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <DialogShell title="Move to the Vault" onClose={busy ? () => undefined : onClose}>
      <div className="space-y-1">
        <div className="text-sm font-semibold text-ink">
          {leaving.length === 1 ? `"${leaving[0]!.title}"` : `${leaving.length} stories`}
        </div>
        {leaving.length > 1 ? (
          <ul className="list-disc pl-5 text-[12px] text-ink-muted">
            {leaving.slice(0, 8).map((story) => (
              <li key={story.id}>{story.title}</li>
            ))}
            {leaving.length > 8 ? <li>and {leaving.length - 8} more</li> : null}
          </ul>
        ) : null}
      </div>
      <p className="text-[12px] leading-relaxed text-ink-muted">{VAULT_EXPLAINER}</p>
      {freed.length ? (
        <div className="space-y-2 rounded-[10px] border border-divider/40 bg-panel-muted/30 p-3">
          <div className="flex items-center justify-between gap-2">
            <div className="text-[12px] font-semibold text-ink">Take characters only {leaving.length === 1 ? "this story uses" : "these stories use"}?</div>
            {freed.length > 1 ? (
              <button
                type="button"
                className="shrink-0 text-[11px] font-medium text-accent-soft hover:text-accent"
                onClick={() => setTicked(ticked.size === freed.length ? new Set() : new Set(freed.map((character) => character.id)))}
              >
                {ticked.size === freed.length ? "Untick all" : "Tick all"}
              </button>
            ) : null}
          </div>
          {freed.map((character) => (
            <label key={character.id} className="flex items-center gap-2 text-[13px] text-ink">
              <input
                type="checkbox"
                checked={ticked.has(character.id)}
                onChange={(event) =>
                  setTicked((current) => {
                    const next = new Set(current);
                    if (event.target.checked) next.add(character.id);
                    else next.delete(character.id);
                    return next;
                  })
                }
              />
              <span>
                {character.name}
                {character.variantTag ? <span className="text-ink-muted"> · {character.variantTag}</span> : null}
              </span>
            </label>
          ))}
          <p className="text-[10px] text-ink-muted">Characters other stories still use stay in your library.</p>
        </div>
      ) : null}
      {busy && progress ? <div className="text-[12px] text-ink-muted">{progress} Keep StoryEngine open until it's done.</div> : null}
      {error ? <div className="rounded-[8px] border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-[12px] text-rose-200">{error}</div> : null}
      <div className="flex justify-end gap-2">
        <Button variant="ghost" size="sm" onClick={onClose} disabled={busy}>
          Cancel
        </Button>
        <Button size="sm" onClick={() => void run()} disabled={busy || !leaving.length}>
          {busy ? "Moving…" : "Move to Vault"}
        </Button>
      </div>
    </DialogShell>
  );
}

/** Moves character sheets to the Vault; ones a library story still uses are explained, not moved. */
export function VaultCharactersDialog({
  characterIds,
  onClose,
  onDone,
}: {
  characterIds: string[];
  onClose: () => void;
  onDone?: (count: number) => void;
}) {
  const { stories, playerCharacters, vaultCharacters } = useStoryEngine();
  const chosen = playerCharacters.filter((character) => characterIds.includes(character.id));
  const blocked = chosen
    .map((character) => ({ character, reason: characterVaultBlocker(character.id, stories) }))
    .filter((entry): entry is { character: (typeof chosen)[number]; reason: string } => Boolean(entry.reason));
  const movable = chosen.filter((character) => !blocked.some((entry) => entry.character.id === character.id));
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const run = async () => {
    setBusy(true);
    setError(null);
    try {
      const count = await vaultCharacters(
        movable.map((character) => character.id),
        (done, total) => setProgress(`Uploading and checking ${done} of ${total}…`),
      );
      onDone?.(count);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't move to the Vault.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <DialogShell title="Move to the Vault" onClose={busy ? () => undefined : onClose}>
      <div className="text-sm font-semibold text-ink">
        {movable.length === 1 ? movable[0]!.name : `${movable.length} character${movable.length === 1 ? "" : "s"}`}
      </div>
      <p className="text-[12px] leading-relaxed text-ink-muted">{VAULT_EXPLAINER}</p>
      {blocked.length ? (
        <div className="space-y-1 rounded-[10px] border border-amber-400/30 bg-amber-400/10 p-3 text-[12px] text-amber-100">
          {blocked.map(({ character, reason }) => (
            <div key={character.id}>
              <span className="font-semibold">{character.name}</span> stays: {reason}
            </div>
          ))}
        </div>
      ) : null}
      {busy && progress ? <div className="text-[12px] text-ink-muted">{progress} Keep StoryEngine open until it's done.</div> : null}
      {error ? <div className="rounded-[8px] border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-[12px] text-rose-200">{error}</div> : null}
      <div className="flex justify-end gap-2">
        <Button variant="ghost" size="sm" onClick={onClose} disabled={busy}>
          Cancel
        </Button>
        <Button size="sm" onClick={() => void run()} disabled={busy || !movable.length}>
          {busy ? "Moving…" : "Move to Vault"}
        </Button>
      </div>
    </DialogShell>
  );
}
