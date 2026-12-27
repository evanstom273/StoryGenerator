import { useEffect, useMemo, useRef, useState } from "react";
import { useStoryEngine } from "../../app/providers/StoryEngineProvider";
import { DRAWER_PANEL_CLASS, OVERLAY_BACKDROP_CLASS } from "../../app/ui/motion";
import { createEntityId } from "../../lib/ids";
import { chatLabel, chatsFor, findChat, orderTexts, phoneNames, phoneTurnText, renamePhoneChats, samePerson, transcriptLocator } from "../../lib/storySystems";
import type { PlayerCharacter, StoryIndexPhoneChat } from "../../types/models";
import { cn } from "../../utils/cn";
import { Button } from "../ui/Button";

interface Props {
  open: boolean;
  onClose: () => void;
  storyId: string;
  /** What the scenes call the player character ("Jamie"). */
  playerName: string;
  playerCharacter?: Pick<PlayerCharacter, "id" | "name" | "aliases"> | null;
  /** Posts the text as a story turn ("Jamie texts Mac: …") and gets the story's reply. */
  onSendText: (turnText: string) => void;
  sendDisabled?: boolean;
}

/**
 * Experimental phone: every character's texts and group chats, found by the indexer.
 * You can read anyone's phone; the player's own phone can send texts, which go into
 * the story as a turn.
 */
