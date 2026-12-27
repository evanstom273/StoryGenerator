import { StoryRollCard } from "../components/story/StoryRollCard";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { EmptyState } from "../components/EmptyState";
import { PageHeader } from "../components/PageHeader";
import { Field, SelectInput, TextAreaInput, TextInput } from "../components/forms/Fields";
import { StoryMessageBubble } from "../components/story/StoryMessageBubble";
import { StoryTranscriptView } from "../components/story/StoryTranscriptView";
import { GuidedChapterProgressBar } from "../components/story/GuidedChapterProgressBar";
import { StoryWorkspaceViewportPortal } from "../components/story/StoryWorkspaceViewportPortal";
import { UndoDeleteToast } from "../components/story/UndoDeleteToast";
import { GuidedChapterPlanModal } from "../components/story/GuidedChapterPlanModal";
import { GenerationFailureModal } from "../components/story/GenerationFailureModal";
import { StoryIndexDrawer } from "../components/story/StoryIndexDrawer";
import { StoryMoneyBar } from "../components/story/StoryMoneyBar";
import { StoryMoneyDrawer } from "../components/story/StoryMoneyDrawer";
import { StoryScheduleDrawer } from "../components/story/StoryScheduleDrawer";
import { StoryPartyBar, StoryPartyDrawer } from "../components/story/StoryPartyDrawer";
import { StoryPhoneDrawer } from "../components/story/StoryPhoneDrawer";
import { StoryHeatBar } from "../components/story/StoryHeatBar";
import { Button, buttonClasses } from "../components/ui/Button";
import { Panel } from "../components/ui/Panel";
import { useStoryEngine } from "../app/providers/StoryEngineProvider";
import { STREAM_VALIDATION_MAX_ATTEMPTS } from "../lib/storyText/streamValidationPolicy";
import { useUiPrefs } from "../app/ui/UiPrefsContext";
import { cn } from "../utils/cn";
import { useEffectiveSkinKey, useTheme } from "../app/theming/ThemeContext";
import { StoryBook } from "../components/book/StoryBook";
import { genderFromName, genderFromPronouns, type VoiceGender } from "../lib/audiobook/voices";
import { isSkinKey } from "../app/theming/skins";
import { type AccentThemeKey, isAccentThemeKey } from "../app/theming/themes";
import { appendAdditiveText } from "../lib/ai/additiveJoin";
import { resolveAssistMode } from "../lib/ai/playerAssistContext";
import { formatDirectorNoteComposerHint } from "../lib/storyText/directorSyntax";
import { parseSlashParticipateCommand } from "../lib/storyText/directorIntent";
import { normalizePlayerCharacterAliases, resolveEffectivePlayerIdentity } from "../lib/playerCharacterPrompt";
import {
  countGeneratedChapters,
  getLatestChapterStartMessage,
  scrollToChapterHeader,
} from "../lib/storyText/chapterNavigation";
import { canGenerateGuidedChaptersAtWorkspace, isStoryEligibleForGuidedGeneration } from "../lib/guidedChapterGeneration/eligibility";
import { resolveUpcomingChapterLabels } from "../lib/guidedChapterGeneration/chapterLabels";
import { safeParseStoryStateData } from "../lib/storyRuntimeState";
import { resolveSceneParticipants } from "../lib/sceneParticipation";
import { isGenerationFailureError, type GenerationFailure } from "../lib/ai/errors";
import { STORY_NAVIGATION_EVENT, type StoryNavigationDetail } from "../lib/events/storyNavigation";
import type {
  StoryMessage,
  StoryMessageRole,
  StoryMessageSpeakerType,
} from "../types/models";


const GENERATION_AUDIT_URL = "http://127.0.0.1:7777/event";
const GENERATION_AUDIT_SESSION = "generation-pipeline-audit";
const STORY_END_RE = /^the end[.!?]*$/i;

function isStoryEndingText(value: string) {
  const normalized = value
    .trim()
    .replace(/^\*+|\*+$/g, "")
    .replace(/^["']+|["']+$/g, "")
    .trim();
  return STORY_END_RE.test(normalized);
}

function reportWorkspaceUiAudit(args: {
  msg: string;
  data?: Record<string, unknown>;
}) {
  // #region debug-point E:workspace-ui
  void fetch(GENERATION_AUDIT_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      sessionId: GENERATION_AUDIT_SESSION,
      runId: "pre-fix",
      hypothesisId: "E",
      location: "StoryWorkspacePage.tsx",
      msg: `[DEBUG] ${args.msg}`,
      data: args.data,
      ts: Date.now(),
    }),
  }).catch(() => {});
  // #endregion
}

function WorkspaceIconBtn({
  icon,
  label,
  active,
  onClick,
  disabled,
}: {
  icon: React.ReactNode;
  label: string;
  active?: boolean;
  onClick?: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      title={label}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "rounded-[6px] p-[7px] transition disabled:opacity-40",
        active
          ? "bg-panel-muted text-accent"
          : "text-white/35 hover:bg-white/[0.05] hover:text-white/60",
      )}
    >
      {icon}
    </button>
  );
}

interface MessageComposerState {
  role: StoryMessageRole;
  speakerType: StoryMessageSpeakerType;
  speakerName: string;
  content: string;
}

const initialComposerState: MessageComposerState = {
  role: "user",
  speakerType: "player",
  speakerName: "",
  content: "",
};

