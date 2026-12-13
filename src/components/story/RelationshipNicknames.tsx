import { useState } from "react";

/** "What they call each other" on a relationship record: remove a line with ×, add one by typing. */
export function RelationshipNicknames({ nicknames, onSave }: { nicknames: string[]; onSave: (nicknames: string[]) => Promise<void> }) {
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);

  const save = async (next: string[]) => {
    setSaving(true);
    try {
      await onSave(next);
    } finally {
      setSaving(false);
    }
  };

  const add = async () => {
    const value = draft.trim();
    if (!value || nicknames.some((n) => n.toLowerCase() === value.toLowerCase())) return;
    await save([...nicknames, value]);
    setDraft("");
  };

  return (
    <div className="space-y-1 pt-1 border-t border-divider/[0.15]">
      <div className="text-[10px] font-semibold uppercase tracking-wider text-ink-muted">What they call each other:</div>
      {nicknames.length ? (
        <ul className="space-y-0.5 text-[11px] text-ink/80">
          {nicknames.map((name, index) => (
            <li key={`${name}-${index}`} className="flex items-start gap-1.5">
              <span aria-hidden className="mt-[7px] h-1 w-1 shrink-0 rounded-full bg-ink/50" />
              <span className="min-w-0 flex-1">{name}</span>
              <button
                type="button"
                disabled={saving}
                aria-label={`Remove: ${name}`}
                onClick={() => void save(nicknames.filter((_, i) => i !== index))}
                className="-my-0.5 shrink-0 rounded px-1.5 text-[12px] leading-5 text-ink-muted/70 transition hover:bg-rose-500/10 hover:text-rose-300 disabled:opacity-40"
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      <form
        className="flex gap-1.5"
        onSubmit={(event) => {
          event.preventDefault();
          void add();
        }}
      >
        <input
          className="h-7 min-w-0 flex-1 rounded-[6px] border border-divider/60 bg-panel px-2 text-[11px] text-ink placeholder:text-ink-muted/60 focus:border-accent focus:outline-none"
          placeholder={'e.g. Jamie calls Ellie "El"'}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
        />
        <button
          type="submit"
          disabled={saving || !draft.trim()}
          className="h-7 shrink-0 rounded-[6px] px-2 text-[11px] font-medium text-accent-soft transition hover:text-accent disabled:opacity-40"
        >
          Add
        </button>
      </form>
    </div>
  );
}
