import { useMemo, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useStoryEngine } from "../../app/providers/StoryEngineProvider";
import { OVERLAY_BACKDROP_CLASS } from "../../app/ui/motion";
import {
  SETUP_SECTIONS,
  cloneSetup,
  describeSetup,
  findSetupConflicts,
  keptSetup,
  mergeSetup,
  newSetupTemplate,
  pickSections,
  setupSections,
  type ConflictChoice,
  type SetupSection,
} from "../../lib/setupTemplates";
import { isQuickSetupEmpty, type QuickSetupDraft } from "../../lib/storyQuickSetup";
import { WEEKDAYS, formatCalendarDate } from "../../lib/storySchedule";
import type { SetupTemplate } from "../../types/models";
import { cn } from "../../utils/cn";
import { Field, TextAreaInput, TextInput } from "../forms/Fields";
import { Button } from "../ui/Button";
import { Panel } from "../ui/Panel";
import { SetupEditor } from "./SetupEditor";

export function SetupModal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  return createPortal(
    <div className={cn(OVERLAY_BACKDROP_CLASS, "fixed inset-0 z-[80] flex items-start justify-center overflow-y-auto p-4 sm:items-center")}
      onClick={(event) => {
        // React events bubble through portals: don't let this close a drawer behind it.
        event.stopPropagation();
        onClose();
      }}
    >
      <Panel
        variant="flat"
        padding="lg"
        className={cn("my-4 w-full space-y-4", wide ? "max-w-2xl" : "max-w-md")}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="text-sm font-bold uppercase tracking-[0.2em] text-accent-soft">{title}</div>
        {children}
      </Panel>
    </div>,
    document.body,
  );
}

function sectionDetail(setup: QuickSetupDraft, section: SetupSection): string {
  const count = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
  if (section === "money" && setup.money) {
    const m = setup.money;
    return [count(m.wallets.length, "wallet"), m.recurring.length ? count(m.recurring.length, "payment") : "", m.prices.length ? count(m.prices.length, "price") : ""].filter(Boolean).join(", ");
  }
  if (section === "start" && setup.start) {
    return setup.start.date ? formatCalendarDate(setup.start.date, { weekday: setup.start.weekday }) : WEEKDAYS[setup.start.weekday ?? 0] ?? "";
  }
  if (section === "rpg" && setup.rpg) return setup.rpg.party.map((m) => m.name).join(", ");
  return describeSetup(pickSections(setup, [section]));
}

const CHOICE_LABEL: Record<ConflictChoice, string> = {
  current: "Keep what's here",
  new: "Use the new one",
  rooms: "Keep it, add the missing rooms",
};

/**
 * Adds a setup (a template, or a note the AI read) to what's already there: pick the
 * sections (for templates), then sort out anything that clashes. Nothing is overwritten
 * unless chosen.
 */
