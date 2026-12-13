import { useState } from "react";
import { Button } from "../ui/Button";
import { Badge } from "../ui/Badge";
import { cn } from "../../utils/cn";
import { createEntityId } from "../../lib/ids";
import type { StoryIndexLocation, StoryIndexRoom } from "../../types/models";

const inputClass =
  "w-full rounded-[6px] border border-divider/60 bg-panel px-2 py-1.5 text-[12px] text-ink placeholder:text-ink-muted/70 focus:border-accent focus:outline-none focus:ring-1 focus:ring-accent";

type RoomDraft = { id?: string; name: string; aliases: string; owner: string; description: string };

function RemovableList({ title, items, disabled, onRemove }: { title: string; items: string[]; disabled: boolean; onRemove: (index: number) => void }) {
  if (!items.length) return null;
  return (
    <div className="space-y-1 pt-1">
      <div className="text-[10px] font-semibold uppercase tracking-wider text-ink-muted">{title}:</div>
      <ul className="space-y-0.5 text-[11px] text-ink/80">
        {items.map((text, index) => (
          <li key={index} className="flex items-start gap-1.5">
            <span aria-hidden className="mt-[7px] h-1 w-1 shrink-0 rounded-full bg-ink/50" />
            <span className="min-w-0 flex-1">{text}</span>
            <button
              type="button"
              disabled={disabled}
              aria-label={`Remove: ${text}`}
              title="Remove"
              onClick={() => onRemove(index)}
              className="-my-0.5 shrink-0 rounded px-1.5 text-[12px] leading-5 text-ink-muted/70 transition hover:bg-rose-500/10 hover:text-rose-300 disabled:opacity-40"
            >
              ×
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * The rooms and areas inside a place (the kitchen, Jamie's bedroom, the cafeteria),
 * each with whose it is and the notable moments that happened there. Rooms you
 * add or edit are pinned: the indexer keeps your wording and only adds moments.
 */
export function PlaceRooms({
  place,
  saving,
  onChange,
}: {
  place: StoryIndexLocation;
  saving: boolean;
  onChange: (next: StoryIndexLocation) => Promise<boolean>;
}) {
  const rooms = place.rooms ?? [];
  const [openIds, setOpenIds] = useState<Set<string>>(() => new Set());
  const [draft, setDraft] = useState<RoomDraft | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const saveRooms = (next: StoryIndexRoom[]) => onChange({ ...place, rooms: next });
  const updateRoom = (id: string, patch: (room: StoryIndexRoom) => StoryIndexRoom) => saveRooms(rooms.map((room) => (room.id === id ? patch(room) : room)));

  const saveDraft = async () => {
    if (!draft?.name.trim()) return;
    const name = draft.name.trim();
    const existing = draft.id ? rooms.find((room) => room.id === draft.id) : undefined;
    const room: StoryIndexRoom = {
      id: existing?.id ?? createEntityId("room"),
      name,
      aliases: Array.from(new Set(draft.aliases.split(",").map((alias) => alias.trim()).filter((alias) => alias && alias.toLowerCase() !== name.toLowerCase()))),
      description: draft.description.trim(),
      ...(draft.owner.trim() ? { owner: draft.owner.trim() } : {}),
      moments: existing?.moments ?? [],
      developments: existing?.developments ?? [],
      provenance: existing?.provenance ?? [],
      pinned: true,
      updatedAt: new Date().toISOString(),
    };
    const ok = await saveRooms(existing ? rooms.map((candidate) => (candidate.id === existing.id ? room : candidate)) : [...rooms, room]);
    if (ok) setDraft(null);
  };

  const form = () =>
    draft && (
      <div className="space-y-2 rounded-[8px] border border-divider/40 bg-panel-muted/20 p-2.5">
        <div className="grid grid-cols-[1fr_auto] gap-2">
          <label className="block space-y-1">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-ink-muted">Room or area</span>
            <input autoFocus className={inputClass} value={draft.name} placeholder="Jamie's bedroom" onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
          </label>
          <label className="block space-y-1">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-ink-muted">Whose</span>
            <input className={cn(inputClass, "w-28")} value={draft.owner} placeholder="Jamie" onChange={(e) => setDraft({ ...draft, owner: e.target.value })} />
          </label>
        </div>
        <label className="block space-y-1">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-ink-muted">Also called</span>
          <input className={inputClass} value={draft.aliases} placeholder="the attic room" onChange={(e) => setDraft({ ...draft, aliases: e.target.value })} />
        </label>
        <label className="block space-y-1">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-ink-muted">Details</span>
          <textarea className={cn(inputClass, "min-h-[48px]")} value={draft.description} placeholder="Top floor, next to Jake and Amy's room" onChange={(e) => setDraft({ ...draft, description: e.target.value })} />
        </label>
        <div className="flex justify-end gap-2">
          <Button type="button" size="sm" variant="ghost" disabled={saving} onClick={() => setDraft(null)}>
            Cancel
          </Button>
          <Button type="button" size="sm" disabled={saving || !draft.name.trim()} onClick={() => void saveDraft()}>
            {saving ? "Saving…" : "Save room"}
          </Button>
        </div>
      </div>
    );

  return (
    <div className="space-y-1.5 pt-1 border-t border-divider/[0.15]">
      <RemovableList
        title="Moments here"
        items={place.moments ?? []}
        disabled={saving}
        onRemove={(index) => void onChange({ ...place, moments: (place.moments ?? []).filter((_, i) => i !== index) })}
      />
      <div className="flex items-center justify-between gap-2 pt-1">
        <div className="text-[10px] font-semibold uppercase tracking-wider text-ink-muted">Rooms and areas ({rooms.length}):</div>
        {rooms.length ? (
          <button
            type="button"
            disabled={saving}
            aria-pressed={Boolean(place.roomsLocked)}
            onClick={() => void onChange({ ...place, roomsLocked: !place.roomsLocked })}
            className={cn(
              "rounded-full border px-2.5 py-0.5 text-[10px] font-semibold transition disabled:opacity-50",
              place.roomsLocked ? "border-accent/60 bg-accent/20 text-ink" : "border-divider/60 text-ink-muted hover:text-ink",
            )}
          >
            {place.roomsLocked ? "🔒 Layout locked" : "Lock layout"}
          </button>
        ) : null}
      </div>
      {place.roomsLocked ? (
        <div className="text-[10px] leading-snug text-ink-muted">A full rebuild keeps exactly these rooms and your wording; moments are re-found. Normal updates can still add rooms.</div>
      ) : null}
      {rooms.map((room) => {
        const open = openIds.has(room.id);
        if (draft?.id === room.id) return <div key={room.id}>{form()}</div>;
        return (
          <div key={room.id} className="rounded-[8px] border border-divider/30 bg-panel-muted/10">
            <button
              type="button"
              aria-expanded={open}
              onClick={() =>
                setOpenIds((prev) => {
                  const next = new Set(prev);
                  if (next.has(room.id)) next.delete(room.id);
                  else next.add(room.id);
                  return next;
                })
              }
              className="flex w-full items-center justify-between gap-2 px-2.5 py-2 text-left"
            >
              <span className="flex min-w-0 flex-wrap items-center gap-1.5">
                <span className="font-semibold text-ink text-[12px]">{room.name}</span>
                {room.owner ? <Badge variant="neutral">{room.owner}'s</Badge> : null}
                {room.pinned ? <Badge variant="accent">pinned</Badge> : null}
                {room.moments.length ? <span className="text-[10px] text-ink-muted">{room.moments.length} moment{room.moments.length === 1 ? "" : "s"}</span> : null}
              </span>
              <span className={cn("shrink-0 text-[10px] text-ink-muted transition-transform", open ? "rotate-0" : "-rotate-90")}>▼</span>
            </button>
            {open ? (
              <div className="space-y-1 border-t border-divider/[0.15] px-2.5 pb-2.5 pt-1.5">
                {room.aliases.length ? (
                  <div className="text-[11px] text-ink-muted">
                    <span className="text-ink/60">Also called:</span> {room.aliases.join(", ")}
                  </div>
                ) : null}
                {room.description ? <div className="text-[11px] leading-relaxed text-ink/90">{room.description}</div> : null}
                <RemovableList title="Moments here" items={room.moments} disabled={saving} onRemove={(index) => void updateRoom(room.id, (r) => ({ ...r, moments: r.moments.filter((_, i) => i !== index) }))} />
                <RemovableList title="Changes" items={room.developments} disabled={saving} onRemove={(index) => void updateRoom(room.id, (r) => ({ ...r, developments: r.developments.filter((_, i) => i !== index) }))} />
                <div className="flex flex-wrap items-center gap-1.5 pt-1">
                  <span className="text-[10px] text-ink-muted">{room.provenance.length ? `${room.provenance.length} source message${room.provenance.length === 1 ? "" : "s"}` : "Added by you"}</span>
                  <div className="ml-auto flex flex-wrap gap-1.5">
                    {room.pinned && room.provenance.length ? (
                      <Button type="button" size="sm" variant="ghost" disabled={saving} onClick={() => void updateRoom(room.id, (r) => ({ ...r, pinned: false }))}>
                        Unpin
                      </Button>
                    ) : null}
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      disabled={saving}
                      onClick={() => setDraft({ id: room.id, name: room.name, aliases: room.aliases.join(", "), owner: room.owner ?? "", description: room.description })}
                    >
                      Edit
                    </Button>
                    {confirmDeleteId === room.id ? (
                      <>
                        <Button
                          type="button"
                          size="sm"
                          className="bg-rose-600 hover:bg-rose-500 text-[#fff]"
                          disabled={saving}
                          onClick={() => {
                            setConfirmDeleteId(null);
                            void saveRooms(rooms.filter((r) => r.id !== room.id));
                          }}
                        >
                          Delete
                        </Button>
                        <Button type="button" size="sm" variant="ghost" onClick={() => setConfirmDeleteId(null)}>
                          Keep
                        </Button>
                      </>
                    ) : (
                      <Button type="button" size="sm" variant="ghost" className="text-rose-400 hover:text-rose-300" disabled={saving} onClick={() => setConfirmDeleteId(room.id)}>
                        Delete
                      </Button>
                    )}
                  </div>
                </div>
              </div>
            ) : null}
          </div>
        );
      })}
      {draft && !draft.id ? (
        form()
      ) : (
        <button
          type="button"
          disabled={Boolean(draft) || saving}
          onClick={() => setDraft({ name: "", aliases: "", owner: "", description: "" })}
          className="text-[11px] font-medium text-accent-soft transition-colors hover:text-accent disabled:opacity-50"
        >
          + Add a room or area
        </button>
      )}
    </div>
  );
}
