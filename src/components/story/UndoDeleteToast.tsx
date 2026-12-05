import { useEffect, useState } from "react";

const VISIBLE_MS = 10_000;

/** "Message deleted · Undo" shown briefly after a delete; the bin keeps it afterwards. */
export function UndoDeleteToast({
  deletionKey,
  onUndo,
  onDismiss,
}: {
  /** Changes for each new deletion so the timer restarts. */
  deletionKey: string;
  onUndo: () => Promise<void>;
  onDismiss: () => void;
}) {
  const [undoing, setUndoing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setError(null);
    const timer = window.setTimeout(onDismiss, VISIBLE_MS);
    return () => window.clearTimeout(timer);
  }, [deletionKey, onDismiss]);

  async function undo() {
    setUndoing(true);
    setError(null);
    try {
      await onUndo();
      onDismiss();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Unable to restore the message.");
    } finally {
      setUndoing(false);
    }
  }

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-24 z-[60] flex justify-center px-4 lg:left-[266px]">
      <div
        role="status"
        className="pointer-events-auto flex max-w-md items-center gap-3 rounded-[12px] border border-divider bg-app-elevated px-4 py-3 text-sm text-ink shadow-hero"
      >
        <span className="min-w-0">
          {error ?? "Message deleted. It's also kept in Story settings → Recently deleted."}
        </span>
        <button
          type="button"
          disabled={undoing}
          onClick={() => void undo()}
          className="shrink-0 rounded-[8px] border border-accent/40 bg-accent/[0.12] px-3 py-1.5 text-xs font-semibold text-accent-soft transition hover:bg-accent/[0.2] disabled:opacity-60"
        >
          {undoing ? "Restoring…" : "Undo"}
        </button>
        <button
          type="button"
          aria-label="Dismiss"
          onClick={onDismiss}
          className="shrink-0 text-ink-muted transition hover:text-ink"
        >
          ×
        </button>
      </div>
    </div>
  );
}