export function MergeSetupDialog(props: {
  title: string;
  current: QuickSetupDraft;
  incoming: QuickSetupDraft;
  pickSectionsFirst: boolean;
  onApply: (setup: QuickSetupDraft, notes: string[]) => void;
  onClose: () => void;
}) {
  const available = setupSections(props.incoming);
  const [sections, setSections] = useState<SetupSection[]>(available);
  const [choices, setChoices] = useState<Record<string, ConflictChoice>>({});
  const picked = useMemo(() => (props.pickSectionsFirst ? pickSections(props.incoming, sections) : props.incoming), [props.incoming, props.pickSectionsFirst, sections]);
  const conflicts = useMemo(() => findSetupConflicts(props.current, picked), [props.current, picked]);

  return (
    <SetupModal title={props.title} onClose={props.onClose}>
      {props.pickSectionsFirst ? (
        <div className="space-y-1.5 text-sm">
          <div className="text-xs text-ink-muted">What to bring in:</div>
          {SETUP_SECTIONS.filter((s) => available.includes(s.key)).map((section) => (
            <label key={section.key} className="flex items-center gap-2.5">
              <input
                type="checkbox"
                checked={sections.includes(section.key)}
                onChange={() => setSections((current) => (current.includes(section.key) ? current.filter((k) => k !== section.key) : [...current, section.key]))}
              />
              <span className="text-ink">{section.label}</span>
              <span className="text-xs text-ink-muted">{sectionDetail(props.incoming, section.key)}</span>
            </label>
          ))}
        </div>
      ) : null}
      {conflicts.length ? (
        <div className="space-y-3 text-sm">
          <div className="text-xs text-ink-muted">These are already in your setup:</div>
          {conflicts.map((conflict) => (
            <div key={conflict.key} className="rounded-[8px] border border-divider/40 p-2.5">
              <div className="font-semibold text-ink">{conflict.name}</div>
              <div className="text-xs text-ink-muted">{conflict.detail}</div>
              <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1">
                {conflict.choices.map((choice) => (
                  <label key={choice} className="flex items-center gap-1.5 text-xs text-ink">
                    <input
                      type="radio"
                      name={conflict.key}
                      checked={(choices[conflict.key] ?? "current") === choice}
                      onChange={() => setChoices((current) => ({ ...current, [conflict.key]: choice }))}
                    />
                    {CHOICE_LABEL[choice]}
                  </label>
                ))}
              </div>
            </div>
          ))}
        </div>
      ) : null}
      <div className="flex justify-end gap-2 pt-1">
        <Button variant="ghost" size="sm" onClick={props.onClose}>
          Cancel
        </Button>
        <Button
          size="sm"
          disabled={props.pickSectionsFirst && !sections.length}
          onClick={() => {
            const { setup, notes } = mergeSetup(props.current, picked, choices);
            props.onApply(setup, notes);
          }}
        >
          Add to the setup
        </Button>
      </div>
    </SetupModal>
  );
}

export type TemplateEditorInit = {
  title: string;
  template?: SetupTemplate;
  setup: QuickSetupDraft;
  name?: string;
  /** Saving from a story: its setups to choose between. */
  fromStory?: { storyId: string; storyTitle: string; current: QuickSetupDraft; start?: QuickSetupDraft };
  /** Saving the new story's setup: it may replace one of these instead. */
  replaceable?: SetupTemplate[];
};

