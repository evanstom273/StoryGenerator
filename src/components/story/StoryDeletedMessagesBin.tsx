import { useCallback, useEffect, useState } from "react";
import type { DeletedStoryMessage } from "../../types/models";
import { useStoryEngine } from "../../app/providers/StoryEngineProvider";
import { formatDateTime } from "../../lib/dates";
import { DELETED_MESSAGE_RETENTION_DAYS, describeDeletedMessageSpeaker } from "../../lib/messageBin";
import { Button } from "../ui/Button";

/** Story settings list of deleted messages that can be put back or removed for good. */
export function StoryDeletedMessagesBin({
  storyId,
  onNotice,
  onError,
}: {
  storyId: string;
  onNotice: (message: string) => void;
  onError: (message: string | null) => void;
}) {
  const { listDeletedMessages, restoreDeletedMessage, permanentlyDeleteMessage, messages } = useStoryEngine();
  const [records, setRecords] = useState<DeletedStoryMessage[] | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setRecords(await listDeletedMessages(storyId));
  }, [listDeletedMessages, storyId]);

  // Messages change when something is deleted or restored elsewhere (e.g. the Undo toast).
  useEffect(() => {
    void refresh().catch(() => setRecords([]));
  }, [refresh, messages.length]);

  async function restore(record: DeletedStoryMessage) {
    setBusyId(record.id);
    onError(null);
    try {
      await restoreDeletedMessage(record.id);
      onNotice("Message restored to its original place in the story.");
      await refresh();
    } catch (error) {
      onError(error instanceof Error ? error.message : "Unable to restore the message.");
    } finally {
      setBusyId(null);
    }
  }

  async function removeForGood(record: DeletedStoryMessage) {
    if (!window.confirm("Delete this message for good? It can't be restored afterwards.")) return;
    setBusyId(record.id);
    onError(null);
    try {
      await permanentlyDeleteMessage(record.id);
      await refresh();
    } catch (error) {
      onError(error instanceof Error ? error.message : "Unable to delete the message.");
    } finally {
      setBusyId(null);
    }
  }

  if (!records) {
    return <p className="text-sm text-ink-muted">Loading…</p>;
  }

  return (
    <div className="space-y-3">
      <p className="text-xs leading-5 text-ink-muted">
        Deleted messages are kept here for {DELETED_MESSAGE_RETENTION_DAYS} days. Restoring puts a message back exactly
        where it was.
      </p>
      {records.length ? (
        <ul className="max-h-96 space-y-2 overflow-y-auto pr-1">
          {records.map((record) => (
            <li key={record.id} className="rounded-[10px] border border-divider/[0.45] bg-panel-muted/40 px-3.5 py-3">
              <div className="flex items-baseline justify-between gap-3">
                <span className="text-xs font-semibold text-accent-soft">
                  {describeDeletedMessageSpeaker(record.message)}
                </span>
                <span className="shrink-0 text-[11px] text-ink-muted">Deleted {formatDateTime(record.deletedAt)}</span>
              </div>
              <p className="mt-1.5 overflow-hidden whitespace-pre-wrap text-xs leading-5 text-ink-soft [display:-webkit-box] [-webkit-box-orient:vertical] [-webkit-line-clamp:4]">
                {record.message.content}
              </p>
              <div className="mt-2.5 flex gap-2">
                <Button type="button" size="sm" disabled={busyId !== null} onClick={() => void restore(record)}>
                  {busyId === record.id ? "Working…" : "Restore"}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={busyId !== null}
                  onClick={() => void removeForGood(record)}
                >
                  Delete for good
                </Button>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-ink-muted">Nothing deleted from this story recently.</p>
      )}
    </div>
  );
}
