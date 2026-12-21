import { useCallback, useEffect, useState } from "react";
import { useStoryEngine } from "../../app/providers/StoryEngineProvider";
import { describeSetup, duplicateSetupTemplate, emptySetup, findSetupConflicts, mergeSetup, setupSections } from "../../lib/setupTemplates";
import type { QuickSetupDraft } from "../../lib/storyQuickSetup";
import { isQuickSetupEmpty } from "../../lib/storyQuickSetup";
import type { SetupTemplate } from "../../types/models";
import { Field, TextAreaInput } from "../forms/Fields";
import { Button } from "../ui/Button";
import { Panel } from "../ui/Panel";
import { SetupEditor } from "./SetupEditor";
import { MergeSetupDialog, SetupTemplateEditor, type TemplateEditorInit } from "./SetupTemplates";

/**
 * New-story quick setup. Start from saved templates (several can be combined), a note the
 * AI reads, or by hand; everything stays editable until the story is created. Templates are
 * copied in, so changes here never touch them unless saved back.
 */
export function QuickSetupPanel(props: {
  note: string;
  onNoteChange: (note: string) => void;
  draft: QuickSetupDraft | null;
  onDraftChange: (draft: QuickSetupDraft | null) => void;
  /** Reads the note with the AI (no side effects). */
  readNote: (note: string) => Promise<QuickSetupDraft>;
  /** The note was read into the setup, so creating the story needn't read it again. */
  onNoteRead: (note: string) => void;
  playerName: string;
  disabled?: boolean;
}) {
  const { note, onNoteChange, draft, onDraftChange, readNote, onNoteRead, playerName, disabled } = props;
  const { listSetupTemplates, saveSetupTemplate, deleteSetupTemplate } = useStoryEngine();
  const [templates, setTemplates] = useState<SetupTemplate[]>([]);
  const [manage, setManage] = useState(false);
  const [merging, setMerging] = useState<{ title: string; incoming: QuickSetupDraft; pick: boolean; note?: string } | null>(null);
  const [editor, setEditor] = useState<TemplateEditorInit | null>(null);
  const [isReading, setIsReading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(() => {
    listSetupTemplates().then(setTemplates).catch(() => setTemplates([]));
  }, [listSetupTemplates]);
  useEffect(refresh, [refresh]);

  const current = draft ?? emptySetup();

  async function read() {
    setIsReading(true);
    setError(null);
    setMessage(null);
    try {
      const found = await readNote(note);
      if (isQuickSetupEmpty(found)) {
        setMessage("Nothing to set up in that note.");
        onNoteRead(note);
      } else if (draft && findSetupConflicts(draft, found).length) {
        setMerging({ title: "Add from the note", incoming: found, pick: false, note });
      } else {
        onDraftChange(draft ? mergeSetup(draft, found).setup : found);
        onNoteRead(note);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't read the setup.");
    } finally {
      setIsReading(false);
    }
  }

  const hasSetup = Boolean(draft && setupSections(draft).length);

  return (
    <Panel variant="flat" className="border-dashed border-white/12 bg-white/[0.03]" padding="lg">
      <div className="text-xs font-semibold uppercase tracking-[0.22em] text-accent-soft">Quick setup</div>
      <div className="mt-4 space-y-4">
        <div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] font-bold uppercase tracking-[0.2em] text-ink-muted">Templates</span>
            <span className="flex gap-3">
              <button type="button" className="text-[11px] text-accent-soft hover:underline" onClick={() => setEditor({ title: "New template", setup: emptySetup() })}>
                New template
              </button>
              {templates.length ? (
                <button type="button" className="text-[11px] text-accent-soft hover:underline" onClick={() => setManage((v) => !v)}>
                  {manage ? "Done" : "Manage"}
                </button>
              ) : null}
            </span>
          </div>
          {!templates.length ? (
            <p className="mt-2 text-xs text-ink-muted">No templates yet. Save a setup as one to reuse its places, belongings and money in other stories.</p>
          ) : manage ? (
            <ul className="mt-2 space-y-1.5">
              {templates.map((template) => (
                <li key={template.id} className="flex flex-wrap items-center justify-between gap-2 rounded-[8px] border border-divider/40 px-2.5 py-1.5 text-sm">
                  <span className="min-w-0">
                    <span className="text-ink">{template.name}</span>
                    <span className="block text-xs text-ink-muted">{template.description || describeSetup(template.setup)}</span>
                  </span>
                  <span className="flex gap-3 text-[11px]">
                    <button type="button" className="text-accent-soft hover:underline" onClick={() => setEditor({ title: "Edit template", template, setup: template.setup })}>
                      Edit
                    </button>
                    <button
                      type="button"
                      className="text-accent-soft hover:underline"
                      onClick={() =>
                        void saveSetupTemplate(duplicateSetupTemplate(template, templates.map((t) => t.name))).then(refresh)
                      }
                    >
                      Duplicate
                    </button>
                    <button
                      type="button"
                      className="text-ink-muted hover:text-rose-200"
                      onClick={() => {
                        if (window.confirm(`Delete "${template.name}"? Stories made with it keep their setup.`)) void deleteSetupTemplate(template.id).then(refresh);
                      }}
                    >
                      Delete
                    </button>
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <div className="mt-2 flex flex-wrap gap-2">
              {templates.map((template) => (
                <button
                  key={template.id}
                  type="button"
                  disabled={disabled}
                  title={template.description || describeSetup(template.setup)}
                  className="rounded-full border border-divider/60 px-3 py-1 text-xs text-ink hover:border-accent/60 hover:bg-accent/10"
                  onClick={() => setMerging({ title: `Add "${template.name}"`, incoming: template.setup, pick: true })}
                >
                  {template.name}
                </button>
              ))}
            </div>
          )}
        </div>

        <Field
          label="Places, belongings and money"
          hint="Optional"
          help="Write it like a note. The AI turns it into pinned places with rooms, belongings, wallets, regular payments and usual prices, and adds them to the setup below. You can change anything before the story's created."
        >
          <TextAreaInput
            value={note}
            onChange={(event) => onNoteChange(event.target.value)}
            placeholder="Jamie's flat: 1-bed in Prospect Heights, third floor, balcony, underground garage. Grey 2022 Mazda3 in the garage. $2,400 in checking, rent $1,800 a month, paid $1,950 every two weeks. Coffee at the bodega is $3.50."
            disabled={disabled || isReading}
          />
        </Field>
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="secondary" size="sm" onClick={() => void read()} disabled={disabled || isReading || !note.trim()}>
            {isReading ? "Reading…" : hasSetup ? "Add to the setup" : "Preview"}
          </Button>
          {!draft ? (
            <button type="button" className="text-xs text-accent-soft hover:underline" onClick={() => onDraftChange(emptySetup())} disabled={disabled}>
              Or set it up by hand
            </button>
          ) : null}
          {message ? <span className="text-xs text-ink-muted">{message}</span> : null}
        </div>
        {error ? <p className="text-sm text-rose-200">{error}</p> : null}

        {draft ? (
          <div className="space-y-3 border-t border-divider/30 pt-4">
            <SetupEditor setup={draft} onChange={onDraftChange} playerName={playerName} />
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="secondary"
                size="sm"
                disabled={disabled || !hasSetup}
                onClick={() => setEditor({ title: "Save as a template", setup: draft, replaceable: templates })}
              >
                Save as a template
              </Button>
              <Button
                variant="ghost"
                size="sm"
                disabled={disabled}
                onClick={() => {
                  if (!hasSetup || window.confirm("Clear the whole setup? Templates aren't affected.")) onDraftChange(null);
                }}
              >
                Clear
              </Button>
            </div>
          </div>
        ) : null}
      </div>

      {merging ? (
        <MergeSetupDialog
          title={merging.title}
          current={current}
          incoming={merging.incoming}
          pickSectionsFirst={merging.pick}
          onClose={() => setMerging(null)}
          onApply={(setup, notes) => {
            onDraftChange(setup);
            if (merging.note !== undefined) onNoteRead(merging.note);
            setMerging(null);
            setMessage(notes.join(" ") || null);
          }}
        />
      ) : null}
      {editor ? (
        <SetupTemplateEditor
          init={editor}
          playerName={playerName}
          onClose={() => setEditor(null)}
          onSaved={(saved) => {
            setEditor(null);
            refresh();
            setMessage(`Saved "${saved.name}".`);
          }}
        />
      ) : null}
    </Panel>
  );
}