/** Make, edit or save a template: name, description, an optional note for the AI to add, and the setup itself. */
export function SetupTemplateEditor({ init, playerName, onClose, onSaved }: { init: TemplateEditorInit; playerName: string; onClose: () => void; onSaved: (template: SetupTemplate) => void }) {
  const { saveSetupTemplate, listSetupTemplates, readQuickSetup } = useStoryEngine();
  const [name, setName] = useState(init.template?.name ?? init.name ?? "");
  const [description, setDescription] = useState(init.template?.description ?? "");
  const [setup, setSetup] = useState<QuickSetupDraft>(() => cloneSetup(init.setup));
  const [sourceKind, setSourceKind] = useState<"current" | "start">("current");
  const [replaceId, setReplaceId] = useState("");
  const [note, setNote] = useState("");
  const [reading, setReading] = useState(false);
  const [pendingNote, setPendingNote] = useState<QuickSetupDraft | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function readNote() {
    setReading(true);
    setError(null);
    try {
      const read = await readQuickSetup({ note, playerName, otherNames: [] });
      if (isQuickSetupEmpty(read)) setMessage("Nothing to set up in that note.");
      else if (findSetupConflicts(setup, read).length) setPendingNote(read);
      else {
        setSetup(mergeSetup(setup, read).setup);
        setNote("");
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Couldn't read the note.");
    } finally {
      setReading(false);
    }
  }

  async function save() {
    const trimmed = name.trim();
    if (!trimmed) return setError("Give the template a name.");
    const kept = keptSetup(setup);
    if (isQuickSetupEmpty(kept)) return setError("Nothing's ticked, so there's nothing to save.");
    const replacing = init.replaceable?.find((t) => t.id === replaceId);
    const id = init.template?.id ?? replacing?.id;
    const others = (await listSetupTemplates()).filter((t) => t.id !== id);
    if (others.some((t) => t.name.trim().toLowerCase() === trimmed.toLowerCase())) return setError(`You've already got a template called "${trimmed}".`);
    setSaving(true);
    setError(null);
    try {
      const source = init.fromStory ? { storyId: init.fromStory.storyId, storyTitle: init.fromStory.storyTitle, kind: sourceKind } : undefined;
      const base = init.template ?? replacing;
      const record: SetupTemplate = base
        ? { ...base, name: trimmed, description: description.trim() || undefined, setup: kept, ...(source ? { source } : {}) }
        : newSetupTemplate(trimmed, kept, { description: description.trim() || undefined, ...(source ? { source } : {}) });
      onSaved(await saveSetupTemplate(record));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Couldn't save the template.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
    <SetupModal title={init.title} onClose={onClose} wide>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Name">
          <TextInput value={name} onChange={(event) => setName(event.target.value)} placeholder="The Peralta house" autoFocus />
        </Field>
        <Field label="Description" hint="Optional">
          <TextInput value={description} onChange={(event) => setDescription(event.target.value)} placeholder="Family home in Park Slope, with the cars" />
        </Field>
      </div>

      {init.replaceable?.length && !init.template ? (
        <Field label="Save as">
          <select className="w-full rounded-[8px] border border-divider bg-panel-muted/50 px-3 py-2.5 text-sm text-ink" value={replaceId} onChange={(event) => {
            setReplaceId(event.target.value);
            const target = init.replaceable?.find((t) => t.id === event.target.value);
            if (target) {
              setName(target.name);
              setDescription(target.description ?? "");
            }
          }}>
            <option value="">A new template</option>
            {init.replaceable.map((t) => (
              <option key={t.id} value={t.id}>
                Replace "{t.name}"
              </option>
            ))}
          </select>
        </Field>
      ) : null}

      {init.fromStory?.start ? (
        <div className="flex flex-wrap gap-4 text-sm">
          {(["current", "start"] as const).map((kind) => (
            <label key={kind} className="flex items-center gap-2 text-ink">
              <input
                type="radio"
                checked={sourceKind === kind}
                onChange={() => {
                  setSourceKind(kind);
                  setSetup(cloneSetup(kind === "start" ? init.fromStory!.start! : init.fromStory!.current));
                }}
              />
              {kind === "current" ? "As it is now" : "As the story started"}
            </label>
          ))}
        </div>
      ) : init.fromStory ? (
        <p className="text-xs text-ink-muted">As the story stands now (stories made before templates didn't keep their starting setup). Untick or remove anything you don't want.</p>
      ) : null}

      <Field label="Add from a note" hint="Optional" help="Describe more places, belongings or money and the AI adds them. Anything already here is kept unless you choose otherwise.">
        <TextAreaInput value={note} onChange={(event) => setNote(event.target.value)} placeholder="The garage has Jake's 2019 Camry and the kids' bikes." disabled={reading} />
      </Field>
      <div className="flex items-center gap-3">
        <Button variant="secondary" size="sm" disabled={reading || !note.trim()} onClick={() => void readNote()}>
          {reading ? "Reading…" : "Read it in"}
        </Button>
        {message ? <span className="text-xs text-ink-muted">{message}</span> : null}
      </div>

      <SetupEditor setup={setup} onChange={setSetup} playerName={playerName} />

      {error ? <p className="text-sm text-rose-200">{error}</p> : null}
      <div className="flex justify-end gap-2 pt-1">
        <Button variant="ghost" size="sm" onClick={onClose}>
          Cancel
        </Button>
        <Button size="sm" disabled={saving} onClick={() => void save()}>
          {saving ? "Saving…" : "Save template"}
        </Button>
      </div>
    </SetupModal>

      {pendingNote ? (
        <MergeSetupDialog
          title="Add from the note"
          current={setup}
          incoming={pendingNote}
          pickSectionsFirst={false}
          onClose={() => setPendingNote(null)}
          onApply={(merged, notes) => {
            setSetup(merged);
            setPendingNote(null);
            setNote("");
            setMessage(notes.join(" ") || null);
          }}
        />
      ) : null}
    </>
  );
}