export function StoryWorkspacePage() {
  const { storyId } = useParams();
  const {
    readerMode,
    setReaderMode,
    showChrome,
    setShowChrome,
    textSize,
    storySettingsOpen,
    setStorySettingsOpen,
  } = useUiPrefs();
  const {
    chapters: engineChapters,
    createMessage,
    deleteMessage,
    fetchStoryState,
    getMessagesForStory,
    getPlayerCharacterById,
    getStoryById,
    getUniverseById,
    generateGuidedChapterPlan,
    queueGuidedChapterJob,
    guidedGenerationStatus,
    backgroundJobs,
    editAssistantMessage,
    selectAssistantMessageCandidate,
    generatePlayerAssistMessage,
    createBranch,
    regenerateLastAssistantMessage,
    sendChatMessage,
    syncStoryPhone,
    setMessageDirectorIntent,
    updateMessage,
    restoreDeletedMessage,
    updateStory,
    playerCharacters,
    scheduleNotice,
    dismissScheduleNotice,
    tidyStoryIndexIdentities,
  } = useStoryEngine();
  const { setStoryThemeOverride, setStorySkinOverride } = useTheme();
  const effectiveSkin = useEffectiveSkinKey();
  const story = storyId ? getStoryById(storyId) : undefined;
  const universe = story ? getUniverseById(story.universeId) : undefined;
  // Audiobook voices: a speaker's gender from a matching character sheet, preferring this story's universe.
  const genderOfSpeaker = useCallback(
    (name: string): VoiceGender => {
      const key = name.trim().toLowerCase();
      if (!key) return "unknown";
      const matches = playerCharacters.filter((character) => {
        const full = character.name.trim().toLowerCase();
        return full === key || full.split(/\s+/)[0] === key;
      });
      const inUniverse = matches.find((character) => character.universeId === story?.universeId) ?? matches[0];
      const fromSheet = inUniverse ? genderFromPronouns(inUniverse.pronouns, inUniverse.gender) : "unknown";
      return fromSheet !== "unknown" ? fromSheet : genderFromName(name);
    },
    [playerCharacters, story?.universeId],
  );
  const playerCharacter = story
    ? getPlayerCharacterById(story.playerCharacterId)
    : undefined;
  const messages = useMemo(
    () => (story ? getMessagesForStory(story.id) : []),
    [getMessagesForStory, story],
  );
  const [storyStateJson, setStoryStateJson] = useState<string | null>(null);
  const navigate = useNavigate();
  const [branchFromMessage, setBranchFromMessage] = useState<StoryMessage | null>(null);
  const [branchTitle, setBranchTitle] = useState("");
  const [branchError, setBranchError] = useState<string | null>(null);
  const [isCreatingBranch, setIsCreatingBranch] = useState(false);

  function openBranchDialog(message: StoryMessage) {
    setBranchFromMessage(message);
    setBranchTitle(story ? `${story.title} (branch)` : "");
    setBranchError(null);
  }

  async function handleCreateBranch() {
    if (!story || !branchFromMessage) return;
    setIsCreatingBranch(true);
    setBranchError(null);
    try {
      const branch = await createBranch(story.id, branchFromMessage.id, branchTitle);
      setBranchFromMessage(null);
      navigate(`/stories/${branch.id}`);
    } catch (error) {
      setBranchError(error instanceof Error ? error.message : "Unable to create the branch.");
    } finally {
      setIsCreatingBranch(false);
    }
  }
  const playerIdentity = useMemo(() => {
    if (!playerCharacter) {
      return null;
    }

    return resolveEffectivePlayerIdentity(playerCharacter, {
      storyState: storyStateJson ? safeParseStoryStateData(storyStateJson) : null,
      recentMessages: messages,
    });
  }, [messages, playerCharacter, storyStateJson]);
  const playerSceneName = playerIdentity?.sceneName ?? "";
  const playerEffectivePronouns = playerIdentity?.pronouns ?? playerCharacter?.pronouns ?? "";
  const resolvedParticipants = useMemo(() => {
    if (!playerCharacter || !playerIdentity) {
      return [];
    }
    const latestUserMessage = [...messages].reverse().find((message) => message.role === "user")?.content;
    return resolveSceneParticipants({
      playerIdentity: {
        canonicalName: playerIdentity.sceneName,
        aliases: [
          playerCharacter.name,
          ...(playerCharacter.aliases ?? []),
          playerIdentity.legalName,
          playerIdentity.sceneName,
        ],
      },
      storyState: storyStateJson ? safeParseStoryStateData(storyStateJson) : null,
      recentMessages: messages,
      latestUserMessage,
    });
  }, [messages, playerCharacter, playerIdentity, storyStateJson]);
  const storyChapters = useMemo(
    () =>
      story
        ? [...engineChapters]
            .filter((chapter) => chapter.storyId === story.id)
            .sort((left, right) => left.endsAtIndex - right.endsAtIndex)
        : [],
    [engineChapters, story],
  );
  const guidedGenerationActive = Boolean(
    story &&
      ((guidedGenerationStatus?.storyId === story.id &&
        guidedGenerationStatus.phase !== "done" &&
        guidedGenerationStatus.phase !== "error") ||
        backgroundJobs.some(
          (job) =>
            job.type === "guided_chapter_generate" &&
            job.storyId === story.id &&
            (job.status === "queued" || job.status === "running"),
        )),
  );
  const workspaceGuidedEligibility = story
    ? canGenerateGuidedChaptersAtWorkspace(messages, storyChapters)
    : { ok: false as const, reason: "Story not loaded." };
  const canOfferGenerateChapters = Boolean(
    story && isStoryEligibleForGuidedGeneration(story),
  );
  const canShowGenerateChapters = Boolean(
    canOfferGenerateChapters && workspaceGuidedEligibility.ok && !guidedGenerationActive,
  );
  const generateChaptersDisabledReason = guidedGenerationActive
    ? "Guided chapter generation is already running."
    : !workspaceGuidedEligibility.ok
      ? workspaceGuidedEligibility.reason
      : undefined;
  const resolveWorkspaceChapterLabels = useMemo(
    () => (count: number) => resolveUpcomingChapterLabels(messages, storyChapters, count),
    [messages, storyChapters],
  );
  const [composerState, setComposerState] = useState(initialComposerState);
  const [editingMessage, setEditingMessage] = useState<StoryMessage | null>(null);
  const [pageError, setPageError] = useState<string | null>(null);
  const [recentlyDeletedMessageId, setRecentlyDeletedMessageId] = useState<string | null>(null);
  const dismissUndoDelete = useCallback(() => setRecentlyDeletedMessageId(null), []);
  const [isSavingMessage, setIsSavingMessage] = useState(false);
  const [showGuidedPlanModal, setShowGuidedPlanModal] = useState(false);
  const [chatInput, setChatInput] = useState("");
  const assistDefaultsToDirector = useMemo(
    () => resolveAssistMode(messages, chatInput) === "director",
    [messages, chatInput],
  );
  const [chatError, setChatError] = useState<string | null>(null);
  const [generationFailure, setGenerationFailure] = useState<GenerationFailure | null>(null);
  const [generationFailureOpen, setGenerationFailureOpen] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);
  const [generationAttempt, setGenerationAttempt] = useState<number | null>(null);
  const [generationMaxAttempts, setGenerationMaxAttempts] = useState(
    STREAM_VALIDATION_MAX_ATTEMPTS,
  );
  const [streamingDraft, setStreamingDraft] = useState<string | null>(null);
  const streamingDraftRef = useRef<string | null>(null);
  const guidedStreamingDraft =
    story && guidedGenerationStatus?.storyId === story.id
      ? guidedGenerationStatus.streamingDraft
      : null;
  const showGuidedStreaming = Boolean(
    story &&
      guidedGenerationStatus?.storyId === story.id &&
      guidedGenerationStatus.phase === "generating",
  );
  const activeStreamingDraft = streamingDraft ?? guidedStreamingDraft;
  const showStreamingPanel = streamingDraft !== null || showGuidedStreaming;

  function formatStreamingStatusLabel() {
    const attemptSuffix =
      generationAttempt !== null
        ? ` Attempt ${generationAttempt}/${generationMaxAttempts}`
        : "";

    if (variantSession) {
      return `Generating candidate…${attemptSuffix}`;
    }
    if (guidedGenerationActive) {
      return "Generating chapter history…";
    }
    return `Generating…${attemptSuffix}`;
  }

  const storyStreamingCallbacks = {
    onChunk: (chunk: string) =>
      setStreamingDraft((prev) => {
        const next = (prev ?? "") + chunk;
        streamingDraftRef.current = next;
        return next;
      }),
    onChunkReset: () => {
      streamingDraftRef.current = "";
      setStreamingDraft("");
    },
    onGenerationAttempt: (attempt: number, maxAttempts: number) => {
      setGenerationAttempt(attempt);
      setGenerationMaxAttempts(maxAttempts);
    },
  };
  const streamingAbortRef = useRef<AbortController | null>(null);
  const [lastChatContent, setLastChatContent] = useState<string | null>(null);
  const [isGeneratingAssist, setIsGeneratingAssist] = useState(false);
  const [assistError, setAssistError] = useState<string | null>(null);
  const [manualMode, setManualMode] = useState(false);
  const [highlightedMessageId, setHighlightedMessageId] = useState<string | null>(null);
  const [assistantEditMessage, setAssistantEditMessage] = useState<StoryMessage | null>(null);
  const [assistantEditContent, setAssistantEditContent] = useState("");
  const [assistantEditError, setAssistantEditError] = useState<string | null>(null);
  const [isAssistantEditSaving, setIsAssistantEditSaving] = useState(false);
  const [storyIndexOpen, setStoryIndexOpen] = useState(false);
  const [moneyOpen, setMoneyOpen] = useState(false);
  const [phoneOpen, setPhoneOpen] = useState(false);
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [partyOpen, setPartyOpen] = useState(false);
  // Someone renamed in the story: sweep their old name out of the index when the story opens (no AI).
  useEffect(() => {
    if (storyId) void tidyStoryIndexIdentities(storyId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storyId]);
  // Story Schedule pop-up: shows what moving the calendar did, then fades after a few seconds.
  const visibleScheduleNotice = scheduleNotice && scheduleNotice.storyId === storyId ? scheduleNotice : null;
  useEffect(() => {
    if (!visibleScheduleNotice) return;
    const timer = window.setTimeout(() => dismissScheduleNotice(), 12000);
    return () => window.clearTimeout(timer);
  }, [visibleScheduleNotice, dismissScheduleNotice]);
  /** Experimental dice for the next turn: StoryEngine decides, always roll, or never roll. */
  const [diceMode, setDiceMode] = useState<"auto" | "roll" | "none">("auto");
  const [workspaceMenuOpen, setWorkspaceMenuOpen] = useState(false);
  const workspaceMenuRef = useRef<HTMLDivElement | null>(null);

  interface VariantCandidate {
    id: string;
    content: string;
    createdAt: string;
    speakerAttribution?: StoryMessage["speakerAttribution"];
  }
  interface VariantSession {
    messageId: string;
    candidates: VariantCandidate[];
    selectedIndex: number;
  }
  const [variantSession, setVariantSession] = useState<VariantSession | null>(null);
  const [isSwitchingVariant, setIsSwitchingVariant] = useState(false);

  const transcriptScrollRef = useRef<HTMLDivElement | null>(null);
  const chatComposerRef = useRef<HTMLDivElement | null>(null);
  const chatInputPinnedRef = useRef(false);
  const jumpChapterScrollRef = useRef(false);
  const scrollSyncRef = useRef({
    initialized: false,
    messageCount: 0,
    streamingDraft: null as string | null,
  });

  useEffect(() => {
    if (!storyId) {
      setStoryStateJson(null);
      return;
    }

    fetchStoryState(storyId).then((state) => {
      setStoryStateJson(state?.stateJson ?? null);
    });
  }, [fetchStoryState, messages.length, storyId]);

  useEffect(() => {
    setEditingMessage(null);
    setComposerState(initialComposerState);
    setChatInput("");
    setChatError(null);
    setIsGenerating(false);
    setLastChatContent(null);
    setIsGeneratingAssist(false);
    setAssistError(null);
    setManualMode(false);
    setAssistantEditMessage(null);
    setAssistantEditContent("");
    setAssistantEditError(null);
    setIsAssistantEditSaving(false);
    setVariantSession(null);
    setWorkspaceMenuOpen(false);
  }, [storyId]);

  useEffect(() => {
    if (!workspaceMenuOpen) return;

    function handleOutsidePointer(event: MouseEvent | TouchEvent) {
      const target = event.target;
      if (target instanceof Node && workspaceMenuRef.current?.contains(target)) {
        return;
      }
      setWorkspaceMenuOpen(false);
    }

    document.addEventListener("mousedown", handleOutsidePointer);
    document.addEventListener("touchstart", handleOutsidePointer);
    return () => {
      document.removeEventListener("mousedown", handleOutsidePointer);
      document.removeEventListener("touchstart", handleOutsidePointer);
    };
  }, [workspaceMenuOpen]);

  useEffect(() => {
    if (!story?.accentThemeKey || !isAccentThemeKey(story.accentThemeKey)) {
      setStoryThemeOverride(null);
      return;
    }

    setStoryThemeOverride({
      themeKey: story.accentThemeKey as AccentThemeKey,
      customAccent: story.accentThemeCustom,
    });

    return () => {
      setStoryThemeOverride(null);
    };
  }, [setStoryThemeOverride, story?.accentThemeCustom, story?.accentThemeKey]);

  useEffect(() => {
    setStorySkinOverride(isSkinKey(story?.skinKey) ? story.skinKey : null);
    return () => {
      setStorySkinOverride(null);
    };
  }, [setStorySkinOverride, story?.skinKey]);


  useEffect(() => {
    function handleJump(event: Event) {
      const custom = event as CustomEvent<StoryNavigationDetail>;
      const detail = custom.detail;
      if (!detail || detail.storyId !== storyId) {
        return;
      }

      const target = messages[detail.messageNumber - 1];
      if (!target) {
        return;
      }

      setHighlightedMessageId(target.id);

      if (!chatInputPinnedRef.current) {
        requestAnimationFrame(() => {
          const element = document.getElementById(`story-message-${target.id}`);
          element?.scrollIntoView({ block: "center", behavior: "smooth" });
        });
      }

      window.setTimeout(() => {
        setHighlightedMessageId((current) => (current === target.id ? null : current));
      }, 1500);
    }

    window.addEventListener(STORY_NAVIGATION_EVENT, handleJump);
    return () => window.removeEventListener(STORY_NAVIGATION_EVENT, handleJump);
  }, [messages, storyId]);



  useEffect(() => {
    if (!readerMode) {
      return;
    }

    setManualMode(false);
    setEditingMessage(null);
  }, [readerMode]);

  useEffect(() => {
    if (readerMode || !story) {
      return;
    }

    const previous = scrollSyncRef.current;
    const messageCount = messages.length;
    const draft = streamingDraft;
    const messagesChanged = messageCount !== previous.messageCount;
    const draftChanged = draft !== previous.streamingDraft;

    if (!previous.initialized) {
      scrollSyncRef.current = {
        initialized: true,
        messageCount,
        streamingDraft: draft,
      };
      return;
    }

    if (!messagesChanged && !draftChanged) {
      return;
    }

    scrollSyncRef.current = {
      initialized: true,
      messageCount,
      streamingDraft: draft,
    };

    if (jumpChapterScrollRef.current) {
      return;
    }

    if (chatInputPinnedRef.current) {
      requestAnimationFrame(() => ensureChatComposerVisible());
      return;
    }

    requestAnimationFrame(() => {
      const transcript = transcriptScrollRef.current;
      if (!transcript) {
        return;
      }
      transcript.scrollTo({ top: transcript.scrollHeight, behavior: "smooth" });
    });
  }, [messages, readerMode, story, streamingDraft]);

  const latestAssistantMessage = useMemo(() => {
    for (let index = messages.length - 1; index >= 0; index -= 1) {
      const message = messages[index];
      if (message?.role === "assistant") {
        return message;
      }
    }
    return null;
  }, [messages]);

  const latestDirectorIntentMessage = useMemo(() => {
    for (let index = messages.length - 1; index >= 0; index -= 1) {
      const message = messages[index];
      if (message?.role === "user" && message.directorIntent) {
        return message;
      }
    }
    return null;
  }, [messages]);

  if (!story || !universe || !playerCharacter) {
    return (
      <div className="space-y-8">
        <PageHeader
          eyebrow="Story Workspace"
          title="This story could not be found"
          description="Return to the stories list and open a different campaign."
        />
        <EmptyState
          title="Missing story"
          description="The requested story is not available in local storage."
          action={
            <Link to="/stories" className={buttonClasses()}>
              Back to Stories
            </Link>
          }
        />
      </div>
    );
  }

  const activeStory = story;
  const activeUniverse = universe;
  const activePlayerCharacter = playerCharacter;
  const showLatestChapterJumpButton =
    !readerMode &&
    !storyIndexOpen &&
    !storySettingsOpen &&
    !showGuidedPlanModal &&
    !generationFailureOpen &&
    !assistantEditMessage &&
    countGeneratedChapters(messages, storyChapters) > 1;

  function ensureChatComposerVisible(behavior: ScrollBehavior = "smooth") {
    const composer = chatComposerRef.current;
    if (!composer) {
      return;
    }

    const rect = composer.getBoundingClientRect();
    const visibleBottom = window.innerHeight - 56;
    if (rect.bottom > visibleBottom || rect.top < 0) {
      composer.scrollIntoView({ block: "end", behavior });
    }
  }

  function handleChatInputFocus() {
    chatInputPinnedRef.current = true;
    requestAnimationFrame(() => ensureChatComposerVisible());
  }

  function handleChatInputBlur() {
    window.setTimeout(() => {
      const composer = chatComposerRef.current;
      const active = document.activeElement;
      if (composer && active && composer.contains(active)) {
        return;
      }
      chatInputPinnedRef.current = false;
    }, 150);
  }

  function handleJumpToLatestChapter() {
    const targetMessage = getLatestChapterStartMessage(messages, storyChapters);
    if (!targetMessage) {
      return;
    }

    setHighlightedMessageId(targetMessage.id);
    jumpChapterScrollRef.current = true;

    window.setTimeout(() => {
      scrollToChapterHeader(targetMessage.id, transcriptScrollRef.current, "smooth", {
        allowMessageFallback: showChrome,
      });
      window.setTimeout(() => {
        jumpChapterScrollRef.current = false;
      }, 1500);
    }, 50);

    window.setTimeout(() => {
      setHighlightedMessageId((current) => (current === targetMessage.id ? null : current));
    }, 1500);
  }

  /** `sentText` is a turn from outside the composer (a text sent from the phone drawer). */
  async function handleSendChat(sentText?: string) {
    const input = sentText ?? chatInput;

    if (!input.trim()) {
      setChatError("Message content is required.");
      return;
    }

    // Parse explicit Director participation commands and strip them from the message
    const slashParticipate = sentText ? null : parseSlashParticipateCommand(input);
    const content = slashParticipate ? slashParticipate.strippedText || "." : input;
    const directorIntentOverride = slashParticipate?.intent;
    const isStoryEndingMarker = isStoryEndingText(content);

    setIsGenerating(true);
    setGenerationAttempt(1);
    streamingDraftRef.current = "";
    setStreamingDraft("");
    setChatError(null);
    setLastChatContent(content);
    if (!sentText) setChatInput("");

    const abortController = new AbortController();
    streamingAbortRef.current = abortController;

    try {
      await sendChatMessage(
        activeStory.id,
        content,
        {
          ...(directorIntentOverride ? { directorIntentOverride } : {}),
          ...(isStoryEndingMarker ? { skipAssistantResponse: true } : {}),
          ...(diceMode === "roll" && !sentText ? { forceRoll: true } : {}),
          ...(diceMode === "none" && !sentText ? { skipRoll: true } : {}),
          signal: abortController.signal,
          ...storyStreamingCallbacks,
        },
      );
      if (!sentText) setDiceMode("auto");
      // User sent a new message — lock the selected candidate, discard the rest
      setVariantSession(null);
    } catch (error) {
      const currentDraft = streamingDraftRef.current;
      const capturedDraft = currentDraft && currentDraft.trim() ? currentDraft : undefined;
      reportWorkspaceUiAudit({
        msg: "Story workspace displayed generation error",
        data: {
          storyId: activeStory.id,
          originalUserText: content,
          failureKind: isGenerationFailureError(error) ? error.failure.kind : null,
          failureStage: isGenerationFailureError(error) ? error.failure.stage : null,
          errorMessage: error instanceof Error ? error.message : "Unable to generate a response.",
        },
      });
      if (isGenerationFailureError(error)) {
        const failure = capturedDraft ? { ...error.failure, rawDraft: capturedDraft } : error.failure;
        const isCancelledWithNoDraft = failure.kind === "cancelled" && !failure.rawDraft;
        if (!isCancelledWithNoDraft) {
          setGenerationFailure(failure);
          setGenerationFailureOpen(true);
        }
        setChatError(error.failure.summaryMessage);
      } else {
        setChatError(
          error instanceof Error ? error.message : "Unable to generate a response.",
        );
      }
      if (!sentText) setChatInput(content);
      // A text from the phone whose turn didn't go in comes back off the phone.
      else void syncStoryPhone(activeStory.id);
    } finally {
      setIsGenerating(false);
      setGenerationAttempt(null);
      setGenerationMaxAttempts(STREAM_VALIDATION_MAX_ATTEMPTS);
      streamingDraftRef.current = null;
      setStreamingDraft(null);
      streamingAbortRef.current = null;
    }
  }

  function handleCancelGeneration() {
    streamingAbortRef.current?.abort();
  }

  async function handleRetryChat() {

    if (!lastChatContent) {
      return;
    }

    setIsGenerating(true);
    setChatError(null);

    try {
      await sendChatMessage(activeStory.id, lastChatContent);
    } catch (error) {
      reportWorkspaceUiAudit({
        msg: "Story workspace displayed retry generation error",
        data: {
          storyId: activeStory.id,
          originalUserText: lastChatContent,
          failureKind: isGenerationFailureError(error) ? error.failure.kind : null,
          failureStage: isGenerationFailureError(error) ? error.failure.stage : null,
          errorMessage: error instanceof Error ? error.message : "Unable to generate a response.",
        },
      });
      if (isGenerationFailureError(error)) {
        setGenerationFailure(error.failure);
        setGenerationFailureOpen(true);
        setChatError(error.failure.summaryMessage);
      } else {
        setChatError(
          error instanceof Error ? error.message : "Unable to generate a response.",
        );
      }
    } finally {
      setIsGenerating(false);
    }
  }

  async function handleRegenerateLastAssistant() {

    if (!latestAssistantMessage || !messages.length || messages[messages.length - 1]?.id !== latestAssistantMessage.id) {
      return;
    }

    // Snapshot current content and message ID before anything starts
    const snapshotContent = latestAssistantMessage.content;
    const snapshotMessageId = latestAssistantMessage.id;
    const snapshotSpeakerAttribution = latestAssistantMessage.speakerAttribution;

    // Seed the variant session immediately so the streaming label shows "Generating candidate…"
    setVariantSession((prev) => {
      if (!prev || prev.messageId !== snapshotMessageId) {
        return {
          messageId: snapshotMessageId,
          candidates: [{
            id: `c-0-${snapshotMessageId}`,
            content: snapshotContent,
            createdAt: new Date().toISOString(),
            speakerAttribution: snapshotSpeakerAttribution,
          }],
          selectedIndex: 0,
        };
      }
      return prev;
    });

    setIsGenerating(true);
    setGenerationAttempt(1);
    streamingDraftRef.current = "";
    setStreamingDraft("");
    setChatError(null);

    try {
      const newMessage = await regenerateLastAssistantMessage(activeStory.id, storyStreamingCallbacks);

      // Add the freshly generated candidate and select it
      setVariantSession((prev) => {
        const base = prev && prev.messageId === snapshotMessageId ? prev : {
          messageId: snapshotMessageId,
          candidates: [{
            id: `c-0-${snapshotMessageId}`,
            content: snapshotContent,
            createdAt: new Date().toISOString(),
            speakerAttribution: snapshotSpeakerAttribution,
          }],
          selectedIndex: 0,
        };
        const newCandidate: VariantCandidate = {
          id: `c-${base.candidates.length}-${Date.now()}`,
          content: newMessage.content,
          createdAt: new Date().toISOString(),
          speakerAttribution: newMessage.speakerAttribution,
        };
        return {
          ...base,
          candidates: [...base.candidates, newCandidate],
          selectedIndex: base.candidates.length,
        };
      });
    } catch (error) {
      // On failure: revert variant session to just the pre-existing candidates (remove seeded empty slot)
      setVariantSession((prev) => {
        if (!prev || prev.messageId !== snapshotMessageId) return prev;
        // If we only seeded one candidate (the original), tear down the session entirely
        if (prev.candidates.length <= 1) return null;
        return prev;
      });
      if (isGenerationFailureError(error)) {
        const currentDraft = streamingDraftRef.current;
        const capturedDraft = currentDraft && currentDraft.trim() ? currentDraft : undefined;
        const failure = capturedDraft ? { ...error.failure, rawDraft: capturedDraft } : error.failure;
        const isCancelledWithNoDraft = failure.kind === "cancelled" && !failure.rawDraft;
        if (!isCancelledWithNoDraft) {
          setGenerationFailure(failure);
          setGenerationFailureOpen(true);
        }
        setChatError(error.failure.summaryMessage);
      } else {
        setChatError(
          error instanceof Error ? error.message : "Unable to regenerate the last reply.",
        );
      }
    } finally {
      setIsGenerating(false);
      setGenerationAttempt(null);
      setGenerationMaxAttempts(STREAM_VALIDATION_MAX_ATTEMPTS);
      streamingDraftRef.current = null;
      setStreamingDraft(null);
    }
  }

  async function handleSelectVariant(index: number) {
    if (!variantSession || !latestAssistantMessage || isSwitchingVariant) return;
    const candidate = variantSession.candidates[index];
    if (!candidate || index === variantSession.selectedIndex) return;

    // Persist the candidate first so the variant control never points at text
    // that the transcript has not accepted as canonical yet.
    setIsSwitchingVariant(true);
    try {
      const selected = await selectAssistantMessageCandidate(
        latestAssistantMessage.id,
        candidate.content,
        candidate.speakerAttribution,
      );
      if (!selected) {
        throw new Error("The selected response could not be saved.");
      }
      setVariantSession((prev) => prev ? { ...prev, selectedIndex: index } : null);
    } catch {
      setChatError("Unable to save the selected response variant.");
    } finally {
      setIsSwitchingVariant(false);
    }
  }

  function formatDirectorIntent(intent: NonNullable<StoryMessage["directorIntent"]>) {
    const parts: string[] = [];
    if (intent.timeSkip) {
      parts.push(`Time skip: ${intent.timeSkip.amount} ${intent.timeSkip.unit}`);
    }
    if (intent.sceneCut) {
      parts.push(intent.target?.trim() ? `Scene cut: ${intent.target.trim()}` : "Scene cut");
    }
    if (intent.clearParticipantCapabilityOverrides) {
      parts.push("Clear participation overrides");
    }
    if (intent.clearedParticipantKeys?.length) {
      parts.push(`Clear participation: ${intent.clearedParticipantKeys.join(", ")}`);
    }
    if (intent.participantCapabilityOverrides?.length) {
      parts.push(
        intent.participantCapabilityOverrides
          .map((override) => `Participate ${override.participantKey}`)
          .join(" · "),
      );
    }
    return parts.length ? parts.join(" · ") : "Director intent";
  }

  async function handleUndoDirectorIntent() {
    if (!latestDirectorIntentMessage) {
      return;
    }

    if (!latestAssistantMessage || messages[messages.length - 1]?.id !== latestAssistantMessage.id) {
      return;
    }

    setChatError(null);
    setVariantSession(null);
    try {
      await setMessageDirectorIntent(latestDirectorIntentMessage.id, null);
      await regenerateLastAssistantMessage(activeStory.id);
    } catch (error) {
      setChatError(error instanceof Error ? error.message : "Unable to undo director intent.");
    }
  }

  function handleOpenAssistantEdit() {
    if (!latestAssistantMessage || !messages.length || messages[messages.length - 1]?.id !== latestAssistantMessage.id) {
      return;
    }

    setAssistantEditMessage(latestAssistantMessage);
    setAssistantEditContent(latestAssistantMessage.content);
    setAssistantEditError(null);
  }

  async function handleSaveAssistantEdit() {
    if (!assistantEditMessage) {
      return;
    }

    if (assistantEditMessage.role !== "assistant") {
      setAssistantEditError("Only assistant messages can be edited.");
      return;
    }

    if (!assistantEditContent.trim()) {
      setAssistantEditError("Message content is required.");
      return;
    }

    setIsAssistantEditSaving(true);
    setAssistantEditError(null);

    try {
      const saved = await editAssistantMessage(assistantEditMessage.id, assistantEditContent);
      if (!saved) {
        throw new Error("The edited message could not be saved.");
      }
      setVariantSession(null);
      setAssistantEditMessage(null);
      setAssistantEditContent("");
    } catch (error) {
      setAssistantEditError(
        error instanceof Error ? error.message : "Unable to save changes.",
      );
    } finally {
      setIsAssistantEditSaving(false);
    }
  }

  function handleCloseAssistantEdit() {
    if (isAssistantEditSaving) {
      return;
    }
    setAssistantEditMessage(null);
    setAssistantEditContent("");
    setAssistantEditError(null);
  }

  async function handleGeneratePlayerAssist() {

    setIsGeneratingAssist(true);
    setAssistError(null);

    try {
      const existingText = chatInput;
      const suggestion = await generatePlayerAssistMessage(activeStory.id, {
        existingText: existingText.trim() ? existingText : undefined,
      });

      setChatInput((current) => {
        const base = current ?? "";
        if (!base.trim()) {
          return suggestion;
        }
        return appendAdditiveText(base, suggestion);
      });
    } catch (error) {
      setAssistError(
        error instanceof Error
          ? error.message
          : assistDefaultsToDirector
            ? "Unable to generate a Director note."
            : "Unable to generate a player suggestion.",
      );
    } finally {
      setIsGeneratingAssist(false);
    }
  }

  function applyComposerPreset(role: StoryMessageRole, speakerType?: StoryMessageSpeakerType) {
    if (role === "user") {
      setComposerState({
        role: "user",
        speakerType: "player",
        speakerName: "",
        content: "",
      });
      setEditingMessage(null);
      return;
    }

    if (role === "system") {
      setComposerState({
        role: "system",
        speakerType: "system",
        speakerName: "",
        content: "",
      });
      setEditingMessage(null);
      return;
    }

    setComposerState({
      role: "assistant",
      speakerType: speakerType ?? "canon",
      speakerName: "",
      content: "",
    });
    setEditingMessage(null);
  }

  function populateComposerFromMessage(message: StoryMessage) {

    setEditingMessage(message);
    setComposerState({
      role: message.role,
      speakerType:
        message.speakerType ??
        (message.role === "user"
          ? "player"
          : message.role === "system"
            ? "system"
            : "canon"),
      speakerName: message.speakerName ?? "",
      content: message.content,
    });
  }

  async function handleSubmitMessage(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!composerState.content.trim()) {
      setPageError("Message content is required.");
      return;
    }

    if (
      composerState.role === "assistant" &&
      composerState.speakerType === "canon" &&
      !composerState.speakerName.trim()
    ) {
      setPageError("Canon lines need a speaker name for the timeline.");
      return;
    }

    setIsSavingMessage(true);
    setPageError(null);

    try {
      if (editingMessage) {
        await updateMessage(editingMessage.id, {
          role: composerState.role,
          speakerType:
            composerState.role === "user"
              ? composerState.speakerType
              : composerState.role === "system"
                ? "system"
                : composerState.speakerType,
          speakerName:
            composerState.role === "assistant" &&
            composerState.speakerType === "canon"
              ? composerState.speakerName
              : undefined,
          content: composerState.content,
        });
      } else {
        await createMessage({
          storyId: activeStory.id,
          role: composerState.role,
          speakerType:
            composerState.role === "user"
              ? composerState.speakerType
              : composerState.role === "system"
                ? "system"
                : composerState.speakerType,
          speakerName:
            composerState.role === "assistant" &&
            composerState.speakerType === "canon"
              ? composerState.speakerName
              : undefined,
          content: composerState.content,
        });
      }

      setEditingMessage(null);
      setComposerState(initialComposerState);
    } catch (error) {
      setPageError(
        error instanceof Error ? error.message : "Unable to save the message.",
      );
    } finally {
      setIsSavingMessage(false);
    }
  }

  async function handleDeleteMessage(message: StoryMessage) {

    const confirmed = window.confirm("Delete this message from the timeline?");

    if (!confirmed) {
      return;
    }

    await deleteMessage(message.id);
    setRecentlyDeletedMessageId(message.id);

    if (editingMessage?.id === message.id) {
      setEditingMessage(null);
      setComposerState(initialComposerState);
    }
  }

  return (
    <div className="flex min-h-[72vh] flex-col pb-28 lg:pb-14">
      {branchFromMessage ? (
        <StoryWorkspaceViewportPortal>
        <div
          className="fixed inset-0 z-[80] flex items-center justify-center bg-app/80 p-4"
          onClick={() => !isCreatingBranch && setBranchFromMessage(null)}
        >
          <Panel
            variant="flat"
            padding="lg"
            role="dialog"
            aria-modal="true"
            aria-labelledby="branch-story-title"
            className="w-full max-w-md"
            onClick={(event: React.MouseEvent) => event.stopPropagation()}
          >
            <div id="branch-story-title" className="text-[9px] font-bold uppercase tracking-[0.22em] text-accent-soft">
              Branch story
            </div>
            <p className="mt-3 text-sm leading-6 text-ink-muted">
              Creates a new story with everything up to and including this message, so you can take it in a
              different direction. The original story stays exactly as it is. The branch rebuilds its own
              Story Index in the background.
            </p>
            <div className="mt-4">
              <Field label="Branch title">
                <TextInput
                  value={branchTitle}
                  autoFocus
                  disabled={isCreatingBranch}
                  onChange={(event) => setBranchTitle(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" && branchTitle.trim()) void handleCreateBranch();
                  }}
                />
              </Field>
            </div>
            {branchError ? <div className="mt-3 rounded-[8px] border border-rose-400/20 bg-rose-400/10 px-4 py-3 text-sm text-rose-200">{branchError}</div> : null}
            <div className="mt-4 flex justify-end gap-3">
              <Button variant="secondary" onClick={() => setBranchFromMessage(null)} disabled={isCreatingBranch}>
                Cancel
              </Button>
              <Button onClick={() => void handleCreateBranch()} disabled={isCreatingBranch || !branchTitle.trim()}>
                {isCreatingBranch ? "Creating…" : "Create Branch"}
              </Button>
            </div>
          </Panel>
        </div>
        </StoryWorkspaceViewportPortal>
      ) : null}
      <GenerationFailureModal
        open={generationFailureOpen}
        failure={generationFailure}
        onClose={() => setGenerationFailureOpen(false)}
        onRetry={() => {
          setGenerationFailureOpen(false);
          void handleRetryChat();
        }}
      />

      {activeStory && playerCharacter && universe ? (
        <GuidedChapterPlanModal
          open={showGuidedPlanModal}
          onClose={() => setShowGuidedPlanModal(false)}
          title="Generate chapters"
          description="Plan upcoming chapters, then Story Engine will stage Director beats, narrate scenes, end each chapter, and index incrementally."
          submitLabel="Generate Chapters"
              initialOverallDirection={activeStory.openingPrompt ?? ""}
          resolveChapterLabels={resolveWorkspaceChapterLabels}
          onGeneratePlan={async ({ overallDirection, chapterLabels, chapters }) => {
            const plan = await generateGuidedChapterPlan({
              storyId: activeStory.id,
              overallDirection,
              chapterLabels,
              chapters,
              universeName: universe.name,
              playerName: playerCharacter.name,
              currentSituation: activeStory.openingPrompt ?? "",
            });
            return plan?.chapters ?? null;
          }}
          onSubmit={async (plan) => {
            const result = await queueGuidedChapterJob(activeStory.id, {
              entry: "workspace",
              plan,
            });
            if (result.duplicate) {
              throw new Error("Guided chapter generation is already running for this story.");
            }
          }}
        />
      ) : null}

      <StoryWorkspaceViewportPortal>
      <div
        className={[
          "fixed inset-0 z-[70]",
          assistantEditMessage ? "pointer-events-auto" : "pointer-events-none",
        ].join(" ")}
        aria-hidden={!assistantEditMessage}
      >
        <button
          type="button"
          aria-label="Close editor"
          className={[
            "absolute inset-0 bg-app/80 backdrop-blur-sm transition-opacity duration-200",
            assistantEditMessage ? "opacity-100" : "opacity-0",
          ].join(" ")}
          onClick={handleCloseAssistantEdit}
        />
        <div
          className={[
            "absolute inset-0 flex items-center justify-center p-4 transition-opacity duration-200",
            assistantEditMessage ? "opacity-100" : "opacity-0",
          ].join(" ")}
        >
          <div className="w-full max-w-2xl">
            <Panel variant="flat" padding="lg" role="dialog" aria-modal="true">
              <div className="text-[9px] font-bold uppercase tracking-[0.22em] text-accent-soft">
                Edit Last AI Message
              </div>
              <div className="mt-4 space-y-4">
                <TextAreaInput
                  defaultHeightPx={240}
                  minHeightPx={200}
                  maxHeightPx={520}
                  value={assistantEditContent}
                  onChange={(event) => setAssistantEditContent(event.target.value)}
                />
                {assistantEditError ? (
                  <div className="rounded-[8px] border border-rose-400/20 bg-rose-400/10 px-4 py-3 text-sm text-rose-200">
                    {assistantEditError}
                  </div>
                ) : null}
                <div className="flex flex-col gap-3 sm:flex-row sm:justify-end">
                  <Button variant="ghost" onClick={handleCloseAssistantEdit}>
                    Cancel
                  </Button>
                  <Button onClick={handleSaveAssistantEdit} disabled={isAssistantEditSaving}>
                    {isAssistantEditSaving ? "Saving..." : "Save"}
                  </Button>
                </div>
              </div>
            </Panel>
          </div>
        </div>
      </div>
      </StoryWorkspaceViewportPortal>
      <div className="border-b border-divider/[0.3] pb-4">
        <div className="text-[9px] font-bold uppercase tracking-[0.22em] text-accent-soft">
          {activeUniverse.name} · {activePlayerCharacter.name}
        </div>
        <h1 className="mt-2 text-[22px] font-extrabold leading-tight tracking-[-0.02em] text-ink">
          {activeStory.title}
        </h1>
        {!readerMode && activeStory.openingPrompt ? (
          <p className="mt-1.5 line-clamp-2 text-[13px] leading-6 text-ink-muted">
            {activeStory.openingPrompt}
          </p>
        ) : null}
      </div>

      <StoryWorkspaceViewportPortal>
        <div className="fixed bottom-10 left-0 right-0 z-50 flex flex-col lg:left-[266px]">
          <GuidedChapterProgressBar storyId={storyId} />
        </div>
        <div
          className={[
            "fixed bottom-0 right-0 z-30 flex items-center justify-between border-t border-divider/[0.3] bg-app px-4 py-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]",
            readerMode ? "left-0" : "left-0 lg:left-[266px]",
          ].join(" ")}
        >
          <div className="flex min-w-0 items-center gap-3">
            <span className="shrink-0 text-[11px] text-white/30">
              {messages.length} {messages.length === 1 ? "entry" : "entries"}
            </span>
            <StoryMoneyBar
              story={activeStory}
              disabled={isGenerating}
              onOpen={() => {
                setWorkspaceMenuOpen(false);
                setMoneyOpen(true);
              }}
            />
            <StoryHeatBar story={activeStory} />
            {(activeStory.experiments?.sheet || activeStory.experiments?.resources || activeStory.experiments?.inventory) && activeStory.rpg ? (
              <StoryPartyBar
                story={activeStory}
                onOpen={() => {
                  setWorkspaceMenuOpen(false);
                  setPartyOpen(true);
                }}
              />
            ) : null}
            {activeStory.experiments?.schedule ? (
              <button
                type="button"
                title="Story Schedule"
                aria-label="Story Schedule"
                onClick={() => {
                  setWorkspaceMenuOpen(false);
                  setScheduleOpen(true);
                }}
                className="flex shrink-0 items-center rounded-[6px] p-[7px] text-white/45 transition hover:bg-white/[0.05] hover:text-white/75"
              >
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <rect x="3" y="4.5" width="18" height="16.5" rx="2.5" />
                  <path d="M3 9.5h18M8 2.5v4M16 2.5v4" />
                </svg>
              </button>
            ) : null}
            {activeStory.experiments?.phone ? (
              <button
                type="button"
                title="Phone"
                aria-label="Phone"
                onClick={() => {
                  setWorkspaceMenuOpen(false);
                  setPhoneOpen(true);
                }}
                className="flex shrink-0 items-center rounded-[6px] p-[7px] text-white/45 transition hover:bg-white/[0.05] hover:text-white/75"
              >
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <rect x="6" y="2" width="12" height="20" rx="2.5" />
                  <path d="M11 18h2" />
                </svg>
              </button>
            ) : null}
          </div>
          <div className="flex items-center gap-0.5">
            <WorkspaceIconBtn
              label="Settings"
              onClick={() => {
                setWorkspaceMenuOpen(false);
                setStorySettingsOpen(true);
              }}
              icon={<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06-.06a2 2 0 0 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>}
            />
            <WorkspaceIconBtn
              label="Story State"
              active={storyIndexOpen}
              onClick={() => {
                setWorkspaceMenuOpen(false);
                setStoryIndexOpen((c) => !c);
              }}
              icon={<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/><path d="M8 7h8M8 11h6"/></svg>}
            />

            <div ref={workspaceMenuRef} className="relative">
              <WorkspaceIconBtn
                label="More"
                active={workspaceMenuOpen}
                onClick={() => setWorkspaceMenuOpen((open) => !open)}
                icon={<span className="block min-w-[18px] text-center text-[14px] font-bold leading-none tracking-[0.08em]">•••</span>}
              />
              {workspaceMenuOpen ? (
                <div className="absolute bottom-full right-0 z-50 mb-2 w-44 overflow-hidden rounded-[10px] border border-divider/50 bg-app-elevated p-1.5 shadow-hero">
                  <button
                    type="button"
                    disabled={isGenerating}
                    onClick={() => {
                      setShowChrome(!showChrome);
                      setWorkspaceMenuOpen(false);
                    }}
                    className={cn(
                      "flex w-full items-center gap-2 rounded-[7px] px-3 py-2 text-left text-xs transition disabled:opacity-40",
                      showChrome ? "bg-panel-muted text-accent" : "text-ink-soft hover:bg-panel-muted/50",
                    )}
                  >
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>
                    Bubble view
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setReaderMode(!readerMode);
                      setWorkspaceMenuOpen(false);
                    }}
                    className={cn(
                      "flex w-full items-center gap-2 rounded-[7px] px-3 py-2 text-left text-xs transition",
                      readerMode ? "bg-panel-muted text-accent" : "text-ink-soft hover:bg-panel-muted/50",
                    )}
                  >
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/></svg>
                    Reader mode
                  </button>
                  {!readerMode ? (
                    <button
                      type="button"
                      disabled={isGenerating}
                      onClick={() => {
                        setManualMode((current) => !current);
                        setWorkspaceMenuOpen(false);
                      }}
                      className={cn(
                        "flex w-full items-center gap-2 rounded-[7px] px-3 py-2 text-left text-xs transition disabled:opacity-40",
                        manualMode ? "bg-panel-muted text-accent" : "text-ink-soft hover:bg-panel-muted/50",
                      )}
                    >
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4 12.5-12.5z"/></svg>
                      Manual entry
                    </button>
                  ) : null}
                </div>
              ) : null}
            </div>
          </div>
        </div>
      </StoryWorkspaceViewportPortal>

      <div ref={transcriptScrollRef} className="mt-4 min-h-0 flex-1 overflow-auto pr-1">
        {messages.length ? (
          showChrome && !readerMode ? (
            <div className="space-y-1">
              {(() => {
                const nodes: React.ReactNode[] = [];

                for (const message of messages) {
                  if (streamingDraft !== null && message.role === "assistant" && message.id === latestAssistantMessage?.id) {
                    continue;
                  }

                  nodes.push(
                    <StoryMessageBubble
                      key={message.id}
                      message={message}
                      playerCharacterName={activePlayerCharacter.name}
                      playerLegalName={activePlayerCharacter.name}
                      playerSceneName={playerSceneName}
                      playerPronouns={playerEffectivePronouns}
                      playerAliases={normalizePlayerCharacterAliases(activePlayerCharacter.aliases)}
                              onEdit={populateComposerFromMessage}
                      onQuickEdit={handleOpenAssistantEdit}
                      onRegenerate={handleRegenerateLastAssistant}
                      isLatestAssistant={message.id === latestAssistantMessage?.id}
                      onDelete={handleDeleteMessage}
                      onBranch={openBranchDialog}
                      highlighted={highlightedMessageId === message.id}
                    />,
                  );
                  // A rolled turn shows its dice result right under it, as in the reading view.
                  if (message.roll) nodes.push(<StoryRollCard key={`roll-${message.id}`} roll={message.roll} />);
                }

                return nodes;
              })()}
            </div>
          ) : (
            <StoryTranscriptView
              messages={messages}
              playerCharacterName={activePlayerCharacter.name}
              playerSceneName={playerSceneName}
              playerPronouns={playerEffectivePronouns}
              playerAliases={normalizePlayerCharacterAliases(activePlayerCharacter.aliases)}
              chapters={storyChapters}
              highlightedMessageId={highlightedMessageId}
              resolvedParticipants={resolvedParticipants}
              onBranchFromChapter={readerMode ? undefined : openBranchDialog}
              className={[
                readerMode ? "pb-8" : "",
                textSize === "sm"
                  ? "text-[14px] leading-7 sm:text-[14px] sm:leading-7"
                  : textSize === "lg"
                    ? "text-[18px] leading-9 sm:text-[17px] sm:leading-8"
                    : textSize === "xl"
                      ? "text-[20px] leading-10 sm:text-[18px] sm:leading-9"
                      : "",
              ]
                .filter(Boolean)
                .join(" ")}
            />
          )
        ) : (
          <EmptyState
            title="No timeline entries yet"
            description="Add user turns, canon character lines, narrator beats, or system notes to start the story."
          />
        )}
      </div>

      {showStreamingPanel ? (
        <div className="mt-2 rounded-[10px] border border-divider/[0.35] bg-app-elevated px-3 py-3 opacity-80">
          <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.18em] text-ink-muted">
            <span className="animate-pulse text-accent">●</span>
            {formatStreamingStatusLabel()}
          </div>
          {activeStreamingDraft ? (
            <div className="mt-2 whitespace-pre-wrap text-sm leading-7 text-ink-soft">
              {activeStreamingDraft}
            </div>
          ) : null}
        </div>
      ) : null}

      {!readerMode ? (
        latestAssistantMessage && messages[messages.length - 1]?.id === latestAssistantMessage.id ? (
          <Panel variant="flat" className="mt-4" padding="sm">
            {latestDirectorIntentMessage?.directorIntent ? (
              <div className="mb-3 flex flex-col gap-3 rounded-[9px] border border-divider/[0.4] bg-panel-muted/50 px-3 py-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="text-sm text-ink-muted">
                  Director intent applied:{" "}
                  <span className="text-ink-soft">
                    {formatDirectorIntent(latestDirectorIntentMessage.directorIntent)}
                  </span>
                </div>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => void handleUndoDirectorIntent()}
                  disabled={isGenerating || isGeneratingAssist}
                >
                  Undo
                </Button>
              </div>
            ) : null}
            {variantSession && variantSession.messageId === latestAssistantMessage.id && variantSession.candidates.length > 1 ? (
              <div className="mb-3 flex flex-col gap-3 rounded-[9px] border border-divider/[0.4] bg-panel-muted/50 px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between">
                <div className="text-sm text-ink-muted">
                  Response{" "}
                  <span className="font-semibold text-ink-soft">
                    {variantSession.selectedIndex + 1} of {variantSession.candidates.length}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => void handleSelectVariant(variantSession.selectedIndex - 1)}
                  disabled={isGenerating || isSwitchingVariant || variantSession.selectedIndex === 0}
                  >
                    ← Previous
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => void handleSelectVariant(variantSession.selectedIndex + 1)}
                  disabled={isGenerating || isSwitchingVariant || variantSession.selectedIndex === variantSession.candidates.length - 1}
                  >
                    Next →
                  </Button>
                </div>
              </div>
            ) : null}
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="text-sm text-ink-muted">Last AI message</div>
              <div className="flex flex-col gap-3 sm:flex-row">
                <Button
                  variant="secondary"
                  onClick={handleOpenAssistantEdit}
                  disabled={isGenerating || isGeneratingAssist}
                >
                  Edit
                </Button>
                <Button
                  variant="ghost"
                  onClick={handleRegenerateLastAssistant}
                  disabled={isGenerating || isGeneratingAssist}
                >
                  Regenerate
                </Button>
              </div>
            </div>
          </Panel>
        ) : null
      ) : null}

      {readerMode ? null : (
        <div ref={chatComposerRef}>
          <Panel variant="flat" className="mt-4" padding="sm">
          <div className="space-y-5">
            <div className="flex items-center justify-between gap-4">
              <div>
                <div className="text-[9px] font-bold uppercase tracking-[0.22em] text-accent-soft">
                  Chat
                </div>
                <div className="mt-2 text-[15px] font-semibold text-ink">
                  Send a turn and generate the next reply
                </div>
              </div>
              {chatError ? (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={handleRetryChat}
                  disabled={isGenerating || isGeneratingAssist || !lastChatContent}
                >
                  Retry
                </Button>
              ) : null}
            </div>

            <Field
              label="Your Message"
              help={
                assistDefaultsToDirector
                  ? "Your next turn — a Director staging note, player action, or intent. The AI replies with the following scene."
                  : "Your next turn — actions, dialogue, or intent. The AI replies with the following scene."
              }
            >
              <TextAreaInput
                defaultHeightPx={220}
                minHeightPx={180}
                maxHeightPx={420}
                value={chatInput}
                onChange={(event) => setChatInput(event.target.value)}
                onFocus={handleChatInputFocus}
                onBlur={handleChatInputBlur}
                disabled={guidedGenerationActive}
                placeholder={
                  assistDefaultsToDirector
                    ? `Write a Director note (${formatDirectorNoteComposerHint()}) or your character's next action.`
                    : "Write what your character does or says next."
                }
              />
            </Field>

            {chatError ? (
              <div className="rounded-[8px] border border-rose-400/20 bg-rose-400/10 px-4 py-3 text-sm text-rose-200">
                {chatError}
              </div>
            ) : null}

            {assistError ? (
              <div className="rounded-[8px] border border-rose-400/20 bg-rose-400/10 px-4 py-3 text-sm text-rose-200">
                {assistError}
              </div>
            ) : null}

            <div className="flex flex-col gap-3 sm:flex-row">
              {activeStory.experiments?.dice ? (
                <button
                  type="button"
                  title="Dice for this turn: StoryEngine decides, always roll, or no roll"
                  disabled={isGenerating || guidedGenerationActive}
                  onClick={() => setDiceMode((mode) => (mode === "auto" ? "roll" : mode === "roll" ? "none" : "auto"))}
                  className={cn(
                    "flex items-center justify-center gap-2 rounded-[8px] border px-3.5 py-2 text-sm font-medium transition disabled:opacity-50",
                    diceMode === "roll"
                      ? "border-amber-300/60 bg-amber-300/15 text-ink"
                      : diceMode === "none"
                        ? "border-divider/70 text-ink-muted line-through decoration-ink-muted/60"
                        : "border-divider/70 text-ink-muted hover:text-ink",
                  )}
                >
                  <span aria-hidden>🎲</span> {diceMode === "roll" ? "Roll this" : diceMode === "none" ? "No roll" : "Dice: auto"}
                </button>
              ) : null}
              <Button onClick={() => void handleSendChat()} disabled={isGenerating || guidedGenerationActive}>
                {isGenerating ? "Generating Scene..." : guidedGenerationActive ? "Generating chapters…" : "Send"}
              </Button>
              {isGenerating ? (
                <Button variant="secondary" onClick={handleCancelGeneration}>
                  Cancel
                </Button>
              ) : null}
              <Button
                variant="secondary"
                onClick={handleGeneratePlayerAssist}
                disabled={isGenerating || isGeneratingAssist}
              >
                {isGeneratingAssist
                  ? assistDefaultsToDirector
                    ? "Generating Direction..."
                    : "Generating Response..."
                  : assistDefaultsToDirector
                    ? "Generate Direction"
                    : "Generate Response"}
              </Button>
              <Button
                variant="ghost"
                onClick={() => setChatInput("")}
                disabled={isGenerating || isGeneratingAssist || !chatInput.trim()}
              >
                Clear
              </Button>
              {canOfferGenerateChapters ? (
                <Button
                  variant="secondary"
                  onClick={() => setShowGuidedPlanModal(true)}
                  disabled={!canShowGenerateChapters}
                  title={generateChaptersDisabledReason}
                >
                  Generate Chapters
                </Button>
              ) : null}
            </div>
            {canOfferGenerateChapters && generateChaptersDisabledReason ? (
              <p className="text-xs text-ink-muted">{generateChaptersDisabledReason}</p>
            ) : null}
          </div>
        </Panel>
        </div>
      )}

      {readerMode ? null : manualMode || editingMessage ? (
      <Panel variant="flat" className="mt-4" padding="sm">
        <form className="space-y-5" onSubmit={handleSubmitMessage}>
          <div className="flex items-center justify-between gap-4">
            <div>
              <div className="text-[9px] font-bold uppercase tracking-[0.22em] text-accent-soft">
                {editingMessage ? "Edit Entry" : "Add Entry"}
              </div>
              <div className="mt-2 text-[15px] font-semibold text-ink">
                Manual timeline entry
              </div>
            </div>
            {editingMessage ? (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setEditingMessage(null);
                  setComposerState(initialComposerState);
                }}
              >
                Cancel
              </Button>
            ) : null}
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <Field
              label="Role"
              help="Timeline slot: user for player turns, assistant for AI/world lines, system for internal notes."
            >
              <SelectInput
                value={composerState.role}
                onChange={(event) => {
                  const role = event.target.value as StoryMessageRole;
                  setComposerState((currentState) => ({
                    ...currentState,
                    role,
                    speakerType:
                      role === "user"
                        ? currentState.speakerType === "author"
                          ? "author"
                          : currentState.speakerType === "continue"
                            ? "continue"
                          : currentState.speakerType === "director"
                            ? "director"
                            : "player"
                        : role === "system"
                          ? "system"
                          : currentState.speakerType === "player" ||
                            currentState.speakerType === "author" ||
                              currentState.speakerType === "continue" ||
                              currentState.speakerType === "director" ||
                              currentState.speakerType === "system"
                            ? "canon"
                            : currentState.speakerType,
                    speakerName: role === "assistant" ? currentState.speakerName : "",
                  }));
                }}
              >
                <option value="user">user</option>
                <option value="assistant">assistant</option>
                <option value="system">system</option>
              </SelectInput>
            </Field>

            <Field
              label="Speaker Type"
              help="Who is speaking — player, narrator, canon NPC, director beat, continue, or author note."
            >
              <SelectInput
                value={composerState.speakerType}
                onChange={(event) =>
                  setComposerState((currentState) => ({
                    ...currentState,
                    speakerType: event.target.value as StoryMessageSpeakerType,
                    speakerName: event.target.value === "canon" ? currentState.speakerName : "",
                  }))
                }
                disabled={composerState.role !== "assistant"}
              >
                {composerState.role === "assistant" ? (
                  <>
                    <option value="canon">canon</option>
                    <option value="narrator">narrator</option>
                  </>
                ) : composerState.role === "system" ? (
                  <option value="system">system</option>
                ) : (
                  <>
                    <option value="player">player</option>
                    <option value="continue">continue</option>
                    <option value="director">director</option>
                    <option value="author">author</option>
                  </>
                )}
              </SelectInput>
            </Field>
          </div>

          {composerState.role === "assistant" && composerState.speakerType === "canon" ? (
            <Field
              label="Speaker Name"
              hint="Required for canon lines"
              help="Displayed name for canon NPC dialogue. Required when Speaker Type is canon."
            >
              <TextInput
                value={composerState.speakerName}
                onChange={(event) =>
                  setComposerState((currentState) => ({
                    ...currentState,
                    speakerName: event.target.value,
                  }))
                }
                placeholder="Example: Captain Reyes"
              />
            </Field>
          ) : null}

          <Field
            label="Content"
            help="Full message body inserted into the timeline exactly as written."
          >
            <TextAreaInput
              defaultHeightPx={260}
              minHeightPx={220}
              maxHeightPx={560}
              value={composerState.content}
              onChange={(event) =>
                setComposerState((currentState) => ({
                  ...currentState,
                  content: event.target.value,
                }))
              }
              placeholder="Write the next user turn, narrator beat, canon line, or system note."
            />
          </Field>

          {pageError ? (
            <div className="rounded-2xl border border-rose-400/20 bg-rose-400/10 px-4 py-3 text-sm text-rose-200">
              {pageError}
            </div>
          ) : null}

          <div className="flex flex-col gap-3 sm:flex-row">
            <Button type="submit" disabled={isSavingMessage}>
              {isSavingMessage ? "Saving..." : editingMessage ? "Save Entry" : "Add Entry"}
            </Button>
            <Button
              type="button"
              variant="secondary"
              onClick={() => applyComposerPreset("assistant", "narrator")}
            >
              Narrator Preset
            </Button>
          </div>
        </form>
      </Panel>
      ) : null}

      {storyId ? (
        <>
          {/* Portalled so iOS Safari layers them above the portalled bottom bar
              and Jump button (the page wrapper's backface-visibility flattens
              everything inside it beneath body-level fixed elements). */}
          <StoryWorkspaceViewportPortal>
            <StoryMoneyDrawer open={moneyOpen} onClose={() => setMoneyOpen(false)} storyId={storyId} />
            {activeStory?.experiments?.schedule ? (
              <StoryScheduleDrawer open={scheduleOpen} onClose={() => setScheduleOpen(false)} storyId={storyId} />
            ) : null}
            {activeStory?.rpg ? <StoryPartyDrawer open={partyOpen} onClose={() => setPartyOpen(false)} storyId={storyId} /> : null}
            {visibleScheduleNotice ? (
              <button
                type="button"
                onClick={() => {
                  dismissScheduleNotice();
                  if (visibleScheduleNotice.title === "Party") setPartyOpen(true);
                  else setScheduleOpen(true);
                }}
                className="fixed bottom-16 left-1/2 z-[90] w-[min(92vw,26rem)] -translate-x-1/2 rounded-[12px] border border-divider/50 bg-app-elevated/95 px-3.5 py-2.5 text-left shadow-hero backdrop-blur"
              >
                <div className="text-[9px] font-bold uppercase tracking-[0.22em] text-accent-soft">{visibleScheduleNotice.title ?? "Story Schedule"}</div>
                {visibleScheduleNotice.lines.slice(0, 4).map((line, at) => (
                  <div key={at} className="text-[12px] leading-snug text-ink">
                    {line}
                  </div>
                ))}
              </button>
            ) : null}
            {activeStory?.experiments?.phone ? (
              <StoryPhoneDrawer
                open={phoneOpen}
                onClose={() => setPhoneOpen(false)}
                storyId={storyId}
                playerName={playerSceneName || playerCharacter?.name || "You"}
                playerCharacter={playerCharacter}
                sendDisabled={isGenerating || guidedGenerationActive}
                onSendText={(turnText) => void handleSendChat(turnText)}
              />
            ) : null}
            <StoryIndexDrawer
              open={storyIndexOpen}
              storyId={storyId}
              onClose={() => setStoryIndexOpen(false)}
            />
          </StoryWorkspaceViewportPortal>
        </>
      ) : null}

      {readerMode && storyId ? (
        <StoryWorkspaceViewportPortal>
          <StoryBook
            storyId={storyId}
            title={activeStory.title}
            universeName={activeUniverse?.name}
            playerName={playerSceneName || activePlayerCharacter.name}
            playerFullName={activePlayerCharacter.name}
            playerNames={[activePlayerCharacter.name, ...normalizePlayerCharacterAliases(activePlayerCharacter.aliases)]}
            messages={messages}
            chapters={storyChapters}
            skin={effectiveSkin}
            onClose={() => setReaderMode(false)}
            audiobook={activeStory.audiobook}
            onAudiobookChange={(next) => void updateStory(activeStory.id, { audiobook: next })}
            genderOf={genderOfSpeaker}
          />
        </StoryWorkspaceViewportPortal>
      ) : null}

      {showLatestChapterJumpButton ? (
        <StoryWorkspaceViewportPortal>
          <button
            type="button"
            onClick={handleJumpToLatestChapter}
            className={cn(
              "fixed left-4 z-40 rounded-full border border-accent/30 bg-app-elevated/95 px-3.5 py-2 text-xs font-semibold uppercase tracking-[0.14em] text-ink-soft shadow-hero backdrop-blur-sm transition hover:border-accent hover:bg-accent/15 hover:text-ink lg:left-[282px]",
              "bottom-12",
            )}
          >
            Jump to Latest Chapter
          </button>
        </StoryWorkspaceViewportPortal>
      ) : null}

      {recentlyDeletedMessageId ? (
        <StoryWorkspaceViewportPortal>
          <UndoDeleteToast
            deletionKey={recentlyDeletedMessageId}
            onUndo={async () => {
              await restoreDeletedMessage(recentlyDeletedMessageId);
            }}
            onDismiss={dismissUndoDelete}
          />
        </StoryWorkspaceViewportPortal>
      ) : null}

    </div>
  );
}
