import { QuickSetupPanel } from "../components/story/QuickSetupPanel";
import type { QuickSetupDraft } from "../lib/storyQuickSetup";
import { findSetupConflicts, mergeSetup } from "../lib/setupTemplates";
import { useEffect, useMemo, useRef, useState, useCallback } from "react";
import { Link, useNavigate } from "react-router-dom";
import { PageHeader } from "../components/PageHeader";
import { EmptyState } from "../components/EmptyState";
import { Field, MultiUniversePicker, SelectInput, TextAreaInput, TextInput, AliasesInput, KnownTiesInput } from "../components/forms/Fields";
import { Button, buttonClasses } from "../components/ui/Button";
import { SparklesIcon } from "../components/icons";
import { Panel } from "../components/ui/Panel";
import { useStoryEngine } from "../app/providers/StoryEngineProvider";
import type {
  AIProviderType,
  PlayerCharacterDraft,
  ThinkingLevelPreference,
} from "../types/models";
import { getProviderDefaultModel, getProviderModels } from "../lib/ai/models";
import { providerSupportsThinkingLevel } from "../lib/ai/geminiThinking";
import { getInheritedThinkingLevelLabel, isThinkingLevelPreference, THINKING_LEVEL_OPTIONS } from "../lib/ai/storyThinking";
import { GuidedChapterPlanModal } from "../components/story/GuidedChapterPlanModal";
import { ImportedCharactersPicker } from "../components/story/ImportedCharactersPicker";
import { CharacterVariantList } from "../components/characters/CharacterVariantList";
import { CharacterPreviewButton } from "../components/characters/CharacterSheetPreview";
import { filterCharactersBySearch } from "../lib/characterSearch";
import { resolveUpcomingChapterLabels } from "../lib/guidedChapterGeneration/chapterLabels";
import { normalizeStoryImportedCharacterIds } from "../lib/storyImportedCharacters";
import { normalizePlayerCharacterAliases, normalizePlayerCharacterKnownTies } from "../lib/playerCharacterPrompt";
import type { GuidedChapterPlan } from "../lib/guidedChapterGeneration/types";
import { ProviderSelect } from "../components/settings/ProviderSelect";
import {
	resolveVisibleProvider,
	shouldShowProviderPicker,
} from "../lib/ai/providerConfig";
import {
  adultContentModeToLegacyMatureFictionMode,
  isAdultContentMode,
  resolveNewStoryAdultContentMode,
} from "../lib/ai/adultContentMode";
import { getAdultContentProviderProfile } from "../lib/ai/providerCapabilities";
import { loadRecentTitleSuggestions, rememberTitleSuggestions, titleContextKey } from "../lib/storyTitleSuggestions";
import { listVault } from "../lib/vault";
import { isCloudSyncEnabled } from "../lib/sync/syncConfig";

const initialFormState = {
  title: "",
  universeId: "",
  universeIds: [] as string[],
  playerCharacterId: "",
	openingPrompt: "",
  importedCharacterIds: [] as string[],
  adultContentMode: resolveNewStoryAdultContentMode(),
};

const initialQuickCharacterState: PlayerCharacterDraft = {
  name: "",
  aliases: [],
  knownTies: [],
  age: "",
  gender: "",
  species: "",
  pronouns: "",
  characterConcept: "",
  appearance: "",
  personality: "",
  background: "",
  notes: "",
  universeId: "",
  universeIds: [],
  scope: "story",
};