export function StoryPhoneDrawer({ open, onClose, storyId, playerName, playerCharacter, onSendText, sendDisabled }: Props) {
  const { storyIndexes, saveStoryIndexEntries, syncStoryPhone, messages: allMessages } = useStoryEngine();
  const { position, locate } = useMemo(() => {
    const transcript = allMessages.filter((m) => m.storyId === storyId).sort((a, b) => a.timestamp.localeCompare(b.timestamp));
    return { position: new Map(transcript.map((m, at) => [m.id, at] as const)), locate: transcriptLocator(transcript) };
  }, [allMessages, storyId]);

  // Opening the phone tidies it (story order, texts whose turn was deleted) without an AI call.
  useEffect(() => {
    if (open) void syncStoryPhone(storyId, { extract: false });
  }, [open, storyId, syncStoryPhone]);
  const index = useMemo(() => storyIndexes.find((i) => i.storyId === storyId) ?? null, [storyIndexes, storyId]);
  // Texts are kept under full names; the player is still shown by the name the scenes use.
  const { me, resolve } = useMemo(
    () => phoneNames(index?.characters ?? [], { id: playerCharacter?.id, names: [playerCharacter?.name, playerName, ...(playerCharacter?.aliases ?? [])] }),
    [index, playerCharacter, playerName],
  );
  const chats = useMemo(() => renamePhoneChats(index?.phone ?? [], resolve), [index, resolve]);
  const show = (name: string) => (name === me ? playerName : name);
  const labelFor = (c: StoryIndexPhoneChat, viewer: string) => {
    const others = c.members.filter((m) => !samePerson(m, viewer));
    return chatLabel({ ...c, members: (others.length ? others : c.members).map(show) });
  };
  const [owner, setOwner] = useState(me);
  const [chatId, setChatId] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [newTo, setNewTo] = useState<string[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const sendingRef = useRef(false);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const original = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = original;
    };
  }, [open]);

  useEffect(() => setOwner(me), [me]);

  const owners = useMemo(() => {
    const names: string[] = [me];
    for (const chat of chats) for (const member of chat.members) if (!names.some((n) => samePerson(n, member))) names.push(member);
    return names;
  }, [chats, me]);

  const people = useMemo(() => {
    const names = new Set<string>();
    for (const c of index?.characters ?? []) if (!samePerson(c.canonicalName, me)) names.add(c.canonicalName);
    return Array.from(names).sort();
  }, [index, me]);

  const ownerChats = chatsFor(chats, owner);
  const chat = chatId ? chats.find((c) => c.id === chatId) ?? null : null;
  const isPlayerPhone = samePerson(owner, me);
  const texts = chat ? orderTexts(chat.messages, position, locate) : [];

  useEffect(() => {
    if (chat) requestAnimationFrame(() => endRef.current?.scrollIntoView({ block: "end" }));
  }, [chat?.messages.length, chatId, open]);

  const send = async () => {
    const body = draft.trim();
    if (!body || sendDisabled || sendingRef.current) return;
    sendingRef.current = true;
    try {
      await sendNow(body);
    } finally {
      sendingRef.current = false;
    }
  };

  const sendNow = async (body: string) => {
    setError(null);
    let target = chat;
    const next: StoryIndexPhoneChat[] = chats.map((c) => ({ ...c, messages: [...c.messages] }));
    if (!target && newTo?.length) {
      const members = [me, ...newTo];
      target = findChat(next, { members }) ?? null;
      if (!target) {
        target = {
          id: createEntityId("chat"),
          name: "",
          aliases: [],
          members,
          isGroup: members.length > 2,
          messages: [],
          developments: [],
          provenance: [],
          updatedAt: new Date().toISOString(),
        };
        next.push(target);
      }
    }
    if (!target) return;
    const at = next.findIndex((c) => c.id === target!.id);
    const updated: StoryIndexPhoneChat = {
      ...next[at]!,
      messages: [...next[at]!.messages, { id: createEntityId("text"), from: me, text: body, sentByPlayer: true }],
      updatedAt: new Date().toISOString(),
    };
    next[at] = updated;
    try {
      await saveStoryIndexEntries(storyId, { phone: next });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't save the text.");
      return;
    }
    onSendText(phoneTurnText(playerName, updated, body, me));
    setDraft("");
    setNewTo(null);
    setChatId(updated.id);
    onClose();
  };

  const header = chat ? labelFor(chat, owner) : newTo ? "New message" : `${isPlayerPhone ? "Your" : `${owner}'s`} phone`;

  return (
    <div
      className={cn(OVERLAY_BACKDROP_CLASS, "fixed inset-x-0 bottom-0 top-14 z-[70] flex justify-end lg:inset-0", open ? "pointer-events-auto opacity-100" : "pointer-events-none opacity-0")}
      aria-hidden={!open}
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Phone"
        className={cn(DRAWER_PANEL_CLASS, "flex h-full w-full max-w-md flex-col overflow-hidden bg-app-elevated shadow-hero", open ? "translate-x-0" : "translate-x-full")}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex shrink-0 items-center gap-2 border-b border-divider bg-app/95 px-4 py-3 backdrop-blur">
          {chat || newTo ? (
            <button
              type="button"
              aria-label="Back"
              onClick={() => {
                setChatId(null);
                setNewTo(null);
              }}
              className="rounded-[6px] px-2 py-1 text-lg leading-none text-ink-muted hover:bg-panel-muted hover:text-ink"
            >
              ‹
            </button>
          ) : null}
          <div className="min-w-0 flex-1">
            <div className="text-[9px] font-bold uppercase tracking-[0.22em] text-accent-soft">Phone · experimental</div>
            <div className="mt-0.5 truncate text-lg font-bold text-ink">{header}</div>
            {chat?.isGroup ? <div className="truncate text-[11px] text-ink-muted">{chat.members.map((m) => m.split(" ")[0]).join(", ")}</div> : null}
          </div>
          <Button variant="ghost" onClick={onClose}>
            Close
          </Button>
        </div>

        {!chat && !newTo ? (
          <div className="flex shrink-0 gap-1.5 overflow-x-auto border-b border-divider/40 px-4 py-2.5">
            {owners.map((name) => (
              <button
                key={name}
                type="button"
                onClick={() => setOwner(name)}
                className={cn(
                  "shrink-0 rounded-full border px-3 py-1 text-[12px] transition",
                  samePerson(name, owner) ? "border-accent/60 bg-accent/20 text-ink" : "border-divider/60 text-ink-muted hover:text-ink",
                )}
              >
                {samePerson(name, me) ? `${playerName} (you)` : name}
              </button>
            ))}
          </div>
        ) : null}

        <div className="flex-1 overflow-y-auto overscroll-contain">
          {error ? <div className="m-3 rounded-[10px] border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-[12px] text-rose-200">{error}</div> : null}

          {newTo ? (
            <div className="space-y-2 p-4">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted">To</div>
              <div className="flex flex-wrap gap-1.5">
                {people.map((name) => {
                  const picked = newTo.includes(name);
                  return (
                    <button
                      key={name}
                      type="button"
                      onClick={() => setNewTo(picked ? newTo.filter((n) => n !== name) : [...newTo, name])}
                      className={cn("rounded-full border px-3 py-1 text-[12px] transition", picked ? "border-accent/60 bg-accent/20 text-ink" : "border-divider/60 text-ink-muted hover:text-ink")}
                    >
                      {name}
                    </button>
                  );
                })}
                {!people.length ? <div className="text-[12px] text-ink-muted">No characters in the index yet.</div> : null}
              </div>
              {newTo.length > 1 ? <div className="text-[11px] text-ink-muted">That makes a group chat.</div> : null}
            </div>
          ) : chat ? (
            <div className="space-y-1.5 px-3 py-4">
              {texts.map((message, at) => {
                const mine = samePerson(message.from, owner);
                const showName = chat.isGroup && !mine && texts[at - 1]?.from !== message.from;
                const chapterBreak = message.chapter && texts[at - 1]?.chapter !== message.chapter;
                return (
                  <div key={message.id}>
                    {chapterBreak ? <div className="py-2 text-center text-[10px] uppercase tracking-wider text-ink-muted/70">{message.chapter}</div> : null}
                    <div className={cn("flex flex-col", mine ? "items-end" : "items-start")}>
                      {showName ? <span className="mb-0.5 ml-2 text-[10px] text-ink-muted">{show(message.from).split(" ")[0]}</span> : null}
                      <div
                        className={cn(
                          "max-w-[80%] whitespace-pre-wrap break-words rounded-[16px] px-3 py-1.5 text-[13px] leading-snug",
                          mine ? "rounded-br-[5px] bg-accent text-accent-foreground" : "rounded-bl-[5px] border border-divider/60 bg-panel-muted text-ink",
                          message.sentByPlayer && "opacity-80",
                        )}
                      >
                        {message.text}
                      </div>
                      {message.sentByPlayer ? <span className="mr-1 mt-0.5 text-[9px] text-ink-muted">sent</span> : null}
                    </div>
                  </div>
                );
              })}
              <div ref={endRef} />
            </div>
          ) : (
            <div className="divide-y divide-divider/25">
              {ownerChats.map((c) => {
                const ordered = orderTexts(c.messages, position, locate);
                const last = ordered[ordered.length - 1];
                return (
                  <button key={c.id} type="button" onClick={() => setChatId(c.id)} className="flex w-full items-center gap-3 px-4 py-3 text-left transition hover:bg-panel-muted/20">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-accent/20 text-[13px] font-semibold text-ink">
                      {c.isGroup ? "👥" : labelFor(c, owner).slice(0, 1).toUpperCase()}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13px] font-semibold text-ink">{labelFor(c, owner)}</span>
                      {last ? (
                        <span className="block truncate text-[12px] text-ink-muted">
                          {samePerson(last.from, owner) ? "You" : c.isGroup ? show(last.from).split(" ")[0] : ""}
                          {samePerson(last.from, owner) || c.isGroup ? ": " : ""}
                          {last.text}
                        </span>
                      ) : null}
                    </span>
                  </button>
                );
              })}
              {!ownerChats.length ? (
                <div className="px-6 py-10 text-center text-[12px] leading-relaxed text-ink-muted">
                  No texts yet. When characters text each other in the story, the chats show up here after the next index update.
                </div>
              ) : null}
            </div>
          )}
        </div>

        {isPlayerPhone && (chat || newTo) ? (
          <div className="flex shrink-0 items-end gap-2 border-t border-divider/40 bg-app/95 px-3 py-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))]">
            <textarea
              rows={1}
              value={draft}
              placeholder={newTo && !newTo.length ? "Pick who to text first" : "Text message"}
              disabled={Boolean(newTo && !newTo.length)}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void send();
                }
              }}
              className="max-h-28 min-h-[38px] flex-1 resize-none rounded-[19px] border border-divider/60 bg-panel px-3.5 py-2 text-[13px] text-ink placeholder:text-ink-muted/60 focus:border-accent focus:outline-none"
            />
            <Button size="sm" disabled={!draft.trim() || sendDisabled || Boolean(newTo && !newTo.length)} onClick={() => void send()}>
              Send
            </Button>
          </div>
        ) : null}
        {isPlayerPhone && !chat && !newTo ? (
          <div className="shrink-0 border-t border-divider/40 px-4 py-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))]">
            <Button size="sm" variant="secondary" onClick={() => setNewTo([])}>
              New message
            </Button>
          </div>
        ) : null}
        {!isPlayerPhone && chat ? (
          <div className="shrink-0 border-t border-divider/40 px-4 py-2 text-center text-[11px] text-ink-muted">
            Reading {owner}'s phone. Only {chat.isGroup ? "the people in this chat" : "these two"} know what's in it.
          </div>
        ) : null}
      </div>
    </div>
  );
}