export function StoryCreatePage() {
  const navigate = useNavigate();
  const {
    aiSettings,
    createPlayerCharacter,
    createStory,
    createSequel,
    generatePlayerCharacterDraft,
    generatePlayerCharacterConcept,
    generateStoryTitles,
    readQuickSetup,
    applyQuickSetup,
    getPlayerCharacterById,
    playerCharacters,
    getUniverseById,
    generateGuidedChapterPlan,
    universes,
    stories,
    getPlayerCharactersForUniverse,
    saveStoryAIConfig,
    updatePlayerCharacter,
  } = useStoryEngine();
  const [formState, setFormState] = useState(initialFormState);
  const [quickSetupNote, setQuickSetupNote] = useState("");
  const [quickSetupDraft, setQuickSetupDraft] = useState<QuickSetupDraft | null>(null);
  // The note as last read into the setup: creating the story only reads it if it's changed since.
  const [quickSetupReadNote, setQuickSetupReadNote] = useState("");
  const [creationMode, setCreationMode] = useState<"new" | "sequel">("new");
  const [sequelParentStoryId, setSequelParentStoryId] = useState("");
  const [sequelTitle, setSequelTitle] = useState("");
  const [protagonistMode, setProtagonistMode] = useState<
    "existing" | "newPermanent" | "quick"
  >("existing");
  const [quickCharacterState, setQuickCharacterState] = useState<PlayerCharacterDraft>(
    initialQuickCharacterState,
  );
  const [quickCharacterError, setQuickCharacterError] = useState<string | null>(null);
  const [isQuickGenerating, setIsQuickGenerating] = useState(false);
  const [isQuickGeneratingConcept, setIsQuickGeneratingConcept] = useState(false);
  const [isGeneratingTitle, setIsGeneratingTitle] = useState(false);
  const [storyTitleError, setStoryTitleError] = useState<string | null>(null);
  // Title ideas from the last batch, handed out one per click without another AI call.
  const [titleQueue, setTitleQueue] = useState<{ key: string; titles: string[] }>({ key: "", titles: [] });
  const vaultTitlesRef = useRef<string[] | null>(null);
  const [storyProviderType, setStoryProviderType] = useState(() =>
    resolveVisibleProvider(aiSettings?.activeProviderType),
  );
  const [storyModel, setStoryModel] = useState(() => {
    const provider = resolveVisibleProvider(aiSettings?.activeProviderType);
    return (
      aiSettings?.defaultModels?.[provider] ?? getProviderDefaultModel(provider)
    );
  });
  const [storyThinkingLevel, setStoryThinkingLevel] = useState<ThinkingLevelPreference | "inherit">("inherit");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [storyHistoryEnabled, setStoryHistoryEnabled] = useState(false);
  const [storyHistoryPlan, setStoryHistoryPlan] = useState<GuidedChapterPlan | null>(null);
  const [showStoryHistoryModal, setShowStoryHistoryModal] = useState(false);
  const resolveCreateChapterLabels = useCallback(
    (count: number) => resolveUpcomingChapterLabels([], [], count),
    [],
  );
  const selectedUniverseName = useMemo(() => {
    const selectedIds =
      formState.universeIds.length > 0
        ? formState.universeIds
        : formState.universeId
          ? [formState.universeId]
          : [];
    return selectedIds
      .map((universeId) => getUniverseById(universeId)?.name)
      .filter(Boolean)
      .join(", ");
  }, [formState.universeId, formState.universeIds, getUniverseById]);
  const selectedPlayerName = useMemo(() => {
    if (protagonistMode === "quick") {
      return quickCharacterState.name.trim();
    }
    return getPlayerCharacterById(formState.playerCharacterId)?.name ?? "Player";
  }, [formState.playerCharacterId, getPlayerCharacterById, protagonistMode, quickCharacterState.name]);
  const hasSelectedUniverses = formState.universeIds.length > 0 || Boolean(formState.universeId);

  const availableCharacters = useMemo(
    () => {
      const selectedIds =
        formState.universeIds.length > 0
          ? formState.universeIds
          : formState.universeId
            ? [formState.universeId]
            : [];
      return selectedIds.length ? getPlayerCharactersForUniverse(selectedIds) : [];
    },
    [formState.universeId, formState.universeIds, getPlayerCharactersForUniverse],
  );

  const [characterSearch, setCharacterSearch] = useState("");

  function quickSetupPlayerName() {
    if (protagonistMode === "quick") return quickCharacterState.name?.trim() || "the player";
    return getPlayerCharacterById(formState.playerCharacterId)?.name ?? "the player";
  }

  async function readQuickSetupNote(note = quickSetupNote) {
    return readQuickSetup({
      note,
      playerName: quickSetupPlayerName(),
      otherNames: formState.importedCharacterIds
        .map((id) => getPlayerCharacterById(id)?.name)
        .filter((name): name is string => Boolean(name)),
    });
  }
  const selectableCharacters = useMemo(
    () => filterCharactersBySearch(availableCharacters, characterSearch, stories),
    [availableCharacters, characterSearch, stories],
  );

  useEffect(() => {
    setQuickCharacterState((current) => ({
      ...current,
      universeId: formState.universeId,
      universeIds:
        formState.universeIds.length > 0
          ? formState.universeIds
          : formState.universeId
            ? [formState.universeId]
            : [],
      scope: "story",
    }));
  }, [formState.universeId, formState.universeIds]);


  if (!universes.length) {
    return (
      <div className="space-y-8">
        <PageHeader
          eyebrow="Create Story"
          title="Create a story from a universe and a player character"
          description="Stories require a universe first, so start by adding the fictional world you want to play in."
        />
        <EmptyState
          title="You need a universe first"
          description="Create or import a universe, then come back to build a story campaign."
          action={
            <Link to="/universes/new" className={buttonClasses()}>
              Create Universe
            </Link>
          }
        />
      </div>
    );
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!hasSelectedUniverses) {
      setErrorMessage("Select at least one universe before creating the story.");
      return;
    }

    if (!formState.title.trim()) {
      setErrorMessage("Enter a story title.");
      return;
    }

    if (storyHistoryEnabled && !storyHistoryPlan) {
      setErrorMessage("Configure the generated story history plan before creating the story.");
      return;
    }

    setIsSubmitting(true);
    setErrorMessage(null);

    try {
      // Quick setup is read before the story exists, so a failed read doesn't leave a half-made story.
      let setupDraft = quickSetupDraft;
      if (quickSetupNote.trim() && quickSetupNote !== quickSetupReadNote) {
        const fromNote = await readQuickSetupNote();
        if (setupDraft && findSetupConflicts(setupDraft, fromNote).length) {
          setErrorMessage("The setup note clashes with what's already in Quick Setup. Press \"Add to the setup\" to choose what to keep, then create the story.");
          return;
        }
        setupDraft = setupDraft ? mergeSetup(setupDraft, fromNote).setup : fromNote;
      }

      let resolvedPlayerCharacterId = formState.playerCharacterId;

      if (protagonistMode === "existing") {
        if (!resolvedPlayerCharacterId) {
          setErrorMessage("Select the player character the user will play.");
          return;
        }
      }

      if (protagonistMode === "newPermanent") {
        setErrorMessage("Create a player character for this universe before creating the story.");
        return;
      }

      if (protagonistMode === "quick") {
        if (!quickCharacterState.name.trim()) {
          setErrorMessage("Enter a quick character name.");
          return;
        }

        const createdCharacter = await createPlayerCharacter({
          ...quickCharacterState,
          universeId: formState.universeId,
          universeIds:
            formState.universeIds.length > 0
              ? formState.universeIds
              : [formState.universeId],
          scope: "story",
        });
        resolvedPlayerCharacterId = createdCharacter.id;
      }

      const story = await createStory({
            ...formState,
            universeIds:
              formState.universeIds.length > 0
                ? formState.universeIds
                : [formState.universeId],
            playerCharacterId: resolvedPlayerCharacterId,
			currentSummary: "",
			openingPrompt: formState.openingPrompt.trim(),
            importedCharacterIds: normalizeStoryImportedCharacterIds(formState.importedCharacterIds),
            adultContentMode: formState.adultContentMode,
            // Keep older readers in sync while adultContentMode rolls out.
            matureFictionMode: adultContentModeToLegacyMatureFictionMode(
              formState.adultContentMode,
            ),
            guidedStoryHistory:
              storyHistoryEnabled && storyHistoryPlan
                ? {
                    enabled: true,
                    overallDirection: storyHistoryPlan.overallDirection,
                    chapterCount: storyHistoryPlan.chapters.length,
                    chapters: storyHistoryPlan.chapters.map((chapter) => ({
                      label: chapter.label,
                      overview: chapter.overview,
                      scenesPerChapter: chapter.scenesPerChapter,
                    })),
                  }
                : undefined,
          });

      if (protagonistMode === "quick") {
        await updatePlayerCharacter(resolvedPlayerCharacterId, {
          ...quickCharacterState,
          universeId: formState.universeId,
          universeIds:
            formState.universeIds.length > 0
              ? formState.universeIds
              : [formState.universeId],
          scope: "story",
          storyId: story.id,
        }).catch(() => null);
      }

      if (setupDraft) {
        await applyQuickSetup(story.id, setupDraft, quickSetupPlayerName()).catch(() => {
          // The story is made; a failed save here shouldn't strand Lyra on the create page.
        });
      }

      await saveStoryAIConfig({
        storyId: story.id,
        providerType: storyProviderType,
        model: storyModel,
        thinkingLevel: storyThinkingLevel,
      }).catch(() => null);

      navigate(`/stories/${story.id}`);
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : "Unable to create the story.",
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleGenerateStoryTitle() {
    if (!hasSelectedUniverses) {
      setStoryTitleError("Select at least one universe first.");
      return;
    }

    const playerCharacter =
      protagonistMode === "quick"
        ? quickCharacterState
        : getPlayerCharacterById(formState.playerCharacterId);

    if (!playerCharacter?.name?.trim()) {
      setStoryTitleError("Select or create a protagonist first.");
      return;
    }

    const universeIds =
      formState.universeIds.length > 0
        ? formState.universeIds
        : formState.universeId
          ? [formState.universeId]
          : [];
    const contextKey = titleContextKey({
      universeIds,
      playerCharacterName: playerCharacter.name,
      importedCharacterIds: formState.importedCharacterIds,
      openingPrompt: formState.openingPrompt,
    });

    setStoryTitleError(null);

    const queued = titleQueue.key === contextKey ? titleQueue.titles : [];
    if (queued.length) {
      const [next, ...rest] = queued;
      setTitleQueue({ key: contextKey, titles: rest });
      setFormState((currentState) => ({ ...currentState, title: next! }));
      return;
    }

    setIsGeneratingTitle(true);

    try {
      if (vaultTitlesRef.current === null) {
        vaultTitlesRef.current = isCloudSyncEnabled()
          ? await listVault()
              .then((entries) => entries.filter((entry) => entry.kind === "story").map((entry) => entry.title))
              .catch(() => [])
          : [];
      }
      const avoidTitles = [
        formState.title,
        ...loadRecentTitleSuggestions(),
        ...stories.map((story) => story.title),
        ...vaultTitlesRef.current,
      ].filter((title) => title.trim());
      const titles = await generateStoryTitles({
        universeIds,
        playerCharacter,
        importedCharacterIds: formState.importedCharacterIds,
        openingPrompt: formState.openingPrompt,
        avoidTitles,
      });
      rememberTitleSuggestions(titles);
      const [title, ...rest] = titles;
      setTitleQueue({ key: contextKey, titles: rest });
      setFormState((currentState) => ({ ...currentState, title: title! }));
    } catch (error) {
      setStoryTitleError(
        error instanceof Error ? error.message : "Unable to generate a story title.",
      );
    } finally {
      setIsGeneratingTitle(false);
    }
  }

  async function handleRandomizeQuickCharacterConcept() {
    setIsQuickGeneratingConcept(true);
    setQuickCharacterError(null);

    try {
      const universeId = formState.universeIds[0] ?? formState.universeId ?? "";
      const concept = await generatePlayerCharacterConcept(
        universeId || undefined,
        quickCharacterState,
      );
      setQuickCharacterState((current) => ({ ...current, characterConcept: concept }));
    } catch (error) {
      setQuickCharacterError(
        error instanceof Error ? error.message : "Unable to generate a character concept.",
      );
    } finally {
      setIsQuickGeneratingConcept(false);
    }
  }

  async function handleGenerateQuickCharacterDetails(mode: "overwrite" | "fillEmpty") {
    if (!hasSelectedUniverses) {
      setQuickCharacterError("Select at least one universe before generating a character.");
      return;
    }

    const candidateFields: Array<keyof PlayerCharacterDraft> = [
      "appearance",
      "personality",
      "speechStyle",
      "background",
      "notes",
    ];

    const fields =
      mode === "fillEmpty"
        ? candidateFields.filter((field) => {
            const value = quickCharacterState[field];
            return typeof value === "string" && !value.trim();
          })
        : candidateFields;

    if (!fields.length) {
      setQuickCharacterError("No fields to generate.");
      return;
    }

    setIsQuickGenerating(true);
    setQuickCharacterError(null);

    try {
      const patch = await generatePlayerCharacterDraft(
        formState.universeId,
        fields,
        quickCharacterState,
      );
      setQuickCharacterState((current) => ({ ...current, ...patch }));
    } catch (error) {
      setQuickCharacterError(
        error instanceof Error ? error.message : "Unable to generate character fields.",
      );
    } finally {
      setIsQuickGenerating(false);
    }
  }

  if (creationMode === "sequel") {
    const availableParentStories = stories.filter((story) => !story.isArchived);
    async function handleCreateSequel(event: React.FormEvent<HTMLFormElement>) {
      event.preventDefault();
      if (!sequelParentStoryId) {
        setErrorMessage("Choose the story this sequel should inherit from.");
        return;
      }
      if (!sequelTitle.trim()) {
        setErrorMessage("Enter a title for the sequel.");
        return;
      }
      setIsSubmitting(true);
      setErrorMessage(null);
      try {
        const sequel = await createSequel(sequelParentStoryId, sequelTitle.trim());
        navigate(`/stories/${sequel.id}`);
      } catch (error) {
        setErrorMessage(error instanceof Error ? error.message : "Unable to create the sequel.");
      } finally {
        setIsSubmitting(false);
      }
    }

    return (
      <div className="space-y-8">
        <PageHeader
          eyebrow="Create Story"
          title="Create a sequel"
          description="Start a new story while inheriting the selected story's indexed continuity."
        />
        <div className="flex gap-2">
          <Button type="button" variant="ghost" onClick={() => setCreationMode("new")}>New Story</Button>
          <Button type="button" variant="secondary">Create Sequel</Button>
        </div>
        <Panel variant="flat" padding="lg">
          <form className="space-y-6" onSubmit={handleCreateSequel}>
            <Field label="Inherit from" hint="Required" help="The original story remains unchanged. Its indexed chapters, characters and relationships become prior canon for the sequel.">
              <select className="w-full rounded-[8px] border border-divider bg-panel-muted/50 px-3 py-2.5 text-sm text-ink" value={sequelParentStoryId} onChange={(event) => setSequelParentStoryId(event.target.value)}>
                <option value="">Choose a story…</option>
                {availableParentStories.map((story) => <option key={story.id} value={story.id}>{story.title}</option>)}
              </select>
            </Field>
            <Field label="Sequel title" hint="Required">
              <TextInput value={sequelTitle} onChange={(event) => setSequelTitle(event.target.value)} placeholder="Name the sequel" />
            </Field>
            {sequelParentStoryId ? <div className="rounded-[10px] border border-divider/[0.45] bg-panel-muted/40 px-4 py-3 text-sm text-ink-muted">Inheriting from <span className="font-semibold text-ink">{stories.find((story) => story.id === sequelParentStoryId)?.title}</span>. The parent story will not be modified.</div> : null}
            {errorMessage ? <div className="rounded-2xl border border-rose-400/20 bg-rose-400/10 px-4 py-3 text-sm text-rose-200">{errorMessage}</div> : null}
            <div className="flex justify-end gap-3">
              <Button type="button" variant="ghost" onClick={() => setCreationMode("new")}>Back</Button>
              <Button type="submit" disabled={isSubmitting || !sequelParentStoryId || !sequelTitle.trim()}>{isSubmitting ? "Creating…" : "Create Sequel"}</Button>
            </div>
          </form>
        </Panel>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <PageHeader
        eyebrow="Create Story"
        title="Create a story from a universe and a player character"
        description="Choose the fictional universe, select the player character, then set a title and optional summary."
      />
      <div className="flex gap-2">
        <Button type="button" variant="secondary">New Story</Button>
        <Button type="button" variant="ghost" onClick={() => { setCreationMode("sequel"); setErrorMessage(null); }}>Create Sequel</Button>
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        {[
          ["Step 1", "Select Universe"],
          ["Step 2", "Select Player Character"],
          ["Step 3", "Story Details"],
        ].map(([step, title]) => (
          <Panel variant="flat" key={step}>
            <div className="text-xs font-semibold uppercase tracking-[0.22em] text-accent-soft">
              {step}
            </div>
            <div className="mt-3 text-lg font-semibold text-ink">{title}</div>
          </Panel>
        ))}
      </div>

      <Panel variant="flat" padding="lg">
        <form className="space-y-8" onSubmit={handleSubmit}>
          <div className="grid gap-6 lg:grid-cols-2">
            <Field
              label="Universes"
              hint="Select one or more"
              help="Stories can use one world or several for crossovers. The AI draws lore from every universe you select."
            >
              <MultiUniversePicker
                universes={universes}
                selectedIds={
                  formState.universeIds.length > 0
                    ? formState.universeIds
                    : formState.universeId
                      ? [formState.universeId]
                      : []
                }
                onChange={(universeIds) =>
                  setFormState((currentState) => {
                    const previousIds =
                      currentState.universeIds.length > 0
                        ? currentState.universeIds
                        : currentState.universeId
                          ? [currentState.universeId]
                          : [];
                    const selectionChanged =
                      previousIds.join("|") !== universeIds.join("|");
                    return {
                      ...currentState,
                      universeIds,
                      universeId: universeIds[0] ?? "",
                      playerCharacterId: selectionChanged ? "" : currentState.playerCharacterId,
                    };
                  })
                }
              />
            </Field>

            <Field
              label="Protagonist"
              hint="Required"
              help="The character you control. Everyone else is played by the AI."
            >
                              <div className="grid gap-2 sm:grid-cols-3">
                  <Button
                    type="button"
                    variant={protagonistMode === "existing" ? "secondary" : "ghost"}
                    onClick={() => setProtagonistMode("existing")}
                    disabled={!hasSelectedUniverses}
                  >
                    Existing
                  </Button>
                  <Button
                    type="button"
                    variant={protagonistMode === "newPermanent" ? "secondary" : "ghost"}
                    onClick={() => setProtagonistMode("newPermanent")}
                    disabled={!hasSelectedUniverses}
                  >
                    New
                  </Button>
                  <Button
                    type="button"
                    variant={protagonistMode === "quick" ? "secondary" : "ghost"}
                    onClick={() => setProtagonistMode("quick")}
                    disabled={!hasSelectedUniverses}
                  >
                    Quick
                  </Button>
                </div>
            </Field>
          </div>

          {protagonistMode === "existing" ? (
            <Field
              label="Player Character"
              hint="Required"
              help="Pick a saved protagonist from your library. They must belong to at least one of the selected universes."
            >
              {hasSelectedUniverses && availableCharacters.length ? (
                <div className="space-y-2">
                  <TextInput
                    value={characterSearch}
                    onChange={(event) => setCharacterSearch(event.target.value)}
                    placeholder="Search characters, e.g. jamie marine or a story title"
                    aria-label="Search player characters"
                  />
                  <CharacterVariantList
                    characters={selectableCharacters}
                    allCharacters={playerCharacters}
                    stories={stories}
                    expandAll={Boolean(characterSearch.trim())}
                    isSelected={(character) => formState.playerCharacterId === character.id}
                    onPick={(character) =>
                      setFormState((currentState) => ({
                        ...currentState,
                        playerCharacterId: character.id,
                      }))
                    }
                    renderCorner={(character) => <CharacterPreviewButton character={character} />}
                    emptyText="No characters match that search."
                  />
                </div>
              ) : (
                <div className="rounded-[10px] border border-divider/[0.45] bg-panel-muted/40 px-4 py-3 text-sm text-ink-muted">
                  {hasSelectedUniverses
                    ? "No player characters in these universes yet"
                    : "Select universes first"}
                </div>
              )}
            </Field>
          ) : null}

          {protagonistMode === "newPermanent" ? (
            <Panel variant="flat" className="border-dashed border-white/12 bg-white/[0.03]">
              <h2 className="text-lg font-semibold text-ink">Create a permanent player character</h2>
              <p className="mt-2 text-sm leading-7 text-ink-muted">
                This adds the character to your Player Characters library so you can reuse them across stories.
              </p>
              <Link
                to={`/player-characters/new?universeIds=${encodeURIComponent(
                  (
                    formState.universeIds.length > 0
                      ? formState.universeIds
                      : [formState.universeId]
                  ).join(","),
                )}`}
                className={buttonClasses({ className: "mt-5" })}
              >
                Create Player Character
              </Link>
            </Panel>
          ) : null}

          {protagonistMode === "quick" ? (
            <Panel variant="flat" className="border-dashed border-white/12 bg-white/[0.03]" padding="lg">
              <div className="text-xs font-semibold uppercase tracking-[0.22em] text-accent-soft">
                Quick Story Character
              </div>
              <div className="mt-4 grid gap-6 md:grid-cols-2">
                <Field
                  label="Name"
                  hint="Required"
                  help="The primary name the AI uses when this character speaks or is mentioned."
                >
                  <TextInput
                    value={quickCharacterState.name}
                    onChange={(event) =>
                      setQuickCharacterState((current) => ({
                        ...current,
                        name: event.target.value,
                      }))
                    }
                    placeholder="Alex Rivera"
                  />
                </Field>
                <Field
                  label="Pronouns"
                  help="How others address this character in narration and dialogue."
                >
                  <TextInput
                    value={quickCharacterState.pronouns}
                    onChange={(event) =>
                      setQuickCharacterState((current) => ({
                        ...current,
                        pronouns: event.target.value,
                      }))
                    }
                    placeholder="she/her, he/him, they/them, ..."
                  />
                </Field>
              </div>

              <div className="mt-6">
                <Field
                  label="Aliases"
                  hint="Alternative names the AI should recognise"
                  help="Nicknames, titles, or surnames the model should treat as the same person."
                >
                  <AliasesInput
                    value={normalizePlayerCharacterAliases(quickCharacterState.aliases)}
                    disabled={isQuickGenerating || isSubmitting}
                    onChange={(aliases) =>
                      setQuickCharacterState((current) => ({
                        ...current,
                        aliases,
                      }))
                    }
                  />
                </Field>
              </div>

              <div className="mt-6">
                <Field
                  label="Known ties"
                  hint="Optional canon characters and relationships the AI may reference"
                  help="List important NPCs and how they relate — for example mentor, sibling, or rival — without importing an entire cast."
                >
                  <KnownTiesInput
                    value={normalizePlayerCharacterKnownTies(quickCharacterState.knownTies)}
                    disabled={isQuickGenerating || isSubmitting}
                    onChange={(knownTies) =>
                      setQuickCharacterState((current) => ({
                        ...current,
                        knownTies,
                      }))
                    }
                  />
                </Field>
              </div>

              <div className="mt-6 grid gap-6 md:grid-cols-2">
                <Field
                  label="Age"
                  help="Approximate age or life stage. Helps the AI match tone and references."
                >
                  <TextInput
                    value={quickCharacterState.age}
                    onChange={(event) =>
                      setQuickCharacterState((current) => ({
                        ...current,
                        age: event.target.value,
                      }))
                    }
                    placeholder="29"
                  />
                </Field>
                <Field
                  label="Gender"
                  help="How the character identifies. Free text — use whatever fits your setting."
                >
                  <TextInput
                    value={quickCharacterState.gender}
                    onChange={(event) =>
                      setQuickCharacterState((current) => ({
                        ...current,
                        gender: event.target.value,
                      }))
                    }
                    placeholder="Woman / Man / Non-binary / ..."
                  />
                </Field>
              </div>

              <div className="mt-6 grid gap-6 md:grid-cols-2">
                <Field
                  label="Species"
                  help="Biological or fantasy race. Matters for lore-heavy universes."
                >
                  <TextInput
                    value={quickCharacterState.species}
                    onChange={(event) =>
                      setQuickCharacterState((current) => ({
                        ...current,
                        species: event.target.value,
                      }))
                    }
                    placeholder="Human, Twi'lek, Khajiit, ..."
                  />
                </Field>
                <Field
                  label="Character Concept"
                  help="A one-line pitch: role, vibe, and core conflict. Used when generating or randomising the rest of the sheet."
                  action={
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => void handleRandomizeQuickCharacterConcept()}
                      disabled={isQuickGenerating || isQuickGeneratingConcept || isSubmitting}
                    >
                      <SparklesIcon className="h-4 w-4" />
                      {isQuickGeneratingConcept ? "Randomising..." : "Randomise"}
                    </Button>
                  }
                >
                  <TextAreaInput
                    value={quickCharacterState.characterConcept ?? ""}
                    onChange={(event) =>
                      setQuickCharacterState((current) => ({
                        ...current,
                        characterConcept: event.target.value,
                      }))
                    }
                    placeholder="A short pitch for the character."
                  />
                </Field>
              </div>

              <div className="mt-6 grid gap-6 md:grid-cols-2">
                <Field
                  label="Appearance"
                  help="Physical description the AI can reference in narration and dialogue."
                >
                  <TextAreaInput
                    value={quickCharacterState.appearance}
                    onChange={(event) =>
                      setQuickCharacterState((current) => ({
                        ...current,
                        appearance: event.target.value,
                      }))
                    }
                  />
                </Field>
                <Field
                  label="Personality"
                  help="Traits, habits, fears, and social style the AI should keep consistent."
                >
                  <TextAreaInput
                    value={quickCharacterState.personality}
                    onChange={(event) =>
                      setQuickCharacterState((current) => ({
                        ...current,
                        personality: event.target.value,
                      }))
                    }
                  />
                </Field>
              </div>

              <div className="mt-6 grid gap-6 md:grid-cols-2">
                <Field
                  label="Background"
                  help="Where they came from, formative experiences, and what they did before the story."
                >
                  <TextAreaInput
                    value={quickCharacterState.background}
                    onChange={(event) =>
                      setQuickCharacterState((current) => ({
                        ...current,
                        background: event.target.value,
                      }))
                    }
                  />
                </Field>
                <Field
                  label="Notes"
                  help="Anything else you want the AI to remember — secrets, hooks, or play constraints."
                >
                  <TextAreaInput
                    value={quickCharacterState.notes}
                    onChange={(event) =>
                      setQuickCharacterState((current) => ({
                        ...current,
                        notes: event.target.value,
                      }))
                    }
                  />
                </Field>
              </div>

              {quickCharacterError ? (
                <div className="mt-6 rounded-2xl border border-rose-400/20 bg-rose-400/10 px-4 py-3 text-sm text-rose-200">
                  {quickCharacterError}
                </div>
              ) : null}

              <div className="mt-6 flex flex-col gap-3 sm:flex-row">
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => void handleGenerateQuickCharacterDetails("overwrite")}
                  disabled={isQuickGenerating || isSubmitting}
                >
                  {isQuickGenerating ? "Generating..." : "Generate Character Details"}
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => void handleGenerateQuickCharacterDetails("fillEmpty")}
                  disabled={isQuickGenerating || isSubmitting}
                >
                  {isQuickGenerating ? "Generating..." : "Regenerate All (Fill Empty)"}
                </Button>
              </div>
            </Panel>
          ) : null}

          <Panel variant="flat" className="border-dashed border-white/12 bg-white/[0.03]">
            <div className="text-xs font-semibold uppercase tracking-[0.22em] text-accent-soft">
              AI (per story)
            </div>
            <div className="mt-4 grid gap-4 lg:grid-cols-2">
              {shouldShowProviderPicker() ? (
                <Field label="Provider Type" help="Which AI service generates this story. Override the global default from Settings for this story only.">
                  <ProviderSelect
                    value={storyProviderType}
                    onChange={(event) => {
                      const nextProvider = event.target.value as AIProviderType;
                      setStoryProviderType(nextProvider);
                      setStoryModel(
                        aiSettings?.defaultModels?.[nextProvider] ??
                          getProviderDefaultModel(nextProvider),
                      );
                    }}
                  />
                </Field>
              ) : null}
              <div className={shouldShowProviderPicker() ? undefined : "lg:col-span-2"}>
                <Field label="Model" help="The specific model used for chat generation in this story. Faster models respond quicker; larger models may follow complex lore more closely.">
                  <SelectInput
                    value={storyModel}
                    onChange={(event) => setStoryModel(event.target.value)}
                  >
                    {getProviderModels(storyProviderType).map((model) => (
                      <option key={model.id} value={model.id}>
                        {model.label}
                      </option>
                    ))}
                  </SelectInput>
                </Field>
              </div>
              {providerSupportsThinkingLevel(storyProviderType) ? (
                <div className="lg:col-span-2">
                  <Field label="Thinking Level" help="How much the AI reasons before writing this story's scenes. Higher levels are slower but can track complex plots more carefully. Defaults to your Settings choice.">
                    <SelectInput
                      value={storyThinkingLevel}
                      onChange={(event) => {
                        const value = event.target.value;
                        if (value === "inherit" || isThinkingLevelPreference(value)) {
                          setStoryThinkingLevel(value);
                        }
                      }}
                    >
                      <option value="inherit">{getInheritedThinkingLevelLabel(aiSettings?.thinkingLevel)}</option>
                      {THINKING_LEVEL_OPTIONS.map((option) => (
                        <option key={option.value} value={option.value}>{option.label}</option>
                      ))}
                    </SelectInput>
                  </Field>
                </div>
              ) : null}
            </div>
            <p className="mt-4 text-sm leading-7 text-ink-muted">
              Configure your API key and default model in Settings. This story can
              pick a provider and model independently.
            </p>
          </Panel>

          {hasSelectedUniverses && !selectableCharacters.length && protagonistMode === "existing" ? (
            <Panel variant="flat" className="border-dashed border-white/12 bg-white/[0.03]">
              <h2 className="text-lg font-semibold text-ink">
                These universes need a player character
              </h2>
              <p className="mt-2 text-sm leading-7 text-ink-muted">
                Create the original character the user will play, then return to
                finish this story setup. Or switch to Quick.
              </p>
              <Link
                to={`/player-characters/new?universeIds=${encodeURIComponent(
                  (
                    formState.universeIds.length > 0
                      ? formState.universeIds
                      : [formState.universeId]
                  ).join(","),
                )}`}
                className={buttonClasses({ className: "mt-5" })}
              >
                Create Player Character
              </Link>
            </Panel>
          ) : null}

          <div className="space-y-6">
            <Field
              label="Story Title"
              hint="Required"
              help="Shown in your library and story header. Generate one from the selected universe, protagonist, imported characters, and opening setup, or type your own."
              action={
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => void handleGenerateStoryTitle()}
                  disabled={isGeneratingTitle || isSubmitting || !hasSelectedUniverses}
                >
                  <SparklesIcon className="h-4 w-4" />
                  {isGeneratingTitle ? "Generating..." : formState.title.trim() ? "Another idea" : "Generate"}
                </Button>
              }
            >
              <TextInput
                value={formState.title}
                onChange={(event) => {
                  setStoryTitleError(null);
                  setFormState((currentState) => ({
                    ...currentState,
                    title: event.target.value,
                  }));
                }}
                placeholder="Example: The Harbor Job: Alex Rivera"
              />
              {storyTitleError ? (
                <p className="mt-2 text-sm text-rose-200">{storyTitleError}</p>
              ) : null}
            </Field>

            <Field
                label="Current Summary"
                hint="Optional"
                help="A short overview of where the story begins. The AI uses this for context before you write the first scene."
              >
                <TextAreaInput
					value={formState.openingPrompt}
                  onChange={(event) =>
                    setFormState((currentState) => ({
                      ...currentState,
						openingPrompt: event.target.value,
                    }))
                  }
                  placeholder="Leave blank for now or add a short story overview."
                />
              </Field>

            <Field
                label="Imported Characters"
                hint="Optional supporting cast"
                help="Library characters the AI should know in this story. They are not auto-spawned into scenes — only used when you reference them or when it makes narrative sense."
              >
                <ImportedCharactersPicker
                  selectedIds={formState.importedCharacterIds}
                  excludeCharacterId={formState.playerCharacterId || undefined}
                  universeIds={
                    formState.universeIds.length > 0
                      ? formState.universeIds
                      : formState.universeId
                        ? [formState.universeId]
                        : []
                  }
                  disabled={isSubmitting}
                  getPlayerCharactersForUniverse={getPlayerCharactersForUniverse}
                  getUniverseById={getUniverseById}
                  getPlayerCharacterById={getPlayerCharacterById}
                  onChange={(importedCharacterIds) =>
                    setFormState((currentState) => ({
                      ...currentState,
                      importedCharacterIds,
                    }))
                  }
                />
              </Field>

            <QuickSetupPanel
              note={quickSetupNote}
              onNoteChange={setQuickSetupNote}
              draft={quickSetupDraft}
              onDraftChange={setQuickSetupDraft}
              readNote={(note) => readQuickSetupNote(note)}
              onNoteRead={setQuickSetupReadNote}
              playerName={quickSetupPlayerName()}
              disabled={isSubmitting}
            />

            <div className="grid gap-6 md:grid-cols-2">
                <Field
                  label="Adult content mode"
                  hint="Defaults to mature, non-graphic fiction"
                  help="Choose the intended content boundary. Explicit mode is only for fictional, confirmed adults whose participation is consensual; providers may still filter individual requests."
                >
                  <SelectInput
                    value={formState.adultContentMode}
                    onChange={(event) => {
                      const mode = event.target.value;
                      if (!isAdultContentMode(mode)) {
                        return;
                      }
                      setFormState((currentState) => ({
                        ...currentState,
                        adultContentMode: mode,
                      }));
                    }}
                  >
                    <option value="standard">Standard</option>
                    <option value="mature_non_graphic">Mature fiction (non-graphic)</option>
                    <option value="explicit_consensual_adults">
                      Explicit fiction (consenting adults)
                    </option>
                  </SelectInput>
                  <p className="mt-2 text-xs leading-5 text-ink-muted">
                    {formState.adultContentMode === "explicit_consensual_adults"
                      ? getAdultContentProviderProfile(storyProviderType).explanation
                      : formState.adultContentMode === "mature_non_graphic"
                        ? "Allows serious adult themes and non-graphic intimacy without enabling explicit sexual detail."
                        : "Uses the standard story boundary without mature-fiction prompt guidance."}
                  </p>
                </Field>
              </div>

            <Panel variant="flat" className="border-dashed border-white/12 bg-white/[0.03]" padding="lg">
                <div className="text-xs font-semibold uppercase tracking-[0.22em] text-accent-soft">
                  Story History
                </div>
                <p className="mt-3 text-sm leading-7 text-ink-muted">
                  Optionally generate backstory chapters before play begins. Story Engine stages Director beats,
                  narrates scenes, indexes each chapter, then inserts a divider and opens the playable chapter.
                </p>
                <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:items-center">
                  <Button
                    type="button"
                    variant={storyHistoryEnabled ? "secondary" : "ghost"}
                    onClick={() => {
                      setStoryHistoryEnabled((current) => {
                        if (current) {
                          setStoryHistoryPlan(null);
                        }
                        return !current;
                      });
                    }}
                  >
                    {storyHistoryEnabled ? "Story history enabled" : "Enable story history"}
                  </Button>
                  {storyHistoryEnabled ? (
                    <Button type="button" variant="secondary" onClick={() => setShowStoryHistoryModal(true)}>
                      {storyHistoryPlan
                        ? `Plan ready · ${storyHistoryPlan.chapters.length} chapters`
                        : "Configure Story History"}
                    </Button>
                  ) : null}
                </div>
              </Panel>
          </div>

          {errorMessage ? (
            <div className="rounded-2xl border border-rose-400/20 bg-rose-400/10 px-4 py-3 text-sm text-rose-200">
              {errorMessage}
            </div>
          ) : null}

          <div className="flex flex-col gap-3 sm:flex-row">
            <Button type="submit" size="lg" disabled={isSubmitting}>
              {isSubmitting ? "Creating Story..." : "Create Story"}
            </Button>
            <Link
              to="/stories"
              className={buttonClasses({ variant: "ghost", size: "lg" })}
            >
              Cancel
            </Link>
          </div>
        </form>
      </Panel>

      <GuidedChapterPlanModal
        open={showStoryHistoryModal}
        onClose={() => setShowStoryHistoryModal(false)}
        title="Plan generated story history"
        description="These chapters become canon backstory before the playable story begins at the next chapter banner."
        submitLabel="Save Story History Plan"
			initialOverallDirection={formState.openingPrompt}
        resolveChapterLabels={resolveCreateChapterLabels}
        onGeneratePlan={async ({ overallDirection, chapterLabels, chapters }) => {
          const plan = await generateGuidedChapterPlan({
            overallDirection,
            chapterLabels,
            chapters,
            universeName: selectedUniverseName || "Universe",
            playerName: selectedPlayerName,
			currentSituation: formState.openingPrompt.trim() || undefined,
          });
          return plan?.chapters ?? null;
        }}
        onSubmit={async (plan) => {
          setStoryHistoryPlan(plan);
          setStoryHistoryEnabled(true);
        }}
      />
    </div>
  );
}      <PageHeader
        eyebrow="Create Story"
        title="Create a story from a universe and a player character"
        description="Choose the fictional universe, select the player character, then set a title and optional summary."
      />


