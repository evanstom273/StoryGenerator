import { AUTHOR_RETRY_RULE, buildDirectionCheckPrompt, createDirectionChecker, formatDirectionRetry, parseDirectionCheck, shouldCheckDirection, type DirectionProblem } from "../../lib/storyText/authorAuthority";
import { tidyIdentities } from "../../lib/storyIdentity";
import { applyMechanics, buildMechanicsCheckPrompt, carryRpgIntoSequel, createRpgState, quickSetupRpgState, findMember, mentionsMechanics, parseMechanicsCheck, reconcileRpg, recordRpgChange, restChanges, rollBonuses, rollDamage, type MechanicsResult } from "../../lib/storyRpg";
import { addScheduleChange, buildScheduleCheckPrompt, createScheduleState, currentCalendar, describeDay, mentionsTime, nextOccurrence, parseScheduleCheck, reconcileSchedule, type ScheduleRun } from "../../lib/storySchedule";
import { buildQuickSetupPrompt, isQuickSetupEmpty, parseQuickSetup, quickSetupIndexEntries, quickSetupMoneyState, quickSetupWantsSchedule, type QuickSetupDraft } from "../../lib/storyQuickSetup";
import { keptSetup } from "../../lib/setupTemplates";
import { isSkinKey } from "../theming/skins";
import { freshTitles, parseTitleCandidates, pickTitleAngles } from "../../lib/storyTitleSuggestions";
import {
  createUniverseRecord,
  updateUniverseRecord,
  createCharacterRecord,
  updateCharacterRecord,
  characterDeletionReason,
  universeDeletionReason,
} from "../../lib/libraryRecords";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  storyEngineRepository,
  type StoryEngineRepository,
} from "../../lib/repository";
import { resolveStoryUniverseContext } from "../../lib/storyUniverseContext";
import {
  characterMatchesUniverses,
  getUniverseIds,
  normalizeUniverseIds,
} from "../../lib/universeIds";
import {
  sortByCreatedAtDesc,
  sortByTimestampAsc,
  sortByUpdatedAtDesc,
} from "../../lib/dates";
import { createEntityId } from "../../lib/ids";
import { buildBranchRecords } from "../../lib/storyBranching";
import { buildDeletedStoryMessage, partitionDeletedMessages } from "../../lib/messageBin";
import { buildPlayerCharacterSwap } from "../../lib/storyPlayerCharacterSwap";
import { createInheritedStoryIndex } from "../../lib/storyInheritance";
import { createAIProvider } from "../../lib/ai/providerFactory";
import { resolveProviderThinkingSettings } from "../../lib/ai/geminiThinking";
import { getProviderLabel } from "../../lib/ai/providerConfig";
import { resolveStoryThinkingLevel, withStoryThinkingLevel } from "../../lib/ai/storyThinking";
import {
  buildStoryChatContext,
} from "../../lib/ai/contextBuilder";
import {
  updateStoryIndexToCurrent,
  rebuildFullStoryIndex,
  clearStoryIndex as clearStoryIndexRecord,
  calculatePendingMessages,
  shouldTriggerAutomaticIndexing,
} from "../../lib/storyIndexManager";
import { getValidModel, getAIModelForRole, getCharacterConceptRequestConfig, getIndexingRequestConfig, getModelStreamConfig, getStoryStreamIdleTimeoutMs } from "../../lib/ai/models";
import { getSceneWordTarget, inferSceneDepth, latestAssistantContent } from "../../lib/ai/sceneSizing";
import { buildDirectorAssistContext, buildPlayerAssistContext, resolveAssistMode } from "../../lib/ai/playerAssistContext";
import { formatDirectorAssistContinuation, formatDirectorAssistOutput } from "../../lib/ai/playerAssist";
import {
  buildCharacterGeneratorSystemPrompt,
  buildCharacterConceptGeneratorSystemPrompt,
  buildCharacterConceptUserPrompt,
  CHARACTER_CONCEPT_MAX_ATTEMPTS,
  isCompleteCharacterConcept,
  normalizeGeneratedCharacterConcept,
  type PlayerCharacterField,
} from "../../lib/ai/characterGenerator";
import {
  buildUniverseBlueprintSystemPrompt,
} from "../../lib/ai/universeGenerator";
import { extractFirstJsonObject, safeParseJsonObject, tryRepairTruncatedJson } from "../../lib/ai/json";
import {
  buildVariantTagPrompt,
  parseVariantTagResponse,
  type ParsedVariantTag,
} from "../../lib/characterVariants";
import {
  adultContentModeToLegacyMatureFictionMode,
  resolveAdultContentMode,
  resolveNewStoryAdultContentMode,
  type AdultContentMode,
} from "../../lib/ai/adultContentMode";
import { getAdultContentProviderCapability } from "../../lib/ai/providerCapabilities";
import { applyOptionalValidatedRewrite } from "../../lib/ai/validatedOptionalRewrite";
import {
  analyzeStoryInputSafety,
  formatLikelyFictionalSafetyRefusalMessage,
} from "../../lib/ai/storyInputSafety";
import {
  classifyAIGenerationError,
  createAIGenerationError,
  createGenerationFailure,
  GenerationFailureError,
  isGenerationFailureError,
  withTransmitSafeDiagnostics,
  type GenerationFailure,
} from "../../lib/ai/errors";
import {
  buildContentMinimizedAdultRefusalRetryPlan,
  buildMatureFictionTransmitSafeSystemNote,
  buildTransmitSafeSystemNote,
  makeTransmitSafe,
  withGentlerRetryNote,
} from "../../lib/ai/transmitSafe";
import {
  buildContentMinimizedAdultRefusalRetryMessages,
  resolveProviderRefusalOrigin,
} from "../../lib/ai/contentMinimizedRefusalRetry";
import type {
  AIChatMessage,
  AIProvider,
  GenerateResponseResult,
} from "../../lib/ai/types";
import { buildCanonicalTranscriptFingerprint } from "../../lib/transcriptFingerprint";
import {
  normalizeStoryStateToV2,
  parseStoryStateJson,
  reconcileStoryIndexes,
  safeParseStoryStateData,
  mergeStoryLocalPlayerIdentityIntoState,
  protectGeneratedSummaryPlayerFacts,
  applyTranscriptPresenceGate,
  selectChaptersForArchiveRebuild,
  getArchiveIndexStatus,
  reconcileRelationshipsFromStateJson,
} from "../../lib/storyRuntimeState";
import { runGuidedChapterGeneration } from "../../lib/guidedChapterGeneration/runGuidedChapters";
import {
	buildChapterPlanPrompt,
	generateChapterPlanWithAi,
} from "../../lib/guidedChapterGeneration/planGeneration";
import { resolveUpcomingChapterLabels } from "../../lib/guidedChapterGeneration/chapterLabels";
import { buildGuidedChapterUiStatus } from "../../lib/guidedChapterGeneration/guidedGenerationProgress";
import { buildPriorChapterContinuationContext } from "../../lib/guidedChapterGeneration/priorChapterContext";
import type {
	GuidedChapterGenerationEntry,
	GuidedChapterPlan,
} from "../../lib/guidedChapterGeneration/types";
import { runAutoBackupIfNeeded } from "../../lib/autoBackup";
import {
  sendJobCompletionNotification,
} from "../../lib/jobNotifications";
import {
  buildAssistantCandidateSelection,
  buildManualAssistantEdit,
} from "../../lib/storyText/assistantMessagePersistence";
import {
  normalizeTranscriptForDisplay,
  applyStoryLocalIdentityToAssistantTranscript,
  validateAssistantTranscriptForSave,
  type AssistantTranscriptValidationResult,
  type AssistantTranscriptValidationStage,
} from "../../lib/storyText/transcriptSanitizer";
import { buildPlayerTranscriptIdentityFromStoryContext } from "../../lib/storyText/playerTranscriptIdentity";
import {
	formatSceneSpeakerRegistryPrompt,
	injectSceneSpeakerRegistry,
	type ActiveSceneSpeakerRegistry,
} from "../../lib/ai/sceneSpeakerRegistry";
import {
	applyDirectorIntentToStoryState,
	countPresentNonPlayerSpeakers,
	resolveStoryGenerationParticipants,
	type ResolvedSceneParticipant,
} from "../../lib/sceneParticipation";
import {
	type SemanticSpeakerResolutionChange,
} from "../../lib/storyText/semanticSpeakerResolver";
import { resolveStreamTranscript } from "../../lib/ai/streamTranscriptResolution";
import {
	getStreamValidationAttemptLimit,
  shouldSkipSceneStateCheck,
} from "../../lib/storyText/streamValidationPolicy";
import { extractSpeakerPrefix } from "../../lib/storyText/extractSpeakerPrefix";
import { detectDirectorIntent } from "../../lib/storyText/directorIntent";
import {
  applyAuthorDirectivesToStoryState,
  isAuthorDirectiveMessage,
  resolveAuthorDirective,
  resolveUserSpeakerNameForAuthorDirective,
  resolveUserSpeakerTypeForAuthorDirective,
} from "../../lib/storyText/authorDirectives";
import {
  isDirectorMessage,
  resolveUserSpeakerName,
  resolveUserSpeakerType,
} from "../../lib/storyText/directorMode";
import { formatDirectorNoteInterpretationGuidance } from "../../lib/storyText/directorSyntax";
import {
  isContinueInstructionText,
  isContinueMessage,
  isContinueSpeakerLabel,
  resolveUserSpeakerNameForContinue,
  resolveUserSpeakerTypeForContinue,
} from "../../lib/storyText/continueMode";
import { buildCharacterGenderHintsFromStoryState } from "../../lib/ai/characterGenderHints";
import {
  formatLinkedCharacterSheetsForPrompt,
  remapLinkedCharacterIds,
  resolveLinkedCharacterSheets,
} from "../../lib/characterLinks";
import {
	isBackgroundTaskJob,
	resolveMaxConcurrentBackgroundTasks,
	getNextBackgroundTaskQueueOrder,
	moveQueuedBackgroundTaskInOrder,
	sortQueuedBackgroundTasks,
} from "../../lib/backgroundTasks";
import { detectChapterBoundary } from "../../lib/storyText/chapterDetection";
import { resolveEditedChapterBoundary } from "../../lib/storyText/chapterNavigation";
import {
  formatHumanNovelistProseGuidance,
  CONTINUE_FROM_PLAYER_TURN_RULE,
} from "../../lib/storyProseGuidance";
import {
  normalizePlayerCharacterAliases,
  buildCharacterConceptConstraintsFromDraft,
  formatCharacterConceptAliasesConstraint,
  formatCharacterKnownTiesConstraint,
  formatAntiCanonSprawlGuidance,
  normalizePlayerCharacterKnownTies,
  normalizeLinkedCharacterIds,
  buildPlayerNameForValidation,
  formatPlayerCharacterOwnershipRulesForRewrite,
  formatPlayerCharacterPronounAndNamingRules,
  resolveEffectivePlayerIdentity,
  type EffectivePlayerIdentity,
  resolvePlayerCharacterPreferredSceneName,
  formatPlayerCharacterIdentityForPrompt,
} from "../../lib/playerCharacterPrompt";
import {
  buildPlayerIdentityAuditSnapshot,
  formatPlayerIdentityAuditBlock,
} from "../../lib/playerIdentityAudit";
import {
  detectEstablishedPlayerIdentityFromMessages,
  findPlayerStoryStateEntry,
} from "../../lib/storyText/playerSceneName";
import { isCloudSyncEnabled } from "../../lib/sync/syncConfig";
import {
  buildCharacterVaultBundle,
  buildStoryVaultBundle,
  characterVaultBlocker,
  deleteVaultItem,
  downloadVaultBundle,
  listVault,
  uploadVaultBundle,
} from "../../lib/vault";
import {
  applyEntry,
  applyMoneyExtraction,
  buildMoneyExtractionPrompt,
  carryMoneyIntoSequel,
  buildPaydayNote,
  findMoneyCandidates,
  markProcessed,
  mentionsMoney,
  messageHash,
  paidRecently,
  parseMoneyExtraction,
  payRecurring,
  reconcileMoneyWithMessages,
  isMoneyNote,
} from "../../lib/storyMoney";
import {
  buildPhoneExtractionPrompt,
  mentionsTexting,
  mergePhone,
  phoneNames,
  renamePhoneChats,
  orderTexts,
  parseSystemsExtraction,
  transcriptLocator,
  payOutBets,
  reconcileTexts,
  withoutTextsFrom,
  settleBetsFromScoreboards,
} from "../../lib/storySystems";
import {
  buildDiceJudgePrompt,
  buildHeatCheckPrompt,
  looksLikeAttempt,
  makeRoll,
  mentionsHeat,
  parseDiceJudgement,
  parseHeatCheck,
  reconcileHeat,
  setHeat,
} from "../../lib/storyDice";
import {
	buildStoryImportedCharacterAllowlist,
	normalizeStoryImportedCharacterIds,
	resolveStoryImportedCharacters,
} from "../../lib/storyImportedCharacters";
import type {
  AIModelRole,
  AIProviderType,
  AISettings,
  BackgroundJob,
  DeletedStoryMessage,
  DeveloperBug,
  DeveloperBugDraft,
  DeveloperFeatureRequest,
  DeveloperFeatureRequestDraft,
  DeveloperTestingNote,
  DeveloperTestingNoteDraft,
  DirectorIntent,
  GuardedDeleteResult,
  PlayerCharacterExportBundleV1,
  PlayerCharacter,
  PlayerCharacterDraft,
  RelationshipIndexEntry,
  StorageStatus,
  Story,
  SetupTemplate,
  StoryAIConfig,
  ThinkingLevelPreference,
  StoryEngineBackup,
  StoryDraft,
  IndexingCadence,
  StoryIndex,
  StoryIndexItem,
  StoryIndexLocation,
  StoryIndexRunningBit,
  StoryMoneyState,
  StoryScheduleInstruction,
  StoryScheduleState,
  StoryRpgState,
  StoryExportBundle,
  StoryChapter,
  StoryIndexesV2,
  StoryMessage,
  StoryMessageDraft,
  StorySpeakerAttributionAudit,
  StoryState,
  StoryStateData,
  StoryStateDataV2,
  StorySummary,
  UniverseExportBundleV1,
  Universe,
  UniverseDraft,
  UniverseImport,
  UniversePackSnapshotV1,
} from "../../types/models";

export type StoryIndexEntriesPatch = Partial<Pick<StoryIndex, "locations" | "items" | "runningBits" | "knowledge" | "threads" | "relationships" | "bets" | "scoreboards" | "health" | "phone">>;

interface StoryEngineContextValue {
  loading: boolean;
  refreshLibrary: () => Promise<void>;
  errorMessage: string | null;
  storageStatus: StorageStatus;
  universes: Universe[];
  playerCharacters: PlayerCharacter[];
  stories: Story[];
  messages: StoryMessage[];
  chapters: StoryChapter[];
  backgroundJobs: BackgroundJob[];
  aiSettings: AISettings | null;
  developerBugs: DeveloperBug[];
  developerFeatureRequests: DeveloperFeatureRequest[];
  developerTestingNotes: DeveloperTestingNote[];
  storyIndexes: StoryIndex[];
  rebuildStatus?: {
    storyId: string;
    phase: "idle" | "loading" | "extracting" | "saving" | "done" | "error";
    processedMessages: number;
    totalMessages: number;
    message?: string;
    error?: string;
    warning?: string;
    startedAtMs?: number;
    stage?: "loading" | "messages" | "chapter-boundaries" | "chapter-reviews" | "saving-state";
    chapterReviews?: Array<{
      label: string;
      displayLabel: string;
      status: "pending" | "active" | "done";
      startedAtMs?: number;
      completedAtMs?: number;
    }>;
    jobId?: string;
  };
  guidedGenerationStatus?: {
    storyId: string;
    phase: "generating" | "indexing" | "done" | "error";
    currentChapter: number;
    totalChapters: number;
    chapterLabel?: string;
    message?: string;
    chapters: Array<{ label: string; status: "pending" | "active" | "done" }>;
    jobId?: string;
    startedAtMs?: number;
    error?: string;
    streamingDraft?: string | null;
  };
  jobNotice?: {
    id: string;
    title: string;
    body: string;
    storyId?: string;
  } | null;
  getUniverseById: (id: string) => Universe | undefined;
  getPlayerCharacterById: (id: string) => PlayerCharacter | undefined;
  getStoryById: (id: string) => Story | undefined;
  getDeveloperBugById: (id: string) => DeveloperBug | undefined;
  getDeveloperFeatureRequestById: (id: string) => DeveloperFeatureRequest | undefined;
  getDeveloperTestingNoteById: (id: string) => DeveloperTestingNote | undefined;
  getMessagesForStory: (storyId: string) => StoryMessage[];
  getChaptersForStory: (storyId: string) => StoryChapter[];
  getJobsForStory: (storyId: string) => BackgroundJob[];
  getPlayerCharactersForUniverse: (universeIdOrIds: string | string[]) => PlayerCharacter[];
  getStoriesForUniverse: (universeId: string) => Story[];
  getStoriesForPlayerCharacter: (playerCharacterId: string) => Story[];
  createUniverse: (draft: UniverseDraft) => Promise<Universe>;
  updateUniverse: (id: string, draft: UniverseDraft) => Promise<Universe | null>;
  generateUniverseBlueprint: (input: {
    name: string;
    concept: string;
    genreTheme?: string;
    tone?: string;
    existingBlueprint?: string;
  }) => Promise<{
    universeBlueprint: string;
    description?: string;
    genreTheme?: string;
    tone?: string;
  }>;
  deleteUniverse: (id: string) => Promise<GuardedDeleteResult>;
  createPlayerCharacter: (draft: PlayerCharacterDraft) => Promise<PlayerCharacter>;
  promoteStoryPlayerCharacter: (storyId: string) => Promise<PlayerCharacter>;
  /** Switches the story to another library sheet; the transcript is kept and memory rebuilt. */
  changeStoryPlayerCharacter: (storyId: string, playerCharacterId: string) => Promise<Story>;
  cleanupDuplicatePlayerCharacters: () => Promise<{
    mergedDuplicates: number;
    updatedStories: number;
  }>;
  /** Asks the character-creation model for short variant tags for a batch of sheets. */
  generateCharacterVariantTags: (
    batch: PlayerCharacter[],
    takenTags?: string[],
  ) => Promise<Map<string, ParsedVariantTag>>;
  /** Stores AI variant tags; sheets given a tag by hand in the meantime are left alone. */
  saveCharacterVariantTags: (
    results: Array<{ id: string; tag: string; age?: number; sourceHash: string }>,
  ) => Promise<number>;
  /** Saves the outcome of a queued generation: the generated fields, or the failure. */
  settlePendingCharacterGeneration: (
    id: string,
    outcome: { patch: Partial<PlayerCharacterDraft> } | { error: string },
  ) => Promise<void>;
  updatePlayerCharacter: (
    id: string,
    draft: PlayerCharacterDraft,
  ) => Promise<PlayerCharacter | null>;
  deletePlayerCharacter: (id: string) => Promise<GuardedDeleteResult>;
  createStory: (draft: StoryDraft) => Promise<Story>;
  createSequel: (parentStoryId: string, title: string) => Promise<Story>;
  /** Copies the story up to and including `fromMessageId` into a new linked story. */
  createBranch: (storyId: string, fromMessageId: string, title: string) => Promise<Story>;
  updateStory: (id: string, patch: Partial<StoryDraft>) => Promise<Story | null>;
  deleteStory: (id: string) => Promise<void>;
  deleteAllStories: () => Promise<void>;
  deleteAllPlayerCharacters: () => Promise<void>;
  deleteAllUniverses: () => Promise<void>;
  createMessage: (draft: StoryMessageDraft) => Promise<StoryMessage>;
  updateMessage: (
    id: string,
    draft: Omit<StoryMessageDraft, "storyId">,
  ) => Promise<StoryMessage | null>;
  /** Deletes a transcript message, keeping a copy in the story's Recently deleted bin. */
  deleteMessage: (id: string) => Promise<void>;
  /** Deleted messages that can still be restored, most recently deleted first. */
  listDeletedMessages: (storyId: string) => Promise<DeletedStoryMessage[]>;
  /** Puts a deleted message back in its original place in the transcript. */
  restoreDeletedMessage: (id: string) => Promise<StoryMessage>;
  /** Removes a message from the bin for good. */
  permanentlyDeleteMessage: (id: string) => Promise<void>;
  setMessageDirectorIntent: (
    messageId: string,
    intent: StoryMessage["directorIntent"] | null,
  ) => Promise<StoryMessage | null>;
  createDeveloperBug: (draft: DeveloperBugDraft) => Promise<DeveloperBug>;
  updateDeveloperBug: (id: string, draft: DeveloperBugDraft) => Promise<DeveloperBug | null>;
  deleteDeveloperBug: (id: string) => Promise<void>;
  createDeveloperFeatureRequest: (
    draft: DeveloperFeatureRequestDraft,
  ) => Promise<DeveloperFeatureRequest>;
  updateDeveloperFeatureRequest: (
    id: string,
    draft: DeveloperFeatureRequestDraft,
  ) => Promise<DeveloperFeatureRequest | null>;
  deleteDeveloperFeatureRequest: (id: string) => Promise<void>;
  createDeveloperTestingNote: (
    draft: DeveloperTestingNoteDraft,
  ) => Promise<DeveloperTestingNote>;
  updateDeveloperTestingNote: (
    id: string,
    draft: DeveloperTestingNoteDraft,
  ) => Promise<DeveloperTestingNote | null>;
  deleteDeveloperTestingNote: (id: string) => Promise<void>;
  exportStory: (
    storyId: string,
    opts?: { refreshArchiveIfStale?: boolean },
  ) => Promise<StoryExportBundle | null>;
  exportUniverse: (universeId: string) => Promise<UniverseExportBundleV1 | null>;
  exportPlayerCharacter: (
    characterId: string,
  ) => Promise<PlayerCharacterExportBundleV1 | null>;
  fetchStoryState: (storyId: string) => Promise<StoryState | null>;
  updateRelationshipsIndex: (storyId: string, relationships: RelationshipIndexEntry[]) => Promise<void>;
  loadStoryRelationships: (storyId: string) => Promise<RelationshipIndexEntry[]>;
  refreshStoryState: (storyId: string, opts?: { force?: boolean }) => Promise<void>;
  updateIndexesDeep: (storyId: string, opts?: { signal?: AbortSignal; incremental?: boolean }) => Promise<void>;
  getStoryIndex: (storyId: string) => Promise<StoryIndex | null>;
  updateStoryIndex: (storyId: string) => Promise<StoryIndex>;
  fullReindexStory: (storyId: string) => Promise<StoryIndex>;
  queueStoryIndexJob: (
    storyId: string,
    opts?: { trigger?: "manual" | "auto"; incremental?: boolean; force?: boolean },
  ) => Promise<{ job: BackgroundJob; duplicate: boolean }>;
  cancelBackgroundJob: (jobId: string) => Promise<BackgroundJob | null>;
  reorderBackgroundTaskJob: (
    jobId: string,
    direction: "up" | "down",
  ) => Promise<BackgroundJob[] | null>;
  cancelStoryIndexing: (storyId: string) => Promise<void>;
  clearStoryIndex: (storyId: string) => Promise<void>;
  /** Replaces a story's Locations list (hand edits). Creates an empty index if none exists yet. */
  saveStoryIndexLocations: (storyId: string, locations: StoryIndexLocation[]) => Promise<StoryIndex>;
  /** Replaces a story's Belongings list (hand edits). */
  saveStoryIndexItems: (storyId: string, items: StoryIndexItem[]) => Promise<StoryIndex>;
  /** Replaces a story's Running bits list (hand edits). */
  saveStoryIndexRunningBits: (storyId: string, runningBits: StoryIndexRunningBit[]) => Promise<StoryIndex>;
  /** Replaces part of a story's index from hand edits (who-knows, threads, relationship nicknames). */
  saveStoryIndexEntries: (storyId: string, patch: StoryIndexEntriesPatch) => Promise<StoryIndex>;
  /**
   * Moves stories (and, optionally, characters only they use) into the Vault. Every
   * vault copy is uploaded and verified before anything is removed from the device.
   */
  vaultStories: (
    storyIds: string[],
    characterIds?: string[],
    onProgress?: (done: number, total: number) => void,
  ) => Promise<{ stories: number; characters: number }>;
  /** Moves character sheets no library story uses into the Vault. */
  vaultCharacters: (characterIds: string[], onProgress?: (done: number, total: number) => void) => Promise<number>;
  /** Puts a vaulted story (with any of its vaulted characters) or character back in the library. */
  restoreFromVault: (key: string) => Promise<{ title: string; restoredCharacters: string[]; warnings: string[] }>;
  /** Deletes a vault copy for good. */
  deleteFromVault: (key: string) => Promise<void>;
  /** Experimental money: change a story's money state (null switches it off and clears it). */
  updateStoryMoney: (storyId: string, update: (current: StoryMoneyState | undefined) => StoryMoneyState | null) => Promise<Story | null>;
  /** Story Schedule: the latest "what just happened" pop-up (date moved, payments ran). */
  scheduleNotice: { storyId: string; title?: string; lines: string[]; at: number } | null;
  /** RPG: undoes changes from edited or deleted turns and reads the newest exchange (runs after replies, edits and deletes). */
  syncStoryRpg: (storyId: string) => Promise<void>;
  /** Sweeps a renamed character's old name out of the rest of the story's index (no AI). */
  tidyStoryIndexIdentities: (storyId: string) => Promise<void>;
  /** RPG: change the party by hand. */
  updateStoryRpg: (storyId: string, update: (current: StoryRpgState) => StoryRpgState | undefined) => Promise<void>;
  /** RPG: switch the character sheet, resources or inventory on or off (the first one on sets up the party). */
  setStoryRpgSystem: (storyId: string, key: "sheet" | "resources" | "inventory", on: boolean, template?: string) => Promise<void>;
  dismissScheduleNotice: () => void;
  /** Checks new turns for the story moving on and runs what falls due (runs after replies, edits and deletes). */
  syncStorySchedule: (storyId: string) => Promise<void>;
  /** Corrects the story's day by hand. */
  changeStorySchedule: (storyId: string, instruction: StoryScheduleInstruction) => Promise<void>;
  /** Switches Story Schedule on or off; switching on starts the calendar on the day given. */
  setStorySchedule: (storyId: string, on: boolean, start?: StoryScheduleState["start"]) => Promise<void>;
  /** Pays a regular payment now and writes a "Money:" note into the transcript. */
  payStoryRecurring: (storyId: string, recurringId: string) => Promise<void>;
  /** Re-checks recent replies for money changes (runs automatically after replies, edits and deletes). */
  syncStoryMoney: (storyId: string) => Promise<void>;
  /** Experimental phone: drops texts whose turn is gone and pulls new texts out of the latest reply. */
  syncStoryPhone: (storyId: string, options?: { extract?: boolean }) => Promise<void>;
  /** Experimental heat: undoes changes from deleted/regenerated replies and checks the latest one. */
  syncStoryHeat: (storyId: string) => Promise<void>;
  /** Sets the wanted level by hand. */
  setStoryHeatLevel: (storyId: string, level: number) => Promise<void>;
  queueGuidedChapterJob: (
    storyId: string,
    opts: { entry: GuidedChapterGenerationEntry; plan: GuidedChapterPlan },
  ) => Promise<{ job: BackgroundJob; duplicate: boolean }>;
  cancelGuidedChapterGeneration: (storyId: string) => Promise<void>;
  generateGuidedChapterPlan: (input: {
    storyId?: string;
    overallDirection: string;
    chapterLabels: string[];
    chapters?: Array<{
      label: string;
      overview: string;
      scenesPerChapter: number;
    }>;
    universeName: string;
    playerName: string;
    currentSituation?: string;
  }) => Promise<GuidedChapterPlan | null>;
  dismissJobNotice: () => void;
  importUniverseExport: (
    bundle: UniverseExportBundleV1,
  ) => Promise<{ universeId: string }>;
  importPlayerCharacterExport: (
    bundle: PlayerCharacterExportBundleV1,
    options: { universeId: string },
  ) => Promise<{ characterId: string }>;
  importStoryExport: (
    bundle: StoryExportBundle,
  ) => Promise<{ storyId: string; universeId: string; playerCharacterId: string }>;
  exportWorkspaceBackup: () => Promise<StoryEngineBackup>;
  importWorkspaceBackup: (
    backup: StoryEngineBackup,
    options?: { mode?: "merge" | "replace"; conflict?: "skip" | "overwrite" },
  ) => Promise<void>;
  saveAISettings: (next: {
    activeProviderType: AIProviderType;
    apiKeys?: Partial<Record<AIProviderType, string>>;
    defaultModels?: Partial<Record<AIProviderType, string>>;
    metachatModels?: Partial<Record<AIProviderType, string>>;
    indexingModels?: Partial<Record<AIProviderType, string>>;
    creationModels?: Partial<Record<AIProviderType, string>>;
    maxConcurrentBackgroundTasks?: 1 | 2 | 3 | 4 | 5;
    indexingCadence?: IndexingCadence;
    thinkingLevel?: ThinkingLevelPreference;
  }) => Promise<AISettings>;
  validateAIConnection: (providerType?: AIProviderType) => Promise<void>;
  getStoryAIConfig: (storyId: string) => Promise<StoryAIConfig | null>;
  saveStoryAIConfig: (next: {
    storyId: string;
    providerType: AIProviderType;
    model?: string;
    /** Omit to keep the current value; "inherit" follows the global setting. */
    thinkingLevel?: ThinkingLevelPreference | "inherit";
  }) => Promise<StoryAIConfig>;
  listUniverseImports: (universeId: string) => Promise<UniverseImport[]>;
  saveUniverseImport: (next: Omit<UniverseImport, "id">) => Promise<UniverseImport>;
  listStorySummaries: (storyId: string) => Promise<StorySummary[]>;
  generatePlayerAssistMessage: (
    storyId: string,
    opts?: { existingText?: string },
  ) => Promise<string>;
  generatePlayerCharacterDraft: (
    universeId: string,
    fields?: Array<keyof PlayerCharacterDraft>,
    existing?: Partial<PlayerCharacterDraft>,
  ) => Promise<Partial<PlayerCharacterDraft>>;
  generatePlayerCharacterConcept: (
    universeId?: string,
    existing?: Partial<PlayerCharacterDraft>,
  ) => Promise<string>;
  /** Quick setup: reads a note about a new story's places, belongings and money into a draft to preview. */
  readQuickSetup: (input: { note: string; playerName: string; otherNames: string[] }) => Promise<QuickSetupDraft>;
  /** Saves the kept parts of a quick setup into a story's index (pinned) and money. */
  applyQuickSetup: (storyId: string, draft: QuickSetupDraft, playerName: string) => Promise<void>;
  /** Setup templates: reusable Quick Setups, synced and backed up. */
  listSetupTemplates: () => Promise<SetupTemplate[]>;
  saveSetupTemplate: (template: SetupTemplate) => Promise<SetupTemplate>;
  deleteSetupTemplate: (id: string) => Promise<void>;
  /** A batch of different title ideas for a new story, none of them in avoidTitles. */
  generateStoryTitles: (input: {
    universeIds: string[];
    playerCharacter: Partial<PlayerCharacter>;
    importedCharacterIds?: string[];
    openingPrompt?: string;
    /** Titles already suggested or already used in the library. */
    avoidTitles?: string[];
  }) => Promise<string[]>;
  sendChatMessage: (storyId: string, content: string, opts?: { directorIntentOverride?: DirectorIntent; skipAssistantResponse?: boolean; forceRoll?: boolean; skipRoll?: boolean; signal?: AbortSignal; guidedGenerationInternal?: boolean; directorStagingNote?: string; guidedDirectedScene?: boolean; guidedChapterContext?: { overallDirection?: string; chapterOverview?: string; chapterLabel?: string; sceneOverview?: string; continuityNotes?: string; previousChapterContext?: string }; onChunk?: (chunk: string) => void; onChunkReset?: () => void; onGenerationAttempt?: (attempt: number, maxAttempts: number) => void }) => Promise<{ message: StoryMessage | null }>;
  editAssistantMessage: (messageId: string, content: string) => Promise<StoryMessage | null>;
  selectAssistantMessageCandidate: (
    messageId: string,
    content: string,
    speakerAttribution?: StorySpeakerAttributionAudit,
  ) => Promise<StoryMessage | null>;
  regenerateLastAssistantMessage: (storyId: string, opts?: { onChunk?: (chunk: string) => void; onChunkReset?: () => void; onGenerationAttempt?: (attempt: number, maxAttempts: number) => void; signal?: AbortSignal }) => Promise<StoryMessage>;
}

const AI_MAX_ATTEMPTS = 3;
const TERMINAL_JOB_RETENTION_MS = 10 * 60_000;
const TERMINAL_JOB_PRUNE_INTERVAL_MS = 60_000;

const JOB_DEBUG_URL = "http://127.0.0.1:7777/event";
const JOB_DEBUG_SESSION = "job-cancel-timeout";

function reportJobDebug(args: {
  hypothesisId: string;
  location: string;
  msg: string;
  data?: Record<string, unknown>;
}) {
  // #region debug-point job-cancel-timeout:report
  void fetch(JOB_DEBUG_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      sessionId: JOB_DEBUG_SESSION,
      runId: "pre-fix",
      hypothesisId: args.hypothesisId,
      location: args.location,
      msg: `[DEBUG] ${args.msg}`,
      data: args.data,
      ts: Date.now(),
    }),
  }).catch(() => {});
  // #endregion
}
const GENERATION_AUDIT_URL = "http://127.0.0.1:7777/event";
const GENERATION_AUDIT_SESSION = "generation-pipeline-audit";

function wait(ms: number) {
  return new Promise<void>((resolve) => {
    window.setTimeout(resolve, ms);
  });
}

function waitWithSignal(ms: number, signal?: AbortSignal) {
  if (!signal) {
    return wait(ms);
  }

  if (signal.aborted) {
    return Promise.resolve();
  }

  return new Promise<void>((resolve) => {
    let timeoutId = 0;
    const onAbort = () => {
      if (timeoutId) {
        window.clearTimeout(timeoutId);
      }
      resolve();
    };

    timeoutId = window.setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);

    signal.addEventListener("abort", onAbort, { once: true });
  });
}

function makeGenerationAuditTraceId(prefix: string) {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function clipGenerationAuditText(value: string | null | undefined, max = 400) {
  const normalized = value?.replace(/\s+/g, " ").trim() ?? "";
  if (!normalized) {
    return "";
  }
  return normalized.length > max ? `${normalized.slice(0, max)}...` : normalized;
}

function fingerprintGenerationAuditText(value: string | null | undefined) {
  const text = value ?? "";
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

function formatGenerationAuditText(
  value: string | null | undefined,
  redactContent: boolean,
  max = 400,
) {
  if (!redactContent) return clipGenerationAuditText(value, max);
  const text = value ?? "";
  return `[redacted length=${text.length} fingerprint=fnv1a:${fingerprintGenerationAuditText(text)}]`;
}

const GENERATION_AUDIT_SENSITIVE_FIELDS = new Set([
  "diagnostic",
  "firstsystempreview",
  "lastuserpreview",
  "lastusertext",
  "originaltext",
  "originalusertext",
  "promptsummary",
  "postprocessedresponse",
  "rawgeminiresponse",
  "rawoutput",
  "savedoutput",
  "summarymessage",
  "finalstoredresponse",
  "transmittedtext",
]);

function sanitizeGenerationAuditData(value: unknown, key = ""): unknown {
  if (typeof value === "string") {
    if (!GENERATION_AUDIT_SENSITIVE_FIELDS.has(key.toLowerCase())) return value;
    if (value.startsWith("[redacted length=")) return value;
    return formatGenerationAuditText(value, true, 1200);
  }
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeGenerationAuditData(item, key));
  }
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([entryKey, entryValue]) => [
        entryKey,
        sanitizeGenerationAuditData(entryValue, entryKey),
      ]),
    );
  }
  return value;
}

function summarizeGenerationAuditMessages(
  messages: AIChatMessage[],
  redactContent = false,
) {
  const systemMessages = messages.filter((message) => message.role === "system");
  const assistantMessages = messages.filter((message) => message.role === "assistant");
  const userMessages = messages.filter((message) => message.role === "user");
  return {
    count: messages.length,
    systemCount: systemMessages.length,
    assistantCount: assistantMessages.length,
    userCount: userMessages.length,
    firstSystemPreview: formatGenerationAuditText(
      systemMessages[0]?.content,
      redactContent,
    ),
    lastUserPreview: formatGenerationAuditText(
      userMessages[userMessages.length - 1]?.content,
      redactContent,
    ),
  };
}

function buildUniversePackSnapshot(
  universePack: UniverseExportBundleV1 | null | undefined,
): UniversePackSnapshotV1 | undefined {
  return universePack
    ? {
        snapshotVersion: 1,
        exportedAt: universePack.exportedAt,
        packVersion: universePack.packVersion ?? 1,
        universe: universePack.universe,
        universeImports: universePack.universeImports,
      }
    : undefined;
}

function applyUniverseIdsFromDraft<T extends { universeId: string; universeIds?: string[] }>(
  draft: { universeId: string; universeIds?: string[] },
  entity: T,
): T {
  const universeIds = normalizeUniverseIds(
    draft.universeIds?.length ? draft.universeIds : [draft.universeId],
  );
  return {
    ...entity,
    universeId: universeIds[0] ?? draft.universeId,
    universeIds,
  };
}

async function buildUniversePackSnapshotsForIds(
  repository: StoryEngineRepository,
  universeIds: string[],
): Promise<UniversePackSnapshotV1[]> {
  const snapshots = await Promise.all(
    normalizeUniverseIds(universeIds).map(async (universeId) => {
      const pack = await repository.getUniverseExportBundle(universeId);
      return buildUniversePackSnapshot(pack);
    }),
  );
  return snapshots.filter((snapshot): snapshot is UniversePackSnapshotV1 => Boolean(snapshot));
}

function reportGenerationAudit(args: {
  hypothesisId: string;
  traceId?: string;
  location: string;
  msg: string;
  data?: Record<string, unknown>;
  runId?: "pre-fix" | "post-fix";
}) {
  // #region debug-point generation-audit:report
  void fetch(GENERATION_AUDIT_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      sessionId: GENERATION_AUDIT_SESSION,
      runId: args.runId ?? "pre-fix",
      hypothesisId: args.hypothesisId,
      traceId: args.traceId,
      location: args.location,
      msg: `[DEBUG] ${args.msg}`,
      data: sanitizeGenerationAuditData(args.data),
      ts: Date.now(),
    }),
  }).catch(() => {});
  // #endregion
}

function shouldRetryKind(kind: ReturnType<typeof classifyAIGenerationError>["kind"]) {
  return kind === "timeout" || kind === "provider" || kind === "quota";
}

function computeRetryDelayMs(
  kind: ReturnType<typeof classifyAIGenerationError>["kind"],
  attempt: number,
) {
  const jitter = Math.floor(Math.random() * 120);
  if (kind === "quota") {
    return 2000 * Math.pow(2, attempt - 1) + jitter;
  }
  return 300 * Math.pow(3, attempt - 1) + jitter;
}

async function generateResponseWithRetry(params: {
  providerType: string;
  provider: AIProvider;
  apiKey: string;
  model: string;
  messages: AIChatMessage[];
  maxTokens?: number;
  temperature?: number;
  jsonMode?: boolean;
  thinking?: import("../../lib/ai/geminiThinking").GeminiThinkingSettings;
  signal?: AbortSignal;
  maxAttempts?: number;
  timeoutMs?: number;
  onChunk?: (chunk: string) => void;
  onChunkReset?: () => void;
  idleTimeoutMs?: number;
  geminiMatureFictionMode?: boolean;
  debugTrace?: {
    traceId: string;
    mode: "story" | "additive" | "summary" | "other";
    storyId?: string;
    stage: string;
    lastUserText?: string;
    redactContent?: boolean;
  };
}) {
  const isStreaming = !!params.onChunk;
  const streamConfig = isStreaming ? getModelStreamConfig(params.model) : null;
  const indexingConfig = !isStreaming ? getIndexingRequestConfig(params.model) : null;
  const thinking =
    params.thinking ??
    resolveProviderThinkingSettings(params.providerType, params.model, isStreaming ? "story" : "minimal");
  const maxAttempts =
    streamConfig?.maxAttempts ?? params.maxAttempts ?? indexingConfig?.maxAttempts ?? AI_MAX_ATTEMPTS;
  const requestTimeoutMs =
    params.timeoutMs ?? streamConfig?.totalTimeoutMs ?? indexingConfig?.timeoutMs;
  let lastError: unknown;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    if (params.signal?.aborted) {
      throw new Error("Request aborted.");
    }
    if (attempt > 1) {
      params.onChunkReset?.();
    }
    // #region debug-point A:provider-request
    reportGenerationAudit({
      hypothesisId: "A",
      traceId: params.debugTrace?.traceId,
      location: "StoryEngineProvider.tsx:generateResponseWithRetry:start",
      msg: "provider request attempt started",
      data: {
        mode: params.debugTrace?.mode ?? "other",
        stage: params.debugTrace?.stage ?? "unknown",
        storyId: params.debugTrace?.storyId,
        providerType: params.providerType,
        model: params.model,
        attempt,
        maxAttempts,
        streaming: isStreaming,
        lastUserPreview: formatGenerationAuditText(
          params.debugTrace?.lastUserText,
          params.debugTrace?.redactContent ?? false,
        ),
        messageSummary: summarizeGenerationAuditMessages(
          params.messages,
          params.debugTrace?.redactContent,
        ),
      },
    });
    // #endregion
    try {
      const result = await params.provider.generateResponse({
        apiKey: params.apiKey,
        model: params.model,
        messages: params.messages,
        maxTokens: params.maxTokens,
        temperature: params.temperature,
        jsonMode: params.jsonMode,
        thinking,
        geminiMatureFictionMode: params.geminiMatureFictionMode,
        signal: params.signal,
        timeoutMs: requestTimeoutMs,
        idleTimeoutMs: params.idleTimeoutMs ?? streamConfig?.idleTimeoutMs,
        onChunk: params.onChunk,
      });
      if (!result.content?.trim()) {
        throw createAIGenerationError("provider", "The model returned an empty response.", {
          retryable: true,
          diagnostic: [
            "empty_provider_response",
            `stage=${params.debugTrace?.stage ?? "unknown"}`,
            `attempt=${attempt}`,
          ].join("; "),
        });
      }
      // #region debug-point A:provider-response
      reportGenerationAudit({
        hypothesisId: "A",
        traceId: params.debugTrace?.traceId,
        location: "StoryEngineProvider.tsx:generateResponseWithRetry:success",
        msg: "provider request attempt succeeded",
        data: {
          mode: params.debugTrace?.mode ?? "other",
          stage: params.debugTrace?.stage ?? "unknown",
          providerType: params.providerType,
          model: params.model,
          attempt,
          contentLength: result.content?.length ?? 0,
          rawOutput: formatGenerationAuditText(
            result.content,
            params.debugTrace?.redactContent ?? false,
            1200,
          ),
        },
      });
      // #endregion
      return result;
    } catch (error) {
      lastError = error;
      const classified = classifyAIGenerationError(error);
      // #region debug-point A:provider-failure
      reportGenerationAudit({
        hypothesisId: "A",
        traceId: params.debugTrace?.traceId,
        location: "StoryEngineProvider.tsx:generateResponseWithRetry:failure",
        msg: "provider request attempt failed",
        data: {
          mode: params.debugTrace?.mode ?? "other",
          stage: params.debugTrace?.stage ?? "unknown",
          providerType: params.providerType,
          model: params.model,
          attempt,
          maxAttempts,
          classifiedKind: classified.kind,
          retryable: classified.retryable,
          diagnostic: formatGenerationAuditText(
            classified.diagnostic,
            params.debugTrace?.redactContent ?? false,
            1200,
          ),
        },
      });
      // #endregion
      if (attempt >= maxAttempts || !shouldRetryKind(classified.kind)) {
        throw new GenerationFailureError(
          createGenerationFailure(error, {
            providerName: params.providerType,
            model: params.model,
            attempts: attempt,
            maxAttempts,
          }),
        );
      }

      await waitWithSignal(computeRetryDelayMs(classified.kind, attempt), params.signal);
    }
  }

  throw new GenerationFailureError(
    createGenerationFailure(lastError, {
      providerName: params.providerType,
      model: params.model,
      attempts: maxAttempts,
      maxAttempts,
    }),
  );
}

/**
 * One milder retry when Claude declines a turn. Returns null when it doesn't apply or Claude
 * declines again, so the caller shows the original refusal. Explicit mode is never retried.
 */
async function tryGentlerClaudeRetry(
	failure: unknown,
	adultContentMode: AdultContentMode,
	params: Parameters<typeof generateResponseWithRetry>[0],
): Promise<GenerateResponseResult | null> {
	const refused = (error: unknown) => isGenerationFailureError(error) && error.failure.kind === "provider_refusal";
	if (params.providerType !== "anthropic" || adultContentMode === "explicit_consensual_adults" || !refused(failure)) {
		return null;
	}
	params.onChunkReset?.();
	try {
		return await generateResponseWithRetry({ ...params, messages: withGentlerRetryNote(params.messages) });
	} catch (error) {
		if (!refused(error)) throw error;
		params.onChunkReset?.();
		return null;
	}
}

type StreamedTranscriptRewritePrompts = {
	format: string;
	ownership: string;
	hiddenDialogue: string;
	sceneState: string;
};

function buildLightSceneRewritePrompt(args: {
	target: { minWords: number; maxWords: number };
	speakerRegistry: ActiveSceneSpeakerRegistry;
	resolvedParticipants?: readonly ResolvedSceneParticipant[];
	allowDirectedPlayerControl: boolean;
}) {
	return [
		"Rewrite the following already-validated story scene to match a light interaction.",
		`Target length: ${args.target.minWords}-${args.target.maxWords} words.`,
		"Keep character voice and only the essential beats.",
		"Do not reintroduce unchanged environments or participants.",
		"Keep each character recognisable through their judgement, relationships, and speech, without exaggerating their best-known traits.",
		"Not every character needs to speak; keep participation natural.",
		"Never speak for the player character. Do not generate suggested player lines or options.",
		AUTHOR_RETRY_RULE,
		"Asterisks are reserved exclusively for actions; never use asterisks for emphasis.",
		"Formatting rules:",
		"- Every character line must start with 'Name:'.",
		"- Actions must be wrapped as *...* (asterisks only for actions).",
		'- Dialogue must be wrapped in double quotes like "..."',
		'- If a character acts and speaks, keep both on the same line: Name: *action* "dialogue"',
		"- Narration must use the format: Narrator: *prose text.*",
		formatSceneSpeakerRegistryPrompt(
			args.speakerRegistry,
			args.allowDirectedPlayerControl,
			args.resolvedParticipants,
		),
		"Mystery rule:",
		"- If the player introduces an unknown situation, unidentified person, undisclosed discovery, unexplained emergency, mystery, secret, or unusual event, do not invent or reveal the underlying explanation unless the player explicitly provides it.",
	].join("\n");
}

function reportStreamGenerationAttempt(
	onGenerationAttempt: ((attempt: number, maxAttempts: number) => void) | undefined,
	streamAttempt: { current: number; max: number },
	attempt = streamAttempt.current + 1,
) {
	streamAttempt.current = Math.min(attempt, streamAttempt.max);
	onGenerationAttempt?.(streamAttempt.current, streamAttempt.max);
}

function injectFreshValidationRetryGuidance(
	messages: AIChatMessage[],
	guidance: string,
): AIChatMessage[] {
	const retryMessages = messages.map((message) => ({ ...message }));
	let lastUserIndex = -1;
	for (let index = retryMessages.length - 1; index >= 0; index -= 1) {
		if (retryMessages[index]?.role === "user") {
			lastUserIndex = index;
			break;
		}
	}

	const retryGuidance: AIChatMessage = { role: "system", content: guidance };
	if (lastUserIndex >= 0) {
		retryMessages.splice(lastUserIndex, 0, retryGuidance);
	} else {
		retryMessages.push(retryGuidance);
	}
	return retryMessages;
}

async function resolveStreamedAssistantTranscript(args: {
	initialText: string;
	latestUserMessage: string;
	playerName: string;
	playerSceneName: string;
	playerPronouns?: string | null;
	playerAliases?: string[];
	characterGenders?: ReturnType<typeof buildCharacterGenderHintsFromStoryState>;
	allowDirectedPlayerControl: boolean;
	skipSceneStateCheck?: boolean;
	normalizeCandidate?: (text: string) => string;
	speakerRegistry: ActiveSceneSpeakerRegistry;
	resolvedParticipants?: readonly ResolvedSceneParticipant[];
	hiddenDialoguePattern: RegExp;
	rewritePrompts: StreamedTranscriptRewritePrompts;
	freshGenerationMessages: AIChatMessage[];
	freshGenerationMaxTokens?: number;
	allowProviderRewrites?: boolean;
	redactContent?: boolean;
	providerType: string;
	provider: AIProvider;
	apiKey: string;
	model: string;
	signal?: AbortSignal;
	onChunk?: (chunk: string) => void;
	onChunkReset?: () => void;
	initialProviderAttemptsUsed?: number;
	reportStreamAttempt?: (attempt: number, maxAttempts: number) => void;
	streamIdleTimeoutMs: number;
	traceId: string;
	storyId: string;
	geminiMatureFictionMode?: boolean;
	knownTies?: string[];
	transcriptText?: string;
	/** Checks a well-formed reply against what the author established (null = nothing to check). */
	checkDirection?: ((reply: string, attempt: number, isLastAttempt: boolean) => Promise<DirectionProblem[]>) | null;
}): Promise<{
	text: string;
	diagnostic: string;
	speakerResolutionChanges: SemanticSpeakerResolutionChange[];
	usedRecoveryPath: boolean;
}> {
	const initialProviderAttemptsUsed = args.initialProviderAttemptsUsed ?? 1;
	const maxProviderAttempts = getStreamValidationAttemptLimit({
		allowProviderRewrites: args.allowProviderRewrites,
	});
	const validationDiagnostics: string[] = [];
	const speakerRegistryPrompt = formatSceneSpeakerRegistryPrompt(
		args.speakerRegistry,
		args.allowDirectedPlayerControl,
		args.resolvedParticipants,
	);
	const withSpeakerRegistry = (prompt: string) => `${prompt}\n\n${speakerRegistryPrompt}`;

	if (!args.initialText.trim()) {
		throw new GenerationFailureError(
			createGenerationFailure(
				createAIGenerationError(
					"validation",
					"The model returned an empty response. No story text was generated.",
					{
						retryable: true,
						diagnostic: "rewrite_stage=empty_provider_response",
					},
				),
				{
					providerName: args.providerType,
					model: args.model,
					attempts: initialProviderAttemptsUsed,
					maxAttempts: maxProviderAttempts,
					stage: "validation",
				},
			),
		);
	}

	const rewriteStageToPrompt: Record<AssistantTranscriptValidationStage, string> = {
		insubstantial: withSpeakerRegistry([
			"Generate a brand-new, substantial story continuation from the original story context.",
			"Do not return a fragment, placeholder, acknowledgement, or abbreviated response.",
			"Continue the scene with enough concrete action, dialogue, or narration to form a complete Story Engine reply.",
		].join("\n")),
		speaker_attribution: withSpeakerRegistry(args.rewritePrompts.format),
		format: withSpeakerRegistry(args.rewritePrompts.format),
		ownership: withSpeakerRegistry(args.rewritePrompts.ownership),
		hidden_dialogue: withSpeakerRegistry(args.rewritePrompts.hiddenDialogue),
		scene_state: withSpeakerRegistry(args.rewritePrompts.sceneState),
		participation: withSpeakerRegistry(args.rewritePrompts.format),
		direction: withSpeakerRegistry(args.rewritePrompts.format),
	};
	let directionProblems: DirectionProblem[] = [];

	const resolution = await resolveStreamTranscript<
		AssistantTranscriptValidationResult
	>({
		initialText: args.initialText,
		initialProviderAttemptsUsed,
		allowProviderRewrites: args.allowProviderRewrites,
		maxLocalRepairPasses: 1,
		validateCandidate: async (text, context) => {
			let validation = validateAssistantTranscriptForSave({
				text,
				latestUserMessage: args.latestUserMessage,
				playerName: args.playerName,
				playerSceneName: args.playerSceneName,
				playerPronouns: args.playerPronouns,
				playerAliases: args.playerAliases,
				characterGenders: args.characterGenders,
				allowDirectedPlayerControl: args.allowDirectedPlayerControl,
				skipSceneStateCheck: shouldSkipSceneStateCheck(context.providerAttempt, args.skipSceneStateCheck),
				hiddenDialoguePattern: args.hiddenDialoguePattern,
				knownTies: args.knownTies,
				transcriptText: args.transcriptText ?? args.latestUserMessage,
				repairSpeakerAttribution: false,
				repairTranscript: false,
				resolvedParticipants: args.resolvedParticipants,
			});
			if (validation.valid && args.checkDirection) {
				directionProblems = await args.checkDirection(validation.text, context.providerAttempt, context.providerAttempt >= context.maxProviderAttempts);
				if (directionProblems.length) {
					validation = {
						...validation,
						valid: false,
						stage: "direction",
						diagnostic: `rewrite_stage=direction; problems=${directionProblems.length}`,
					};
				}
			}
			if (!validation.valid) {
				validationDiagnostics.push(
					[
						`attempt=${context.providerAttempt}`,
						validation.diagnostic,
					]
						.filter(Boolean)
						.join("; "),
				);
			}
			return validation;
		},
		shouldRewrite: () => true,
		rewriteCandidate: async ({ validation, attempt, maxAttempts }) => {
			const stage = validation.stage;
			const retryPrompt = stage
				? rewriteStageToPrompt[stage]
				: withSpeakerRegistry(args.rewritePrompts.format);

			const retryGuidance = [
				"STORY ENGINE VALIDATION RETRY",
				`Attempt ${attempt}/${maxAttempts}.`,
				"The previous generated candidate failed validation and has been discarded.",
				"Generate a completely new scene from scratch from the original story context and latest user turn.",
				"Do not edit, repair, paraphrase, imitate, continue from, or reconstruct the rejected candidate. It is intentionally not included in this request.",
				"Use a fresh composition, fresh dialogue phrasing, and fresh prose.",
				AUTHOR_RETRY_RULE,
				`Validation failure category: ${stage ?? "unknown"}.`,
				retryPrompt,
				...(stage === "direction" ? [formatDirectionRetry(directionProblems)] : []),
			].join("\n\n");

			args.onChunkReset?.();
			return (
				await generateResponseWithRetry({
					providerType: args.providerType,
					provider: args.provider,
					apiKey: args.apiKey,
					model: args.model,
					messages: injectFreshValidationRetryGuidance(
						args.freshGenerationMessages,
						retryGuidance,
					),
					maxTokens: args.freshGenerationMaxTokens,
					signal: args.signal,
					onChunk: args.onChunk,
					onChunkReset: args.onChunkReset,
					idleTimeoutMs: args.streamIdleTimeoutMs,
					geminiMatureFictionMode: args.geminiMatureFictionMode,
					debugTrace: {
						traceId: args.traceId,
						mode: "story",
						storyId: args.storyId,
						stage: `${stage}-fresh-retry`,
						lastUserText: args.latestUserMessage,
						redactContent: args.redactContent,
					},
				})
			).content;
		},
		onProviderAttempt: ({ attempt, maxAttempts }) => {
			args.reportStreamAttempt?.(attempt, maxAttempts);
		},
	});

	const finalSpeakerResolutionChanges: SemanticSpeakerResolutionChange[] = [];
	const diagnostic = validationDiagnostics.join("; ");

	if (resolution.ok) {
		const resolvedText = resolution.usedRecoveryPath
			? normalizeTranscriptForDisplay(resolution.text)
			: resolution.text;
		return {
			text: args.normalizeCandidate?.(resolvedText) ?? resolvedText,
			diagnostic,
			speakerResolutionChanges: finalSpeakerResolutionChanges,
			usedRecoveryPath: resolution.usedRecoveryPath,
		};
	}

	const terminalMessage = (() => {
		switch (resolution.reason) {
			case "provider_rewrites_disabled":
				return "The generated scene still has an unresolved transcript issue. In explicit mode, the generated draft was not sent back to the provider for correction, and the invalid draft was not saved.";
			case "provider_attempts_exhausted":
				return `The response remained invalid after ${resolution.attemptsUsed} provider generations. The invalid draft was not saved.`;
			case "provider_candidate_unchanged":
			case "provider_candidate_repeated":
				return "The provider kept producing an invalid transcript across fresh validation attempts. The invalid draft was not saved.";
			default:
				return "The response could not be validated, and no safe automatic correction remained. The invalid draft was not saved.";
		}
	})();
	const terminalDiagnostic = [
		diagnostic,
		`resolution_reason=${resolution.reason}`,
		`provider_rewrites=${args.allowProviderRewrites === false ? "disabled" : "enabled"}`,
		`actual_attempts=${resolution.attemptsUsed}/${resolution.maxAttempts}`,
		`local_passes=${resolution.localPasses}`,
		`local_stop=${resolution.localStopReason}`,
	]
		.filter(Boolean)
		.join("; ");
	const failure = createGenerationFailure(
		createAIGenerationError("validation", terminalMessage, {
			retryable: false,
			diagnostic:
				terminalDiagnostic ||
				`rewrite_stage=unknown; candidate_length=${resolution.text.length}; candidate_fingerprint=fnv1a:${fingerprintGenerationAuditText(resolution.text)}`,
		}),
		{
			providerName: args.providerType,
			model: args.model,
			attempts: resolution.attemptsUsed,
			maxAttempts: resolution.maxAttempts,
			stage: "validation",
			rawDraft: resolution.text,
		},
	);
	throw new GenerationFailureError({ ...failure, summaryMessage: terminalMessage });
}

function buildTranscriptRepairContext(messages: StoryMessage[]): string {
	return messages
		.filter((message) => message.role === "assistant" || message.role === "user")
		.map((message) => message.content)
		.join("\n\n");
}

function formatUnsupportedExplicitProviderMessage(providerType: AIProviderType) {
  return `${providerType} is not enabled for explicit consensual-adult fiction in Story Engine. Choose Gemini (best effort) or switch this story to mature non-graphic mode.`;
}

function formatExplicitProviderRefusalMessage(providerType: AIProviderType) {
  const providerName = getProviderLabel(providerType as AIProviderType);
  return `${providerName} filtered this explicit consensual-adult fiction request. Provider safeguards cannot be overridden. Your Director/player turn is still saved, and no invalid assistant scene was saved. You can retry, switch to mature non-graphic mode, edit/continue manually, or choose a configured provider/model whose policies permit the request.`;
}

function formatContentMinimizedFallbackRefusalMessage(providerType: AIProviderType) {
  const providerName = getProviderLabel(providerType as AIProviderType);
  return `${providerName} filtered the explicit request and also declined a separate mature non-graphic continuation fallback. Provider safeguards cannot be overridden. Your Director/player turn is still saved, and no invalid assistant scene was saved.`;
}

async function tryGenerateContentMinimizedAdultRefusalFallback(args: {
  failure: GenerationFailure;
  providerType: AIProviderType;
  adultContentMode: AdultContentMode;
  provider: AIProvider;
  apiKey: string;
  model: string;
  speakerRegistry: ActiveSceneSpeakerRegistry;
  signal?: AbortSignal;
  onChunk?: (chunk: string) => void;
  onChunkReset?: () => void;
  traceId: string;
  storyId: string;
  debugStage: string;
}): Promise<GenerateResponseResult | null> {
  const plan = buildContentMinimizedAdultRefusalRetryPlan({
    providerType: args.providerType,
    mode: args.adultContentMode,
    failureStage: resolveProviderRefusalOrigin(args.failure),
    fallbackAttemptsUsed: 0,
  });
  if (!plan) return null;

  const messages = buildContentMinimizedAdultRefusalRetryMessages({
    plan,
    speakerRegistryPrompt: formatSceneSpeakerRegistryPrompt(
      args.speakerRegistry,
      false,
    ),
  });

  args.onChunkReset?.();
  try {
    const result = await generateResponseWithRetry({
      providerType: args.providerType,
      provider: args.provider,
      apiKey: args.apiKey,
      model: args.model,
      messages,
      maxAttempts: plan.maxAttempts,
      signal: args.signal,
      geminiMatureFictionMode: true,
      debugTrace: {
        traceId: args.traceId,
        mode: "story",
        storyId: args.storyId,
        stage: args.debugStage,
        lastUserText: plan.latestUserMessage,
        redactContent: true,
      },
    });
    args.onChunk?.(result.content);
    return result;
  } catch (error) {
    if (isGenerationFailureError(error) && error.failure.kind === "provider_refusal") {
      throw new GenerationFailureError({
        ...error.failure,
        summaryMessage: formatContentMinimizedFallbackRefusalMessage(args.providerType),
        retryable: false,
        diagnostic: [
          error.failure.diagnostic,
          "fallback=content_minimized_mature_non_graphic",
          "fallback_source_content=omitted",
          ...plan.notes,
        ]
          .filter(Boolean)
          .join("; "),
      });
    }
    throw error;
  }
}

function buildSpeakerAttributionAudit(
	changes: SemanticSpeakerResolutionChange[],
): StorySpeakerAttributionAudit | undefined {
	if (!changes.length) return undefined;

	return {
		version: 1,
		repairedAt: new Date().toISOString(),
		repairs: changes.map((change) => ({
			lineNumber: change.lineNumber,
			from: change.originalSpeakerLabel,
			to: change.replacementSpeakerLabel,
			evidence: change.evidence.map((item) => item.kind),
		})),
	};
}

function applyStoryLocalIdentityToSavedAssistantText(args: {
	text: string;
	playerCharacter: PlayerCharacter;
	playerIdentity: EffectivePlayerIdentity;
	storyStateData: StoryStateData | StoryStateDataV2 | null;
	transcriptText?: string | null;
	storyIndexCharacters?: StoryIndex["characters"] | null;
	importedCharacters?: PlayerCharacter[] | null;
}): string {
	const characterGenders = buildCharacterGenderHintsFromStoryState(args.storyStateData, {
		playerName: args.playerCharacter.name,
		playerAliases: args.playerCharacter.aliases,
		playerGender: args.playerCharacter.gender,
		playerPronouns: args.playerIdentity.pronouns,
		storyIndexCharacters: args.storyIndexCharacters,
		importedCharacters: args.importedCharacters,
	});
	const identity = buildPlayerTranscriptIdentityFromStoryContext({
		character: args.playerCharacter,
		playerIdentity: args.playerIdentity,
		storyState: args.storyStateData,
		characterGenders,
		transcriptText: args.transcriptText,
	});

	return applyStoryLocalIdentityToAssistantTranscript(args.text, {
		legalName: identity.legalName,
		sceneName: identity.sceneName,
		pronouns: identity.pronouns,
		characterGenders: identity.characterGenders,
		knownTies: identity.knownTies,
		aliases: identity.aliases,
		transcriptText: args.transcriptText,
		repairSpeakerAttribution: false,
	});
}

function resolveStoryPlayerIdentityForGeneration(args: {
	playerCharacter: PlayerCharacter;
	storyState: StoryState | null | undefined;
	storyIndex?: StoryIndex | null;
	recentMessages: StoryMessage[];
}): {
	parsedStoryState: StoryStateData | StoryStateDataV2 | null;
	playerIdentity: EffectivePlayerIdentity;
	establishedFromTranscript: ReturnType<typeof detectEstablishedPlayerIdentityFromMessages>;
} {
	const parsedStoryState: StoryStateData | StoryStateDataV2 | null = args.storyState?.stateJson?.trim()
		? safeParseStoryStateData(args.storyState.stateJson)
		: null;

	const sheetPreferred = resolvePlayerCharacterPreferredSceneName(args.playerCharacter);
	const establishedFromTranscript = detectEstablishedPlayerIdentityFromMessages(
		args.recentMessages,
		args.playerCharacter.name.trim(),
		sheetPreferred,
	);
	const playerIdentity = resolveEffectivePlayerIdentity(args.playerCharacter, {
		storyState: parsedStoryState,
		recentMessages: args.recentMessages,
		storyIndex: args.storyIndex,
	});

	return {
		parsedStoryState,
		playerIdentity,
		establishedFromTranscript,
	};
}

function reportPlayerIdentityBeforeGeneration(args: {
	traceId: string;
	storyId: string;
	playerCharacter: PlayerCharacter;
	playerIdentity: EffectivePlayerIdentity;
	parsedStoryState: StoryStateData | StoryStateDataV2 | null;
	establishedFromTranscript: ReturnType<typeof detectEstablishedPlayerIdentityFromMessages>;
}) {
	const audit = buildPlayerIdentityAuditSnapshot({
		playerCharacter: args.playerCharacter,
		playerIdentity: args.playerIdentity,
		storyState: args.parsedStoryState,
		establishedFromTranscript: args.establishedFromTranscript,
	});

	// #region debug-point B:player-identity
	reportGenerationAudit({
		hypothesisId: "B",
		traceId: args.traceId,
		location: "StoryEngineProvider.tsx:sendChatMessage:player-identity",
		msg: "player identity before gemini request",
		data: {
			storyId: args.storyId,
			auditBlock: formatPlayerIdentityAuditBlock(audit),
			playerCharacterPromptFragment: formatPlayerCharacterIdentityForPrompt(
				args.playerCharacter,
				args.playerIdentity.sceneName,
				args.playerIdentity.pronouns,
			),
		},
	});
	// #endregion
}

async function persistDirectorParticipationIfNeeded(args: {
	storyId: string;
	storyState: StoryState | null | undefined;
	nextState: StoryStateData | StoryStateDataV2;
	repository: StoryEngineRepository;
}): Promise<void> {
	await args.repository.saveStoryState({
		id: args.storyState?.id ?? `story-state:${args.storyId}`,
		storyId: args.storyId,
		stateJson: JSON.stringify(args.nextState),
		updatedAt: new Date().toISOString(),
	});
}

async function persistStoryLocalPlayerIdentity(args: {
	storyId: string;
	storyState: StoryState | null | undefined;
	storyStateData?: StoryStateData | StoryStateDataV2 | null;
	playerCharacter: PlayerCharacter;
	playerIdentity: EffectivePlayerIdentity;
	repository: StoryEngineRepository;
}): Promise<void> {
	if (
		!args.playerIdentity.hasInStoryTransition ||
		!args.playerIdentity.sourceMessageId ||
		!args.playerIdentity.source ||
		!args.playerCharacter.id
	) {
		return;
	}

	const parsed = args.storyStateData ?? (args.storyState?.stateJson?.trim()
		? safeParseStoryStateData(args.storyState.stateJson)
		: {
			updatedAt: new Date().toISOString(),
			characters: {},
			worldFacts: [],
			unresolvedThreads: [],
		});
	if (!parsed) return;
	const merged = mergeStoryLocalPlayerIdentityIntoState(
		parsed,
		args.playerCharacter,
		args.playerIdentity,
	);
	if (!merged || JSON.stringify(merged) === JSON.stringify(parsed)) {
		return;
	}

	await args.repository.saveStoryState({
		...(args.storyState ?? {}),
		id: args.storyState?.id ?? `story-state:${args.storyId}`,
		storyId: args.storyId,
		stateJson: JSON.stringify(merged),
		updatedAt: new Date().toISOString(),
	});
}

function rethrowUserFacingGenerationError(error: unknown, providerType: string): never {
  if (isGenerationFailureError(error)) {
    throw error;
  }

  throw new GenerationFailureError(
    createGenerationFailure(error, {
      providerName: providerType,
      attempts: 1,
      maxAttempts: 1,
    }),
  );
}

function formatBackgroundJobFailureMessage(error: unknown) {
  if (!isGenerationFailureError(error)) {
    return error instanceof Error ? error.message : "Background job failed.";
  }

  const failure = error.failure;
  const details = [
    `kind=${failure.kind}`,
    `stage=${failure.stage}`,
    failure.providerName ? `provider=${failure.providerName}` : undefined,
    failure.model ? `model=${failure.model}` : undefined,
    `attempts=${failure.attempts}/${failure.maxAttempts}`,
    failure.diagnostic ? `diagnostic=${failure.diagnostic}` : undefined,
  ].filter(Boolean);

  return [
    failure.summaryMessage,
    details.length ? `Details: ${details.join("; ")}` : undefined,
  ]
    .filter(Boolean)
    .join("\n\n");
}

function formatTranscriptSpeakerForIndexing(
  message: StoryMessage,
  playerCharacterName: string,
) {
  if (message.role === "user") {
    if (isAuthorDirectiveMessage(message)) {
      return message.speakerName?.trim()?.toUpperCase() || "AUTHOR";
    }

    if (isContinueMessage(message)) {
      return "CONTINUE";
    }

    return isDirectorMessage(message)
      ? "DIRECTOR"
      : `USER (${message.speakerName?.trim() || playerCharacterName})`;
  }

  if (message.speakerType === "narrator") {
    return "NARRATOR";
  }

  if (message.speakerName?.trim()) {
    return `CANON (${message.speakerName.trim()})`;
  }

  return "ASSISTANT";
}

function getLatestPriorUserMessage(
  messages: StoryMessage[],
  currentUserMessageId?: string,
) {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index];
    if (!message || message.role !== "user") {
      continue;
    }
    if (currentUserMessageId && message.id === currentUserMessageId) {
      continue;
    }
    return message;
  }
  return null;
}

function shouldAllowDirectedPlayerControlForUserTurn(
  message: StoryMessage | null | undefined,
  latestPriorUserMessage?: StoryMessage | null,
) {
  if (!message || message.role !== "user") {
    return false;
  }

  if (isDirectorMessage(message)) {
    return true;
  }

  return Boolean(
    isContinueMessage(message) &&
      latestPriorUserMessage &&
      isDirectorMessage(latestPriorUserMessage),
  );
}

async function rebuildChapterArchiveSummaries(params: {
  story: Story;
  playerCharacter: PlayerCharacter;
  repository: StoryEngineRepository;
  messages: StoryMessage[];
  chapters: StoryChapter[];
  storedChapters?: StoryChapter[];
  storyStateJson?: string;
  providerType: string;
  provider: AIProvider;
  apiKey: string;
  model: string;
  signal?: AbortSignal;
  incremental?: boolean;
  rebuildAllChapterSummaries?: boolean;
  previousDeepIndexedMessageCount?: number;
  onProgress?: (args: { processed: number; total: number; label: string }) => void;
}) {
  const sortedChapters = [...params.chapters].sort((left, right) => left.endsAtIndex - right.endsAtIndex);
  const chaptersToRebuild = selectChaptersForArchiveRebuild(sortedChapters, {
    incremental: params.incremental ?? false,
    previousDeepIndexedMessageCount: params.previousDeepIndexedMessageCount,
    rebuildAllChapterSummaries: params.rebuildAllChapterSummaries ?? false,
    storedChapters: params.storedChapters ?? params.chapters,
  });

  if (!chaptersToRebuild.length) {
    return 0;
  }

  const normalizedState = (() => {
    const json = params.storyStateJson?.trim() ?? "";
    if (!json) return null;
    const parsed = safeParseStoryStateData(json);
    return normalizeStoryStateToV2(parsed);
  })();
  const blockedMessageNumbers = new Set(
    (normalizedState?.indexingGaps ?? []).map((gap: any) => gap.messageNumber),
  );

  for (let chapterIndex = 0; chapterIndex < chaptersToRebuild.length; chapterIndex += 1) {
    if (params.signal?.aborted) {
      throw new Error("Re-index aborted.");
    }

    const chapter = chaptersToRebuild[chapterIndex]!;
    const chapterPosition = sortedChapters.findIndex((entry) => entry.id === chapter.id);
    const previousChapter = chapterPosition > 0 ? sortedChapters[chapterPosition - 1] : null;
    const startIndex = (previousChapter?.endsAtIndex ?? 0) + 1;
    const endIndex = chapter.endsAtIndex;
    const slice = params.messages.slice(Math.max(0, startIndex - 1), Math.max(0, endIndex));

    if (!slice.length) {
      continue;
    }

    const containsIndexingGap = Array.from(blockedMessageNumbers as Set<number>).some(
      (messageNumber: number) => messageNumber >= startIndex && messageNumber <= endIndex,
    );
    if (containsIndexingGap) {
      params.onProgress?.({
        processed: chapterIndex + 1,
        total: chaptersToRebuild.length,
        label: `${chapter.label} (skipped: partial index)`,
      });
      continue;
    }

    params.onProgress?.({
      processed: chapterIndex + 1,
      total: chaptersToRebuild.length,
      label: chapter.label,
    });

    const transcript = slice
      .map((message, idx) => {
        const number = startIndex + idx;
        const label = formatTranscriptSpeakerForIndexing(
          message,
          params.playerCharacter.name,
        );
        const content = (message.content ?? "").trim().replace(/\s+/g, " ");
        return `[${number}] ${label}: ${content}`;
      })
      .join("\n");

    const chapterPrompt = [
      "Rebuild the archive chapter review for the following canon chapter transcript.",
      "Continue lines are continuation notes preserved in the transcript. They are not on-screen beats; use them only to understand that the scene was intentionally allowed to keep unfolding.",
      "Director lines are staging notes preserved in the transcript. Use them as context, but summarize what actually happens in the scene, not the note itself.",
      "Canon/Secret/Reveal/Retcon lines are author declarations preserved in the transcript. Treat them as authoritative continuity constraints, secrecy rules, or retcons, but do not summarize the declaration itself as if it were an on-screen beat.",
      "This output is for the story archive, not for narration. Do not write prose scenes.",
      "Keep it compact and spoiler-aware: focus on what actually happened, key reveals, and state changes.",
      "The Player Character Sheet below is primary canon. Derived summaries are context hints only and must never override it. Do not change age, identity, pronouns, species, or other sheet facts unless this chapter transcript explicitly establishes the change.",
      "Output format:",
      "- 1 short paragraph summary",
      "- Then 3-6 bullet points of major beats",
    ].join("\n");

    const contextBlock = [
      `Story title: ${params.story.title}`,
      `Chapter: ${chapter.label}`,
      `Player Character Sheet (primary canon):\n${formatPlayerCharacterIdentityForPrompt(params.playerCharacter)}`,
      normalizedState?.summaries?.premise?.trim()
        ? `Premise: ${normalizedState.summaries.premise.trim()}`
        : null,
      params.story.currentSummary?.trim()
        ? `Current summary: ${params.story.currentSummary.trim()}`
        : null,
    ]
      .filter((line): line is string => typeof line === "string" && line.trim().length > 0)
      .join("\n");

    const chapterIndexingConfig = getIndexingRequestConfig(params.model);
    const chapterSummaryText = (
      await generateResponseWithRetry({
        providerType: params.providerType,
        provider: params.provider,
        apiKey: params.apiKey,
        model: params.model,
        signal: params.signal,
        timeoutMs: chapterIndexingConfig.timeoutMs,
        maxAttempts: chapterIndexingConfig.maxAttempts,
        messages: [
          { role: "system", content: chapterPrompt },
          { role: "system", content: `Context:\n${contextBlock}` },
          { role: "user", content: transcript.slice(0, 12000) },
        ],
      })
    ).content;

    const protectedChapterSummary = protectGeneratedSummaryPlayerFacts(
      chapterSummaryText.trim(),
      params.playerCharacter,
      slice,
    );
    await params.repository.saveStoryChapter({
      ...chapter,
      summary: protectedChapterSummary,
    });
  }

  return chaptersToRebuild.length;
}

function normalizeChapterLabelKey(label: string) {
  return label.trim().toLowerCase().replace(/\s+/g, " ");
}

function resolveStoredOrDetectedChapterBoundary(message: StoryMessage) {
  if (message.chapterBoundary?.kind && message.chapterBoundary.label?.trim()) {
    return message.chapterBoundary;
  }
  const detected = detectChapterBoundary(message.content ?? "");
  if (detected.detected && detected.kind && detected.label) {
    return {
      kind: detected.kind,
      label: detected.label,
    } satisfies StoryMessage["chapterBoundary"];
  }
  return null;
}

/**
 * Carries a renamed chapter heading through to the stored chapter records (chapter
 * navigation, end markers, index labels). Returns whether the label changed, so the
 * Story Index can pick up the new name even while the chapter is still open.
 */
async function renameChapterRecordsForEditedHeading(params: {
  repository: StoryEngineRepository;
  message: StoryMessage;
  previous: StoryMessage["chapterBoundary"];
}) {
  const { repository, message, previous } = params;
  const next = message.chapterBoundary;
  if (
    !previous?.label?.trim() ||
    !next?.label?.trim() ||
    previous.kind !== next.kind ||
    normalizeChapterLabelKey(previous.label) === normalizeChapterLabelKey(next.label) ||
    next.label === "The End" ||
    previous.label === "The End"
  ) {
    return false;
  }
  const oldKey = normalizeChapterLabelKey(previous.label);
  const chapters = await repository.listStoryChapters(message.storyId);
  const renamed = chapters.filter((chapter) =>
    next.kind === "start"
      ? normalizeChapterLabelKey(chapter.label) === oldKey
      : chapter.endsAtMessageId === message.id,
  );
  await Promise.all(renamed.map((chapter) => repository.saveStoryChapter({ ...chapter, label: next.label })));

  if (next.kind === "start") {
    // The chapter's own end marker stores the label too; rename it up to the next chapter start.
    const sorted = sortByTimestampAsc(await repository.listStoryMessages(message.storyId));
    const endMarkers: StoryMessage[] = [];
    for (const later of sorted.slice(sorted.findIndex((item) => item.id === message.id) + 1)) {
      const boundary = later.chapterBoundary;
      if (boundary?.kind === "start") break;
      if (boundary?.kind === "end" && normalizeChapterLabelKey(boundary.label) === oldKey) {
        endMarkers.push({ ...later, chapterBoundary: { kind: "end", label: next.label } });
      }
    }
    await Promise.all(endMarkers.map((marker) => repository.saveStoryMessage(marker)));
  }
  return true;
}

function deriveStoryChaptersFromTranscript(params: {
  storyId: string;
  messages: StoryMessage[];
  existingChapters: StoryChapter[];
}) {
  const sortedMessages = sortByTimestampAsc(
    params.messages.filter((message) => message.storyId === params.storyId),
  );
  const existingBySignature = new Map(
    params.existingChapters.map((chapter) => [
      `${normalizeChapterLabelKey(chapter.label)}::${chapter.endsAtMessageId}`,
      chapter,
    ]),
  );
  const chapters: StoryChapter[] = [];
  const seenSignatures = new Set<string>();
  let activeLabel: string | null = null;

  function pushChapter(label: string, message: StoryMessage, endsAtIndex: number) {
    const normalizedLabel = label.trim();
    if (!normalizedLabel) {
      return;
    }
    const signature = `${normalizeChapterLabelKey(normalizedLabel)}::${message.id}`;
    if (seenSignatures.has(signature)) {
      return;
    }
    seenSignatures.add(signature);
    const existing = existingBySignature.get(signature);
    chapters.push({
      id: existing?.id ?? createEntityId("story-chapter"),
      storyId: params.storyId,
      label: normalizedLabel,
      endsAtMessageId: message.id,
      endsAtIndex,
      createdAt: existing?.createdAt ?? new Date().toISOString(),
      summary: existing?.summary,
    });
  }

  for (let index = 0; index < sortedMessages.length; index += 1) {
    const message = sortedMessages[index]!;
    const boundary = resolveStoredOrDetectedChapterBoundary(message);
    if (!boundary) {
      continue;
    }

    if (boundary.kind === "start") {
      const previousMessage = index > 0 ? sortedMessages[index - 1] : null;
      if (activeLabel && previousMessage) {
        pushChapter(activeLabel, previousMessage, index);
      }
      activeLabel = boundary.label;
      continue;
    }

    const resolvedLabel =
      boundary.label === "The End" ? activeLabel : boundary.label;
    if (!resolvedLabel) {
      continue;
    }

    pushChapter(resolvedLabel, message, index + 1);
    activeLabel = null;
  }

  return chapters.sort((left, right) => left.endsAtIndex - right.endsAtIndex);
}

async function syncStoryChaptersFromTranscript(params: {
  storyId: string;
  repository: StoryEngineRepository;
  messages: StoryMessage[];
  existingChapters: StoryChapter[];
}) {
  const rebuiltChapters = deriveStoryChaptersFromTranscript(params);
  const nextIds = new Set(rebuiltChapters.map((chapter) => chapter.id));
  const chaptersToDelete = params.existingChapters.filter((chapter) => !nextIds.has(chapter.id));

  await Promise.all(chaptersToDelete.map((chapter) => params.repository.deleteStoryChapter(chapter.id)));
  await Promise.all(rebuiltChapters.map((chapter) => params.repository.saveStoryChapter(chapter)));

  return rebuiltChapters;
}

function normalizeDuplicateKeyPart(value: string) {
  return value.trim().toLowerCase().replace(/\s+/g, " ");
}

function isBlank(value: string | undefined) {
  return !value || !value.trim();
}

function getExistingActiveChapterLabel(
  storyId: string,
  storyMessages: StoryMessage[],
  storyChapters: StoryChapter[],
) {
  const sortedMessages = [...storyMessages]
    .filter((message) => message.storyId === storyId)
    .sort(
      (left, right) =>
        new Date(left.timestamp).getTime() - new Date(right.timestamp).getTime(),
    );
  const lastBoundary = [...sortedMessages]
    .reverse()
    .find((message) => message.chapterBoundary?.label?.trim());
  if (!lastBoundary?.chapterBoundary) {
    return null;
  }
  if (lastBoundary.chapterBoundary.kind === "start") {
    return lastBoundary.chapterBoundary.label;
  }
  const hasExplicitClose = storyChapters.some(
    (chapter) =>
      chapter.storyId === storyId && chapter.label === lastBoundary.chapterBoundary?.label,
  );
  return hasExplicitClose ? null : lastBoundary.chapterBoundary.label;
}

function mergePlayerCharacterFillEmpty(
  winner: PlayerCharacter,
  candidate: PlayerCharacter,
): PlayerCharacter {
  return {
    ...winner,
    age: isBlank(winner.age) ? candidate.age : winner.age,
    gender: isBlank(winner.gender) ? candidate.gender : winner.gender,
    species: isBlank(winner.species) ? candidate.species : winner.species,
    pronouns: isBlank(winner.pronouns) ? candidate.pronouns : winner.pronouns,
    characterConcept: isBlank(winner.characterConcept) ? candidate.characterConcept : winner.characterConcept,
    appearance: isBlank(winner.appearance) ? candidate.appearance : winner.appearance,
    personality: isBlank(winner.personality) ? candidate.personality : winner.personality,
    speechStyle: isBlank(winner.speechStyle) ? candidate.speechStyle : winner.speechStyle,
    background: isBlank(winner.background) ? candidate.background : winner.background,
    aliases: (() => {
      const winnerAliases = normalizePlayerCharacterAliases(winner.aliases);
      if (winnerAliases.length) {
        return winnerAliases;
      }
      return normalizePlayerCharacterAliases(candidate.aliases);
    })(),
    knownTies: (() => {
      const winnerKnownTies = normalizePlayerCharacterKnownTies(winner.knownTies);
      if (winnerKnownTies.length) {
        return winnerKnownTies;
      }
      return normalizePlayerCharacterKnownTies(candidate.knownTies);
    })(),
    linkedCharacterIds: (() => {
      const merged = normalizeLinkedCharacterIds(
        [...(winner.linkedCharacterIds ?? []), ...(candidate.linkedCharacterIds ?? [])],
        winner.id,
      );
      return merged.length ? merged : undefined;
    })(),
    notes: isBlank(winner.notes) ? candidate.notes : winner.notes,
  };
}

function buildStorageStatus(
  ready: boolean,
  universes: Universe[],
  playerCharacters: PlayerCharacter[],
  stories: Story[],
  messages: StoryMessage[],
  errorMessage: string | null,
): StorageStatus {
  return {
    driver: "IndexedDB",
    ready,
    universesCount: universes.length,
    playerCharactersCount: playerCharacters.length,
    storiesCount: stories.length,
    messagesCount: messages.length,
    totalRecords:
      universes.length + playerCharacters.length + stories.length + messages.length,
    errorMessage: errorMessage ?? undefined,
  };
}

interface StoryEngineProviderProps {
  children: ReactNode;
  repository?: StoryEngineRepository;
}

void rebuildChapterArchiveSummaries;
void syncStoryChaptersFromTranscript;

const StoryEngineContext = createContext<StoryEngineContextValue | null>(null);

export function StoryEngineProvider({
  children,
  repository = storyEngineRepository,
}: StoryEngineProviderProps) {
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [universes, setUniverses] = useState<Universe[]>([]);
  const [playerCharacters, setPlayerCharacters] = useState<PlayerCharacter[]>([]);
  const [stories, setStories] = useState<Story[]>([]);
  const [messages, setMessages] = useState<StoryMessage[]>([]);
  const [chapters, setChapters] = useState<StoryChapter[]>([]);
  const [backgroundJobs, setBackgroundJobs] = useState<BackgroundJob[]>([]);
  const [aiSettings, setAiSettings] = useState<AISettings | null>(null);
  const [developerBugs, setDeveloperBugs] = useState<DeveloperBug[]>([]);
  const [developerFeatureRequests, setDeveloperFeatureRequests] = useState<
    DeveloperFeatureRequest[]
  >([]);
  const [developerTestingNotes, setDeveloperTestingNotes] = useState<
    DeveloperTestingNote[]
  >([]);
  const [storyIndexes, setStoryIndexes] = useState<StoryIndex[]>([]);
  const [rebuildStatus, setRebuildStatus] = useState<StoryEngineContextValue["rebuildStatus"]>();
  const [guidedGenerationStatus, setGuidedGenerationStatus] =
    useState<StoryEngineContextValue["guidedGenerationStatus"]>();
  const [jobNotice, setJobNotice] = useState<StoryEngineContextValue["jobNotice"]>(null);
  const sendChatMessageRef = useRef<StoryEngineContextValue["sendChatMessage"] | null>(null);
  const rebuildAbortRef = useRef<AbortController | null>(null);
  const activeBackgroundJobIdsRef = useRef(new Set<string>());
  const activeNonBackgroundJobRef = useRef<string | null>(null);
  const backgroundJobControllersRef = useRef<Record<string, AbortController>>({});
  const inFlightBackgroundJobsRef = useRef(new Set<string>());

  function normalizeAISettings(value: unknown): AISettings | null {
    if (!value || typeof value !== "object") {
      return null;
    }

    const record = value as any;

    if (
      record.id === "ai-settings" &&
      typeof record.activeProviderType === "string" &&
      typeof record.apiKeys === "object" &&
      record.apiKeys !== null &&
      typeof record.defaultModels === "object" &&
      record.defaultModels !== null
    ) {
      const storyModels =
        typeof record.defaultModels === "object" && record.defaultModels !== null
          ? (record.defaultModels as Partial<Record<AIProviderType, string>>)
          : {};
      const metachatModels =
        typeof record.metachatModels === "object" && record.metachatModels !== null
          ? (record.metachatModels as Partial<Record<AIProviderType, string>>)
          : {};
      const indexingModels =
        typeof record.indexingModels === "object" && record.indexingModels !== null
          ? (record.indexingModels as Partial<Record<AIProviderType, string>>)
          : { ...storyModels };
      const creationModels =
        typeof record.creationModels === "object" && record.creationModels !== null
          ? (record.creationModels as Partial<Record<AIProviderType, string>>)
          : { ...storyModels };

      const normalized: AISettings = {
        ...(record as AISettings),
        defaultModels: storyModels,
        metachatModels,
        indexingModels,
        creationModels,
        maxConcurrentBackgroundTasks: resolveMaxConcurrentBackgroundTasks(
          record.maxConcurrentBackgroundTasks,
        ),
      };
      return normalized;
    }

    if (
      record.id === "ai-settings" &&
      typeof record.providerType === "string" &&
      typeof record.apiKey === "string" &&
      typeof record.model === "string"
    ) {
      const providerType = record.providerType as AIProviderType;
      const now = new Date().toISOString();

      return {
        id: "ai-settings",
        activeProviderType: providerType,
        apiKeys: { [providerType]: record.apiKey } as Partial<
          Record<AIProviderType, string>
        >,
        defaultModels: { [providerType]: record.model } as Partial<
          Record<AIProviderType, string>
        >,
        createdAt: record.createdAt ?? now,
        updatedAt: now,
      };
    }

    return null;
  }

  const getNormalizedAISettings = useCallback(async () => {
    const stored = await repository.getAISettings();
    const normalized = normalizeAISettings(stored);

    if (normalized && stored && (stored as any).apiKey !== undefined) {
      await repository.saveAISettings(normalized);
    }

    return normalized;
  }, [repository]);

  const hydrate = useCallback(
    async (showLoadingState: boolean) => {
      if (showLoadingState) {
        setLoading(true);
      }

      try {
        const [
          nextUniverses,
          nextPlayerCharacters,
          nextStories,
          nextMessages,
          nextChapters,
          nextBackgroundJobs,
          nextAISettings,
          nextDeveloperBugs,
          nextDeveloperFeatureRequests,
          nextDeveloperTestingNotes,
          nextStoryIndexes,
        ] = await Promise.all([
          repository.listUniverses(),
          repository.listPlayerCharacters(),
          repository.listStories(),
          repository.listAllMessages(),
          repository.listAllStoryChapters(),
          repository.listBackgroundJobs(),
          getNormalizedAISettings().catch(() => null),
          repository.listDeveloperBugs(),
          repository.listDeveloperFeatureRequests(),
          repository.listDeveloperTestingNotes(),
          repository.listAllStoryIndexes(),
        ]);

        const terminalCandidates = nextBackgroundJobs.filter(
          (job) => job.status === "complete" || job.status === "failed" || job.status === "cancelled",
        );
        const nowMs = Date.now();
        const terminalJobIdsToDelete = new Set(
          terminalCandidates
            .filter((job) => {
              const referenceTime = job.finishedAt ?? job.startedAt ?? job.createdAt;
              const ts = referenceTime ? new Date(referenceTime).getTime() : 0;
              return ts > 0 && nowMs - ts > TERMINAL_JOB_RETENTION_MS;
            })
            .map((job) => job.id),
        );

        const runningJobsToReset = nextBackgroundJobs.filter(
          (job) =>
            job.type !== "guided_chapter_generate" &&
                job.status === "running" &&
            !activeBackgroundJobIdsRef.current.has(job.id) &&
            activeNonBackgroundJobRef.current !== job.id &&
            !backgroundJobControllersRef.current[job.id] &&
            !inFlightBackgroundJobsRef.current.has(job.id),
        );
        const runningJobIdsToReset = new Set(runningJobsToReset.map((job) => job.id));

        if (runningJobsToReset.length) {
          await Promise.all(
            runningJobsToReset.map((job) =>
              repository.saveBackgroundJob({
                ...job,
                status: "queued",
              }),
            ),
          );
        }

        if (terminalJobIdsToDelete.size) {
          await Promise.all(
            [...terminalJobIdsToDelete].map((jobId) => repository.deleteBackgroundJob(jobId)),
          );
        }

        const cleanedBackgroundJobs = nextBackgroundJobs
          .filter((job) => !terminalJobIdsToDelete.has(job.id))
          .map((job) =>
            runningJobIdsToReset.has(job.id)
              ? {
                  ...job,
                  status: "queued" as const,
                }
              : job,
          );

        setUniverses(sortByCreatedAtDesc(nextUniverses));
        setPlayerCharacters(
          sortByCreatedAtDesc(
            nextPlayerCharacters.map((character) => ({
              ...character,
              gender: (character as any).gender ?? "",
              pronouns: (character as any).pronouns ?? "",
            })),
          ),
        );
        setStories(sortByUpdatedAtDesc(nextStories));
        setMessages(sortByTimestampAsc(nextMessages));
        setChapters([...nextChapters].sort((a, b) => a.endsAtIndex - b.endsAtIndex));
        setBackgroundJobs(
          [...cleanedBackgroundJobs].sort(
            (left, right) =>
              new Date(right.createdAt).getTime() - new Date(left.createdAt).getTime(),
          ),
        );
        setAiSettings(nextAISettings);
        setDeveloperBugs(
          [...nextDeveloperBugs].sort(
            (left, right) =>
              new Date(right.reportedAt).getTime() - new Date(left.reportedAt).getTime(),
          ),
        );
        setDeveloperFeatureRequests(sortByCreatedAtDesc(nextDeveloperFeatureRequests));
        setDeveloperTestingNotes(sortByCreatedAtDesc(nextDeveloperTestingNotes));
        setStoryIndexes(nextStoryIndexes);
        setErrorMessage(null);
      } catch (error) {
        setErrorMessage(
          error instanceof Error ? error.message : "Unable to load local workspace.",
        );
      } finally {
        if (showLoadingState) {
          setLoading(false);
        }
      }
    },
    [getNormalizedAISettings, repository],
  );

  useEffect(() => {
    void hydrate(true);
  }, [hydrate]);

  useEffect(() => {
    if (loading || errorMessage) {
      return;
    }

    const intervalId = window.setInterval(() => {
      void (async () => {
        try {
          const jobs = await repository.listBackgroundJobs();
          const nowMs = Date.now();
          const toDelete = jobs.filter((job) => {
            if (job.status !== "complete" && job.status !== "failed" && job.status !== "cancelled") {
              return false;
            }
            const referenceTime = job.finishedAt ?? job.startedAt ?? job.createdAt;
            const ts = referenceTime ? new Date(referenceTime).getTime() : 0;
            return ts > 0 && nowMs - ts > TERMINAL_JOB_RETENTION_MS;
          });

          if (!toDelete.length) {
            return;
          }

          await Promise.all(toDelete.map((job) => repository.deleteBackgroundJob(job.id)));
          await hydrate(false);
        } catch {}
      })();
    }, TERMINAL_JOB_PRUNE_INTERVAL_MS);

    return () => {
      window.clearInterval(intervalId);
    };
  }, [errorMessage, hydrate, loading, repository]);

  useEffect(() => {
    const ready = !loading && !errorMessage;
    if (!ready) {
      return;
    }

    let appListener: { remove: () => Promise<void> } | { remove: () => void } | null = null;
    let onVisibilityChange: (() => void) | null = null;

    void (async () => {
      try {
        await runAutoBackupIfNeeded(repository);

        const { Capacitor } = await import("@capacitor/core");
        const isAndroidNative =
          Capacitor.isNativePlatform() && Capacitor.getPlatform() === "android";

        if (isAndroidNative) {
          const { App } = await import("@capacitor/app");
          appListener = await App.addListener("appStateChange", ({ isActive }) => {
            if (!isActive) {
              return;
            }
            void runAutoBackupIfNeeded(repository);
          });
          return;
        }

        onVisibilityChange = () => {
          if (document.visibilityState !== "visible") {
            return;
          }
          void runAutoBackupIfNeeded(repository);
        };
        document.addEventListener("visibilitychange", onVisibilityChange);
      } catch {}
    })();

    return () => {
      if (onVisibilityChange) {
        document.removeEventListener("visibilitychange", onVisibilityChange);
      }
      void (async () => {
        try {
          await appListener?.remove();
        } catch {}
      })();
    };
  }, [errorMessage, loading, repository]);

  const resolveAIProfile = useCallback(
    async (
      providerType: AIProviderType,
      storyModelOverride?: string,
      role: AIModelRole = "story",
    ) => {
      const settings = await getNormalizedAISettings();

      if (!settings) {
        throw new Error("Configure an AI provider in Settings before generating messages.");
      }

      const apiKey = settings.apiKeys?.[providerType]?.trim() ?? "";

      if (!apiKey) {
        switch (providerType) {
          case "gemini":
            throw new Error("Set a Gemini API key in Settings before generating scenes.");
          case "openrouter":
            throw new Error("Set an OpenRouter API key in Settings before generating scenes.");
          case "anthropic":
            throw new Error("Set an Anthropic API key in Settings before generating scenes.");
          case "openai":
          default:
            throw new Error("Set an OpenAI API key in Settings before generating scenes.");
        }
      }

      const savedModel =
        role === "story" && storyModelOverride?.trim()
          ? storyModelOverride.trim()
          : getAIModelForRole(settings, providerType, role)?.trim();
      const resolvedModel = getValidModel(providerType, savedModel);

      if (!resolvedModel) {
        throw new Error("Set a model in Settings before generating scenes.");
      }

      return { settings, apiKey, model: resolvedModel };
    },
    [getNormalizedAISettings],
  );

  const touchStory = useCallback(
    async (storyId: string) => {
      const currentStory = await repository.getStory(storyId);

      if (!currentStory) {
        return;
      }

      await repository.saveStory({
        ...currentStory,
        updatedAt: new Date().toISOString(),
      });
    },
    [repository],
  );

  const assertStoryWritable = useCallback(
    async (storyId: string) => {
      const currentStory = await repository.getStory(storyId);

      if (!currentStory) {
        throw new Error("Story not found.");
      }

      return currentStory;
    },
    [repository],
  );

  const queueStoryIndexJob = useCallback(
    async (storyId: string, opts?: { trigger?: "manual" | "auto"; incremental?: boolean; force?: boolean }) => {
      const existingJobs = await repository.listBackgroundJobs();
      const existing = existingJobs.find(
        (job) =>
          job.type === "story_index" &&
          job.storyId === storyId &&
          (job.status === "queued" || job.status === "running"),
      );

      if (existing) {
        if (!opts?.force) return { job: existing, duplicate: true };
        // Force: cancel the existing job so the new one can queue immediately
        await repository.saveBackgroundJob({
          ...existing,
          status: "cancelled",
          finishedAt: new Date().toISOString(),
          error: undefined,
        });
        const existingController = backgroundJobControllersRef.current[existing.id];
        existingController?.abort();
        if (activeBackgroundJobIdsRef.current.has(existing.id)) {
          activeBackgroundJobIdsRef.current.delete(existing.id);
        }
      }

      const job: BackgroundJob = {
        id: createEntityId("background-job"),
        type: "story_index",
        storyId,
        createdAt: new Date().toISOString(),
        status: "queued",
        queueOrder: getNextBackgroundTaskQueueOrder(existingJobs),
        dedupeKey: `story_index:${storyId}`,
        payload: {
          trigger: opts?.trigger ?? "manual",
          incremental: opts?.incremental ?? false,
          rebuild: !(opts?.incremental ?? false),
        },
      };

      await repository.saveBackgroundJob(job);
      await hydrate(false);
      return { job, duplicate: false };
    },
    [hydrate, repository],
  );

  const reorderBackgroundTaskJob = useCallback(
    async (jobId: string, direction: "up" | "down") => {
      const jobs = await repository.listBackgroundJobs();
      const queued = jobs.filter(
        (job) => isBackgroundTaskJob(job) && job.status === "queued",
      );
      const reordered = moveQueuedBackgroundTaskInOrder(queued, jobId, direction);
      if (!reordered) {
        return null;
      }

      await Promise.all(reordered.map((job) => repository.saveBackgroundJob(job)));
      await hydrate(false);
      return reordered;
    },
    [hydrate, repository],
  );

  const queueGuidedChapterJob = useCallback(
    async (
      storyId: string,
      opts: { entry: GuidedChapterGenerationEntry; plan: GuidedChapterPlan },
    ) => {
      const existing = (await repository.listBackgroundJobs()).find(
        (job) =>
          job.type === "guided_chapter_generate" &&
          job.storyId === storyId &&
          (job.status === "queued" || job.status === "running"),
      );

      if (existing) {
        return { job: existing, duplicate: true };
      }

      const job: BackgroundJob = {
        id: createEntityId("background-job"),
        type: "guided_chapter_generate",
        storyId,
        createdAt: new Date().toISOString(),
        status: "queued",
        dedupeKey: `guided_chapter_generate:${storyId}`,
        payload: {
          guidedEntry: opts.entry,
          guidedPlan: opts.plan,
        },
      };

      await repository.saveBackgroundJob(job);
      await hydrate(false);
      return { job, duplicate: false };
    },
    [hydrate, repository],
  );

  const generateGuidedChapterPlan = useCallback(
    async (input: {
      storyId?: string;
      overallDirection: string;
      chapterLabels: string[];
      chapters?: Array<{
        label: string;
        overview: string;
        scenesPerChapter: number;
      }>;
      universeName: string;
      playerName: string;
      currentSituation?: string;
    }) => {
      const settings = await getNormalizedAISettings();
      if (!settings) {
        throw new Error("Configure an AI provider in Settings before generating a chapter plan.");
      }

      let providerType = settings.activeProviderType;
      let model = getAIModelForRole(settings, providerType, "story");
      if (input.storyId) {
        const storyConfig = await repository.getStoryAIConfig(input.storyId);
        if (storyConfig) {
          providerType = storyConfig.providerType;
          model = storyConfig.model ?? model;
        }
      }

      const { apiKey, model: resolvedModel } = await resolveAIProfile(providerType, model, "story");
      const provider = createAIProvider(providerType);

      let priorChapterContext: string | undefined;
      if (input.storyId) {
        const [messages, chapters] = await Promise.all([
          repository.listStoryMessages(input.storyId),
          repository.listStoryChapters(input.storyId),
        ]);
        priorChapterContext = buildPriorChapterContinuationContext({
          messages,
          chapters,
          storySummary: input.currentSituation,
          playerName: input.playerName,
          overallDirection: input.overallDirection,
        });
      }

      const messages = buildChapterPlanPrompt({
        overallDirection: input.overallDirection,
        chapterLabels: input.chapterLabels,
        chapters: input.chapters,
        universeName: input.universeName,
        playerName: input.playerName,
        currentSituation: input.currentSituation,
        priorChapterContext,
      });

      return generateChapterPlanWithAi({
        provider,
        apiKey,
        model: resolvedModel,
        messages,
        fallbackLabels: input.chapterLabels,
      });
    },
    [getNormalizedAISettings, repository, resolveAIProfile],
  );

  const cancelBackgroundJob = useCallback(
    async (jobId: string) => {
      const current = await repository.getBackgroundJob(jobId);
      if (!current) {
        return null;
      }

      // #region debug-point job-cancel-timeout:cancel
      reportJobDebug({
        hypothesisId: "A",
        location: "StoryEngineProvider.tsx:cancelBackgroundJob",
        msg: "cancel requested",
        data: {
          jobId,
          jobType: current.type,
          jobStatus: current.status,
          storyId: current.storyId ?? null,
          controllerKnown: Boolean(backgroundJobControllersRef.current[jobId]),
        },
      });
      // #endregion

      backgroundJobControllersRef.current[jobId]?.abort();
      const next: BackgroundJob = {
        ...current,
        status: "cancelled",
        finishedAt: new Date().toISOString(),
        error: undefined,
      };
      await repository.saveBackgroundJob(next);
      await hydrate(false);
      return next;
    },
    [hydrate, repository],
  );

  const deliverJobNotice = useCallback(
    async (args: {
      jobId: string;
      storyId?: string;
      title: string;
      body: string;
    }) => {
      const delivered = await sendJobCompletionNotification({
        storyId: args.storyId,
        title: args.title,
        body: args.body,
      });

      if (!delivered) {
        setJobNotice({
          id: args.jobId,
          title: args.title,
          body: args.body,
          storyId: args.storyId,
        });
      }
    },
    [],
  );

  const cancelStoryIndexing = useCallback(
    async (storyId: string) => {
      rebuildAbortRef.current?.abort();

      const jobs = await repository.listBackgroundJobs();
      const activeJob = jobs.find(
        (job) =>
          job.type === "story_index" &&
          job.storyId === storyId &&
          (job.status === "queued" || job.status === "running"),
      );

      if (activeJob) {
        await cancelBackgroundJob(activeJob.id);
      }
    },
    [cancelBackgroundJob, repository],
  );

  const getStoryIndex = useCallback(
    async (storyId: string) => {
      return repository.getStoryIndex(storyId);
    },
    [repository],
  );

  const clearStoryIndex = useCallback(
    async (storyId: string) => {
      await cancelStoryIndexing(storyId);
      await clearStoryIndexRecord({ storyId, repository });
      setStoryIndexes((current) => current.filter((item) => item.storyId !== storyId));
      setRebuildStatus((current) => (current?.storyId === storyId ? undefined : current));
      await hydrate(false);
    },
    [cancelStoryIndexing, hydrate, repository],
  );

  /** Set below, once the money helpers exist: pays out settled money bets. */
  const payOutStoryBetsRef = useRef<((storyId: string) => Promise<void>) | null>(null);
  const saveStoryIndexEntries = useCallback(
    async (storyId: string, patch: StoryIndexEntriesPatch) => {
      const now = new Date().toISOString();
      const existing = await repository.getStoryIndex(storyId);
      const merged: StoryIndex = existing
        ? {
            ...existing,
            ...patch,
            // Older indexes predate lastIndexedAt; pin it to the last real index run
            // before updatedAt moves, so "Last indexed" doesn't jump on a hand edit.
            lastIndexedAt: existing.lastIndexedAt ?? (existing.indexedMessageCount > 0 ? existing.updatedAt : undefined),
            updatedAt: now,
          }
        : {
            id: `story-index:${storyId}`,
            storyId,
            chapterSummaries: [],
            characters: [],
            relationships: [],
            ...patch,
            indexedMessageCount: 0,
            updatedAt: now,
          };
      // A scoreboard tap can settle a bet linked to it; pay it out straight away.
      const next = settleBetsFromScoreboards(merged, now);
      const saved = await repository.saveStoryIndex(next);
      setStoryIndexes((current) => [...current.filter((item) => item.storyId !== storyId), saved]);
      if (next !== merged || patch.bets) void payOutStoryBetsRef.current?.(storyId);
      return saved;
    },
    [repository],
  );
  const saveStoryIndexLocations = useCallback(
    (storyId: string, locations: StoryIndexLocation[]) => saveStoryIndexEntries(storyId, { locations }),
    [saveStoryIndexEntries],
  );
  const saveStoryIndexItems = useCallback(
    (storyId: string, items: StoryIndexItem[]) => saveStoryIndexEntries(storyId, { items }),
    [saveStoryIndexEntries],
  );
  const saveStoryIndexRunningBits = useCallback(
    (storyId: string, runningBits: StoryIndexRunningBit[]) => saveStoryIndexEntries(storyId, { runningBits }),
    [saveStoryIndexEntries],
  );

  // ── Experimental money ──────────────────────────────────────────────────
  // Every money write goes through one queue per story so a manual edit, a payday
  // and a background check can never overwrite each other.
  const moneyQueueRef = useRef(new Map<string, Promise<unknown>>());
  const moneySyncRunningRef = useRef(new Map<string, boolean>());

  const withMoneyLock = useCallback(<T,>(storyId: string, task: () => Promise<T>): Promise<T> => {
    const previous = moneyQueueRef.current.get(storyId) ?? Promise.resolve();
    const next = previous.catch(() => undefined).then(task);
    moneyQueueRef.current.set(storyId, next.catch(() => undefined));
    return next;
  }, []);

  const writeStoryMoney = useCallback(
    async (storyId: string, update: (current: StoryMoneyState | undefined) => StoryMoneyState | null | undefined) => {
      const fresh = await repository.getStory(storyId);
      if (!fresh) return null;
      const nextMoney = update(fresh.money);
      if (nextMoney === undefined) return fresh;
      const nextStory: Story = { ...fresh };
      if (nextMoney) nextStory.money = nextMoney;
      else delete nextStory.money;
      await repository.saveStory(nextStory);
      setStories((current) => current.map((item) => (item.id === storyId ? nextStory : item)));
      return nextStory;
    },
    [repository],
  );

  const updateStoryMoney = useCallback(
    (storyId: string, update: (current: StoryMoneyState | undefined) => StoryMoneyState | null) =>
      withMoneyLock(storyId, () => writeStoryMoney(storyId, update)),
    [withMoneyLock, writeStoryMoney],
  );

  const payOutStoryBets = useCallback(
    async (storyId: string) => {
      const storyNow = await repository.getStory(storyId);
      if (!storyNow?.experiments?.bets || !storyNow.money?.enabled) return;
      const bets = (await repository.getStoryIndex(storyId))?.bets ?? [];
      if (!bets.some((bet) => (bet.status === "settled" || bet.settleRepeat) && bet.amount)) return;
      await withMoneyLock(storyId, () =>
        writeStoryMoney(storyId, (current) => {
          if (!current?.enabled) return undefined;
          const next = payOutBets(current, bets, (state, entry) => applyEntry(state, { ...entry, source: "manual" }));
          return next === current ? undefined : next;
        }),
      );
    },
    [repository, withMoneyLock, writeStoryMoney],
  );
  payOutStoryBetsRef.current = payOutStoryBets;

  const syncStoryMoney = useCallback(
    async (storyId: string) => {
      if (moneySyncRunningRef.current.get(storyId)) return;
      const initial = await repository.getStory(storyId);
      if (!initial?.money?.enabled) return;
      moneySyncRunningRef.current.set(storyId, true);
      try {
        const messages = await repository.listStoryMessages(storyId);
        // 1. Undo money from replies that were deleted, regenerated or edited.
        await withMoneyLock(storyId, () =>
          writeStoryMoney(storyId, (current) => {
            if (!current?.enabled) return undefined;
            const result = reconcileMoneyWithMessages(current, messages);
            return result.changed ? result.state : undefined;
          }),
        );

        const afterReconcile = (await repository.getStory(storyId))?.money;
        if (!afterReconcile?.enabled) return;
        const extraWords = [
          ...afterReconcile.recurring.flatMap((r) => r.label.split(/\s+/)),
          ...(afterReconcile.prices ?? []).flatMap((price) => [price.label, ...price.label.split(/\s+/)]),
          ...[afterReconcile.currencyName, afterReconcile.currencyNameSingular, ...(afterReconcile.denominations ?? []).flatMap((d) => [d.name, d.singular])]
            .filter((word): word is string => Boolean(word?.trim())),
        ];

        for (const candidate of findMoneyCandidates(afterReconcile, messages)) {
          // 2. Most replies don't mention money at all: mark them checked, no AI call.
          if (!mentionsMoney(`${candidate.turnText}\n${candidate.message.content}`, extraWords)) {
            await withMoneyLock(storyId, () =>
              writeStoryMoney(storyId, (current) => (current?.enabled ? markProcessed(current, candidate.message, messages) : undefined)),
            );
            continue;
          }

          // 3. Ask the indexing model what actually changed hands (outside the lock).
          const settings = await getNormalizedAISettings();
          if (!settings) return;
          const storyConfig = await repository.getStoryAIConfig(storyId);
          const providerType = storyConfig?.providerType ?? settings.activeProviderType;
          const { apiKey, model } = await resolveAIProfile(providerType, storyConfig?.model, "indexing");
          const provider = createAIProvider(providerType);
          const snapshot = (await repository.getStory(storyId))?.money;
          if (!snapshot?.enabled) return;
          const recentlyPaid = new Set(
            snapshot.recurring.filter((r) => paidRecently(r, messages, candidate.message.id)).map((r) => r.id),
          );
          const prompt = buildMoneyExtractionPrompt(snapshot, candidate, recentlyPaid);
          const response = await generateResponseWithRetry({
            providerType,
            provider,
            apiKey,
            model,
            messages: [
              { role: "system", content: prompt.system },
              { role: "user", content: prompt.user },
            ],
            maxTokens: 800,
            temperature: 0,
            jsonMode: true,
          });
          const extraction = parseMoneyExtraction(response.content, snapshot);

          // 4. Apply against the latest state, unless something else already handled this reply.
          await withMoneyLock(storyId, () =>
            writeStoryMoney(storyId, (current) => {
              if (!current?.enabled) return undefined;
              if (current.processed[candidate.message.id] === messageHash(candidate.message)) return undefined;
              return applyMoneyExtraction(current, extraction, candidate, messages);
            }),
          );
        }

        // 5. Settled money bets pay out between wallets (once each, undoable).
        await payOutStoryBets(storyId);
      } catch (error) {
        console.warn("Money check failed", error);
      } finally {
        moneySyncRunningRef.current.delete(storyId);
      }
    },
    [getNormalizedAISettings, payOutStoryBets, repository, resolveAIProfile, withMoneyLock, writeStoryMoney],
  );

  const heatRunningRef = useRef(new Set<string>());
  // ── RPG systems ─────────────────────────────────────────────────────────
  const rpgRunningRef = useRef(new Set<string>());
  /** Changes a story's RPG state against the latest copy (undefined = leave it). */
  const writeStoryRpg = useCallback(
    async (storyId: string, update: (current: StoryRpgState) => StoryRpgState | undefined) => {
      const fresh = await repository.getStory(storyId);
      if (!fresh?.rpg) return null;
      const next = update(fresh.rpg);
      if (!next || next === fresh.rpg) return fresh;
      const nextStory: Story = { ...fresh, rpg: next };
      await repository.saveStory(nextStory);
      setStories((current) => current.map((item) => (item.id === storyId ? nextStory : item)));
      return nextStory;
    },
    [repository],
  );

  const writeStoryHeat = useCallback(
    async (storyId: string, update: (current: Story["heat"]) => Story["heat"] | undefined) => {
      const fresh = await repository.getStory(storyId);
      if (!fresh) return;
      const next = update(fresh.heat);
      if (next === undefined || next === fresh.heat) return;
      const nextStory: Story = { ...fresh, heat: next };
      await repository.saveStory(nextStory);
      setStories((current) => current.map((item) => (item.id === storyId ? nextStory : item)));
    },
    [repository],
  );

  const setStoryHeatLevel = useCallback(
    (storyId: string, level: number) => writeStoryHeat(storyId, (current) => setHeat(current, level, "Set by hand", "manual")),
    [writeStoryHeat],
  );

  const syncStoryHeat = useCallback(
    async (storyId: string) => {
      if (heatRunningRef.current.has(storyId)) return;
      const story = await repository.getStory(storyId);
      if (!story?.experiments?.heat) return;
      heatRunningRef.current.add(storyId);
      try {
        const messages = sortByTimestampAsc(await repository.listStoryMessages(storyId));
        const hashes = new Map(messages.map((m) => [m.id, messageHash(m)] as const));
        // 1. Heat from replies that were deleted, regenerated or edited is undone.
        await writeStoryHeat(storyId, (current) => {
          if (!current) return undefined;
          const result = reconcileHeat(current, hashes);
          return result.changed ? result.heat : undefined;
        });

        // 2. Check the newest reply (only if it mentions police, crime, hiding out…).
        const reply = [...messages].reverse().find((m) => m.role === "assistant");
        if (!reply) return;
        const current = (await repository.getStory(storyId))?.heat;
        const hash = hashes.get(reply.id)!;
        if (current?.processed[reply.id] === hash) return;
        const at = messages.indexOf(reply);
        const turn = [...messages.slice(0, at)].reverse().find((m) => m.role === "user");
        const markChecked = (state: Story["heat"]) => ({
          level: state?.level ?? 0,
          history: state?.history ?? [],
          processed: { ...(state?.processed ?? {}), [reply.id]: hash },
        });
        if (!mentionsHeat(`${turn?.content ?? ""}\n${reply.content}`)) {
          await writeStoryHeat(storyId, (state) => markChecked(state));
          return;
        }
        const settings = await getNormalizedAISettings();
        if (!settings) return;
        const storyConfig = await repository.getStoryAIConfig(storyId);
        const providerType = storyConfig?.providerType ?? settings.activeProviderType;
        const { apiKey, model } = await resolveAIProfile(providerType, storyConfig?.model, "indexing");
        const provider = createAIProvider(providerType);
        const prompt = buildHeatCheckPrompt({ heat: current?.level ?? 0, turn: turn?.content ?? "", reply: reply.content, roll: turn?.roll });
        const response = await generateResponseWithRetry({
          providerType,
          provider,
          apiKey,
          model,
          messages: [
            { role: "system", content: prompt.system },
            { role: "user", content: prompt.user },
          ],
          maxTokens: 300,
          temperature: 0,
          jsonMode: true,
        });
        const result = parseHeatCheck(response.content);
        await writeStoryHeat(storyId, (state) => {
          if (state?.processed[reply.id] === hash) return undefined;
          const checked = markChecked(state);
          if (!result?.change) return checked;
          const next = setHeat(checked, checked.level + result.change, result.reason || "From the story", "story", reply.id);
          return { ...next, processed: checked.processed };
        });
      } catch (error) {
        console.warn("Heat check failed", error);
      } finally {
        heatRunningRef.current.delete(storyId);
      }
    },
    [getNormalizedAISettings, repository, resolveAIProfile, writeStoryHeat],
  );

  const phoneSyncedRef = useRef(new Map<string, string>());
  const phoneSyncRunningRef = useRef(new Set<string>());
  const syncStoryPhone = useCallback(
    async (storyId: string, options?: { extract?: boolean }) => {
      if (phoneSyncRunningRef.current.has(storyId)) return;
      const story = await repository.getStory(storyId);
      if (!story?.experiments?.phone) return;
      phoneSyncRunningRef.current.add(storyId);
      try {
        const messages = sortByTimestampAsc(await repository.listStoryMessages(storyId));

        // Texts are kept in story order (by the message each came from), for every reader.
        const position = new Map(messages.map((m, at) => [m.id, at] as const));
        const locate = transcriptLocator(messages);
        const inOrder = (chats: NonNullable<StoryIndex["phone"]>) => chats.map((chat) => ({ ...chat, messages: orderTexts(chat.messages, position, locate) }));

        const player = await repository.getPlayerCharacter(story.playerCharacterId);
        const namesIn = (index: StoryIndex | null | undefined) =>
          phoneNames(index?.characters ?? [], { id: story.playerCharacterId, names: [player?.name, ...(player?.aliases ?? [])] }).resolve;

        // 1. Texts follow their messages: deleted or edited out of the story, they come off.
        const before = await repository.getStoryIndex(storyId);
        if (before?.phone?.length) {
          const named = renamePhoneChats(before.phone, namesIn(before));
          const reconciled = reconcileTexts(named, messages);
          const ordered = inOrder(reconciled.chats);
          const moved = ordered.some((chat, at) => chat.messages.some((m, i) => m.id !== reconciled.chats[at]!.messages[i]!.id));
          if (named !== before.phone || reconciled.changed || moved) await saveStoryIndexEntries(storyId, { phone: ordered });
        }

        if (options?.extract === false) return;

        // 2. The newest reply's texts go on the phone straight away (the index catches up later).
        const reply = [...messages].reverse().find((m) => m.role === "assistant");
        if (!reply) return;
        const at = messages.indexOf(reply);
        const turn = [...messages.slice(0, at)].reverse().find((m) => m.role === "user");
        const key = `${reply.id}:${reply.content.length}:${reply.content.slice(-40)}`;
        if (phoneSyncedRef.current.get(storyId) === key) return;
        phoneSyncedRef.current.set(storyId, key);
        if (!mentionsTexting(`${turn?.content ?? ""}\n${reply.content}`)) return;

        const settings = await getNormalizedAISettings();
        if (!settings) return;
        const storyConfig = await repository.getStoryAIConfig(storyId);
        const providerType = storyConfig?.providerType ?? settings.activeProviderType;
        const { apiKey, model } = await resolveAIProfile(providerType, storyConfig?.model, "indexing");
        const provider = createAIProvider(providerType);
        const current = await repository.getStoryIndex(storyId);
        const prompt = buildPhoneExtractionPrompt({
          playerName: player?.name ?? "the player",
          playerAliases: player?.aliases,
          characterNames: (current?.characters ?? []).map((c) => c.canonicalName),
          chats: current?.phone ?? [],
          turn: turn?.content ?? "",
          reply: reply.content,
        });
        const response = await generateResponseWithRetry({
          providerType,
          provider,
          apiKey,
          model,
          messages: [
            { role: "system", content: prompt.system },
            { role: "user", content: prompt.user },
          ],
          maxTokens: 1200,
          temperature: 0,
          jsonMode: true,
        });
        let found: ReturnType<typeof parseSystemsExtraction>["phone"];
        try {
          const raw = response.content.slice(response.content.indexOf("{"), response.content.lastIndexOf("}") + 1);
          found = parseSystemsExtraction(JSON.parse(raw) as Record<string, unknown>).phone;
        } catch {
          return;
        }
        if (!found?.length) return;
        const latest = await repository.getStoryIndex(storyId);
        const resolveName = namesIn(latest);
        const named = found.map((chat) => ({
          ...chat,
          members: chat.members.map(resolveName),
          messages: chat.messages.map((message) => ({ ...message, from: resolveName(message.from) })),
        }));
        const phone = reconcileTexts(mergePhone(renamePhoneChats(latest?.phone ?? [], resolveName), named, [reply.id], new Date().toISOString(), undefined, reply.id, reply.revision ?? 0), messages).chats;
        await saveStoryIndexEntries(storyId, { phone: inOrder(phone) });
      } catch (error) {
        console.warn("Phone check failed", error);
      } finally {
        phoneSyncRunningRef.current.delete(storyId);
      }
    },
    [getNormalizedAISettings, repository, resolveAIProfile, saveStoryIndexEntries],
  );

  const payStoryRecurring = useCallback(
    async (storyId: string, recurringId: string) => {
      await withMoneyLock(storyId, async () => {
        const story = await repository.getStory(storyId);
        const money = story?.money;
        const recurring = money?.recurring.find((r) => r.id === recurringId);
        if (!story || !money?.enabled || !recurring) return;
        const noteId = createEntityId("story-message");
        // A scheduled payment paid by hand counts as its next occurrence, so it won't run again on the day.
        const occurrence =
          recurring.schedule && story.experiments?.schedule && story.schedule
            ? nextOccurrence(recurring, currentCalendar(story.schedule))?.key
            : undefined;
        const paid = payRecurring(money, recurringId, { source: "payday", messageId: noteId, latestMessageId: noteId, occurrence });
        const paidRecurring = paid.recurring.find((r) => r.id === recurringId)!;
        // The note goes into the transcript (role "system") so the story model and the
        // index know it happened; deleting the note undoes the payday.
        await repository.saveStoryMessage({
          id: noteId,
          storyId,
          role: "system",
          speakerType: "system",
          content: buildPaydayNote(paid, paidRecurring),
          timestamp: new Date().toISOString(),
        });
        await writeStoryMoney(storyId, () => paid);
      });
      await touchStory(storyId);
      await hydrate(false);
    },
    [hydrate, repository, touchStory, withMoneyLock, writeStoryMoney],
  );

  // ── Story Schedule ──────────────────────────────────────────────────────
  const scheduleRunningRef = useRef(new Set<string>());
  const [scheduleNotice, setScheduleNotice] = useState<{ storyId: string; title?: string; lines: string[]; at: number } | null>(null);
  /** Shows a pop-up; lines for the same story and title within a few seconds join the one already showing. */
  const pushNotice = useCallback((storyId: string, title: string, lines: string[]) => {
    setScheduleNotice((current) =>
      current && current.storyId === storyId && current.title === title && Date.now() - current.at < 15000
        ? { ...current, lines: [...current.lines, ...lines].slice(-6), at: Date.now() }
        : { storyId, title, lines, at: Date.now() },
    );
  }, []);

  /**
   * Works out a schedule change against the latest story (under the money lock, as it can move
   * money), saves it, and writes or removes the transcript notes for the payments it ran.
   */
  const writeScheduleRun = useCallback(
    async (storyId: string, compute: (schedule: StoryScheduleState, money: StoryMoneyState | undefined) => ScheduleRun | null) => {
      const run = await withMoneyLock(storyId, async () => {
        const fresh = await repository.getStory(storyId);
        if (!fresh?.schedule) return null;
        const result = compute(fresh.schedule, fresh.money);
        if (!result) return null;
        const nextStory: Story = { ...fresh, schedule: result.schedule, ...(result.money ? { money: result.money } : {}) };
        await repository.saveStory(nextStory);
        setStories((current) => current.map((item) => (item.id === storyId ? nextStory : item)));
        for (const id of result.removedNotes) {
          if (result.notes.some((note) => note.id === id)) continue;
          if (await repository.getStoryMessage(id)) await repository.deleteStoryMessage(id);
        }
        for (const note of result.notes) {
          const existing = await repository.getStoryMessage(note.id);
          await repository.saveStoryMessage({
            id: note.id,
            storyId,
            role: "system",
            speakerType: "system",
            content: note.text,
            // Straight after the turn that moved the calendar.
            timestamp: existing?.timestamp ?? (note.afterAt ? new Date(Date.parse(note.afterAt) + 1).toISOString() : new Date().toISOString()),
          });
        }
        return result;
      });
      if (run && (run.notes.length || run.removedNotes.length)) await hydrate(false);
      return run;
    },
    [hydrate, repository, withMoneyLock],
  );

  /** Checks new turns for the story moving on ("It's now Thursday") and runs what falls due. */
  const syncStorySchedule = useCallback(
    async (storyId: string) => {
      if (scheduleRunningRef.current.has(storyId)) return;
      const story = await repository.getStory(storyId);
      if (!story?.experiments?.schedule || !story.schedule) return;
      scheduleRunningRef.current.add(storyId);
      const lines: string[] = [];
      try {
        const messages = sortByTimestampAsc(await repository.listStoryMessages(storyId));
        const hashes = new Map(messages.map((m) => [m.id, messageHash(m)] as const));

        // 1. Changes from turns that were deleted, edited or regenerated unwind (with their payments).
        const reconciled = await writeScheduleRun(storyId, (schedule, money) => {
          const result = reconcileSchedule(schedule, money, hashes);
          return result.changed ? result : null;
        });
        if (reconciled?.summary.length) lines.push(...reconciled.summary);

        // 2. Check new turns. Only ones with time words ("Thursday", "later", "next morning") cost a call.
        const state = (await repository.getStory(storyId))?.schedule;
        if (!state) return;
        const candidates = messages
          .filter((m) => (m.role === "user" || m.role === "assistant") && m.timestamp > state.enabledAt && state.processed[m.id] !== hashes.get(m.id))
          .slice(-4);
        for (const message of candidates) {
          const hash = hashes.get(message.id)!;
          let found: ReturnType<typeof parseScheduleCheck> = null;
          if (mentionsTime(message.content)) {
            const settings = await getNormalizedAISettings();
            if (!settings) return;
            const latest = (await repository.getStory(storyId))?.schedule;
            if (!latest) return;
            const storyConfig = await repository.getStoryAIConfig(storyId);
            const providerType = storyConfig?.providerType ?? settings.activeProviderType;
            const { apiKey, model } = await resolveAIProfile(providerType, storyConfig?.model, "indexing");
            const prompt = buildScheduleCheckPrompt({
              today: describeDay(currentCalendar(latest)),
              speaker: message.role === "assistant" ? "story narration" : "the writer (a player turn or a Director note)",
              text: message.content,
            });
            const response = await generateResponseWithRetry({
              providerType,
              provider: createAIProvider(providerType),
              apiKey,
              model,
              messages: [
                { role: "system", content: prompt.system },
                { role: "user", content: prompt.user },
              ],
              maxTokens: 300,
              temperature: 0,
              jsonMode: true,
            });
            try {
              const raw = response.content.slice(response.content.indexOf("{"), response.content.lastIndexOf("}") + 1);
              found = parseScheduleCheck(JSON.parse(raw));
            } catch {
              found = null;
            }
          }
          const run = await writeScheduleRun(storyId, (schedule, money) => {
            const checked = { ...schedule, processed: { ...schedule.processed, [message.id]: hash } };
            if (!found) return { schedule: checked, money, notes: [], removedNotes: [], summary: [] };
            return addScheduleChange(checked, money, {
              instruction: found.instruction,
              source: "story",
              reason: found.reason || message.content.slice(0, 80),
              messageId: message.id,
              messageAt: message.timestamp,
            });
          });
          // RPG: a new day after a night's rest gives the party a full rest.
          if (found && run) {
            const moved = run.schedule.history.find((change) => change.messageId === message.id && !change.undoneAt);
            const fresh = await repository.getStory(storyId);
            if (moved && moved.toDay > moved.fromDay && fresh?.experiments?.resources && fresh.rpg) {
              await writeStoryRpg(storyId, (current) => {
                let next = current;
                for (const member of current.party) {
                  for (const change of restChanges(next, next.party.find((m) => m.id === member.id)!, "full")) {
                    next = recordRpgChange(next, { memberId: member.id, reason: "A new day", source: "rest", messageId: message.id, resource: change });
                  }
                }
                return next;
              });
            }
          }
          if (found && run) {
            lines.push(
              found.instruction.kind === "vague"
                ? "Time passed, but not how much. Set the day in the schedule."
                : `It's now ${describeDay(currentCalendar(run.schedule))}.`,
              ...run.summary,
            );
          }
        }
      } catch (error) {
        console.warn("Schedule check failed", error);
      } finally {
        scheduleRunningRef.current.delete(storyId);
        if (lines.length) setScheduleNotice({ storyId, lines, at: Date.now() });
      }
    },
    [getNormalizedAISettings, repository, resolveAIProfile, writeScheduleRun, writeStoryRpg],
  );

  /** RPG: undoes changes from edited or deleted turns, then reads the newest exchange for item, health and XP changes. */
  const syncStoryRpg = useCallback(
    async (storyId: string) => {
      if (rpgRunningRef.current.has(storyId)) return;
      const story = await repository.getStory(storyId);
      const experiments = story?.experiments ?? {};
      if (!story?.rpg || !(experiments.sheet || experiments.resources || experiments.inventory)) return;
      rpgRunningRef.current.add(storyId);
      let summary: string[] = [];
      try {
        const messages = sortByTimestampAsc(await repository.listStoryMessages(storyId));
        const hashes = new Map(messages.map((m) => [m.id, messageHash(m)] as const));
        await writeStoryRpg(storyId, (current) => {
          const result = reconcileRpg(current, hashes);
          return result.changed ? result.state : undefined;
        });

        const reply = [...messages].reverse().find((m) => m.role === "assistant");
        const state = (await repository.getStory(storyId))?.rpg;
        if (!reply || !state || reply.timestamp < state.enabledAt) return;
        const hash = hashes.get(reply.id)!;
        if (state.processed[reply.id] === hash) return;
        const at = messages.indexOf(reply);
        const turn = [...messages.slice(0, at)].reverse().find((m) => m.role === "user");
        const markChecked = (current: StoryRpgState) => ({ ...current, processed: { ...current.processed, [reply.id]: hash } });
        if (!mentionsMechanics(`${turn?.content ?? ""}\n${reply.content}`)) {
          await writeStoryRpg(storyId, markChecked);
          return;
        }
        const settings = await getNormalizedAISettings();
        if (!settings) return;
        const storyConfig = await repository.getStoryAIConfig(storyId);
        const providerType = storyConfig?.providerType ?? settings.activeProviderType;
        const { apiKey, model } = await resolveAIProfile(providerType, storyConfig?.model, "indexing");
        const prompt = buildMechanicsCheckPrompt({ state, experiments, turn: turn?.content ?? "", reply: reply.content, rolled: Boolean(turn?.roll) });
        const response = await generateResponseWithRetry({
          providerType,
          provider: createAIProvider(providerType),
          apiKey,
          model,
          messages: [
            { role: "system", content: prompt.system },
            { role: "user", content: prompt.user },
          ],
          maxTokens: 900,
          temperature: 0,
          jsonMode: true,
        });
        let result: MechanicsResult;
        try {
          result = parseMechanicsCheck(JSON.parse(response.content.slice(response.content.indexOf("{"), response.content.lastIndexOf("}") + 1)));
        } catch {
          await writeStoryRpg(storyId, markChecked);
          return;
        }
        await writeStoryRpg(storyId, (current) => {
          if (current.processed[reply.id] === hash) return undefined;
          const applied = applyMechanics(current, result, { messageId: reply.id, experiments });
          summary = applied.summary;
          return markChecked(applied.state);
        });
      } catch (error) {
        console.warn("RPG check failed", error);
      } finally {
        rpgRunningRef.current.delete(storyId);
        if (summary.length) pushNotice(storyId, "Party", summary);
      }
    },
    [getNormalizedAISettings, repository, resolveAIProfile, writeStoryRpg],
  );

  /** Sweeps a renamed character's old name out of the rest of the index (no AI; runs when a story opens). */
  const tidyStoryIndexIdentities = useCallback(
    async (storyId: string) => {
      const [story, index] = await Promise.all([repository.getStory(storyId), repository.getStoryIndex(storyId)]);
      if (!story || !index) return;
      const sheetIds = [story.playerCharacterId, ...(story.importedCharacterIds ?? [])];
      const sheets = (await Promise.all(sheetIds.map((id) => repository.getPlayerCharacter(id)))).filter((s): s is PlayerCharacter => Boolean(s));
      const tidied = tidyIdentities(index, sheets);
      if (tidied === index) return;
      const saved = await repository.saveStoryIndex(tidied);
      setStoryIndexes((current) => [...current.filter((item) => item.storyId !== storyId), saved]);
    },
    [repository],
  );

  /** RPG: change a story's RPG state by hand (stats, items, resources, party). */
  const updateStoryRpg = useCallback(
    async (storyId: string, update: (current: StoryRpgState) => StoryRpgState | undefined) => {
      await writeStoryRpg(storyId, update);
    },
    [writeStoryRpg],
  );

  /** RPG: switches one of the three systems on or off; the first one on sets the party up from a template. */
  const setStoryRpgSystem = useCallback(
    async (storyId: string, key: "sheet" | "resources" | "inventory", on: boolean, template = "blank") => {
      const fresh = await repository.getStory(storyId);
      if (!fresh) return;
      let rpg = fresh.rpg;
      if (on && !rpg) {
        const player = await repository.getPlayerCharacter(fresh.playerCharacterId);
        rpg = createRpgState(template, player?.name ?? "Player");
      }
      const nextStory: Story = { ...fresh, experiments: { ...(fresh.experiments ?? {}), [key]: on }, ...(rpg ? { rpg } : {}) };
      await repository.saveStory(nextStory);
      setStories((current) => current.map((item) => (item.id === storyId ? nextStory : item)));
    },
    [repository],
  );

  /** Lyra corrects the calendar by hand (it can go back; payments after the new day are undone). */
  const changeStorySchedule = useCallback(
    async (storyId: string, instruction: StoryScheduleInstruction) => {
      const run = await writeScheduleRun(storyId, (schedule, money) =>
        addScheduleChange(schedule, money, { instruction, source: "manual", reason: "Set by hand" }),
      );
      if (run?.summary.length) setScheduleNotice({ storyId, lines: run.summary, at: Date.now() });
    },
    [writeScheduleRun],
  );

  /** Switches Story Schedule on (starting today, on the day given) or off (the history is kept). */
  const setStorySchedule = useCallback(
    async (storyId: string, on: boolean, start?: StoryScheduleState["start"]) => {
      const fresh = await repository.getStory(storyId);
      if (!fresh) return;
      const schedule = on ? fresh.schedule ?? createScheduleState(start ?? {}) : fresh.schedule;
      const nextStory: Story = {
        ...fresh,
        experiments: { ...(fresh.experiments ?? {}), schedule: on },
        ...(schedule ? { schedule: on && start && !fresh.schedule?.history.length ? { ...schedule, start } : schedule } : {}),
      };
      await repository.saveStory(nextStory);
      setStories((current) => current.map((item) => (item.id === storyId ? nextStory : item)));
    },
    [repository],
  );

  // ── Vault ───────────────────────────────────────────────────────────────
  const assertVaultReady = useCallback(() => {
    if (!isCloudSyncEnabled()) {
      throw new Error("The Vault keeps things in your StoryEngine cloud storage. Turn on cloud sync in Settings → Data first.");
    }
  }, []);

  const vaultStories = useCallback(
    async (storyIds: string[], characterIds: string[] = [], onProgress?: (done: number, total: number) => void) => {
      assertVaultReady();
      const allStories = await repository.listStoryCatalog();
      const leaving = allStories.filter((story) => storyIds.includes(story.id));
      for (const characterId of characterIds) {
        const blocker = characterVaultBlocker(characterId, allStories, storyIds);
        if (blocker) {
          const character = await repository.getPlayerCharacter(characterId);
          throw new Error(`${character?.name ?? "A character"} can't go in the Vault: ${blocker}`);
        }
      }
      // 1. Upload and verify every vault copy. Nothing is removed if any upload fails.
      const total = leaving.length + characterIds.length;
      let done = 0;
      onProgress?.(done, total);
      for (const story of leaving) {
        const records = await repository.getStoryVaultRecords(story.id);
        await uploadVaultBundle(buildStoryVaultBundle(story, records));
        onProgress?.(++done, total);
      }
      const characters: PlayerCharacter[] = [];
      for (const characterId of characterIds) {
        const character = await repository.getPlayerCharacter(characterId);
        if (!character) continue;
        await uploadVaultBundle(buildCharacterVaultBundle(character));
        characters.push(character);
        onProgress?.(++done, total);
      }
      // 2. Only now remove them from the device (sync carries the removal to other devices).
      for (const story of leaving) await repository.deleteStory(story.id);
      // Links from other sheets are left pointing at vaulted characters, so they reconnect on restore.
      for (const character of characters) await repository.deletePlayerCharacter(character.id);
      await hydrate(false);
      return { stories: leaving.length, characters: characters.length };
    },
    [assertVaultReady, hydrate, repository],
  );

  const vaultCharacters = useCallback(
    async (characterIds: string[], onProgress?: (done: number, total: number) => void) => {
      assertVaultReady();
      const allStories = await repository.listStoryCatalog();
      const characters: PlayerCharacter[] = [];
      for (const characterId of characterIds) {
        const character = await repository.getPlayerCharacter(characterId);
        if (!character) continue;
        const blocker = characterVaultBlocker(characterId, allStories);
        if (blocker) throw new Error(`${character.name} can't go in the Vault: ${blocker}`);
        characters.push(character);
      }
      let done = 0;
      onProgress?.(done, characters.length);
      for (const character of characters) {
        await uploadVaultBundle(buildCharacterVaultBundle(character));
        onProgress?.(++done, characters.length);
      }
      for (const character of characters) await repository.deletePlayerCharacter(character.id);
      await hydrate(false);
      return characters.length;
    },
    [assertVaultReady, hydrate, repository],
  );

  const restoreFromVault = useCallback(
    async (key: string) => {
      assertVaultReady();
      const bundle = await downloadVaultBundle(key);
      const warnings: string[] = [];
      const restoredCharacters: string[] = [];
      const exists = bundle.kind === "story" ? await repository.getStory(bundle.id) : await repository.getPlayerCharacter(bundle.id);
      if (exists) {
        throw new Error(`"${bundle.title}" is already in your library (restored on another device?). Delete the vault copy if you don't need it.`);
      }
      if (bundle.kind === "story") {
        // Bring back any of the story's characters that are also in the Vault.
        const catalog = await listVault();
        for (const characterId of bundle.characterIds ?? []) {
          if (await repository.getPlayerCharacter(characterId)) continue;
          const entry = catalog.find((candidate) => candidate.kind === "character" && candidate.id === characterId);
          if (!entry) {
            warnings.push("One of this story's characters isn't in your library or the Vault any more.");
            continue;
          }
          const characterBundle = await downloadVaultBundle(entry.key);
          await repository.putVaultRecords(characterBundle.records);
          await deleteVaultItem(entry.key);
          restoredCharacters.push(entry.title);
        }
        // Archive is gone; a restored story comes back as a normal one.
        const records = {
          ...bundle.records,
          stories: (bundle.records.stories ?? []).map((record) => {
            const { isArchived: _archived, ...rest } = record as Record<string, unknown> & { isArchived?: boolean };
            return rest;
          }),
        };
        await repository.putVaultRecords(records);
      } else {
        await repository.putVaultRecords(bundle.records);
      }
      await deleteVaultItem(key);
      await hydrate(false);
      return { title: bundle.title, restoredCharacters, warnings };
    },
    [assertVaultReady, hydrate, repository],
  );

  const deleteFromVault = useCallback(
    async (key: string) => {
      assertVaultReady();
      await deleteVaultItem(key);
    },
    [assertVaultReady],
  );

  const updateStoryIndex = useCallback(
    async (storyId: string) => {
      const story = await repository.getStory(storyId);
      if (!story) throw new Error("Story not found.");
      const playerCharacter = await repository.getPlayerCharacter(story.playerCharacterId);
      if (!playerCharacter) throw new Error("Player character not found.");
      const settings = await getNormalizedAISettings();
      if (!settings) throw new Error("Configure an AI provider in Settings before indexing.");
      const storyConfig = await repository.getStoryAIConfig(storyId);
      const providerType = storyConfig?.providerType ?? settings.activeProviderType;
      const { apiKey, model } = await resolveAIProfile(providerType, storyConfig?.model, "indexing");
      const provider = createAIProvider(providerType);

      setRebuildStatus({
        storyId,
        phase: "extracting",
        processedMessages: 0,
        totalMessages: 0,
        message: "Updating story index...",
      });

      try {
        const result = await updateStoryIndexToCurrent({
          storyId,
          repository,
          playerCharacter,
          story,
          provider,
          apiKey,
          model,
          onProgress: (processed, total) => {
            setRebuildStatus({
              storyId,
              phase: "extracting",
              processedMessages: processed,
              totalMessages: total,
              message: `Indexed ${processed} of ${total} chapters...`,
            });
          },
        });
        setRebuildStatus({
          storyId,
          phase: "done",
          processedMessages: result.indexedMessageCount,
          totalMessages: result.indexedMessageCount,
          message: "Story index updated.",
        });
        void syncStoryMoney(storyId);
        setStoryIndexes((current) => {
          const others = current.filter((item) => item.storyId !== storyId);
          return [...others, result];
        });
        await hydrate(false);
        return result;
      } catch (err) {
        setRebuildStatus({
          storyId,
          phase: "error",
          processedMessages: 0,
          totalMessages: 0,
          error: err instanceof Error ? err.message : String(err),
        });
        throw err;
      }
    },
    [getNormalizedAISettings, hydrate, repository, resolveAIProfile, syncStoryMoney],
  );

  const fullReindexStory = useCallback(
    async (storyId: string) => {
      const story = await repository.getStory(storyId);
      if (!story) throw new Error("Story not found.");
      const playerCharacter = await repository.getPlayerCharacter(story.playerCharacterId);
      if (!playerCharacter) throw new Error("Player character not found.");
      const settings = await getNormalizedAISettings();
      if (!settings) throw new Error("Configure an AI provider in Settings before indexing.");
      const storyConfig = await repository.getStoryAIConfig(storyId);
      const providerType = storyConfig?.providerType ?? settings.activeProviderType;
      const { apiKey, model } = await resolveAIProfile(providerType, storyConfig?.model, "indexing");
      const provider = createAIProvider(providerType);

      setRebuildStatus({
        storyId,
        phase: "extracting",
        processedMessages: 0,
        totalMessages: 0,
        message: "Rebuilding full story index...",
      });

      try {
        const result = await rebuildFullStoryIndex({
          storyId,
          repository,
          playerCharacter,
          story,
          provider,
          apiKey,
          model,
          onProgress: (processed, total) => {
            setRebuildStatus({
              storyId,
              phase: "extracting",
              processedMessages: processed,
              totalMessages: total,
              message: `Indexed ${processed} of ${total} chapters...`,
            });
          },
        });
        setRebuildStatus({
          storyId,
          phase: "done",
          processedMessages: result.indexedMessageCount,
          totalMessages: result.indexedMessageCount,
          message: "Full re-index complete.",
        });
        setStoryIndexes((current) => {
          const others = current.filter((item) => item.storyId !== storyId);
          return [...others, result];
        });
        await hydrate(false);
        return result;
      } catch (err) {
        setRebuildStatus({
          storyId,
          phase: "error",
          processedMessages: 0,
          totalMessages: 0,
          error: err instanceof Error ? err.message : String(err),
        });
        throw err;
      }
    },
    [getNormalizedAISettings, hydrate, repository, resolveAIProfile],
  );

  const cancelGuidedChapterGeneration = useCallback(
    async (storyId: string) => {
      const jobs = await repository.listBackgroundJobs();
      const activeJob = jobs.find(
        (job) =>
          job.type === "guided_chapter_generate" &&
          job.storyId === storyId &&
          (job.status === "queued" || job.status === "running"),
      );

      if (activeJob) {
        await cancelBackgroundJob(activeJob.id);
      }

      setGuidedGenerationStatus((current) =>
        current?.storyId === storyId ? undefined : current,
      );
    },
    [cancelBackgroundJob, repository],
  );

  const getStoryImportedCharacterContext = useCallback(
    (story: Story) => {
      const importedStoryCharacters = resolveStoryImportedCharacters(story, playerCharacters);
      const storyPlayerCharacter = playerCharacters.find(
        (character) => character.id === story.playerCharacterId,
      );
      // Sheets linked from the player and imported characters, minus any already in the prompt.
      const linkedStoryCharacters = resolveLinkedCharacterSheets(
        [...(storyPlayerCharacter ? [storyPlayerCharacter] : []), ...importedStoryCharacters],
        playerCharacters,
      );
      return {
        importedStoryCharacters,
        linkedStoryCharactersBlock: formatLinkedCharacterSheetsForPrompt(linkedStoryCharacters, {
          maxFieldChars: 700,
          universeNameById: (id) => universes.find((universe) => universe.id === id)?.name,
        }),
        universeImportedCharacters: buildStoryImportedCharacterAllowlist(story, playerCharacters),
      };
    },
    [playerCharacters, universes],
  );

  /** Full linked-sheet context for the character generators, which write the background itself. */
  const formatDraftLinkedCharacterSheets = useCallback(
    (draft?: Partial<Pick<PlayerCharacterDraft, "name" | "linkedCharacterIds">> | null) => {
      if (!draft?.linkedCharacterIds?.length) return null;
      const source = {
        id: "",
        name: draft.name ?? "",
        linkedCharacterIds: draft.linkedCharacterIds,
      } as PlayerCharacter;
      return formatLinkedCharacterSheetsForPrompt(
        resolveLinkedCharacterSheets([source], playerCharacters),
        { universeNameById: (id) => universes.find((universe) => universe.id === id)?.name },
      );
    },
    [playerCharacters, universes],
  );

  const runDeepIndexProcess = useCallback(
    async (
      storyId: string,
      opts?: {
        signal?: AbortSignal;
        trigger?: "manual" | "auto";
        incremental?: boolean;
        jobId?: string;
        rebuildAllChapterSummaries?: boolean;
      },
    ): Promise<string> => {
      const isIncremental = Boolean(opts?.incremental);
      const story = await repository.getStory(storyId);
      if (!story) throw new Error("Story not found.");
      const playerCharacter = await repository.getPlayerCharacter(story.playerCharacterId);
      if (!playerCharacter) throw new Error("Player character not found.");
      const settings = await getNormalizedAISettings();
      if (!settings) throw new Error("Configure an AI provider in Settings before re-indexing.");
      const storyConfig = await repository.getStoryAIConfig(storyId);
      const providerType = storyConfig?.providerType ?? settings.activeProviderType;
      const { apiKey, model } = await resolveAIProfile(providerType, storyConfig?.model, "indexing");
      const provider = createAIProvider(providerType);

      const onProgress = (processed: number, total: number) => {
        setRebuildStatus({
          storyId,
          phase: "extracting",
          processedMessages: processed,
          totalMessages: total,
          message: `Indexed ${processed} of ${total} chapters...`,
          jobId: opts?.jobId,
        });
      };

      setRebuildStatus({
        storyId,
        phase: "loading",
        processedMessages: 0,
        totalMessages: 0,
        message: "Loading story transcript...",
        jobId: opts?.jobId,
      });

      try {
        const resultIndex = isIncremental
          ? await updateStoryIndexToCurrent({
              storyId,
              repository,
              playerCharacter,
              story,
              provider,
              apiKey,
              model,
              signal: opts?.signal,
              onProgress,
            })
          : await rebuildFullStoryIndex({
              storyId,
              repository,
              playerCharacter,
              story,
              provider,
              apiKey,
              model,
              signal: opts?.signal,
              onProgress,
            });

        const summaryLine = `Indexed ${resultIndex.indexedMessageCount} messages (${resultIndex.characters.length} characters, ${resultIndex.relationships.length} relationships, ${resultIndex.chapterSummaries.length} chapter summaries).`;

        setRebuildStatus({
          storyId,
          phase: "done",
          processedMessages: resultIndex.indexedMessageCount,
          totalMessages: resultIndex.indexedMessageCount,
          message: summaryLine,
          jobId: opts?.jobId,
        });

        await hydrate(false);
        return summaryLine;
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error);
        setRebuildStatus((current) =>
          current?.storyId === storyId
            ? { ...current, phase: "error", error: msg }
            : current,
        );
        throw error;
      }
    },
    [getNormalizedAISettings, hydrate, repository, resolveAIProfile],
  );

  const processBackgroundJob = useCallback(
    async (job: BackgroundJob, signal: AbortSignal) => {
      if (inFlightBackgroundJobsRef.current.has(job.id)) {
        return;
      }
      inFlightBackgroundJobsRef.current.add(job.id);

      // #region debug-point job-cancel-timeout:job-start
      reportJobDebug({
        hypothesisId: "C",
        location: "StoryEngineProvider.tsx:processBackgroundJob:start",
        msg: "job started",
        data: {
          jobId: job.id,
          jobType: job.type,
          storyId: job.storyId ?? null,
          jobStatus: job.status,
          abortedAtStart: signal.aborted,
        },
      });
      // #endregion

      const runningJob: BackgroundJob = {
        ...job,
        status: "running",
        startedAt: job.startedAt ?? new Date().toISOString(),
        error: undefined,
      };
      await repository.saveBackgroundJob(runningJob);
      await hydrate(false);

      try {
        if ((job.type as string) === "encyclopedia_index") {
          await repository.saveBackgroundJob({
            ...runningJob,
            status: "cancelled",
            finishedAt: new Date().toISOString(),
            error: undefined,
          });
          await hydrate(false);
          return;
        }

        if (job.type === "story_index") {
          const isIncremental = Boolean(job.payload?.incremental);
          const storyId = job.storyId ?? "";
          const story = await repository.getStory(storyId);
          if (!story) throw new Error("Story not found.");
          const playerCharacter = await repository.getPlayerCharacter(story.playerCharacterId);
          if (!playerCharacter) throw new Error("Player character not found.");
          const settings = await getNormalizedAISettings();
          if (!settings) throw new Error("Configure an AI provider in Settings before indexing.");
          const storyConfig = await repository.getStoryAIConfig(storyId);
          const providerType = storyConfig?.providerType ?? settings.activeProviderType;
          const { apiKey, model } = await resolveAIProfile(providerType, storyConfig?.model, "indexing");
          const provider = createAIProvider(providerType);

          const onProgress = (processed: number, total: number) => {
            setRebuildStatus({
              storyId,
              phase: "extracting",
              processedMessages: processed,
              totalMessages: total,
              message: `Indexed ${processed} of ${total} chapters...`,
              jobId: job.id,
            });
          };

          setRebuildStatus({
            storyId,
            phase: "loading",
            processedMessages: 0,
            totalMessages: 0,
            jobId: job.id,
          });

          const resultIndex = isIncremental
            ? await updateStoryIndexToCurrent({
                storyId,
                repository,
                playerCharacter,
                story,
                provider,
                apiKey,
                model,
                signal,
                onProgress,
              })
            : await rebuildFullStoryIndex({
                storyId,
                repository,
                playerCharacter,
                story,
                provider,
                apiKey,
                model,
                signal,
                onProgress,
              });

          setRebuildStatus({
            storyId,
            phase: "done",
            processedMessages: resultIndex.indexedMessageCount,
            totalMessages: resultIndex.indexedMessageCount,
            message: "Indexing complete.",
            jobId: job.id,
          });
          setStoryIndexes((current) => {
            const others = current.filter((item) => item.storyId !== storyId);
            return [...others, resultIndex];
          });

          const summaryLine = `Indexed ${resultIndex.indexedMessageCount} messages (${resultIndex.characters.length} characters, ${resultIndex.relationships.length} relationships, ${resultIndex.chapterSummaries.length} chapter summaries).`;
          const refreshed = await repository.getBackgroundJob(job.id);
          if (signal.aborted || refreshed?.status === "cancelled") {
            await repository.saveBackgroundJob({
              ...runningJob,
              status: "cancelled",
              finishedAt: new Date().toISOString(),
              error: undefined,
            });
            await hydrate(false);
            return;
          }
          const completedJob: BackgroundJob = {
            ...runningJob,
            status: "complete",
            finishedAt: new Date().toISOString(),
            result: {
              notificationTitle: story ? `Indexing complete for ${story.title}` : "Indexing complete",
              notificationBody: summaryLine,
            },
          };
          await repository.saveBackgroundJob(completedJob);
          // #region debug-point job-cancel-timeout:job-complete
          reportJobDebug({
            hypothesisId: "C",
            location: "StoryEngineProvider.tsx:processBackgroundJob:complete",
            msg: "job completed",
            data: {
              jobId: completedJob.id,
              jobType: completedJob.type,
              storyId: completedJob.storyId ?? null,
              status: completedJob.status,
              aborted: signal.aborted,
            },
          });
          // #endregion
          await deliverJobNotice({
            jobId: completedJob.id,
            storyId: job.storyId,
            title:
              completedJob.result?.notificationTitle ?? "Indexing complete",
            body: completedJob.result?.notificationBody ?? summaryLine,
          });
        } else if (job.type === "guided_chapter_generate") {
          const plan = job.payload?.guidedPlan;
          const entry = job.payload?.guidedEntry ?? "workspace";
          if (!plan?.chapters?.length) {
            throw new Error("Guided chapter job is missing a chapter plan.");
          }

          const storyId = job.storyId ?? "";
          const story = await repository.getStory(storyId);
          if (!story) {
            throw new Error("Story not found.");
          }

          const [playerCharacter, storyConfig, settings] = await Promise.all([
            repository.getPlayerCharacter(story.playerCharacterId),
            repository.getStoryAIConfig(storyId),
            getNormalizedAISettings(),
          ]);

          if (!playerCharacter) {
            throw new Error("Story references missing player character.");
          }

          if (!settings) {
            throw new Error("Configure an AI provider in Settings before generating chapters.");
          }

          const providerType = storyConfig?.providerType ?? settings.activeProviderType;
          const { apiKey, model } = await resolveAIProfile(providerType, storyConfig?.model, "story");
          const provider = withStoryThinkingLevel(
            createAIProvider(providerType),
            providerType,
            resolveStoryThinkingLevel(storyConfig, settings),
          );
          const guidedStartedAtMs = Date.now();

          setGuidedGenerationStatus(
            buildGuidedChapterUiStatus(
              storyId,
              {
                phase: "generating",
                currentChapter: 1,
                totalChapters: plan.chapters.length,
                message: "Starting guided chapter generationÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚Â¦",
                chapters: plan.chapters.map((chapter) => ({
                  label: chapter.label,
                  status: "pending",
                })),
              },
              { jobId: job.id, startedAtMs: guidedStartedAtMs },
            ),
          );

          const sendChatMessageForGuided = sendChatMessageRef.current;
          if (!sendChatMessageForGuided) {
            throw new Error("Story chat engine is not ready.");
          }

          let priorChapterContext: string | undefined;
          if (entry === "workspace") {
            const [messages, chapters] = await Promise.all([
              repository.listStoryMessages(storyId),
              repository.listStoryChapters(storyId),
            ]);
            priorChapterContext = buildPriorChapterContinuationContext({
              messages,
              chapters,
              storySummary: story.openingPrompt,
              playerName: playerCharacter.name,
              overallDirection: plan.overallDirection,
            });
          }

          const result = await runGuidedChapterGeneration({
            storyId,
            plan,
            entry,
            playerName: playerCharacter.name,
            repository,
            provider,
            apiKey,
            model,
            signal,
            jobId: job.id,
            priorChapterContext,
            sendChatMessage: async (targetStoryId, content, opts) => {
              const result = await sendChatMessageForGuided(targetStoryId, content, opts);
              setGuidedGenerationStatus((current) =>
                current?.storyId === storyId ? { ...current, streamingDraft: null } : current,
              );
              return result;
            },
            runDeepIndex: (targetStoryId, deepOpts) =>
              runDeepIndexProcess(targetStoryId, deepOpts),
            onTranscriptChange: () => hydrate(false),
            onStreamingChunk: (chunk) => {
              setGuidedGenerationStatus((current) =>
                current?.storyId === storyId
                  ? {
                      ...current,
                      streamingDraft: `${current.streamingDraft ?? ""}${chunk}`,
                    }
                  : current,
              );
            },
            onStreamingReset: () => {
              setGuidedGenerationStatus((current) =>
                current?.storyId === storyId ? { ...current, streamingDraft: "" } : current,
              );
            },
            onProgress: (update) => {
              setGuidedGenerationStatus((current) =>
                buildGuidedChapterUiStatus(storyId, update, {
                  jobId: job.id,
                  startedAtMs: guidedStartedAtMs,
                  streamingDraft: current?.streamingDraft ?? null,
                }),
              );
              void repository.getBackgroundJob(job.id).then((liveJob) => {
                if (!liveJob || liveJob.status !== "running") {
                  return;
                }
                void repository.saveBackgroundJob({
                  ...liveJob,
                  progress: {
                    current: update.currentChapter,
                    total: update.totalChapters,
                    label: update.message ?? update.chapterLabel,
                  },
                });
              });
            },
          });

          if (signal.aborted) {
            await repository.saveBackgroundJob({
              ...runningJob,
              status: "cancelled",
              finishedAt: new Date().toISOString(),
              error: undefined,
            });
            setGuidedGenerationStatus((current) =>
              current?.storyId === storyId ? undefined : current,
            );
            await hydrate(false);
            return;
          }

          const now = new Date().toISOString();
          await repository.saveStory({
            ...story,
            guidedGenerationMeta: {
              historyChapterCount:
                entry === "story_history"
                  ? plan.chapters.length
                  : story.guidedGenerationMeta?.historyChapterCount,
              historyDividerMessageId:
                result.dividerMessageId ?? story.guidedGenerationMeta?.historyDividerMessageId,
              lastGuidedBatchAt: now,
            },
            updatedAt: now,
          });

          const completedJob: BackgroundJob = {
            ...runningJob,
            status: "complete",
            finishedAt: now,
            result: {
              notificationTitle: `Guided chapters complete for ${story.title}`,
              notificationBody: `Generated ${plan.chapters.length} chapter(s).`,
            },
          };
          await repository.saveBackgroundJob(completedJob);
          setGuidedGenerationStatus(
            buildGuidedChapterUiStatus(
              storyId,
              {
                phase: "done",
                currentChapter: plan.chapters.length,
                totalChapters: plan.chapters.length,
                message: "Guided chapter generation complete.",
                chapters: plan.chapters.map((chapter) => ({
                  label: chapter.label,
                  status: "done",
                })),
              },
              { jobId: job.id, startedAtMs: guidedStartedAtMs },
            ),
          );
          await hydrate(false);
          await deliverJobNotice({
            jobId: completedJob.id,
            storyId,
            title: completedJob.result?.notificationTitle ?? "Guided chapters complete",
            body: completedJob.result?.notificationBody ?? "Generated chapters are ready.",
          });
          window.setTimeout(() => {
            setGuidedGenerationStatus((current) =>
              current?.storyId === storyId && current.phase === "done" ? undefined : current,
            );
          }, 8_000);
        }
      } catch (error) {
        const latest = await repository.getBackgroundJob(job.id);
        const backgroundJobFailureMessage = formatBackgroundJobFailureMessage(error);
        // #region debug-point job-cancel-timeout:job-error
        reportJobDebug({
          hypothesisId: "C",
          location: "StoryEngineProvider.tsx:processBackgroundJob:catch",
          msg: "job threw",
          data: {
            jobId: job.id,
            jobType: job.type,
            storyId: job.storyId ?? null,
            aborted: signal.aborted,
            latestStatus: latest?.status ?? null,
            error: error instanceof Error ? error.message : String(error),
          },
        });
        // #endregion
        if (signal.aborted || (latest?.status === "cancelled" && job.type !== "guided_chapter_generate")) {
          try {
            await repository.saveBackgroundJob({
              ...runningJob,
              status: "cancelled",
              finishedAt: new Date().toISOString(),
              error: undefined,
            });
          } catch {}
          if (job.type === "guided_chapter_generate" && job.storyId) {
            setGuidedGenerationStatus((current) =>
              current?.storyId === job.storyId ? undefined : current,
            );
          }
          if (job.type === "story_index" && job.storyId) {
            setRebuildStatus((current) =>
              current?.storyId === job.storyId ? undefined : current,
            );
          }
          await hydrate(false).catch(() => {});
          return;
        }
        try {
          await repository.saveBackgroundJob({
            ...runningJob,
            status: "failed",
            finishedAt: new Date().toISOString(),
            error: backgroundJobFailureMessage,
          });
        } catch {}
        if (job.type === "story_index" && job.storyId) {
          setRebuildStatus({
            storyId: job.storyId,
            phase: "error",
            processedMessages: 0,
            totalMessages: 0,
            error: error instanceof Error ? error.message : "Indexing failed.",
            jobId: job.id,
          });
        }
        if (job.type === "guided_chapter_generate" && job.storyId) {
          setGuidedGenerationStatus({
            storyId: job.storyId,
            phase: "error",
            currentChapter: 0,
            totalChapters: job.payload?.guidedPlan?.chapters.length ?? 0,
            chapters:
              job.payload?.guidedPlan?.chapters.map((chapter) => ({
                label: chapter.label,
                status: "pending",
              })) ?? [],
            jobId: job.id,
            error: error instanceof Error ? error.message : "Guided chapter generation failed.",
          });
        }
        await hydrate(false).catch(() => {});
        if (job.type === "guided_chapter_generate" && job.storyId) {
          void deliverJobNotice({
            jobId: job.id,
            storyId: job.storyId,
            title: "Guided chapter generation failed",
            body: error instanceof Error ? error.message : "Guided chapter generation failed.",
          });
        }
        return;
      } finally {
        inFlightBackgroundJobsRef.current.delete(job.id);
      }
    },
    [deliverJobNotice, getNormalizedAISettings, hydrate, repository, resolveAIProfile, runDeepIndexProcess],
  );

  const startBackgroundTaskJob = useCallback(
    (job: BackgroundJob) => {
      if (
        inFlightBackgroundJobsRef.current.has(job.id) ||
        activeBackgroundJobIdsRef.current.has(job.id)
      ) {
        return;
      }

      const controller = new AbortController();
      activeBackgroundJobIdsRef.current.add(job.id);
      backgroundJobControllersRef.current[job.id] = controller;

      void processBackgroundJob(job, controller.signal).finally(() => {
        delete backgroundJobControllersRef.current[job.id];
        activeBackgroundJobIdsRef.current.delete(job.id);
        void hydrate(false);
      });
    },
    [hydrate, processBackgroundJob],
  );

  useEffect(() => {
    if (loading || errorMessage) {
      return;
    }

    for (const jobId of [...activeBackgroundJobIdsRef.current]) {
      if (!backgroundJobControllersRef.current[jobId]) {
        activeBackgroundJobIdsRef.current.delete(jobId);
      }
    }

    for (const jobId of [...activeBackgroundJobIdsRef.current]) {
      const isStillActive = backgroundJobs.some(
        (job) =>
          job.id === jobId && (job.status === "queued" || job.status === "running"),
      );
      if (!isStillActive) {
        activeBackgroundJobIdsRef.current.delete(jobId);
      }
    }

    const orphanedRunningJobs = backgroundJobs.filter(
      (job) =>
        isBackgroundTaskJob(job) &&
        job.status === "running" &&
        !inFlightBackgroundJobsRef.current.has(job.id) &&
        !backgroundJobControllersRef.current[job.id],
    );
    if (orphanedRunningJobs.length) {
      void Promise.all(
        orphanedRunningJobs.map((job) =>
          repository.saveBackgroundJob({
            ...job,
            status: "queued",
            error: undefined,
          }),
        ),
      ).then(() => hydrate(false));
      return;
    }

    const maxConcurrent = resolveMaxConcurrentBackgroundTasks(
      aiSettings?.maxConcurrentBackgroundTasks,
    );
    const activeBtCount = backgroundJobs.filter(
      (job) =>
        isBackgroundTaskJob(job) &&
        (inFlightBackgroundJobsRef.current.has(job.id) ||
          backgroundJobControllersRef.current[job.id]),
    ).length;
    const slots = maxConcurrent - activeBtCount;
    if (slots <= 0) {
      return;
    }

    const queuedBtJobs = sortQueuedBackgroundTasks(
      backgroundJobs.filter(
        (job) =>
          isBackgroundTaskJob(job) &&
            job.status === "queued" &&
          !inFlightBackgroundJobsRef.current.has(job.id) &&
          !activeBackgroundJobIdsRef.current.has(job.id),
      ),
    );

    for (const job of queuedBtJobs.slice(0, slots)) {
      startBackgroundTaskJob(job);
    }
  }, [
    aiSettings?.maxConcurrentBackgroundTasks,
    backgroundJobs,
    errorMessage,
    hydrate,
    loading,
    repository,
    startBackgroundTaskJob,
  ]);

  useEffect(() => {
    if (loading || errorMessage) {
      return;
    }

    if (activeNonBackgroundJobRef.current) {
      const isStillActive = backgroundJobs.some(
        (job) =>
          job.id === activeNonBackgroundJobRef.current &&
          (job.status === "queued" || job.status === "running"),
      );
      if (isStillActive) {
        return;
      }
      activeNonBackgroundJobRef.current = null;
    }

    const nextJob = backgroundJobs.find(
      (job) =>
        job.type === "guided_chapter_generate" &&
        (job.status === "queued" || job.status === "running"),
    );

    if (!nextJob) {
      return;
    }

    if (inFlightBackgroundJobsRef.current.has(nextJob.id)) {
      return;
    }

    const controller = new AbortController();
    activeNonBackgroundJobRef.current = nextJob.id;
    backgroundJobControllersRef.current[nextJob.id] = controller;

    void processBackgroundJob(nextJob, controller.signal).finally(() => {
      delete backgroundJobControllersRef.current[nextJob.id];
      if (activeNonBackgroundJobRef.current === nextJob.id) {
        activeNonBackgroundJobRef.current = null;
      }
      void hydrate(false);
    });
  }, [backgroundJobs, errorMessage, hydrate, loading, processBackgroundJob]);

  useEffect(() => {
    if (loading || errorMessage) {
      return;
    }

    const activeGuidedJob = backgroundJobs.find(
      (job) =>
        job.type === "guided_chapter_generate" &&
        (job.status === "queued" || job.status === "running"),
    );

    if (!activeGuidedJob?.storyId) {
      return;
    }

    if (guidedGenerationStatus?.jobId === activeGuidedJob.id) {
      return;
    }

    const plan = activeGuidedJob.payload?.guidedPlan;
    setGuidedGenerationStatus(
      buildGuidedChapterUiStatus(
        activeGuidedJob.storyId,
        {
          phase: "generating",
          currentChapter: activeGuidedJob.progress?.current ?? 1,
          totalChapters: activeGuidedJob.progress?.total ?? plan?.chapters.length ?? 1,
          message: activeGuidedJob.progress?.label ?? "Resuming guided chapter generationÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚Â¦",
          chapters:
            plan?.chapters.map((chapter, index) => ({
              label: chapter.label,
              status:
                index < (activeGuidedJob.progress?.current ?? 1) - 1
                  ? "done"
                  : index === (activeGuidedJob.progress?.current ?? 1) - 1
                    ? "active"
                    : "pending",
            })) ?? [],
        },
        {
          jobId: activeGuidedJob.id,
          startedAtMs: Date.parse(activeGuidedJob.startedAt ?? activeGuidedJob.createdAt),
        },
      ),
    );
  }, [backgroundJobs, errorMessage, guidedGenerationStatus?.jobId, loading]);

  // Watchdog: periodic hydrate to unblock any queued jobs that the runner
  // missed due to timing gaps (stale ref not cleared before effect fired).
  useEffect(() => {
    const id = setInterval(() => void hydrate(false), 15_000);
    return () => clearInterval(id);
  }, [hydrate]);

  const value = useMemo<StoryEngineContextValue>(() => {
    const storageStatus = buildStorageStatus(
      !loading && !errorMessage,
      universes,
      playerCharacters,
      stories,
      messages,
      errorMessage,
    );

    const refreshStoryStateInternal = async (storyId: string, opts?: { force?: boolean }) => {
      const story = await repository.getStory(storyId);
      if (!story) return;
      const [playerCharacter, refreshedMessages, storyConfig, storyIndex] = await Promise.all([
        repository.getPlayerCharacter(story.playerCharacterId),
        repository.listStoryMessages(storyId),
        repository.getStoryAIConfig(storyId),
        repository.getStoryIndex(storyId),
      ]);
      if (!playerCharacter) return;
      const lastMessage = refreshedMessages[refreshedMessages.length - 1];
      if (
        !opts?.force &&
        storyIndex?.updatedAt &&
        lastMessage?.timestamp &&
        storyIndex.updatedAt >= lastMessage.timestamp
      ) {
        return;
      }
      const settings = await getNormalizedAISettings();
      if (!settings) return;
      const providerType = storyConfig?.providerType ?? settings.activeProviderType;
      const { apiKey, model } = await resolveAIProfile(providerType, storyConfig?.model, "indexing");
      const provider = createAIProvider(providerType);

      await updateStoryIndexToCurrent({
        storyId,
        repository,
        playerCharacter,
        story,
        provider,
        apiKey,
        model,
      });
      await hydrate(false);
    };

    const syncAuthorDirectiveStateForStory = async (storyId: string) => {
      const [existingState, storyMessages] = await Promise.all([
        repository.getStoryState(storyId),
        repository.listStoryMessages(storyId),
      ]);

      const now = new Date().toISOString();
      const nextStateJson = JSON.stringify(
        applyAuthorDirectivesToStoryState(
          parseStoryStateJson(existingState?.stateJson ?? ""),
          storyMessages,
        ),
      );

      await repository.saveStoryState({
        id: existingState?.id ?? `story-state:${storyId}`,
        storyId,
        stateJson: nextStateJson,
        updatedAt: now,
      });
    };

    /**
     * Catches a reply that fights a decision the author made. One small call to the indexing
     * model, only when there's a decision to fight and the reply pushes back. Fails open.
     */
    const createStoryDirectionCheck = async (args: {
      storyId: string;
      turn: StoryMessage;
      history: StoryMessage[];
      playerName: string;
      signal?: AbortSignal;
    }) => {
      const settings = await getNormalizedAISettings();
      if (!settings) return null;
      const config = await repository.getStoryAIConfig(args.storyId);
      const providerType = config?.providerType ?? settings.activeProviderType;
      const profile = await resolveAIProfile(providerType, config?.model, "indexing").catch(() => null);
      if (!profile) return null;
      return createDirectionChecker(async (reply) => {
        if (!shouldCheckDirection(args.turn, args.history, reply)) return [];
        const prompt = buildDirectionCheckPrompt({
          turn: args.turn,
          history: args.history,
          playerName: args.playerName,
          reply,
          roll: args.turn.roll ? `${args.turn.roll.attempt} (${args.turn.roll.outcome})` : undefined,
        });
        const response = await generateResponseWithRetry({
          providerType,
          provider: createAIProvider(providerType),
          apiKey: profile.apiKey,
          model: profile.model,
          messages: [
            { role: "system", content: prompt.system },
            { role: "user", content: prompt.user },
          ],
          maxTokens: 600,
          temperature: 0,
          jsonMode: true,
          maxAttempts: 1,
          timeoutMs: 20_000,
          signal: args.signal,
        });
        return parseDirectionCheck(response.content, reply);
      }, args.signal);
    };

    return {
      loading,
      refreshLibrary: () => hydrate(false),
      errorMessage,
      storageStatus,
      universes,
      playerCharacters,
      stories,
      messages,
      chapters,
      backgroundJobs,
      aiSettings,
      developerBugs,
      developerFeatureRequests,
      developerTestingNotes,
      storyIndexes,
      rebuildStatus,
      guidedGenerationStatus,
      jobNotice,
      getUniverseById: (id) => universes.find((universe) => universe.id === id),
      getPlayerCharacterById: (id) =>
        playerCharacters.find((character) => character.id === id),
      getStoryById: (id) => stories.find((story) => story.id === id),
      getDeveloperBugById: (id) => developerBugs.find((bug) => bug.id === id),
      getDeveloperFeatureRequestById: (id) =>
        developerFeatureRequests.find((feature) => feature.id === id),
      getDeveloperTestingNoteById: (id) =>
        developerTestingNotes.find((note) => note.id === id),
      getMessagesForStory: (storyId) =>
        sortByTimestampAsc(messages.filter((message) => message.storyId === storyId)),
      getChaptersForStory: (storyId) =>
        [...chapters]
          .filter((chapter) => chapter.storyId === storyId)
          .sort((a, b) => a.endsAtIndex - b.endsAtIndex),
      getJobsForStory: (storyId) =>
        backgroundJobs.filter((job) => job.storyId === storyId),
      getPlayerCharactersForUniverse: (universeIdOrIds) => {
        const selectedIds = normalizeUniverseIds(
          Array.isArray(universeIdOrIds) ? universeIdOrIds : [universeIdOrIds],
        );
        if (!selectedIds.length) {
          return [];
        }
        return sortByCreatedAtDesc(
          playerCharacters.filter(
            (character) =>
              (character.scope ?? "library") === "library" &&
              characterMatchesUniverses(character, selectedIds),
          ),
        );
      },
      getStoriesForUniverse: (universeId) =>
        sortByUpdatedAtDesc(
          stories.filter((story) => getUniverseIds(story).includes(universeId)),
        ),
      getStoriesForPlayerCharacter: (playerCharacterId) =>
        sortByUpdatedAtDesc(
          stories.filter((story) => story.playerCharacterId === playerCharacterId),
        ),
      async createUniverse(draft) {
        const nextUniverse = createUniverseRecord(draft);

        await repository.saveUniverse(nextUniverse);
        await hydrate(false);

        return nextUniverse;
      },
      async updateUniverse(id, draft) {
        const currentUniverse = await repository.getUniverse(id);

        if (!currentUniverse) {
          return null;
        }

        const nextUniverse = updateUniverseRecord(draft, currentUniverse);

        await repository.saveUniverse(nextUniverse);
        await hydrate(false);

        return nextUniverse;
      },
      async generateUniverseBlueprint(input) {
        const settings = await getNormalizedAISettings();
        if (!settings) {
          throw new Error("Configure an AI provider in Settings before generating universes.");
        }

        const providerType = settings.activeProviderType;
        const { apiKey, model } = await resolveAIProfile(providerType, undefined, "creation");
        const provider = createAIProvider(providerType);

        const name = input.name.trim();
        const concept = input.concept.trim();
        if (!concept) {
          throw new Error("Universe concept is required.");
        }

        const systemPrompt = buildUniverseBlueprintSystemPrompt({
          universeName: name,
          concept,
          genreTheme: input.genreTheme?.trim() || undefined,
          tone: input.tone?.trim() || undefined,
          existingBlueprint: input.existingBlueprint?.trim() || undefined,
        });

        let response: GenerateResponseResult;
        try {
          response = await generateResponseWithRetry({
            providerType,
            provider,
            apiKey,
            model,
            messages: [
              { role: "system", content: systemPrompt },
              { role: "user", content: "Generate the JSON now." },
            ],
            maxTokens: 3000,
            temperature: 0,
            jsonMode: true,
          });
        } catch (error) {
          rethrowUserFacingGenerationError(error, providerType);
        }

        const jsonText =
          extractFirstJsonObject(response.content) ??
          tryRepairTruncatedJson(response.content) ??
          response.content.trim();
        const parsed = safeParseJsonObject<Record<string, unknown>>(jsonText);

        if (!parsed) {
          rethrowUserFacingGenerationError(
            createAIGenerationError(
              "parse",
              "Universe generator returned invalid JSON.",
              { diagnostic: jsonText.slice(0, 400) },
            ),
            providerType,
          );
        }

        const blueprint = parsed.universeBlueprint;
        if (typeof blueprint !== "string" || !blueprint.trim()) {
          rethrowUserFacingGenerationError(
            createAIGenerationError(
              "validation",
              "Universe generator did not return a universeBlueprint.",
            ),
            providerType,
          );
        }

        const description = parsed.description;
        const genreTheme = parsed.genreTheme;
        const tone = parsed.tone;

        return {
          universeBlueprint: blueprint.trim(),
          description: typeof description === "string" && description.trim() ? description.trim() : undefined,
          genreTheme: typeof genreTheme === "string" && genreTheme.trim() ? genreTheme.trim() : undefined,
          tone: typeof tone === "string" && tone.trim() ? tone.trim() : undefined,
        };
      },
      async deleteUniverse(id) {
        const reason = universeDeletionReason(id, await repository.listStoryCatalog(), await repository.listPlayerCharacters());
        if (reason) return { ok: false, reason };

        await repository.deleteUniverse(id);
        await hydrate(false);

        return { ok: true };
      },
      async createPlayerCharacter(draft) {
        const nextCharacter = createCharacterRecord(draft);

        await repository.savePlayerCharacter(nextCharacter);
        await hydrate(false);

        return nextCharacter;
      },
      async promoteStoryPlayerCharacter(storyId) {
        const story = await repository.getStory(storyId);

        if (!story) {
          throw new Error("Story not found.");
        }

        const playerCharacter = await repository.getPlayerCharacter(story.playerCharacterId);

        if (!playerCharacter) {
          throw new Error("Player character not found.");
        }

        if ((playerCharacter.scope ?? "library") !== "story") {
          throw new Error("This story is already using a library character.");
        }

        const promoted: PlayerCharacter = {
          ...applyUniverseIdsFromDraft(
            {
              universeId: story.universeId,
              universeIds: getUniverseIds(story),
            },
            {
              ...playerCharacter,
              scope: "library",
              storyId: undefined,
              createdAt: new Date().toISOString(),
            },
          ),
          scope: "library",
          storyId: undefined,
        };

        await repository.savePlayerCharacter(promoted);
        await hydrate(false);

        return promoted;
      },
      async changeStoryPlayerCharacter(storyId, playerCharacterId) {
        const [story, nextCharacter, storyState] = await Promise.all([
          repository.getStory(storyId),
          repository.getPlayerCharacter(playerCharacterId),
          repository.getStoryState(storyId),
        ]);
        if (!story) {
          throw new Error("Story not found.");
        }
        if (!nextCharacter) {
          throw new Error("That character sheet could not be found.");
        }
        await assertStoryWritable(storyId);

        const now = new Date().toISOString();
        const currentState = storyState ? safeParseStoryStateData(storyState.stateJson) : null;
        const swap = buildPlayerCharacterSwap({ story, state: currentState, nextCharacter, now });
        await repository.saveStory(swap.story);
        if (storyState && swap.state !== currentState) {
          await repository.saveStoryState({ ...storyState, stateJson: JSON.stringify(swap.state), updatedAt: now });
        }

        await hydrate(false);
        // Memory was built around the previous sheet; rebuild it from the new sheet and
        // the unchanged transcript. Without an AI provider it can be re-indexed later.
        void fullReindexStory(storyId).catch(() => {});
        return swap.story;
      },
      async cleanupDuplicatePlayerCharacters() {
        const [allCharacters, allStories] = await Promise.all([
          repository.listPlayerCharacters(),
          repository.listStories(),
        ]);

        const groups = new Map<string, PlayerCharacter[]>();
        for (const character of allCharacters) {
          const key = `${character.universeId}::${normalizeDuplicateKeyPart(character.name)}`;
          const existing = groups.get(key);
          if (existing) {
            existing.push(character);
          } else {
            groups.set(key, [character]);
          }
        }

        let mergedDuplicates = 0;
        let updatedStories = 0;

        for (const group of groups.values()) {
          if (group.length < 2) {
            continue;
          }

          const library = group.filter((character) => (character.scope ?? "library") === "library");
          const storyScoped = group.filter(
            (character) =>
              (character.scope ?? "library") === "story" || Boolean(character.storyId),
          );

          if (!library.length || !storyScoped.length) {
            continue;
          }

          const pool = [...library].sort((left, right) => {
            const timeDelta =
              new Date(right.createdAt).getTime() - new Date(left.createdAt).getTime();
            return timeDelta || left.id.localeCompare(right.id);
          });

          const winnerBase = pool[0];
          const losers = group.filter((candidate) => candidate.id !== winnerBase.id);

          const mergedWinner = losers.reduce(
            (winner, candidate) => mergePlayerCharacterFillEmpty(winner, candidate),
            {
              ...winnerBase,
              scope: "library",
              storyId: undefined,
            } satisfies PlayerCharacter,
          );

          await repository.savePlayerCharacter(mergedWinner);

          const losingIds = new Set(losers.map((character) => character.id));
          for (const story of allStories) {
            if (!losingIds.has(story.playerCharacterId)) {
              continue;
            }

            updatedStories += 1;
            await repository.saveStory({
              ...story,
              playerCharacterId: mergedWinner.id,
              updatedAt: new Date().toISOString(),
            });
          }

          for (const loser of losers) {
            mergedDuplicates += 1;
            await repository.deletePlayerCharacter(loser.id);
          }

          // Links to a merged-away duplicate now point at the surviving sheet.
          const remaining = await repository.listPlayerCharacters();
          for (const character of remapLinkedCharacterIds(
            remaining,
            new Map([...losingIds].map((id) => [id, mergedWinner.id] as const)),
          )) {
            await repository.savePlayerCharacter(character);
          }
        }

        await hydrate(false);

        return { mergedDuplicates, updatedStories };
      },
      async generateCharacterVariantTags(batch, takenTags = []) {
        if (!batch.length) return new Map();
        const settings = await getNormalizedAISettings();
        if (!settings) {
          throw new Error("Configure an AI provider in Settings before tagging characters.");
        }
        const providerType = settings.activeProviderType;
        const { apiKey, model } = await resolveAIProfile(providerType, undefined, "creation");
        const provider = createAIProvider(providerType);
        const universeNames = new Map<string, string>();
        for (const universeId of new Set(batch.map((character) => character.universeId))) {
          const universe = await repository.getUniverse(universeId);
          if (universe) universeNames.set(universeId, universe.name);
        }
        const prompt = buildVariantTagPrompt(batch, universeNames, takenTags);
        const response = await generateResponseWithRetry({
          providerType,
          provider,
          apiKey,
          model,
          messages: [
            { role: "system", content: prompt.system },
            { role: "user", content: prompt.user },
          ],
          maxTokens: 1500,
          temperature: 0,
          jsonMode: true,
        });
        return parseVariantTagResponse(
          response.content,
          batch.map((character) => character.id),
        );
      },
      async saveCharacterVariantTags(results) {
        let saved = 0;
        for (const result of results) {
          const current = await repository.getPlayerCharacter(result.id);
          if (!current || current.variantTagSource === "user") continue;
          const next: PlayerCharacter = {
            ...current,
            variantTag: result.tag,
            variantTagSource: "ai",
            variantTagHash: result.sourceHash,
          };
          if (result.age !== undefined) next.inferredAge = result.age;
          else delete next.inferredAge;
          await repository.savePlayerCharacter(next);
          saved += 1;
        }
        if (saved) await hydrate(false);
        return saved;
      },
      async settlePendingCharacterGeneration(id, outcome) {
        const current = await repository.getPlayerCharacter(id);
        if (!current?.pendingGeneration) return;
        const now = new Date().toISOString();
        let next: PlayerCharacter;
        if ("patch" in outcome) {
          // Only fill fields that are still empty, so edits made while it waited are kept.
          next = { ...current };
          for (const [field, value] of Object.entries(outcome.patch)) {
            const existing = (current as unknown as Record<string, unknown>)[field];
            if (typeof value === "string" && !(typeof existing === "string" && existing.trim())) {
              (next as unknown as Record<string, unknown>)[field] = value;
            }
          }
          delete next.pendingGeneration;
        } else {
          next = {
            ...current,
            pendingGeneration: {
              ...current.pendingGeneration,
              attempts: (current.pendingGeneration.attempts ?? 0) + 1,
              lastAttemptAt: now,
              lastError: outcome.error.slice(0, 300),
            },
          };
        }
        await repository.savePlayerCharacter(next);
        await hydrate(false);
      },
      async updatePlayerCharacter(id, draft) {
        const currentCharacter = await repository.getPlayerCharacter(id);

        if (!currentCharacter) {
          return null;
        }

        const nextCharacter = updateCharacterRecord(draft, currentCharacter);

        const identityChanged =
          currentCharacter.name.trim() !== nextCharacter.name.trim() ||
          currentCharacter.pronouns.trim() !== nextCharacter.pronouns.trim() ||
          (currentCharacter.species ?? "").trim() !== (nextCharacter.species ?? "").trim() ||
          currentCharacter.gender.trim() !== nextCharacter.gender.trim() ||
          getUniverseIds(currentCharacter).join("|") !== getUniverseIds(nextCharacter).join("|");

        await repository.savePlayerCharacter(nextCharacter);
        await hydrate(false);

        if (identityChanged) {
          const linkedStoryIds = Array.from(
            new Set([
              ...stories.filter((story) => story.playerCharacterId === id).map((story) => story.id),
              ...((nextCharacter.scope ?? "library") === "story" && nextCharacter.storyId ? [nextCharacter.storyId] : []),
            ]),
          );

          for (const storyId of linkedStoryIds) {
            void (async () => {
              try {
                await refreshStoryStateInternal(storyId, { force: true });
                setRebuildStatus({
                  storyId,
                  phase: "done",
                  processedMessages: 0,
                  totalMessages: 0,
                  message: "Story state updated due to character changes.",
                });
              } catch {}
            })();
          }
        }

        return nextCharacter;
      },
      async deletePlayerCharacter(id) {
        const reason = characterDeletionReason(id, await repository.listStoryCatalog());
        if (reason) return { ok: false, reason };

        await repository.deletePlayerCharacter(id);
        for (const character of remapLinkedCharacterIds(
          await repository.listPlayerCharacters(),
          new Map([[id, null]]),
        )) {
          await repository.savePlayerCharacter(character);
        }
        await hydrate(false);

        return { ok: true };
      },
      async createStory(draft) {
        const now = new Date().toISOString();
        const adultContentMode = resolveNewStoryAdultContentMode(draft);
        const universeIds = normalizeUniverseIds(
          draft.universeIds?.length ? draft.universeIds : [draft.universeId],
        );
        const universePackSnapshots = await buildUniversePackSnapshotsForIds(repository, universeIds);
        const storyId = createEntityId("story");
        const universePackSnapshot = universePackSnapshots[0];
        const guidedHistory = draft.guidedStoryHistory;
        const useGuidedHistory =
          guidedHistory?.enabled &&
          Array.isArray(guidedHistory.chapters) &&
          guidedHistory.chapters.length > 0 &&
          guidedHistory.chapters.every((chapter) => chapter.overview.trim());

        const nextStory: Story = {
          id: storyId,
          title: draft.title.trim(),
          universeId: universeIds[0] ?? draft.universeId,
          universeIds,
          playerCharacterId: draft.playerCharacterId,
          universePackSnapshot,
          universePackSnapshots:
            universePackSnapshots.length > 1 ? universePackSnapshots : undefined,
          isArchived: draft.isArchived,
          adultContentMode,
          matureFictionMode: adultContentModeToLegacyMatureFictionMode(adultContentMode),
          autoIndexMode: draft.autoIndexMode ?? "chapter",
          autoIndexInterval: draft.autoIndexInterval ?? 20,
          indexingCadence: draft.indexingCadence ?? "every_5_messages",
          accentThemeKey: draft.accentThemeKey,
          accentThemeCustom: draft.accentThemeCustom,
          currentSummary: draft.openingPrompt?.trim() ?? "",
          importedCharacterIds: normalizeStoryImportedCharacterIds(draft.importedCharacterIds),
          guidedGenerationMeta: useGuidedHistory
            ? {
                historyChapterCount:
                  guidedHistory.chapterCount ?? guidedHistory.chapters?.length ?? 0,
              }
            : undefined,
          createdAt: now,
          updatedAt: now,
        };

        await repository.saveStory(nextStory);

        if (!useGuidedHistory) {
          await repository.saveStoryMessage({
            id: createEntityId("story-message"),
            storyId,
            role: "system",
            content: "Chapter I.",
            timestamp: now,
            speakerType: "system",
            chapterBoundary: {
              kind: "start",
              label: "Chapter I",
            },
          });
        }

        await hydrate(false);

        if (useGuidedHistory && guidedHistory.chapters) {
          const labels = resolveUpcomingChapterLabels([], [], guidedHistory.chapters.length);
          const plan: GuidedChapterPlan = {
            overallDirection: guidedHistory.overallDirection?.trim() || draft.openingPrompt?.trim() || "",
            chapters: guidedHistory.chapters.map((chapter, index) => ({
              label: chapter.label?.trim() || labels[index] || `Chapter ${index + 1}`,
              overview: chapter.overview.trim(),
              scenesPerChapter: chapter.scenesPerChapter,
            })),
          };
          await queueGuidedChapterJob(storyId, { entry: "story_history", plan });
        }

        return nextStory;
      },
      async createSequel(parentStoryId, title) {
        const sequelTitle = title.trim();
        if (!sequelTitle) {
          throw new Error("Enter a title for the sequel.");
        }

        const parentStory = await repository.getStory(parentStoryId);
        if (!parentStory) {
          throw new Error("The story to inherit from could not be found.");
        }

        const [parentIndex, parentState, parentAIConfig] = await Promise.all([
          repository.getStoryIndex(parentStoryId),
          repository.getStoryState(parentStoryId),
          repository.getStoryAIConfig(parentStoryId),
        ]);

        const now = new Date().toISOString();
        const storyId = createEntityId("story");
        const nextStory: Story = {
          ...parentStory,
          id: storyId,
          title: sequelTitle,
          parentStoryId: parentStory.id,
          lineageKind: "sequel",
          isArchived: false,
          currentSummary: "",
          // A sequel starts where the last one ended, not with its parent's starting setup.
          startingSetup: undefined,
          guidedGenerationMeta: undefined,
          ...(parentStory.money ? { money: carryMoneyIntoSequel(parentStory.money, now) } : {}),
          // RPG: the party carries on as they are, with a fresh history.
          ...(parentStory.rpg ? { rpg: carryRpgIntoSequel(parentStory.rpg, now) } : {}),
          createdAt: now,
          updatedAt: now,
        };

        await repository.saveStory(nextStory);

        await repository.saveStoryMessage({
          id: createEntityId("story-message"),
          storyId,
          role: "system",
          content: "Chapter I.",
          timestamp: now,
          speakerType: "system",
          chapterBoundary: {
            kind: "start",
            label: "Chapter I",
          },
        });

        if (parentIndex) {
          await repository.saveStoryIndex(
            createInheritedStoryIndex({
              parentIndex,
              parentStoryId: parentStory.id,
              parentStoryTitle: parentStory.title,
              childStoryId: storyId,
              inheritedAt: now,
            }),
          );
        }

        if (parentState) {
          const parentRuntimeState = safeParseStoryStateData(parentState.stateJson);
          await repository.saveStoryState({
            ...parentState,
            id: `story-state:${storyId}`,
            storyId,
            stateJson: JSON.stringify(parentRuntimeState),
            updatedAt: now,
          });
        }

        if (parentAIConfig) {
          await repository.saveStoryAIConfig({
            ...parentAIConfig,
            id: createEntityId("story-ai-config"),
            storyId,
            createdAt: now,
            updatedAt: now,
          });
        }

        await hydrate(false);
        return nextStory;
      },
      async createBranch(sourceStoryId, fromMessageId, title) {
        if (!title.trim()) {
          throw new Error("Enter a title for the branch.");
        }

        const sourceStory = await repository.getStory(sourceStoryId);
        if (!sourceStory) {
          throw new Error("The story to branch from could not be found.");
        }

        const [sourceMessages, sourceChapters, sourceState, sourceAIConfig] = await Promise.all([
          repository.listStoryMessages(sourceStoryId),
          repository.listStoryChapters(sourceStoryId),
          repository.getStoryState(sourceStoryId),
          repository.getStoryAIConfig(sourceStoryId),
        ]);

        const now = new Date().toISOString();
        const storyId = createEntityId("story");
        const branch = buildBranchRecords({
          story: sourceStory,
          messages: sourceMessages,
          chapters: sourceChapters,
          state: sourceState ? safeParseStoryStateData(sourceState.stateJson) : null,
          fromMessageId,
          newStoryId: storyId,
          title,
          now,
        });

        await repository.saveStory(branch.story);
        for (const message of branch.messages) {
          await repository.saveStoryMessage(message);
        }
        for (const chapter of branch.chapters) {
          await repository.saveStoryChapter(chapter);
        }
        if (branch.state) {
          await repository.saveStoryState({
            id: `story-state:${storyId}`,
            storyId,
            stateJson: JSON.stringify(branch.state),
            updatedAt: now,
          });
        }
        if (sourceAIConfig) {
          await repository.saveStoryAIConfig({
            ...sourceAIConfig,
            id: createEntityId("story-ai-config"),
            storyId,
            createdAt: now,
            updatedAt: now,
          });
        }

        await hydrate(false);
        // Memory is rebuilt from the branch's own transcript so nothing after the
        // branch point leaks in. Without an AI provider it can be re-indexed later.
        void fullReindexStory(storyId).catch(() => {});
        return branch.story;
      },
      async updateStory(id, patch) {
        const currentStory = await repository.getStory(id);

        if (!currentStory) {
          return null;
        }

        const adultContentMode = patch.adultContentMode
          ?? (typeof patch.matureFictionMode === "boolean"
            ? (patch.matureFictionMode ? "mature_non_graphic" : "standard")
            : resolveAdultContentMode(currentStory));
        const nextStory: Story = {
          ...currentStory,
          title: patch.title?.trim() ?? currentStory.title,
          openingPrompt: patch.openingPrompt?.trim() ?? currentStory.openingPrompt,
          currentSummary: currentStory.currentSummary ?? "",
          universeId: patch.universeId ?? currentStory.universeId,
          playerCharacterId:
            patch.playerCharacterId ?? currentStory.playerCharacterId,
          isArchived: patch.isArchived ?? currentStory.isArchived,
          isFavorite: patch.isFavorite ?? currentStory.isFavorite,
          adultContentMode,
          matureFictionMode: adultContentModeToLegacyMatureFictionMode(adultContentMode),
          autoIndexMode: patch.autoIndexMode ?? currentStory.autoIndexMode,
          autoIndexInterval: patch.autoIndexInterval ?? currentStory.autoIndexInterval,
          indexingCadence: patch.indexingCadence ?? currentStory.indexingCadence,
          updatedAt: new Date().toISOString(),
        };

        if ("accentThemeKey" in patch) {
          if (patch.accentThemeKey) {
            nextStory.accentThemeKey = patch.accentThemeKey;
          } else {
            delete nextStory.accentThemeKey;
            delete nextStory.accentThemeCustom;
          }
        }

        if ("accentThemeCustom" in patch) {
          if (patch.accentThemeCustom?.trim()) {
            nextStory.accentThemeCustom = patch.accentThemeCustom.trim();
          } else {
            delete nextStory.accentThemeCustom;
          }
        }

        if ("audiobook" in patch) {
          if (patch.audiobook) nextStory.audiobook = patch.audiobook;
          else delete nextStory.audiobook;
        }

        if ("experiments" in patch) {
          const on = Object.entries(patch.experiments ?? {}).filter(([, value]) => value);
          if (on.length) nextStory.experiments = Object.fromEntries(on);
          else delete nextStory.experiments;
        }

        if ("skinKey" in patch) {
          if (patch.skinKey && isSkinKey(patch.skinKey)) {
            nextStory.skinKey = patch.skinKey;
          } else {
            delete nextStory.skinKey;
          }
        }

        if ("importedCharacterIds" in patch) {
          const normalizedIds = normalizeStoryImportedCharacterIds(patch.importedCharacterIds);
          if (normalizedIds.length) {
            nextStory.importedCharacterIds = normalizedIds;
          } else {
            delete nextStory.importedCharacterIds;
          }
        }

        await repository.saveStory(nextStory);
        await hydrate(false);

        return nextStory;
      },
      async deleteStory(id) {
        const story = await repository.getStory(id);
        if (story?.isFavorite) {
          throw new Error("Favorited stories are protected from deletion. Unfavorite this story first.");
        }
        await repository.deleteStory(id);
        await hydrate(false);
      },
      async deleteAllStories() {
        const allStories = await repository.listStories();
        const deletableStories = allStories.filter((story) => !story.isFavorite);
        await Promise.all(
          deletableStories.map(async (story) => {
            await repository.deleteStory(story.id);
          }),
        );
        await hydrate(false);
      },
      async deleteAllPlayerCharacters() {
        await repository.deleteAllPlayerCharacters();
        await hydrate(false);
      },
      async deleteAllUniverses() {
        await repository.deleteAllUniverses();
        await hydrate(false);
      },
      async createMessage(draft) {
        await assertStoryWritable(draft.storyId);
        const prefix = draft.role === "user" ? extractSpeakerPrefix(draft.content) : null;
        const rawUserContent = draft.content.trim();
        const isContinueInstruction =
          draft.role === "user" &&
          (draft.speakerType === "continue" ||
            (!prefix && isContinueInstructionText(rawUserContent)));
        const authorDirective =
          draft.role === "user"
            ? resolveAuthorDirective(prefix?.speakerLabel, draft.authorDirective)
            : undefined;
        const resolvedUserSpeakerType =
          draft.role === "user"
            ? resolveUserSpeakerTypeForContinue(
                isContinueInstruction,
                resolveUserSpeakerTypeForAuthorDirective(
                  authorDirective,
                  resolveUserSpeakerType(prefix?.speakerLabel, draft.speakerType),
                ),
              )
            : draft.speakerType;
        const resolvedUserSpeakerName =
          draft.role === "user"
            ? resolveUserSpeakerNameForContinue(
                isContinueInstruction,
                resolveUserSpeakerNameForAuthorDirective(
                  authorDirective,
                  resolveUserSpeakerName(
                    prefix?.speakerLabel,
                    draft.speakerName,
                    draft.speakerType,
                  ),
                ),
              )
            : draft.speakerName?.trim() || prefix?.speakerLabel || undefined;
        const nextMessage: StoryMessage = {
          id: createEntityId("story-message"),
          storyId: draft.storyId,
          role: draft.role,
          content: (prefix?.strippedContent ?? draft.content).trim(),
          timestamp: new Date().toISOString(),
          speakerName: resolvedUserSpeakerName,
          speakerType: resolvedUserSpeakerType,
          directorIntent:
            draft.role === "user"
              ? authorDirective || isContinueInstruction
                ? undefined
                : draft.directorIntent ??
                  detectDirectorIntent((prefix?.strippedContent ?? draft.content).trim()) ??
                  undefined
              : draft.directorIntent,
          authorDirective,
          editedAt: draft.editedAt,
          regeneratedAt: draft.regeneratedAt,
          revision: draft.revision,
        };

        await repository.saveStoryMessage(nextMessage);
        if (authorDirective) {
          await syncAuthorDirectiveStateForStory(draft.storyId);
          void runDeepIndexProcess(draft.storyId, { trigger: "auto", incremental: true }).catch(() => undefined);
        }
        await touchStory(draft.storyId);
        await hydrate(false);

        return nextMessage;
      },
      async updateMessage(id, draft) {
        const currentMessage = await repository.getStoryMessage(id);

        if (!currentMessage) {
          return null;
        }

        await assertStoryWritable(currentMessage.storyId);

        const prefix = draft.role === "user" ? extractSpeakerPrefix(draft.content) : null;
        const rawUserContent = draft.content.trim();
        const isContinueInstruction =
          draft.role === "user" &&
          ((draft.speakerType ?? currentMessage.speakerType) === "continue" ||
            (!prefix && isContinueInstructionText(rawUserContent)));
        const authorDirective =
          draft.role === "user"
            ? resolveAuthorDirective(
                prefix?.speakerLabel,
                draft.authorDirective ?? currentMessage.authorDirective,
              )
            : undefined;
        const resolvedUserSpeakerType =
          draft.role === "user"
            ? resolveUserSpeakerTypeForContinue(
                isContinueInstruction,
                resolveUserSpeakerTypeForAuthorDirective(
                  authorDirective,
                  resolveUserSpeakerType(
                    prefix?.speakerLabel,
                    draft.speakerType ?? currentMessage.speakerType,
                  ),
                ),
              )
            : draft.speakerType;
        const resolvedUserSpeakerName =
          draft.role === "user"
            ? resolveUserSpeakerNameForContinue(
                isContinueInstruction,
                resolveUserSpeakerNameForAuthorDirective(
                  authorDirective,
                  resolveUserSpeakerName(
                    prefix?.speakerLabel,
                    draft.speakerName,
                    draft.speakerType ?? currentMessage.speakerType,
                  ),
                ),
              )
            : draft.speakerName?.trim() || prefix?.speakerLabel || undefined;
        const nextMessage: StoryMessage = {
          ...currentMessage,
          role: draft.role,
          content: (prefix?.strippedContent ?? draft.content).trim(),
          speakerAttribution:
            draft.role === "assistant" &&
            (prefix?.strippedContent ?? draft.content).trim() === currentMessage.content
              ? currentMessage.speakerAttribution
              : undefined,
          speakerName: resolvedUserSpeakerName,
          speakerType: resolvedUserSpeakerType,
          directorIntent:
            draft.role === "user"
              ? authorDirective || isContinueInstruction
                ? undefined
                : draft.directorIntent ??
                  detectDirectorIntent((prefix?.strippedContent ?? draft.content).trim()) ??
                  undefined
              : draft.directorIntent ?? currentMessage.directorIntent,
          authorDirective,
          chapterBoundary: resolveEditedChapterBoundary({
            previous: currentMessage.chapterBoundary,
            role: draft.role,
            content: (prefix?.strippedContent ?? draft.content).trim(),
            isInstruction: Boolean(authorDirective) || isContinueInstruction,
          }),
          editedAt: draft.editedAt ?? currentMessage.editedAt,
          regeneratedAt: draft.regeneratedAt ?? currentMessage.regeneratedAt,
          revision: draft.revision ?? currentMessage.revision,
        };

        await repository.saveStoryMessage(nextMessage);
        const chapterRenamed = await renameChapterRecordsForEditedHeading({
          repository,
          message: nextMessage,
          previous: currentMessage.chapterBoundary ?? resolveStoredOrDetectedChapterBoundary(currentMessage) ?? undefined,
        });
        if (authorDirective || currentMessage.authorDirective || chapterRenamed) {
          await syncAuthorDirectiveStateForStory(currentMessage.storyId);
          void runDeepIndexProcess(currentMessage.storyId, { trigger: "auto", incremental: true }).catch(() => undefined);
        }
        await touchStory(currentMessage.storyId);
        await hydrate(false);

        return nextMessage;
      },
      async editAssistantMessage(messageId, content) {
        const currentMessage = await repository.getStoryMessage(messageId);

        if (!currentMessage) {
          return null;
        }

        if (currentMessage.role !== "assistant") {
          throw new Error("Only assistant messages can be edited.");
        }

        await assertStoryWritable(currentMessage.storyId);

        const nextMessage = buildManualAssistantEdit(
          currentMessage,
          content,
          new Date().toISOString(),
        );

        await repository.saveStoryMessage(nextMessage);
        await touchStory(currentMessage.storyId);
        await hydrate(false);
        void syncStoryMoney(currentMessage.storyId);
        void syncStoryPhone(currentMessage.storyId);
        void syncStoryHeat(currentMessage.storyId);
        void syncStorySchedule(currentMessage.storyId);
        void syncStoryRpg(currentMessage.storyId);

        return nextMessage;
      },
      async selectAssistantMessageCandidate(messageId, content, speakerAttribution) {
        const currentMessage = await repository.getStoryMessage(messageId);

        if (!currentMessage) {
          return null;
        }

        if (currentMessage.role !== "assistant") {
          throw new Error("Only assistant messages can select response candidates.");
        }

        await assertStoryWritable(currentMessage.storyId);

        const nextMessage = buildAssistantCandidateSelection(
          currentMessage,
          content,
          speakerAttribution,
        );

        await repository.saveStoryMessage(nextMessage);
        await touchStory(currentMessage.storyId);
        await hydrate(false);
        void syncStoryMoney(currentMessage.storyId);
        void syncStoryPhone(currentMessage.storyId);
        void syncStoryHeat(currentMessage.storyId);
        void syncStorySchedule(currentMessage.storyId);
        void syncStoryRpg(currentMessage.storyId);

        return nextMessage;
      },
      async regenerateLastAssistantMessage(storyId, opts) {
        const story = await assertStoryWritable(storyId);

        const existingMessages = sortByTimestampAsc(await repository.listStoryMessages(storyId));
        const lastMessage = existingMessages[existingMessages.length - 1];
        // A "Money:" note the app wrote for the turn (scheduled payments run before the reply)
        // can sit between the turn and its reply; the turn being answered is the one before it.
        let previousAt = existingMessages.length - 2;
        while (previousAt >= 0 && isMoneyNote(existingMessages[previousAt]!)) previousAt -= 1;
        const previousMessage = existingMessages[previousAt];

        if (!lastMessage || lastMessage.role !== "assistant") {
          throw new Error("The latest message is not an assistant reply.");
        }

        if (!previousMessage || previousMessage.role !== "user") {
          throw new Error("Cannot regenerate without a preceding user message.");
        }

        const [universeContext, playerCharacter] = await Promise.all([
          resolveStoryUniverseContext({
            story,
            getUniverse: repository.getUniverse,
            listUniverseImports: repository.listUniverseImports,
          }),
          repository.getPlayerCharacter(story.playerCharacterId),
        ]);

        if (!playerCharacter) {
          throw new Error("Story references missing player character.");
        }

        const [summaries, storyConfig, storyState, storedIndex] = await Promise.all([
          repository.listStorySummaries(storyId),
          repository.getStoryAIConfig(storyId),
          repository.getStoryState(storyId),
          repository.getStoryIndex(storyId),
        ]);
        // The reply being replaced mustn't feed its own texts back into the new version.
        const storyIndex = withoutTextsFrom(storedIndex, lastMessage.id);
        const effectiveUniverse = universeContext.universe;
        const effectiveImports = universeContext.imports;

        const settings = await getNormalizedAISettings();

        if (!settings) {
          throw new Error("Configure an AI provider in Settings before generating scenes.");
        }

        const providerType = storyConfig?.providerType ?? settings.activeProviderType;
        const { apiKey, model } = await resolveAIProfile(providerType, storyConfig?.model, "story");
        const provider = withStoryThinkingLevel(
          createAIProvider(providerType),
          providerType,
          resolveStoryThinkingLevel(storyConfig, settings),
        );
        const traceId = makeGenerationAuditTraceId("story");
        const adultContentMode = resolveAdultContentMode(story);
        const redactSensitiveContent = adultContentMode === "explicit_consensual_adults";
        const adultContentProviderCapability = getAdultContentProviderCapability(
          providerType,
          adultContentMode,
        );
        if (adultContentProviderCapability === "unsupported") {
          throw new Error(formatUnsupportedExplicitProviderMessage(providerType));
        }

        const playerNameForValidation = buildPlayerNameForValidation(
          playerCharacter,
          storyState?.stateJson,
        );

        // History is everything before the reply except the turn itself (any notes after the turn stay in).
        const historyMessages = existingMessages.slice(0, -1).filter((message) => message.id !== previousMessage.id).slice(-30);

        // The author's directions keep counting after they scroll out of those 30 entries.
        const directionHistory = existingMessages.slice(0, -1).filter((message) => message.id !== previousMessage.id);

        const sanitizedHistoryMessages = historyMessages;

        const latestPriorUserMessage = getLatestPriorUserMessage(sanitizedHistoryMessages);
        const allowDirectedPlayerControl = shouldAllowDirectedPlayerControlForUserTurn(
          previousMessage,
          latestPriorUserMessage,
        );
        const { importedStoryCharacters, linkedStoryCharactersBlock } = getStoryImportedCharacterContext(story);
        const {
          parsedStoryState: parsedStoryStateForIdentity,
          playerIdentity,
        } = resolveStoryPlayerIdentityForGeneration({
          playerCharacter,
          storyState,
          storyIndex,
          recentMessages: [...sanitizedHistoryMessages, previousMessage],
        });
        const { participants: resolvedParticipants, speakerRegistry } =
          resolveStoryGenerationParticipants({
            playerCharacter,
            playerIdentity,
            storyState: parsedStoryStateForIdentity,
            importedCharacters: importedStoryCharacters,
            recentMessages: sanitizedHistoryMessages,
            latestUserMessage: previousMessage.content,
          });
        const context = injectSceneSpeakerRegistry(
          buildStoryChatContext({
            universe: effectiveUniverse,
            story,
            providerType,
            playerCharacter,
            imports: effectiveImports,
            summaries,
            storyIndex,
            storyState,
            recentMessages: sanitizedHistoryMessages,
            latestUserMessage: previousMessage.content,
            latestUserRoll: previousMessage.roll ?? null,
            latestUserMessageSpeakerType: previousMessage.speakerType,
            latestUserMessageSpeakerName: previousMessage.speakerName,
            directionHistory,
            allowDirectedPlayerControl,
            directorIntent: previousMessage.directorIntent ?? null,
            importedStoryCharacters,
            linkedCharactersBlock: linkedStoryCharactersBlock,
            playerIdentity,
            resolvedParticipants,
          }),
          speakerRegistry,
          allowDirectedPlayerControl,
          resolvedParticipants,
        );

        // Validation retries regenerate from the original story context and never
        // retransmit the rejected provider output, so all story modes can use
        // the full fresh-attempt budget.
        const allowProviderRewrites = true;
        const streamAttempt = {
          current: 0,
          max: getStreamValidationAttemptLimit({ allowProviderRewrites }),
        };
        const reportStreamAttempt = (attempt: number, maxAttempts: number) => {
          streamAttempt.max = maxAttempts;
          reportStreamGenerationAttempt(
            opts?.onGenerationAttempt,
            streamAttempt,
            attempt,
          );
        };
        reportStreamGenerationAttempt(opts?.onGenerationAttempt, streamAttempt, 1);

        let assistantContent: GenerateResponseResult;
        try {
          assistantContent = await generateResponseWithRetry({
            providerType,
            provider,
            apiKey,
            model,
            messages: context,
            signal: opts?.signal,
            idleTimeoutMs: getStoryStreamIdleTimeoutMs(model),
            onChunk: opts?.onChunk,
            onChunkReset: opts?.onChunkReset,
            geminiMatureFictionMode: adultContentMode !== "standard",
            debugTrace: {
              traceId,
              mode: "story",
              storyId,
              stage: "regenerate-initial",
              lastUserText: previousMessage.content,
              redactContent: redactSensitiveContent,
            },
          });
        } catch (error) {
          const refusalFailure =
            redactSensitiveContent &&
            isGenerationFailureError(error) &&
            error.failure.kind === "provider_refusal"
              ? error.failure
              : null;
          const fallback = refusalFailure
            ? await tryGenerateContentMinimizedAdultRefusalFallback({
                failure: refusalFailure,
                providerType,
                adultContentMode,
                provider,
                apiKey,
                model,
                speakerRegistry,
                signal: opts?.signal,
                onChunk: opts?.onChunk,
                onChunkReset: opts?.onChunkReset,
                traceId,
                storyId,
                debugStage: "regenerate-explicit-refusal-fallback",
              })
            : null;
          const gentlerRetry = await tryGentlerClaudeRetry(error, adultContentMode, {
            providerType,
            provider,
            apiKey,
            model,
            messages: context,
            signal: opts?.signal,
            idleTimeoutMs: getStoryStreamIdleTimeoutMs(model),
            onChunk: opts?.onChunk,
            onChunkReset: opts?.onChunkReset,
            debugTrace: {
              traceId,
              mode: "story",
              storyId,
              stage: "regenerate-gentler-retry",
              lastUserText: previousMessage.content,
              redactContent: redactSensitiveContent,
            },
          });
          if (fallback) {
            assistantContent = fallback;
          } else if (gentlerRetry) {
            assistantContent = gentlerRetry;
          } else if (refusalFailure) {
            throw new GenerationFailureError({
              ...refusalFailure,
              summaryMessage: formatExplicitProviderRefusalMessage(providerType),
            });
          } else {
            throw error;
          }
        }

        const presentCastCount = countPresentNonPlayerSpeakers(
          resolvedParticipants,
          playerIdentity.sceneName,
        );
        const sceneDepth = inferSceneDepth(previousMessage.content, {
          recentSceneText: latestAssistantContent(sanitizedHistoryMessages),
          presentCastCount,
        });
        const target = getSceneWordTarget(sceneDepth, presentCastCount);
        const formatRewritePrompt = [
          "Generate a brand-new story continuation that follows the required Story Engine transcript grammar.",
          "Start from the original story context and latest user turn. Do not copy or paraphrase the rejected candidate.",
          formatHumanNovelistProseGuidance(),
          allowDirectedPlayerControl
            ? "Do not repeat the latest Director note verbatim. Realize it as scene content and continue from the next beat."
            : CONTINUE_FROM_PLAYER_TURN_RULE,
          allowDirectedPlayerControl ? formatDirectorNoteInterpretationGuidance() : "",
          AUTHOR_RETRY_RULE,
          "Formatting rules (strict):",
          "- Every paragraph must begin with either a character name followed by a colon (e.g. Morgan: *action* \"dialogue\") or 'Narrator:' followed by the narration in *...*.",
          "- Every character line must start with 'Name:'.",
          "- Actions must be wrapped as *...* (asterisks only for actions).",
          '- Dialogue must be wrapped in double quotes like \"...\"',
          "- If a character acts and speaks, keep both on the same line: Name: *action* \"dialogue\"",
          "- Narration must use the format: Narrator: *prose text.*",
          "- Raw italic prose without a speaker label is forbidden. Never emit *...* or _..._ blocks without a Narrator: prefix.",
          "Mystery rule (strict):",
          "- If the player introduces an unknown situation, unidentified person, undisclosed discovery, unexplained emergency, mystery, secret, or unusual event, do not invent or reveal the underlying explanation unless the player explicitly provides it.",
          "Information ownership rule (strict):",
          "- Do not invent facts that could only have been communicated by the player character off-screen.",
          "- If NPCs lack details, they must ask clarifying questions instead of asserting specifics as if the player already said them.",
          allowDirectedPlayerControl
            ? "- Never write lines that pretend the Director note was spoken aloud in-scene."
            : "- Never write lines like 'You're saying X' or 'You said X' unless X is explicitly present in the player's message or already established in prior story events/state.",
          "Ownership rules (strict):",
          formatPlayerCharacterOwnershipRulesForRewrite(
            playerCharacter,
            allowDirectedPlayerControl,
            playerIdentity.sceneName,
            playerIdentity.pronouns,
          ),
          allowDirectedPlayerControl
            ? "- Do not treat the Director note itself as in-world dialogue."
            : "- Never continue the player's action chain beyond consequences and NPC/world reactions.",
          "Sanitization rules:",
          allowDirectedPlayerControl
            ? "- Never repeat the latest Director note."
            : "- Never repeat the latest player message (acting out a reaction it gives another character is not repetition).",
          "- Never use asterisks for emphasis.",
        ].join("\n");

        const ownershipRewritePrompt = [
          "Generate a brand-new continuation without any player-character dialogue, actions, thoughts, feelings, decisions, or internal monologue.",
          formatHumanNovelistProseGuidance(),
          formatPlayerCharacterOwnershipRulesForRewrite(
            playerCharacter,
            false,
            playerIdentity.sceneName,
            playerIdentity.pronouns,
          ),
          "Never narrate actions/thoughts for the player character.",
          "Remove any repetition of the latest player message, but keep other characters' reactions it asked for.",
          "Keep continuity, character voice, and natural pacing.",
          CONTINUE_FROM_PLAYER_TURN_RULE,
          AUTHOR_RETRY_RULE,
          "Asterisks are reserved exclusively for actions; never use asterisks for emphasis.",
          "Formatting rules:",
          "- Every character line must start with 'Name:'.",
          "- Actions must be wrapped as *...* (asterisks only for actions).",
          '- Dialogue must be wrapped in double quotes like \"...\"',
          "- If a character acts and speaks, keep both on the same line: Name: *action* \"dialogue\"",
          "- Narration must use the format: Narrator: *prose text.*",
          "- Every paragraph must begin with either a character name followed by a colon or 'Narrator:' followed by narration in *...*.",
          "- Assign each speaker only their own dialogue and actions. Never label another character's line with the player character's name.",
          "Mystery rule:",
          "- If the player introduces an unknown situation, unidentified person, undisclosed discovery, unexplained emergency, mystery, secret, or unusual event, do not invent or reveal the underlying explanation unless the player explicitly provides it.",
          "Information ownership rule:",
          "- Do not invent facts that could only have been communicated by the player character off-screen.",
          "- If NPCs lack details, they must ask clarifying questions instead of asserting specifics as if the player already said them.",
          allowDirectedPlayerControl
            ? "- Never write lines that pretend the Director note was spoken aloud in-scene."
            : "- Never write lines like 'You're saying X' or 'You said X' unless X is explicitly present in the player's message or already established in prior story events/state.",
        ].join("\n");

        const hiddenDialogueInferencePattern =
          /\b(you're saying|you said|as you said|like you said|from what you said)\b/i;
        const hiddenDialogueRewritePrompt = [
          "Generate a brand-new continuation without any hidden inference of player dialogue or player-only information.",
          formatHumanNovelistProseGuidance(),
          allowDirectedPlayerControl
            ? `The latest Director note is:\n${previousMessage.content}`
            : `The latest player message is:\n${previousMessage.content}`,
          `The player character is: ${playerIdentity.sceneName}.`,
          formatPlayerCharacterPronounAndNamingRules(
            playerCharacter,
            playerIdentity.sceneName,
            playerIdentity.pronouns,
          ),
          allowDirectedPlayerControl
            ? "Do not repeat the Director note as dialogue. Realize it as scene content and continue naturally."
            : CONTINUE_FROM_PLAYER_TURN_RULE,
          AUTHOR_RETRY_RULE,
          allowDirectedPlayerControl
            ? "Do not attribute the Director note to what the player character said."
            : "Do not attribute extra details to what the player said.",
          "If NPCs need details, have them ask clarifying questions.",
          "Do not invent diagnoses, causes, or specifics unless already established in prior story events/state or explicitly present in the latest player message.",
          "Formatting rules:",
          "- Every character line must start with 'Name:'.",
          "- Actions must be wrapped as *...* (asterisks only for actions).",
          '- Dialogue must be wrapped in double quotes like \"...\"',
          "- If a character acts and speaks, keep both on the same line: Name: *action* \"dialogue\"",
          "- Narration must use the format: Narrator: *prose text.*",
          "- Every paragraph must begin with either a character name followed by a colon or 'Narrator:' followed by narration in *...*.",
          "- Assign each speaker only their own dialogue and actions. Never label another character's line with the player character's name.",
          "Never use asterisks for emphasis.",
        ].join("\n");

        const sceneStateRewritePrompt = [
          allowDirectedPlayerControl
            ? "Generate a brand-new continuation without re-narrating the latest Director note."
            : "Generate a brand-new continuation without re-narrating the latest player-established scene state.",
          formatHumanNovelistProseGuidance(),
          allowDirectedPlayerControl
            ? `The latest Director note is the author's direction, not spoken dialogue. Everything it establishes happens:\n${previousMessage.content}`
            : `The latest player message is canon scene state:\n${previousMessage.content}`,
          "Do not restate those facts in new words. Continue from the current moment with them true, and show how people react.",
          AUTHOR_RETRY_RULE,
          "If a character enters/arrives or a reveal is already stated by the player, start after that moment (reactions, responses, new beats).",
          "Formatting rules:",
          "- Every character line must start with 'Name:'.",
          "- Actions must be wrapped as *...* (asterisks only for actions).",
          '- Dialogue must be wrapped in double quotes like \"...\"',
          "- If a character acts and speaks, keep both on the same line: Name: *action* \"dialogue\"",
          "- Narration must use the format: Narrator: *prose text.*",
          "- Every paragraph must begin with either a character name followed by a colon or 'Narrator:' followed by narration in *...*.",
          "- Assign each speaker only their own dialogue and actions. Never label another character's line with the player character's name.",
          "Never use asterisks for emphasis.",
          "Ownership rules:",
          formatPlayerCharacterOwnershipRulesForRewrite(
            playerCharacter,
            allowDirectedPlayerControl,
            playerIdentity.sceneName,
            playerIdentity.pronouns,
          ),
        ].join("\n");

        const transcriptRepairContext = buildTranscriptRepairContext([
          ...sanitizedHistoryMessages,
          previousMessage,
        ]);

        const streamCharacterGenders = buildCharacterGenderHintsFromStoryState(parsedStoryStateForIdentity, {
          playerName: playerCharacter.name,
          playerAliases: playerCharacter.aliases,
          playerGender: playerCharacter.gender,
          playerPronouns: playerIdentity.pronouns,
          storyIndexCharacters: storyIndex?.characters,
          importedCharacters: importedStoryCharacters,
        });

        const checkDirection = await createStoryDirectionCheck({
          storyId,
          turn: previousMessage,
          history: directionHistory,
          playerName: playerIdentity.sceneName,
          signal: opts?.signal,
        }).catch(() => null);

        const validateCandidate = (initialText: string) =>
          resolveStreamedAssistantTranscript({
            initialText,
            latestUserMessage: previousMessage.content,
            playerName: playerNameForValidation,
            playerSceneName: playerIdentity.sceneName,
            playerPronouns: playerIdentity.pronouns,
            playerAliases: Array.from(new Set([...normalizePlayerCharacterAliases(playerCharacter.aliases), ...(previousMessage.speakerType === "player" && previousMessage.speakerName?.trim() ? [previousMessage.speakerName.trim()] : [])])),
            characterGenders: streamCharacterGenders,
            allowDirectedPlayerControl,
            speakerRegistry,
            resolvedParticipants,
            normalizeCandidate: (text) =>
              applyStoryLocalIdentityToSavedAssistantText({
                text,
                playerCharacter,
                playerIdentity,
                storyStateData: parsedStoryStateForIdentity,
                transcriptText: `${transcriptRepairContext}\n\n${text}`,
                storyIndexCharacters: storyIndex?.characters,
                importedCharacters: importedStoryCharacters,
              }),
            hiddenDialoguePattern: hiddenDialogueInferencePattern,
            knownTies: normalizePlayerCharacterKnownTies(playerCharacter.knownTies),
            checkDirection,
            transcriptText: transcriptRepairContext,
            rewritePrompts: {
              format: formatRewritePrompt,
              ownership: ownershipRewritePrompt,
              hiddenDialogue: hiddenDialogueRewritePrompt,
              sceneState: sceneStateRewritePrompt,
            },
            freshGenerationMessages: context,
            allowProviderRewrites,
            redactContent: redactSensitiveContent,
            providerType,
            provider,
            apiKey,
            model,
            signal: opts?.signal,
            onChunk: opts?.onChunk,
            onChunkReset: opts?.onChunkReset,
            initialProviderAttemptsUsed: streamAttempt.current,
            reportStreamAttempt,
            streamIdleTimeoutMs: getStoryStreamIdleTimeoutMs(model),
            traceId,
            storyId,
            geminiMatureFictionMode: adultContentMode !== "standard",
          });

        const validatedScene = await applyOptionalValidatedRewrite({
          initialText: assistantContent.content,
          validate: validateCandidate,
          shouldRewrite: (validated) => {
            if (
              !validated.usedRecoveryPath ||
              redactSensitiveContent ||
              sceneDepth !== "light"
            ) return false;
            const wordCount = validated.text.split(/\s+/).filter(Boolean).length;
            return wordCount > target.maxWords * 2;
          },
          rewrite: async (validatedText) => {
            opts?.onChunkReset?.();
            return (
              await generateResponseWithRetry({
                providerType,
                provider,
                apiKey,
                model,
                messages: [
                  {
                    role: "system",
                    content: buildLightSceneRewritePrompt({
                      target,
                      speakerRegistry,
                      resolvedParticipants,
                      allowDirectedPlayerControl,
                    }),
                  },
                  { role: "user", content: validatedText },
                ],
                signal: opts?.signal,
                onChunk: opts?.onChunk,
                onChunkReset: opts?.onChunkReset,
                idleTimeoutMs: getStoryStreamIdleTimeoutMs(model),
                debugTrace: {
                  traceId,
                  mode: "story",
                  storyId,
                  stage: "regenerate-size-rewrite",
                  lastUserText: validatedText,
                  redactContent: redactSensitiveContent,
                },
              })
            ).content;
          },
          signal: opts?.signal,
          onFallback: (validated, error) => {
            opts?.onChunkReset?.();
            opts?.onChunk?.(validated.text);
            const classified = classifyAIGenerationError(error);
            reportGenerationAudit({
              hypothesisId: "optional-rewrite-fallback",
              traceId,
              location: "StoryEngineProvider.tsx:regenerateLastAssistantMessage:size-fallback",
              msg: "optional size rewrite failed; retaining validated original",
              runId: "post-fix",
              data: {
                storyId,
                providerType,
                classifiedKind: classified.kind,
                validatedLength: validated.text.length,
              },
            });
          },
        });
        const {
          text: finalStreamText,
          speakerResolutionChanges,
        } = validatedScene.result;

        const nextAssistantMessage: StoryMessage = {
          ...lastMessage,
          content: finalStreamText,
          speakerAttribution: buildSpeakerAttributionAudit(speakerResolutionChanges),
          regeneratedAt: new Date().toISOString(),
          revision: (lastMessage.revision ?? 0) + 1,
        };

        await repository.saveStoryMessage(nextAssistantMessage);
        await persistStoryLocalPlayerIdentity({
          storyId,
          storyState,
          playerCharacter,
          playerIdentity,
          repository,
        });
        await touchStory(storyId);
        await hydrate(false);
        void syncStoryMoney(storyId);
        void syncStoryPhone(storyId);
        void syncStoryHeat(storyId);
        void syncStorySchedule(storyId);
        void syncStoryRpg(storyId);

        return nextAssistantMessage;
      },
      async deleteMessage(id) {
        const currentMessage = await repository.getStoryMessage(id);

        if (!currentMessage) {
          return;
        }

        await assertStoryWritable(currentMessage.storyId);

        // Keep a copy first so the delete can be undone from the toast or the bin.
        await repository.saveDeletedStoryMessage(
          buildDeletedStoryMessage(currentMessage, new Date().toISOString()),
        );
        await repository.deleteStoryMessage(id);
        await touchStory(currentMessage.storyId);
        await hydrate(false);
        void syncStoryMoney(currentMessage.storyId);
        void syncStoryPhone(currentMessage.storyId, { extract: false });
        void syncStoryHeat(currentMessage.storyId);
        void syncStorySchedule(currentMessage.storyId);
        void syncStoryRpg(currentMessage.storyId);
      },
      async listDeletedMessages(storyId) {
        const { kept, expired } = partitionDeletedMessages(await repository.listDeletedStoryMessages(storyId));
        await Promise.all(expired.map((record) => repository.removeDeletedStoryMessage(record.id)));
        return kept;
      },
      async restoreDeletedMessage(id) {
        const record = await repository.getDeletedStoryMessage(id);
        if (!record) {
          throw new Error("That message is no longer in Recently deleted.");
        }
        if (!(await repository.getStory(record.storyId))) {
          throw new Error("The story this message belonged to no longer exists.");
        }
        await assertStoryWritable(record.storyId);

        // The original timestamp puts it back in the same place in the transcript.
        await repository.saveStoryMessage(record.message);
        await repository.removeDeletedStoryMessage(id);
        await touchStory(record.storyId);
        await hydrate(false);
        void syncStoryMoney(record.storyId);
        void syncStoryPhone(record.storyId);
        void syncStoryHeat(record.storyId);
        void syncStorySchedule(record.storyId);
        void syncStoryRpg(record.storyId);
        return record.message;
      },
      async permanentlyDeleteMessage(id) {
        await repository.removeDeletedStoryMessage(id);
      },
      async setMessageDirectorIntent(messageId, intent) {
        const currentMessage = await repository.getStoryMessage(messageId);

        if (!currentMessage) {
          return null;
        }

        const nextMessage: StoryMessage = {
          ...currentMessage,
          directorIntent: intent ?? undefined,
        };

        await repository.saveStoryMessage(nextMessage);
        await touchStory(currentMessage.storyId);
        await hydrate(false);

        return nextMessage;
      },
      async createDeveloperBug(draft) {
        const now = new Date().toISOString();
        const trimmedId = draft.id.trim();
        const record: DeveloperBug = {
          id: trimmedId || createEntityId("developer-bug"),
          title: draft.title.trim(),
          status: draft.status,
          reportedAt: now,
          description: draft.description.trim(),
          reproductionSteps: draft.reproductionSteps.trim(),
          expectedBehaviour: draft.expectedBehaviour.trim(),
          actualBehaviour: draft.actualBehaviour.trim(),
          notes: draft.notes.trim(),
          updatedAt: now,
        };

        await repository.saveDeveloperBug(record);
        await hydrate(false);

        return record;
      },
      async updateDeveloperBug(id, draft) {
        const current = await repository.getDeveloperBug(id);

        if (!current) {
          return null;
        }

        const now = new Date().toISOString();
        const nextId = draft.id.trim() || current.id;

        const record: DeveloperBug = {
          ...current,
          id: nextId,
          title: draft.title.trim(),
          status: draft.status,
          description: draft.description.trim(),
          reproductionSteps: draft.reproductionSteps.trim(),
          expectedBehaviour: draft.expectedBehaviour.trim(),
          actualBehaviour: draft.actualBehaviour.trim(),
          notes: draft.notes.trim(),
          updatedAt: now,
        };

        if (nextId !== current.id) {
          await repository.deleteDeveloperBug(current.id);
        }

        await repository.saveDeveloperBug(record);
        await hydrate(false);

        return record;
      },
      async deleteDeveloperBug(id) {
        await repository.deleteDeveloperBug(id);
        await hydrate(false);
      },
      async createDeveloperFeatureRequest(draft) {
        const now = new Date().toISOString();
        const trimmedId = draft.id.trim();
        const record: DeveloperFeatureRequest = {
          id: trimmedId || createEntityId("developer-feature"),
          title: draft.title.trim(),
          priority: draft.priority,
          description: draft.description.trim(),
          notes: draft.notes.trim(),
          createdAt: now,
          updatedAt: now,
        };

        await repository.saveDeveloperFeatureRequest(record);
        await hydrate(false);

        return record;
      },
      async updateDeveloperFeatureRequest(id, draft) {
        const current = await repository.getDeveloperFeatureRequest(id);

        if (!current) {
          return null;
        }

        const now = new Date().toISOString();
        const nextId = draft.id.trim() || current.id;

        const record: DeveloperFeatureRequest = {
          ...current,
          id: nextId,
          title: draft.title.trim(),
          priority: draft.priority,
          description: draft.description.trim(),
          notes: draft.notes.trim(),
          updatedAt: now,
        };

        if (nextId !== current.id) {
          await repository.deleteDeveloperFeatureRequest(current.id);
        }

        await repository.saveDeveloperFeatureRequest(record);
        await hydrate(false);

        return record;
      },
      async deleteDeveloperFeatureRequest(id) {
        await repository.deleteDeveloperFeatureRequest(id);
        await hydrate(false);
      },
      async createDeveloperTestingNote(draft) {
        const now = new Date().toISOString();
        const trimmedId = draft.id.trim();
        const record: DeveloperTestingNote = {
          id: trimmedId || createEntityId("developer-testing-note"),
          title: draft.title.trim(),
          content: draft.content.trim(),
          createdAt: now,
          updatedAt: now,
        };

        await repository.saveDeveloperTestingNote(record);
        await hydrate(false);

        return record;
      },
      async updateDeveloperTestingNote(id, draft) {
        const current = await repository.getDeveloperTestingNote(id);

        if (!current) {
          return null;
        }

        const now = new Date().toISOString();
        const nextId = draft.id.trim() || current.id;

        const record: DeveloperTestingNote = {
          ...current,
          id: nextId,
          title: draft.title.trim(),
          content: draft.content.trim(),
          updatedAt: now,
        };

        if (nextId !== current.id) {
          await repository.deleteDeveloperTestingNote(current.id);
        }

        await repository.saveDeveloperTestingNote(record);
        await hydrate(false);

        return record;
      },
      async deleteDeveloperTestingNote(id) {
        await repository.deleteDeveloperTestingNote(id);
        await hydrate(false);
      },
      async exportStory(storyId, opts) {
        if (opts?.refreshArchiveIfStale) {
          const [storyState, messages] = await Promise.all([
            repository.getStoryState(storyId),
            repository.listStoryMessages(storyId),
          ]);
          const indexStatus = getArchiveIndexStatus(storyState, {
            currentMessageCount: messages.length,
            currentMessageFingerprint: await buildCanonicalTranscriptFingerprint(messages),
          });

          if (indexStatus.needsRefresh) {
            await runDeepIndexProcess(storyId, {
              trigger: "manual",
              incremental: true,
            });
          }
        }

        return repository.getStoryExportBundle(storyId);
      },
      fetchStoryState(storyId) {
        return repository.getStoryState(storyId);
      },
      async updateRelationshipsIndex(storyId, relationships) {
        const story = await repository.getStory(storyId);
        const playerCharacter = story
          ? await repository.getPlayerCharacter(story.playerCharacterId)
          : null;
        const existing = await repository.getStoryState(storyId);
        const parsed = existing?.stateJson
          ? (() => { try { return JSON.parse(existing.stateJson); } catch { return {}; } })()
          : {};
        const messageCount =
          typeof parsed.indexes?.messageCount === "number" && Number.isFinite(parsed.indexes.messageCount)
            ? Math.trunc(parsed.indexes.messageCount)
            : (await repository.listStoryMessages(storyId)).length;
        const reconciledIndexes = reconcileStoryIndexes(
          { ...(parsed.indexes ?? {}), relationships },
          messageCount,
          {
            playerName: playerCharacter?.name,
            playerAliases: normalizePlayerCharacterAliases(playerCharacter?.aliases),
            universeImportedCharacters: story
              ? getStoryImportedCharacterContext(story).universeImportedCharacters
              : [],
          },
        );
        const next = {
          ...parsed,
          indexes: reconciledIndexes ?? { ...(parsed.indexes ?? {}), relationships },
        };
        await repository.saveStoryState({
          id: `story-state:${storyId}`,
          storyId,
          stateJson: JSON.stringify(next),
          updatedAt: new Date().toISOString(),
        });
      },
      async loadStoryRelationships(storyId) {
        const story = await repository.getStory(storyId);
        if (!story) return [];

        const [playerCharacter, storyState, messages] = await Promise.all([
          repository.getPlayerCharacter(story.playerCharacterId),
          repository.getStoryState(storyId),
          repository.listStoryMessages(storyId),
        ]);

        const stateJson = storyState?.stateJson ?? "";
        const universeImportedCharacters =
          getStoryImportedCharacterContext(story).universeImportedCharacters;

        const { relationships, changed } = reconcileRelationshipsFromStateJson(stateJson, {
          playerName: playerCharacter?.name,
          playerAliases: normalizePlayerCharacterAliases(playerCharacter?.aliases),
          universeImportedCharacters,
          messageCount: messages.length,
        });

        if (changed && storyState) {
          const parsed = stateJson
            ? (() => { try { return JSON.parse(stateJson) as Record<string, unknown>; } catch { return {}; } })()
            : {};
          const parsedV2 = safeParseStoryStateData(stateJson);
          const normalizedV2 = parsedV2 ? normalizeStoryStateToV2(parsedV2) : null;
          const playerEntry =
            playerCharacter?.name && normalizedV2
              ? findPlayerStoryStateEntry(normalizedV2, playerCharacter.name)
              : null;
          const reconciledIndexes = reconcileStoryIndexes(
            {
              ...((parsed.indexes as StoryIndexesV2 | undefined) ?? {}),
              relationships,
            },
            messages.length,
            {
              playerName: playerCharacter?.name,
              playerAliases: normalizePlayerCharacterAliases(playerCharacter?.aliases),
              universeImportedCharacters,
              identityRevealedAtMessage: playerEntry?.identityRevealedAtMessage,
              messageCount: messages.length,
              canonicalName: playerEntry?.canonicalName,
              narrativeName: playerEntry?.narrativeName,
            },
          );
          await repository.saveStoryState({
            id: `story-state:${storyId}`,
            storyId,
            stateJson: JSON.stringify({
              ...parsed,
              indexes: reconciledIndexes ?? { relationships },
            }),
            updatedAt: new Date().toISOString(),
          });
        }

        const parsedForDisplay = stateJson.trim() ? safeParseStoryStateData(stateJson) : null;
        const normalizedForDisplay = parsedForDisplay ? normalizeStoryStateToV2(parsedForDisplay) : null;
        if (normalizedForDisplay && playerCharacter && messages.length) {
          const gated = applyTranscriptPresenceGate(
            {
              ...normalizedForDisplay,
              indexes: {
                ...(normalizedForDisplay.indexes ?? {}),
                relationships,
              },
            },
            messages,
            {
              name: playerCharacter.name,
              aliases: normalizePlayerCharacterAliases(playerCharacter?.aliases),
            },
            { messageCount: messages.length },
          );
          return gated.indexes?.relationships ?? relationships;
        }

        return relationships;
      },
      refreshStoryState: refreshStoryStateInternal,
      async updateIndexesDeep(storyId, opts) {
        await runDeepIndexProcess(storyId, {
          signal: opts?.signal,
          trigger: "manual",
          incremental: opts?.incremental ?? false,
        });
      },
      getStoryIndex,
      updateStoryIndex,
      fullReindexStory,
      queueStoryIndexJob,
      cancelBackgroundJob,
      reorderBackgroundTaskJob,
      cancelStoryIndexing,
      clearStoryIndex,
      saveStoryIndexLocations,
      saveStoryIndexItems,
      saveStoryIndexRunningBits,
      saveStoryIndexEntries,
      vaultStories,
      vaultCharacters,
      restoreFromVault,
      deleteFromVault,
      updateStoryMoney,
      payStoryRecurring,
      syncStoryMoney,
      syncStoryPhone,
      syncStoryHeat,
      setStoryHeatLevel,
      scheduleNotice,
      dismissScheduleNotice: () => setScheduleNotice(null),
      syncStorySchedule,
      changeStorySchedule,
      setStorySchedule,
      syncStoryRpg,
      updateStoryRpg,
      setStoryRpgSystem,
      tidyStoryIndexIdentities,
      queueGuidedChapterJob,
      cancelGuidedChapterGeneration,
      generateGuidedChapterPlan,
      dismissJobNotice() {
        setJobNotice(null);
      },
      exportUniverse(universeId) {
        return repository.getUniverseExportBundle(universeId);
      },
      exportPlayerCharacter(characterId) {
        return repository.getPlayerCharacterExportBundle(characterId);
      },
      async importUniverseExport(bundle) {
        const result = await repository.importUniverseExportBundle(bundle);
        await hydrate(false);
        return result;
      },
      async importPlayerCharacterExport(bundle, options) {
        const result = await repository.importPlayerCharacterExportBundle(bundle, options);
        await hydrate(false);
        return result;
      },
      async importStoryExport(bundle) {
        const result = await repository.importStoryExportBundle(bundle);
        await hydrate(false);
        return result;
      },
      exportWorkspaceBackup() {
        return repository.exportWorkspaceBackup();
      },
      async importWorkspaceBackup(backup, options) {
        await repository.importWorkspaceBackup(backup, options);
        await hydrate(false);
      },
      async saveAISettings(next) {
        const now = new Date().toISOString();
        const current = await getNormalizedAISettings();
        const createdAt = current?.createdAt ?? now;
        const nextApiKeys = next.apiKeys ?? {};
        const nextDefaultModels = next.defaultModels ?? {};
        const nextMetachatModels = next.metachatModels ?? {};
        const nextIndexingModels = next.indexingModels ?? {};
        const nextCreationModels = next.creationModels ?? {};
        const apiKeys = {
          ...(current?.apiKeys ?? {}),
          ...Object.fromEntries(
            Object.entries(nextApiKeys).filter((entry) => entry[1]?.trim()),
          ),
        } as Partial<Record<AIProviderType, string>>;
        const mergeModelMaps = (
          currentMap: Partial<Record<AIProviderType, string>> | undefined,
          nextMap: Partial<Record<AIProviderType, string>>,
        ) =>
          ({
            ...(currentMap ?? {}),
            ...Object.fromEntries(
              Object.entries(nextMap).filter((entry) => entry[1]?.trim()),
            ),
          }) as Partial<Record<AIProviderType, string>>;
        const defaultModels = mergeModelMaps(current?.defaultModels, nextDefaultModels);
        const metachatModels = mergeModelMaps(current?.metachatModels, nextMetachatModels);
        const indexingModels = mergeModelMaps(current?.indexingModels, nextIndexingModels);
        const creationModels = mergeModelMaps(current?.creationModels, nextCreationModels);
        const maxConcurrentBackgroundTasks = resolveMaxConcurrentBackgroundTasks(
          next.maxConcurrentBackgroundTasks ?? current?.maxConcurrentBackgroundTasks,
        );
        const indexingCadence =
          next.indexingCadence ?? current?.indexingCadence ?? "every_5_messages";
        const thinkingLevel = next.thinkingLevel ?? current?.thinkingLevel ?? "auto";

        const settings: AISettings = {
          id: "ai-settings",
          activeProviderType: next.activeProviderType,
          apiKeys,
          defaultModels,
          metachatModels,
          indexingModels,
          creationModels,
          maxConcurrentBackgroundTasks,
          indexingCadence,
          thinkingLevel,
          createdAt,
          updatedAt: now,
        };

        await repository.saveAISettings(settings);
        setAiSettings(settings);

        return settings;
      },
      async validateAIConnection(providerType) {
        const settings = await getNormalizedAISettings();

        if (!settings) {
          throw new Error("Configure an AI provider in Settings first.");
        }

        const resolvedProviderType = providerType ?? settings.activeProviderType;
        const { apiKey, model } = await resolveAIProfile(resolvedProviderType);
        const provider = createAIProvider(resolvedProviderType);
        await provider.validateConnection(apiKey, model);
      },
      getStoryAIConfig(storyId) {
        return repository.getStoryAIConfig(storyId);
      },
      async saveStoryAIConfig(next) {
        const existing = await repository.getStoryAIConfig(next.storyId);
        const now = new Date().toISOString();
        const record: StoryAIConfig = {
          id: existing?.id ?? createEntityId("story-ai-config"),
          storyId: next.storyId,
          providerType: next.providerType,
          model: next.model?.trim() || undefined,
          thinkingLevel:
            next.thinkingLevel === undefined
              ? existing?.thinkingLevel
              : next.thinkingLevel === "inherit"
                ? undefined
                : next.thinkingLevel,
          createdAt: existing?.createdAt ?? now,
          updatedAt: now,
        };

        await repository.saveStoryAIConfig(record);

        return record;
      },
      listUniverseImports(universeId) {
        return repository.listUniverseImports(universeId);
      },
      async saveUniverseImport(next) {
        const record: UniverseImport = {
          ...next,
          id: createEntityId("universe-import"),
        };

        await repository.saveUniverseImport(record);

        return record;
      },
      listStorySummaries(storyId) {
        return repository.listStorySummaries(storyId);
      },
      async generatePlayerAssistMessage(
        storyId,
        opts?: {
          existingText?: string;
        },
      ) {
        const story = await repository.getStory(storyId);

        if (!story) {
          throw new Error("Story not found.");
        }

        const [universeContext, playerCharacter, storyConfig] = await Promise.all([
          resolveStoryUniverseContext({
            story,
            getUniverse: repository.getUniverse,
            listUniverseImports: repository.listUniverseImports,
          }),
          repository.getPlayerCharacter(story.playerCharacterId),
          repository.getStoryAIConfig(storyId),
        ]);

        if (!playerCharacter) {
          throw new Error("Story references missing player character.");
        }

        const settings = await getNormalizedAISettings();
        if (!settings) {
          throw new Error("Configure an AI provider in Settings before using Player Assist.");
        }

        const providerType = storyConfig?.providerType ?? settings.activeProviderType;
        const { apiKey, model } = await resolveAIProfile(providerType, storyConfig?.model, "story");
        const provider = createAIProvider(providerType);

        const [summaries, refreshedMessages] = await Promise.all([
          repository.listStorySummaries(storyId),
          repository.listStoryMessages(storyId),
        ]);

        const sortedMessages = sortByTimestampAsc(refreshedMessages);
        const existingText = opts?.existingText;
        const existingTrimmed = existingText?.trim() ?? "";
        // The user's draft decides the mode; story state only matters for an empty composer.
        const useDirectorAssist = resolveAssistMode(sortedMessages, existingTrimmed) === "director";
        const recentMessages = useDirectorAssist
          ? sortedMessages
          : sortedMessages.slice(-30);
        const effectiveUniverse = universeContext.universe;
        const effectiveImports = universeContext.imports;
        const { importedStoryCharacters } = getStoryImportedCharacterContext(story);
        const context = useDirectorAssist
          ? buildDirectorAssistContext({
              universe: effectiveUniverse,
              story,
              playerCharacter,
              imports: effectiveImports,
              summaries,
              recentMessages,
              existingText,
              importedStoryCharacters,
            })
          : buildPlayerAssistContext({
              universe: effectiveUniverse,
              story,
              playerCharacter,
              imports: effectiveImports,
              summaries,
              recentMessages,
              existingText,
              importedStoryCharacters,
            });

        const suggestion = await generateResponseWithRetry({
          providerType,
          provider,
          apiKey,
          model,
          messages: context,
        });

        const raw = suggestion.content.trim();
        const existing = opts?.existingText;
        if (useDirectorAssist) {
          if (!existing?.trim()) {
            return formatDirectorAssistOutput(raw);
          }

          return formatDirectorAssistContinuation(raw, existing.trimEnd());
        }

        if (!existing?.trim()) {
          return raw;
        }

        const trimmedExisting = existing.trimEnd();
        const normalizedRaw = raw.replace(/\r\n/g, "\n");
        const normalizedExisting = trimmedExisting.replace(/\r\n/g, "\n");

        if (normalizedRaw.startsWith(normalizedExisting)) {
          return normalizedRaw.slice(normalizedExisting.length).trimStart();
        }

        return raw;
      },
      async generatePlayerCharacterDraft(universeId, fields, existing) {
        const universe = await repository.getUniverse(universeId);

        if (!universe) {
          throw new Error("Universe not found.");
        }

        const settings = await getNormalizedAISettings();
        if (!settings) {
          throw new Error("Configure an AI provider in Settings before generating characters.");
        }

        const providerType = settings.activeProviderType;
        const { apiKey, model } = await resolveAIProfile(providerType, undefined, "creation");
        const provider = createAIProvider(providerType);

        const imports = await repository.listUniverseImports(universeId);
        const mostRecentImport = imports[0];
        const importedLoreText = mostRecentImport?.importedText?.slice(0, 12000) ?? "";

        const allowedFields: Array<keyof PlayerCharacterDraft> = [
          "name",
          "age",
          "gender",
          "species",
          "pronouns",
          "appearance",
          "personality",
          "speechStyle",
          "background",
          "notes",
        ];
        const requestedFields = fields?.length ? fields : allowedFields;
        const generatorFields = requestedFields.filter((field) =>
          allowedFields.includes(field),
        ) as PlayerCharacterField[];

        const knownTies = normalizePlayerCharacterKnownTies(existing?.knownTies);
        const linkedCharactersBlock = formatDraftLinkedCharacterSheets(existing);
        const systemPrompt = buildCharacterGeneratorSystemPrompt({
          universe,
          importedLoreText,
          fields: generatorFields.length ? generatorFields : undefined,
          characterConcept:
            typeof (existing as any)?.characterConcept === "string"
              ? (existing as any).characterConcept
              : undefined,
          existing: existing
            ? allowedFields.reduce(
                (acc, key) => {
                  const value = existing[key];
                  if (typeof value === "string" && value.trim()) {
                    acc[key as PlayerCharacterField] = value.trim();
                  }
                  return acc;
                },
                {} as Partial<Record<PlayerCharacterField, string>>,
              )
            : undefined,
          knownTiesConstraint: formatCharacterKnownTiesConstraint(existing),
          antiCanonSprawlGuidance: formatAntiCanonSprawlGuidance(knownTies.length > 0, Boolean(linkedCharactersBlock)),
          linkedCharactersBlock,
        });

        let response: GenerateResponseResult;
        try {
          response = await generateResponseWithRetry({
            providerType,
            provider,
            apiKey,
            model,
            messages: [
              { role: "system", content: systemPrompt },
              { role: "user", content: "Generate the JSON now." },
            ],
            maxTokens: 3000,
            temperature: 0,
            jsonMode: true,
          });
        } catch (error) {
          rethrowUserFacingGenerationError(error, providerType);
        }

        const jsonText =
          extractFirstJsonObject(response.content) ??
          tryRepairTruncatedJson(response.content) ??
          response.content.trim();
        const parsed = safeParseJsonObject<Record<string, unknown>>(jsonText);

        if (!parsed) {
          rethrowUserFacingGenerationError(
            createAIGenerationError(
              "parse",
              "Character generator returned invalid JSON.",
              { diagnostic: jsonText.slice(0, 400) },
            ),
            providerType,
          );
        }

        const draft: Partial<PlayerCharacterDraft> = {};

        for (const key of requestedFields) {
          if (key === "universeId") {
            continue;
          }
          const value = parsed[key as string];
          if (typeof value === "string") {
            (draft as any)[key] = value.trim();
          }
        }

        return draft;
      },
      async readQuickSetup(input) {
        const settings = await getNormalizedAISettings();
        if (!settings) {
          throw new Error("Configure an AI provider in Settings before using quick setup.");
        }
        const providerType = settings.activeProviderType;
        const { apiKey, model } = await resolveAIProfile(providerType, undefined, "indexing");
        const provider = createAIProvider(providerType);
        const prompt = buildQuickSetupPrompt(input);
        const response = await generateResponseWithRetry({
          providerType,
          provider,
          apiKey,
          model,
          messages: [
            { role: "system", content: prompt.system },
            { role: "user", content: prompt.user },
          ],
          maxTokens: 4000,
          temperature: 0,
          jsonMode: true,
        });
        const text = response.content;
        try {
          return parseQuickSetup(JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1)));
        } catch {
          throw new Error("Couldn't read the setup. Try again, or reword the note.");
        }
      },
      async listSetupTemplates() {
        const templates = await repository.listSetupTemplates();
        return templates.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));
      },
      saveSetupTemplate(template) {
        return repository.saveSetupTemplate({ ...template, updatedAt: new Date().toISOString() });
      },
      deleteSetupTemplate(id) {
        return repository.deleteSetupTemplate(id);
      },
      async applyQuickSetup(storyId, draft, playerName) {
        const now = new Date().toISOString();
        // Kept for "Save as template" from this story's starting setup later.
        const kept = keptSetup(draft);
        const created = await repository.getStory(storyId);
        if (created && !isQuickSetupEmpty(kept)) {
          const withSetup: Story = { ...created, startingSetup: kept };
          await repository.saveStory(withSetup);
          setStories((current) => current.map((item) => (item.id === storyId ? withSetup : item)));
        }
        const { locations, items } = quickSetupIndexEntries(draft, now);
        if (locations.length || items.length) {
          const existing = await repository.getStoryIndex(storyId);
          await saveStoryIndexEntries(storyId, {
            locations: [...(existing?.locations ?? []), ...locations],
            items: [...(existing?.items ?? []), ...items],
          });
        }
        const money = quickSetupMoneyState(draft, playerName, now);
        if (money) await updateStoryMoney(storyId, () => money);
        // RPG: the party from the note, with the parts it describes switched on.
        if (draft.rpg?.keep) {
          const rpg = quickSetupRpgState(draft.rpg, playerName, now);
          const party = draft.rpg.party;
          const has = (pick: (m: (typeof party)[number]) => number) => party.some((m) => pick(m) > 0);
          const sheet = has((m) => Object.keys(m.attributes).length + Object.keys(m.skills).length);
          const resources = has((m) => Object.keys(m.resources).length);
          const inventory = has((m) => m.inventory.length);
          const fresh = await repository.getStory(storyId);
          if (fresh) {
            const all = !sheet && !resources && !inventory;
            const nextStory: Story = {
              ...fresh,
              rpg,
              experiments: { ...(fresh.experiments ?? {}), sheet: sheet || all, resources: resources || all, inventory: inventory || all },
            };
            await repository.saveStory(nextStory);
            setStories((current) => current.map((item) => (item.id === storyId ? nextStory : item)));
          }
        }
        // Story Schedule: a start day or scheduled payments switch it on. Nothing runs until the story moves on.
        if (quickSetupWantsSchedule(draft)) {
          const start = draft.start?.keep
            ? { ...(draft.start.weekday !== undefined ? { weekday: draft.start.weekday } : {}), ...(draft.start.date ? { date: draft.start.date } : {}) }
            : {};
          await setStorySchedule(storyId, true, start);
        }
      },
      async generateStoryTitles(input) {
        const settings = await getNormalizedAISettings();
        if (!settings) {
          throw new Error("Configure an AI provider in Settings before generating a story title.");
        }

        const providerType = settings.activeProviderType;
        const { apiKey, model } = await resolveAIProfile(providerType, undefined, "creation");
        const provider = createAIProvider(providerType);

        const universeIds = normalizeUniverseIds(input.universeIds);
        const [selectedUniverses, importedCharacters] = await Promise.all([
          Promise.all(universeIds.map((id) => repository.getUniverse(id))),
          Promise.all(
            normalizeStoryImportedCharacterIds(input.importedCharacterIds ?? []).map((id) =>
              repository.getPlayerCharacter(id),
            ),
          ),
        ]);

        const universesForPrompt = selectedUniverses
          .filter((universe): universe is Universe => Boolean(universe))
          .map((universe) => ({
            name: universe.name,
            description: universe.description,
            concept: universe.concept,
            genreTheme: universe.genreTheme,
            tone: universe.tone,
            universeBlueprint: universe.universeBlueprint?.slice(0, 5000),
          }));

        const characterForPrompt = (character: Partial<PlayerCharacter>) => ({
          name: character.name,
          aliases: character.aliases,
          age: character.age,
          gender: character.gender,
          species: character.species,
          pronouns: character.pronouns,
          characterConcept: character.characterConcept,
          appearance: character.appearance,
          personality: character.personality,
          speechStyle: character.speechStyle,
          background: character.background,
          goals: character.goals,
          notes: character.notes,
          knownTies: character.knownTies,
        });

        const promptContext = {
          universes: universesForPrompt,
          protagonist: characterForPrompt(input.playerCharacter),
          importedCharacters: importedCharacters
            .filter((character): character is PlayerCharacter => Boolean(character))
            .map(characterForPrompt),
          openingSetup: input.openingPrompt?.trim() || undefined,
        };
        const avoidTitles = Array.from(new Set((input.avoidTitles ?? []).map((title) => title.trim()).filter(Boolean))).slice(0, 150);
        const angles = pickTitleAngles(6);

        let response: GenerateResponseResult;
        try {
          response = await generateResponseWithRetry({
            providerType,
            provider,
            apiKey,
            model,
            messages: [
              {
                role: "system",
                content: [
                  "You generate titles for interactive fiction stories.",
                  `Return exactly ${angles.length} titles, one per line, and nothing else: no numbering, quotation marks, labels, explanation or markdown.`,
                  "Each title must come from a different angle, in this order:",
                  ...angles.map((angle, index) => `${index + 1}. ${angle}`),
                  "Use the supplied universe, protagonist sheet, supporting characters and opening setup so the titles feel specific to this story, but don't lean on the same detail twice.",
                  "Match the source universe's naming and tonal conventions where appropriate.",
                  "Prefer concise, memorable, natural titles that sound like a real episode, book or fic title.",
                  "Avoid generic AI-title cliches such as 'Shadows of Destiny', 'Echoes of the Past', 'Threads of Fate', 'A New Beginning', and similarly vague constructions.",
                  "Do not simply use the protagonist's name unless that is unusually fitting.",
                  "Every title in avoidTitles has been suggested before or is already used. Do not repeat any of them, reword them, or reuse their main idea.",
                ].join("\n"),
              },
              {
                role: "user",
                content: `Generate ${angles.length} story titles from this context:\n${JSON.stringify({ ...promptContext, avoidTitles }, null, 2)}`,
              },
            ],
            maxTokens: 400,
            temperature: 1,
            thinking:
              resolveProviderThinkingSettings(providerType, model, "minimal"),
            timeoutMs: 30_000,
            maxAttempts: 2,
          });
        } catch (error) {
          rethrowUserFacingGenerationError(error, providerType);
        }

        const candidates = parseTitleCandidates(response.content);
        if (!candidates.length) {
          throw new Error("The AI returned no story titles. Try again.");
        }
        // Prefer genuinely new ideas; if the model only repeated itself, still give it something.
        const fresh = freshTitles(candidates, avoidTitles);
        return fresh.length ? fresh : candidates;
      },

      async generatePlayerCharacterConcept(universeId, existing) {
        const settings = await getNormalizedAISettings();
        if (!settings) {
          throw new Error("Configure an AI provider in Settings before generating characters.");
        }

        const providerType = settings.activeProviderType;
        const { apiKey, model } = await resolveAIProfile(providerType, undefined, "creation");
        const provider = createAIProvider(providerType);

        const trimmedUniverseId = universeId?.trim() ?? "";
        const universe = trimmedUniverseId
          ? await repository.getUniverse(trimmedUniverseId)
          : null;
        const imports = universe ? await repository.listUniverseImports(trimmedUniverseId) : [];
        const importedLoreText = imports[0]?.importedText?.slice(0, 12000) ?? "";

        const previousConcept = existing?.characterConcept?.trim() || undefined;
        const knownTies = normalizePlayerCharacterKnownTies(existing?.knownTies);
        const linkedCharactersBlock = formatDraftLinkedCharacterSheets(existing);
        const systemPrompt = buildCharacterConceptGeneratorSystemPrompt({
          universe,
          importedLoreText,
          existing: buildCharacterConceptConstraintsFromDraft(existing),
          aliasConstraint: formatCharacterConceptAliasesConstraint(existing),
          knownTiesConstraint: formatCharacterKnownTiesConstraint(existing),
          antiCanonSprawlGuidance: formatAntiCanonSprawlGuidance(knownTies.length > 0, Boolean(linkedCharactersBlock)),
          linkedCharactersBlock,
          previousConcept,
        });
        const requestConfig = getCharacterConceptRequestConfig(model);
        const characterName = existing?.name?.trim() || undefined;
        let lastConcept = "";

        for (let attempt = 0; attempt < CHARACTER_CONCEPT_MAX_ATTEMPTS; attempt += 1) {
          let response: GenerateResponseResult;
          try {
            response = await generateResponseWithRetry({
              providerType,
              provider,
              apiKey,
              model,
              messages: [
                { role: "system", content: systemPrompt },
                { role: "user", content: buildCharacterConceptUserPrompt(attempt, previousConcept) },
              ],
              maxTokens: requestConfig.maxTokens,
              temperature: 0.95,
              thinking:
                resolveProviderThinkingSettings(providerType, model, "minimal"),
              timeoutMs: requestConfig.timeoutMs,
              maxAttempts: requestConfig.maxAttempts,
            });
          } catch (error) {
            rethrowUserFacingGenerationError(error, providerType);
          }

          const concept = normalizeGeneratedCharacterConcept(response.content);
          lastConcept = concept;

          if (isCompleteCharacterConcept(concept, characterName)) {
            return concept;
          }
        }

        if (lastConcept) {
          rethrowUserFacingGenerationError(
            createAIGenerationError(
              "parse",
              "Character concept generation returned an incomplete pitch. Try again or choose a different creation model.",
              { diagnostic: lastConcept.slice(0, 400) },
            ),
            providerType,
          );
        }

        rethrowUserFacingGenerationError(
          createAIGenerationError(
            "parse",
            "Character concept generation returned empty text. Try again or choose a different creation model.",
          ),
          providerType,
        );
      },
      async sendChatMessage(storyId, content, opts) {
        const trimmed = content.trim();

        if (!trimmed) {
          throw new Error("Message content is required.");
        }

        const activeGuidedJob = backgroundJobs.find(
          (candidate) =>
            candidate.type === "guided_chapter_generate" &&
            candidate.storyId === storyId &&
            (candidate.status === "queued" || candidate.status === "running"),
        );
        if (activeGuidedJob && !opts?.guidedGenerationInternal) {
          throw new Error(
            "Guided chapter generation is in progress. Wait for it to finish or cancel it before sending chat.",
          );
        }

        const traceId = makeGenerationAuditTraceId("story");
        const story = await assertStoryWritable(storyId);
        const adultContentMode = resolveAdultContentMode(story);
        const redactSensitiveContent = adultContentMode === "explicit_consensual_adults";
        // #region debug-point A:story-start
        reportGenerationAudit({
          hypothesisId: "A",
          traceId,
          location: "StoryEngineProvider.tsx:sendChatMessage:start",
          msg: "story generation started",
          data: {
            storyId,
            originalUserText: formatGenerationAuditText(
              trimmed,
              redactSensitiveContent,
              1200,
            ),
          },
        });
        // #endregion

        const [universeContext, playerCharacter] = await Promise.all([
          resolveStoryUniverseContext({
            story,
            getUniverse: repository.getUniverse,
            listUniverseImports: repository.listUniverseImports,
          }),
          repository.getPlayerCharacter(story.playerCharacterId),
        ]);

        if (!playerCharacter) {
          throw new Error("Story references missing player character.");
        }

        const effectiveUniverse = universeContext.universe;
        const effectiveImports = universeContext.imports;

        const existingMessages = await repository.listStoryMessages(storyId);
        const lastMessage = existingMessages[existingMessages.length - 1];
        const prefix = extractSpeakerPrefix(trimmed);
        const strippedUserContent = (prefix?.strippedContent ?? trimmed).trim();
        const isContinueInstruction =
          !prefix ? isContinueInstructionText(trimmed) : isContinueSpeakerLabel(prefix.speakerLabel);
        const authorDirective = resolveAuthorDirective(prefix?.speakerLabel);
        const expectedUserSpeakerType = resolveUserSpeakerTypeForContinue(
          isContinueInstruction,
          resolveUserSpeakerTypeForAuthorDirective(
            authorDirective,
            resolveUserSpeakerType(prefix?.speakerLabel, "player"),
          ),
        );
        const expectedUserSpeakerName = resolveUserSpeakerNameForContinue(
          isContinueInstruction,
          resolveUserSpeakerNameForAuthorDirective(
            authorDirective,
            resolveUserSpeakerName(prefix?.speakerLabel, undefined, expectedUserSpeakerType),
          ),
        );

        const shouldReuseLastUserMessage =
          lastMessage?.role === "user" &&
          lastMessage.content.trim() === strippedUserContent &&
          (lastMessage.speakerType ?? "player") === expectedUserSpeakerType &&
          (lastMessage.speakerName?.trim() || undefined) === expectedUserSpeakerName &&
          JSON.stringify(lastMessage.authorDirective ?? null) === JSON.stringify(authorDirective ?? null) &&
          lastMessage.storyId === storyId;
        const detectedDirectorIntent = authorDirective || isContinueInstruction
          ? undefined
          : opts?.directorIntentOverride ?? detectDirectorIntent(strippedUserContent);
        const detectedChapterBoundary = authorDirective || isContinueInstruction
          ? { detected: false as const }
          : detectChapterBoundary(strippedUserContent);
        const chapterBoundary =
          detectedChapterBoundary.detected && detectedChapterBoundary.kind && detectedChapterBoundary.label
            ? {
                kind: detectedChapterBoundary.kind,
                label: detectedChapterBoundary.label,
              }
            : undefined;
        const userMessage: StoryMessage = shouldReuseLastUserMessage
          ? lastMessage
          : {
              id: createEntityId("story-message"),
              storyId,
              role: "user",
              content: strippedUserContent,
              timestamp: new Date().toISOString(),
              speakerName: expectedUserSpeakerName,
              speakerType: expectedUserSpeakerType,
              ...(authorDirective ? { authorDirective } : {}),
              ...(detectedDirectorIntent ? { directorIntent: detectedDirectorIntent } : {}),
              ...(chapterBoundary ? { chapterBoundary } : {}),
            };

        if (!shouldReuseLastUserMessage) {
          await repository.saveStoryMessage(userMessage);
        } else if (
          (lastMessage.speakerName?.trim() || undefined) !== expectedUserSpeakerName ||
          (lastMessage.speakerType ?? "player") !== expectedUserSpeakerType ||
          JSON.stringify(lastMessage.authorDirective ?? null) !== JSON.stringify(authorDirective ?? null) ||
          JSON.stringify(lastMessage.directorIntent ?? null) !== JSON.stringify(detectedDirectorIntent ?? null) ||
          JSON.stringify(lastMessage.chapterBoundary ?? null) !== JSON.stringify(chapterBoundary ?? null)
        ) {
          await repository.saveStoryMessage({
            ...lastMessage,
            speakerName: expectedUserSpeakerName,
            speakerType: expectedUserSpeakerType,
            authorDirective,
            directorIntent: detectedDirectorIntent ?? undefined,
            chapterBoundary,
          });
        }

        {
          const afterSaveMessages = await repository.listStoryMessages(storyId);
          const last = afterSaveMessages[afterSaveMessages.length - 1];
          const prev = afterSaveMessages[afterSaveMessages.length - 2];

          if (
            prev &&
            last &&
            prev.role === "user" &&
            last.role === "user" &&
            prev.content.trim() === last.content.trim()
          ) {
            await repository.deleteStoryMessage(prev.id);
          }
        }

        // Experimental dice: a risky attempt gets a 2d6 roll before the reply. The roll is
        // stored on the turn, so regenerating the reply keeps it.
        if (
          story.experiments?.dice &&
          !authorDirective &&
          !chapterBoundary &&
          !opts?.skipAssistantResponse &&
          !opts?.skipRoll &&
          !userMessage.roll &&
          (opts?.forceRoll || (!isContinueInstruction && looksLikeAttempt(strippedUserContent)))
        ) {
          try {
            const settings = await getNormalizedAISettings();
            if (settings) {
              const diceConfig = await repository.getStoryAIConfig(storyId);
              const diceProviderType = diceConfig?.providerType ?? settings.activeProviderType;
              const diceProfile = await resolveAIProfile(diceProviderType, diceConfig?.model, "indexing");
              const recent = sortByTimestampAsc(existingMessages)
                .slice(-4)
                .map((m) => `${m.role === "user" ? (m.speakerType === "director" ? "Director" : playerCharacter.name) : "Story"}: ${m.content}`)
                .join("\n\n")
                .slice(-2500);
              const sheet = [playerCharacter.characterConcept, playerCharacter.personality, playerCharacter.background, playerCharacter.notes]
                .map((value) => value?.trim())
                .filter(Boolean)
                .join("\n")
                .slice(0, 2500);
              const prompt = buildDiceJudgePrompt({
                characterName: playerCharacter.name,
                characterSheet: sheet,
                recentStory: recent,
                turn: `${expectedUserSpeakerType === "director" ? "Director: " : ""}${strippedUserContent}`,
                forced: Boolean(opts?.forceRoll),
                heat: story.experiments?.heat ? story.heat?.level : undefined,
                // RPG: with a character sheet the judge only picks the stats; the bonus is worked out.
                ...(story.experiments?.sheet && story.rpg
                  ? { sheet: { attributes: story.rpg.attributes, skills: story.rpg.skills.map((s) => s.name) } }
                  : {}),
                askDanger: Boolean(story.experiments?.resources && story.rpg),
              });
              const judged = await generateResponseWithRetry({
                providerType: diceProviderType,
                provider: createAIProvider(diceProviderType),
                apiKey: diceProfile.apiKey,
                model: diceProfile.model,
                messages: [
                  { role: "system", content: prompt.system },
                  { role: "user", content: prompt.user },
                ],
                maxTokens: 300,
                temperature: 0,
                jsonMode: true,
                signal: opts?.signal,
              });
              const judgement = parseDiceJudgement(judged.content);
              if (judgement && (judgement.risky || opts?.forceRoll)) {
                const rpg = story.rpg;
                const rpgPlayer = rpg ? findMember(rpg, undefined) : undefined;
                const healthEntries = story.experiments?.sheet && rpg ? (await repository.getStoryIndex(storyId))?.health ?? [] : [];
                const sheetBonuses =
                  story.experiments?.sheet && rpg && rpgPlayer
                    ? rollBonuses(rpg, rpgPlayer, { attribute: judgement.attribute, skill: judgement.skill }, healthEntries)
                    : undefined;
                const roll = makeRoll(judgement, story.experiments?.heat ? story.heat?.level : undefined, Boolean(opts?.forceRoll), undefined, undefined, sheetBonuses);
                // RPG: a failure that could hurt costs health, set by the roll (armour softens it).
                const damage = story.experiments?.resources && rpgPlayer ? rollDamage(rpgPlayer, roll.outcome, roll.danger) : null;
                if (damage) {
                  roll.damage = damage;
                  pushNotice(storyId, "Party", [`${roll.attempt}: ${roll.outcome === "mixed" ? "success with a cost" : "a miss"}, −${damage.amount} health${damage.armour ? ` (armour took ${damage.armour})` : ""}`]);
                  await writeStoryRpg(storyId, (current) =>
                    recordRpgChange(current, {
                      memberId: rpgPlayer!.id,
                      reason: `${roll.attempt} (${roll.outcome === "mixed" ? "a cost" : "a miss"})`,
                      source: "roll",
                      messageId: userMessage.id,
                      resource: { key: "health", delta: -damage.amount },
                    }),
                  );
                }
                userMessage.roll = roll;
                await repository.saveStoryMessage({ ...((await repository.getStoryMessage(userMessage.id)) ?? userMessage), roll });
              }
            }
          } catch (error) {
            if (opts?.signal?.aborted) throw error;
            console.warn("Dice check failed", error);
          }
        }

        // Experimental Story Schedule: a turn that moves the story on ("It's now Thursday") is
        // checked before the reply, so the reply already knows what's due today.
        if (story.experiments?.schedule && story.schedule && !opts?.skipAssistantResponse && mentionsTime(userMessage.content)) {
          try {
            await syncStorySchedule(storyId);
            const scheduled = await repository.getStory(storyId);
            if (scheduled) Object.assign(story, { schedule: scheduled.schedule, money: scheduled.money });
          } catch (error) {
            console.warn("Schedule check failed", error);
          }
        }

        const [summaries, refreshedMessages, storyConfig, storyState, storedChapters, storyIndex] = await Promise.all([
          repository.listStorySummaries(storyId),
          repository.listStoryMessages(storyId),
          repository.getStoryAIConfig(storyId),
          repository.getStoryState(storyId),
          repository.listStoryChapters(storyId),
          repository.getStoryIndex(storyId),
        ]);

        const sortedForNumbering = sortByTimestampAsc(refreshedMessages);
        const userMessageIndex = Math.max(
          0,
          sortedForNumbering.findIndex((message) => message.id === userMessage.id),
        );
        const userMessageNumber = userMessageIndex + 1;

        const previousActiveChapterLabel =
          chapterBoundary?.kind === "start" || chapterBoundary?.label === "The End"
            ? getExistingActiveChapterLabel(storyId, existingMessages, storedChapters)
            : null;
        const previousStoryMessage =
          userMessageIndex > 0 ? sortedForNumbering[userMessageIndex - 1] : null;
        const createdChapter = (() => {
          if (chapterBoundary?.kind === "end") {
            const resolvedChapterLabel =
              chapterBoundary.label === "The End"
                ? previousActiveChapterLabel ?? "Chapter I"
                : chapterBoundary.label;
            if (storedChapters.some((chapter) => chapter.endsAtMessageId === userMessage.id)) {
              return null;
            }
            return {
              id: createEntityId("story-chapter"),
              storyId,
              label: resolvedChapterLabel,
              endsAtMessageId: userMessage.id,
              endsAtIndex: userMessageNumber,
              createdAt: new Date().toISOString(),
            } satisfies StoryChapter;
          }

          if (
            chapterBoundary?.kind === "start" &&
            previousActiveChapterLabel &&
            previousStoryMessage &&
            !storedChapters.some(
              (chapter) =>
                chapter.label === previousActiveChapterLabel &&
                chapter.endsAtMessageId === previousStoryMessage.id,
            )
          ) {
            return {
              id: createEntityId("story-chapter"),
              storyId,
              label: previousActiveChapterLabel,
              endsAtMessageId: previousStoryMessage.id,
              endsAtIndex: userMessageNumber - 1,
              createdAt: new Date().toISOString(),
            } satisfies StoryChapter;
          }

          return null;
        })();

        if (createdChapter) {
          await repository.saveStoryChapter(createdChapter);
        }

        const shouldSkipAssistantResponse = Boolean(opts?.skipAssistantResponse || authorDirective);
        if (shouldSkipAssistantResponse) {
          if (authorDirective) {
            await syncAuthorDirectiveStateForStory(storyId);
            void runDeepIndexProcess(storyId, { trigger: "auto", incremental: true }).catch(() => undefined);
          }
          await touchStory(storyId);
          await hydrate(false);
          return { message: userMessage };
        }

        const settings = await getNormalizedAISettings();

        if (!settings) {
          throw new Error("Configure an AI provider in Settings before generating scenes.");
        }

        const providerType = storyConfig?.providerType ?? settings.activeProviderType;
        const { apiKey, model } = await resolveAIProfile(providerType, storyConfig?.model, "story");
        const provider = withStoryThinkingLevel(
          createAIProvider(providerType),
          providerType,
          resolveStoryThinkingLevel(storyConfig, settings),
        );
        const adultContentProviderCapability = getAdultContentProviderCapability(
          providerType,
          adultContentMode,
        );

        const playerNameForValidation = buildPlayerNameForValidation(
          playerCharacter,
          storyState?.stateJson,
        );

        const recentMessages = sortByTimestampAsc(refreshedMessages).slice(-31);
        const historyMessages =
          recentMessages.length && recentMessages[recentMessages.length - 1]?.id === userMessage.id
            ? recentMessages.slice(0, -1)
            : recentMessages;

        // The author's directions keep counting after they scroll out of those 30 entries.
        const directionHistory = sortByTimestampAsc(refreshedMessages).filter((message) => message.id !== userMessage.id);
        const sanitizedHistoryMessages = historyMessages;
        const inputSafetyAnalysis = analyzeStoryInputSafety({
          playerCharacterName: playerCharacter.name,
          latestUserMessage: trimmed,
          recentMessages: sanitizedHistoryMessages,
          storyState,
        });
        // #region debug-point A:story-context
        reportGenerationAudit({
          hypothesisId: "A",
          traceId,
          location: "StoryEngineProvider.tsx:sendChatMessage:context",
          msg: "story context prepared",
          data: {
            storyId,
            providerType,
            model,
            chapterBoundary,
            directorIntent: userMessage.directorIntent ?? null,
            likelyFictionalContext: inputSafetyAnalysis.likelyFictionalContext,
            likelyMedicalContext:
              inputSafetyAnalysis.matchedTerms.length > 0 ||
              inputSafetyAnalysis.contextSignals.length > 0,
            recentMessageCount: sanitizedHistoryMessages.length,
          },
        });
        // #endregion

        const shouldSkipAssistantReply = Boolean(chapterBoundary);
        const latestPriorUserMessage = getLatestPriorUserMessage(historyMessages);
        const allowDirectedPlayerControl = (() => {
          if (isContinueInstruction && opts?.directorStagingNote?.trim()) {
            return true;
          }
          if (isContinueInstruction && opts?.guidedDirectedScene) {
            return true;
          }
          return shouldAllowDirectedPlayerControlForUserTurn(
            userMessage,
            latestPriorUserMessage,
          );
        })();
        let assistantMessage: StoryMessage | null = null;
        let updatedMessages: StoryMessage[] = [];
        void updatedMessages;

        const {
          parsedStoryState: parsedStoryStateForIdentityInitial,
          playerIdentity,
          establishedFromTranscript,
        } = resolveStoryPlayerIdentityForGeneration({
          playerCharacter,
          storyState,
          storyIndex,
          recentMessages: [...sanitizedHistoryMessages, userMessage],
        });
        let parsedStoryStateForIdentity = parsedStoryStateForIdentityInitial;
        if (userMessage.directorIntent) {
          const baseState = parsedStoryStateForIdentity ?? {
            updatedAt: new Date().toISOString(),
            characters: {},
            worldFacts: [],
            unresolvedThreads: [],
          };
          const withParticipation = applyDirectorIntentToStoryState(
            baseState,
            userMessage.directorIntent,
          );
          if (withParticipation !== baseState) {
            await persistDirectorParticipationIfNeeded({
              storyId,
              storyState,
              nextState: withParticipation,
              repository,
            });
            parsedStoryStateForIdentity = withParticipation;
          }
        }
        // Persist explicit player-authored identity changes immediately after
        // the user turn is saved, even if response generation later fails.
        await persistStoryLocalPlayerIdentity({
          storyId,
          storyState,
          storyStateData: parsedStoryStateForIdentity,
          playerCharacter,
          playerIdentity,
          repository,
        });

        if (!shouldSkipAssistantReply) {
          if (adultContentProviderCapability === "unsupported") {
            throw new Error(formatUnsupportedExplicitProviderMessage(providerType));
          }
          const { importedStoryCharacters, linkedStoryCharactersBlock } = getStoryImportedCharacterContext(story);

          const { participants: resolvedParticipants, speakerRegistry } =
            resolveStoryGenerationParticipants({
              playerCharacter,
              playerIdentity,
              storyState: parsedStoryStateForIdentity,
              importedCharacters: importedStoryCharacters,
              recentMessages: sanitizedHistoryMessages,
              latestUserMessage: userMessage.content,
            });
          reportPlayerIdentityBeforeGeneration({
            traceId,
            storyId,
            playerCharacter,
            playerIdentity,
            parsedStoryState: parsedStoryStateForIdentity,
            establishedFromTranscript,
          });
          const context = injectSceneSpeakerRegistry(
            buildStoryChatContext({
              universe: effectiveUniverse,
              story,
              providerType,
              playerCharacter,
              imports: effectiveImports,
              summaries,
              storyIndex,
              storyState,
              recentMessages: sanitizedHistoryMessages,
              latestUserMessage: userMessage.content,
              latestUserRoll: userMessage.roll ?? null,
              latestUserMessageSpeakerType: userMessage.speakerType,
              latestUserMessageSpeakerName: userMessage.speakerName,
              directionHistory,
              allowDirectedPlayerControl,
              directorIntent: userMessage.directorIntent ?? null,
              directorStagingNote: opts?.directorStagingNote,
              guidedDirectedScene: opts?.guidedDirectedScene ?? false,
              guidedChapterContext: opts?.guidedChapterContext,
              importedStoryCharacters,
              linkedCharactersBlock: linkedStoryCharactersBlock,
              playerIdentity,
              resolvedParticipants,
            }),
            speakerRegistry,
            allowDirectedPlayerControl,
            resolvedParticipants,
          );
          // #region debug-point A:story-request-shape
          reportGenerationAudit({
            hypothesisId: "A",
            traceId,
            location: "StoryEngineProvider.tsx:sendChatMessage:request-shape",
            msg: "story request messages built",
            data: {
              storyId,
              providerType,
              model,
              messageSummary: summarizeGenerationAuditMessages(
                context,
                redactSensitiveContent,
              ),
              promptSummary: formatGenerationAuditText(
                context
                  .filter((message) => message.role === "system")
                  .map((message) => message.content)
                  .join("\n\n"),
                redactSensitiveContent,
                900,
              ),
            },
          });
          // #endregion

          // Validation retries regenerate from the original story context and never
        // retransmit the rejected provider output, so all story modes can use
        // the full fresh-attempt budget.
        const allowProviderRewrites = true;
          const streamAttempt = {
            current: 0,
            max: getStreamValidationAttemptLimit({ allowProviderRewrites }),
          };
          const reportStreamAttempt = (attempt: number, maxAttempts: number) => {
            streamAttempt.max = maxAttempts;
            reportStreamGenerationAttempt(
              opts?.onGenerationAttempt,
              streamAttempt,
              attempt,
            );
          };
          reportStreamGenerationAttempt(opts?.onGenerationAttempt, streamAttempt, 1);

          let assistantContent: GenerateResponseResult;
          try {
            assistantContent = await generateResponseWithRetry({
              providerType,
              provider,
              apiKey,
              model,
              messages: context,
              maxTokens: opts?.guidedChapterContext ? 4096 : undefined,
              signal: opts?.signal,
              idleTimeoutMs: getStoryStreamIdleTimeoutMs(model),
              onChunk: opts?.onChunk,
              onChunkReset: opts?.onChunkReset,
              geminiMatureFictionMode: adultContentMode !== "standard",
              debugTrace: {
                traceId,
                mode: "story",
                storyId,
                stage: "initial",
                lastUserText: userMessage.content,
                redactContent: redactSensitiveContent,
              },
            });
          } catch (error) {
            const baseFailure = isGenerationFailureError(error) ? error.failure : null;
            const isProviderRefusal = baseFailure?.kind === "provider_refusal";
            // #region debug-point A:story-provider-error
            reportGenerationAudit({
              hypothesisId: "A",
              traceId,
              location: "StoryEngineProvider.tsx:sendChatMessage:provider-error",
              msg: "story provider request failed",
              data: {
                storyId,
                providerType,
                model,
                failureKind: baseFailure?.kind ?? null,
                failureStage: baseFailure?.stage ?? null,
                summaryMessage: formatGenerationAuditText(
                  baseFailure?.summaryMessage ?? (error instanceof Error ? error.message : "unknown"),
                  redactSensitiveContent,
                  1200,
                ),
                diagnostic: formatGenerationAuditText(
                  baseFailure?.diagnostic ?? null,
                  redactSensitiveContent,
                  1200,
                ),
              },
            });
            // #endregion

            const contentMinimizedFallback =
              redactSensitiveContent && isProviderRefusal && baseFailure
                ? await tryGenerateContentMinimizedAdultRefusalFallback({
                    failure: baseFailure,
                    providerType,
                    adultContentMode,
                    provider,
                    apiKey,
                    model,
                    speakerRegistry,
                    signal: opts?.signal,
                    onChunk: opts?.onChunk,
                    onChunkReset: opts?.onChunkReset,
                    traceId,
                    storyId,
                    debugStage: "explicit-refusal-fallback",
                  })
                : null;

            const gentlerRetry = await tryGentlerClaudeRetry(error, adultContentMode, {
              providerType,
              provider,
              apiKey,
              model,
              messages: context,
              maxTokens: opts?.guidedChapterContext ? 4096 : undefined,
              signal: opts?.signal,
              idleTimeoutMs: getStoryStreamIdleTimeoutMs(model),
              onChunk: opts?.onChunk,
              onChunkReset: opts?.onChunkReset,
              debugTrace: {
                traceId,
                mode: "story",
                storyId,
                stage: "gentler-retry",
                lastUserText: userMessage.content,
                redactContent: redactSensitiveContent,
              },
            });

            if (contentMinimizedFallback) {
              assistantContent = contentMinimizedFallback;
            } else if (gentlerRetry) {
              assistantContent = gentlerRetry;
            } else if (redactSensitiveContent && isProviderRefusal) {
              if (baseFailure) {
                throw new GenerationFailureError({
                  ...baseFailure,
                  summaryMessage: formatExplicitProviderRefusalMessage(providerType),
                });
              }
              throw new Error(formatExplicitProviderRefusalMessage(providerType));
            } else if (providerType === "gemini" && isProviderRefusal) {
              const transmitSafe = makeTransmitSafe(userMessage.content, {
                allowPainSoftening: adultContentMode !== "standard",
                allowIntimacySoftening: adultContentMode !== "standard",
              });
              const hasProhibitedContent = /PROHIBITED_CONTENT/i.test(baseFailure?.diagnostic ?? "");
              const shouldRetryTransmitSafe =
                transmitSafe.wasModified ||
                (adultContentMode === "mature_non_graphic" && hasProhibitedContent);

              if (shouldRetryTransmitSafe) {
                const safeContext = injectSceneSpeakerRegistry(
                  buildStoryChatContext({
                    universe: effectiveUniverse,
                    story,
                    providerType,
                    playerCharacter,
                    imports: effectiveImports,
                    summaries,
                    storyIndex,
                    storyState,
                    recentMessages: sanitizedHistoryMessages,
                    latestUserRoll: userMessage.roll ?? null,
                    latestUserMessage: transmitSafe.wasModified
                      ? transmitSafe.transmitText
                      : userMessage.content,
                    latestUserMessageSpeakerType: userMessage.speakerType,
              latestUserMessageSpeakerName: userMessage.speakerName,
              directionHistory,
                    allowDirectedPlayerControl,
                    directorIntent: userMessage.directorIntent ?? null,
                    directorStagingNote: opts?.directorStagingNote,
                    guidedDirectedScene: opts?.guidedDirectedScene ?? false,
                    guidedChapterContext: opts?.guidedChapterContext,
                    importedStoryCharacters,
                    linkedCharactersBlock: linkedStoryCharactersBlock,
                    playerIdentity,
                    resolvedParticipants,
                  }),
                  speakerRegistry,
                  allowDirectedPlayerControl,
                  resolvedParticipants,
                );
                const note =
                  adultContentMode === "mature_non_graphic"
                    ? buildMatureFictionTransmitSafeSystemNote(transmitSafe, userMessage.content)
                    : buildTransmitSafeSystemNote(transmitSafe);
                const lastUserIndex = (() => {
                  for (let index = safeContext.length - 1; index >= 0; index -= 1) {
                    if (safeContext[index]?.role === "user") return index;
                  }
                  return -1;
                })();
                if (note && lastUserIndex >= 0) {
                  safeContext.splice(lastUserIndex, 0, { role: "system", content: note });
                }

                try {
                  assistantContent = await generateResponseWithRetry({
                    providerType,
                    provider,
                    apiKey,
                    model,
                    messages: safeContext,
                    maxAttempts: 1,
                    geminiMatureFictionMode: adultContentMode !== "standard",
                    debugTrace: {
                      traceId,
                      mode: "story",
                      storyId,
                      stage: "transmit-safe-retry",
                      lastUserText: transmitSafe.transmitText,
                      redactContent: redactSensitiveContent,
                    },
                  });
                } catch (secondError) {
                  if (isGenerationFailureError(secondError)) {
                    const patched = withTransmitSafeDiagnostics(secondError.failure, {
                      originalText: userMessage.content,
                      transmittedText: transmitSafe.transmitText,
                      notes: transmitSafe.notes,
                    });
                    throw new GenerationFailureError(patched);
                  }
                  throw secondError;
                }
              } else {
                throw error;
              }
            } else if (isProviderRefusal && inputSafetyAnalysis.likelyFictionalContext) {
              const message = formatLikelyFictionalSafetyRefusalMessage(
                baseFailure?.summaryMessage ||
                  (error instanceof Error ? error.message : "The provider refused the request."),
                inputSafetyAnalysis,
              );
              if (baseFailure) {
                throw new GenerationFailureError({
                  ...baseFailure,
                  summaryMessage: message,
                });
              }
              throw new Error(message);
            } else {
              throw error;
            }
          }

          const presentCastCount = countPresentNonPlayerSpeakers(
            resolvedParticipants,
            playerIdentity.sceneName,
          );
          const sceneDepth = inferSceneDepth(userMessage.content, {
            recentSceneText: latestAssistantContent(sanitizedHistoryMessages),
            presentCastCount,
          });
          const target = getSceneWordTarget(sceneDepth, presentCastCount);
          const formatRewritePrompt = [
            "Generate a brand-new story continuation that follows the required Story Engine transcript grammar.",
            "Start from the original story context and latest user turn. Do not copy or paraphrase the rejected candidate.",
            formatHumanNovelistProseGuidance(),
            allowDirectedPlayerControl
              ? "Do not repeat the latest Director note verbatim. Realize it as scene content and continue from the next beat."
              : CONTINUE_FROM_PLAYER_TURN_RULE,
            allowDirectedPlayerControl ? formatDirectorNoteInterpretationGuidance() : "",
            AUTHOR_RETRY_RULE,
            "Formatting rules (strict):",
            "- Every paragraph must begin with either a character name followed by a colon (e.g. Morgan: *action* \"dialogue\") or 'Narrator:' followed by the narration in *...*.",
            "- Every character line must start with 'Name:'.",
            "- Actions must be wrapped as *...* (asterisks only for actions).",
            '- Dialogue must be wrapped in double quotes like "..."',
            "- If a character acts and speaks, keep both on the same line: Name: *action* \"dialogue\"",
            "- Narration must use the format: Narrator: *prose text.*",
            "- Raw italic prose without a speaker label is forbidden. Never emit *...* or _..._ blocks without a Narrator: prefix.",
            "Mystery rule (strict):",
            "- If the player introduces an unknown situation, unidentified person, undisclosed discovery, unexplained emergency, mystery, secret, or unusual event, do not invent or reveal the underlying explanation unless the player explicitly provides it.",
            "Information ownership rule (strict):",
            "- Do not invent facts that could only have been communicated by the player character off-screen.",
            "- If NPCs lack details, they must ask clarifying questions instead of asserting specifics as if the player already said them.",
            allowDirectedPlayerControl
              ? "- Never write lines that pretend the Director note was spoken aloud in-scene."
              : "- Never write lines like 'You're saying X' or 'You said X' unless X is explicitly present in the player's message or already established in prior story events/state.",
            "Ownership rules (strict):",
            formatPlayerCharacterOwnershipRulesForRewrite(
            playerCharacter,
            allowDirectedPlayerControl,
            playerIdentity.sceneName,
            playerIdentity.pronouns,
          ),
            allowDirectedPlayerControl
              ? "- Do not treat the Director note itself as in-world dialogue."
              : "- Never continue the player's action chain beyond consequences and NPC/world reactions.",
            "Sanitization rules:",
            allowDirectedPlayerControl
              ? "- Never repeat the latest Director note."
              : "- Never repeat the latest player message (acting out a reaction it gives another character is not repetition).",
            "- Never use asterisks for emphasis.",
          ].join("\n");

          const ownershipRewritePrompt = [
            allowDirectedPlayerControl
              ? "Generate a brand-new continuation that realizes the directed scene without formatting or continuity problems."
              : "Generate a brand-new continuation without any player-character dialogue, actions, thoughts, feelings, decisions, or internal monologue.",
            formatHumanNovelistProseGuidance(),
            formatPlayerCharacterOwnershipRulesForRewrite(
            playerCharacter,
            allowDirectedPlayerControl,
            playerIdentity.sceneName,
            playerIdentity.pronouns,
          ),
            allowDirectedPlayerControl
              ? "The latest user message was a Director note, not protagonist dialogue."
              : "",
            allowDirectedPlayerControl
              ? "It is valid for this one rewritten scene to temporarily include player-character dialogue/actions if the directed scene requires it."
              : "Never narrate actions/thoughts for the player character.",
            allowDirectedPlayerControl
              ? "Do not treat the Director note itself as dialogue spoken by the player character."
              : "Remove any repetition of the latest player message, but keep other characters' reactions it asked for.",
            "Keep continuity, character voice, and natural pacing.",
            allowDirectedPlayerControl
              ? "Do not repeat the Director note verbatim. Realize it as scene content and continue from the next beat."
              : CONTINUE_FROM_PLAYER_TURN_RULE,
            AUTHOR_RETRY_RULE,
            "Asterisks are reserved exclusively for actions; never use asterisks for emphasis.",
            "Formatting rules:",
            "- Every character line must start with 'Name:'.",
            "- Actions must be wrapped as *...* (asterisks only for actions).",
            '- Dialogue must be wrapped in double quotes like "..."',
            "- If a character acts and speaks, keep both on the same line: Name: *action* \"dialogue\"",
            "- Narration must use the format: Narrator: *prose text.*",
          "- Every paragraph must begin with either a character name followed by a colon or 'Narrator:' followed by narration in *...*.",
          "- Assign each speaker only their own dialogue and actions. Never label another character's line with the player character's name.",
            "Mystery rule:",
            "- If the player introduces an unknown situation, unidentified person, undisclosed discovery, unexplained emergency, mystery, secret, or unusual event, do not invent or reveal the underlying explanation unless the player explicitly provides it.",
            "Information ownership rule:",
            "- Do not invent facts that could only have been communicated by the player character off-screen.",
            "- If NPCs lack details, they must ask clarifying questions instead of asserting specifics as if the player already said them.",
            allowDirectedPlayerControl
              ? "- Never write lines that pretend the Director note was spoken aloud in-scene."
              : "- Never write lines like 'You're saying X' or 'You said X' unless X is explicitly present in the player's message or already established in prior story events/state.",
          ].join("\n");

          const hiddenDialogueInferencePattern =
            /\b(you're saying|you said|as you said|like you said|from what you said)\b/i;
          const hiddenDialogueRewritePrompt = [
            "Generate a brand-new continuation without any hidden inference of player dialogue or player-only information.",
            formatHumanNovelistProseGuidance(),
            allowDirectedPlayerControl
              ? `The latest Director note is:\n${userMessage.content}`
              : `The latest player message is:\n${userMessage.content}`,
            `The player character is: ${playerIdentity.sceneName}.`,
            formatPlayerCharacterPronounAndNamingRules(
              playerCharacter,
              playerIdentity.sceneName,
              playerIdentity.pronouns,
            ),
            allowDirectedPlayerControl
              ? "Do not repeat the Director note as dialogue. Realize it as scene content and continue naturally."
              : CONTINUE_FROM_PLAYER_TURN_RULE,
            AUTHOR_RETRY_RULE,
            allowDirectedPlayerControl
              ? "Do not attribute the Director note to what the player character said."
              : "Do not attribute extra details to what the player said.",
            "If NPCs need details, have them ask clarifying questions.",
            "Do not invent diagnoses, causes, or specifics unless already established in prior story events/state or explicitly present in the latest player message.",
            "Formatting rules:",
            "- Every character line must start with 'Name:'.",
            "- Actions must be wrapped as *...* (asterisks only for actions).",
            '- Dialogue must be wrapped in double quotes like \"...\"',
            "- If a character acts and speaks, keep both on the same line: Name: *action* \"dialogue\"",
            "- Narration must use the format: Narrator: *prose text.*",
          "- Every paragraph must begin with either a character name followed by a colon or 'Narrator:' followed by narration in *...*.",
          "- Assign each speaker only their own dialogue and actions. Never label another character's line with the player character's name.",
            "Never use asterisks for emphasis.",
          ].join("\n");

          const sceneStateRewritePrompt = [
            allowDirectedPlayerControl
              ? "Generate a brand-new continuation without re-narrating the latest Director note."
              : "Generate a brand-new continuation without re-narrating the latest player-established scene state.",
            formatHumanNovelistProseGuidance(),
            allowDirectedPlayerControl
              ? `The latest Director note is the author's direction, not spoken dialogue. Everything it establishes happens:\n${userMessage.content}`
              : `The latest player message is canon scene state:\n${userMessage.content}`,
            "Do not restate those facts in new words. Continue from the current moment with them true, and show how people react.",
            AUTHOR_RETRY_RULE,
            "If a character enters/arrives or a reveal is already stated by the player, start after that moment (reactions, responses, new beats).",
            "Formatting rules:",
            "- Every character line must start with 'Name:'.",
            "- Actions must be wrapped as *...* (asterisks only for actions).",
            '- Dialogue must be wrapped in double quotes like \"...\"',
            "- If a character acts and speaks, keep both on the same line: Name: *action* \"dialogue\"",
            "- Narration must use the format: Narrator: *prose text.*",
          "- Every paragraph must begin with either a character name followed by a colon or 'Narrator:' followed by narration in *...*.",
          "- Assign each speaker only their own dialogue and actions. Never label another character's line with the player character's name.",
            "Never use asterisks for emphasis.",
            "Ownership rules:",
            formatPlayerCharacterOwnershipRulesForRewrite(
            playerCharacter,
            allowDirectedPlayerControl,
            playerIdentity.sceneName,
            playerIdentity.pronouns,
          ),
          ].join("\n");

          const transcriptRepairContext = buildTranscriptRepairContext([
            ...sanitizedHistoryMessages,
            userMessage,
          ]);

          const streamCharacterGenders = buildCharacterGenderHintsFromStoryState(parsedStoryStateForIdentity, {
            playerName: playerCharacter.name,
            playerAliases: playerCharacter.aliases,
            playerGender: playerCharacter.gender,
            playerPronouns: playerIdentity.pronouns,
            storyIndexCharacters: storyIndex?.characters,
            importedCharacters: importedStoryCharacters,
          });

          const checkDirection = await createStoryDirectionCheck({
            storyId,
            turn: opts?.directorStagingNote?.trim()
              ? { ...userMessage, speakerType: "director", speakerName: "Director", authorDirective: undefined, content: opts.directorStagingNote.trim() }
              : userMessage,
            history: directionHistory,
            playerName: playerIdentity.sceneName,
            signal: opts?.signal,
          }).catch(() => null);

          const validateCandidate = (initialText: string) =>
            resolveStreamedAssistantTranscript({
              initialText,
              latestUserMessage: userMessage.content,
              playerName: playerNameForValidation,
              playerSceneName: playerIdentity.sceneName,
              playerPronouns: playerIdentity.pronouns,
              playerAliases: Array.from(new Set([...normalizePlayerCharacterAliases(playerCharacter.aliases), ...(userMessage.speakerType === "player" && userMessage.speakerName?.trim() ? [userMessage.speakerName.trim()] : [])])),
              characterGenders: streamCharacterGenders,
              allowDirectedPlayerControl,
              speakerRegistry,
              resolvedParticipants,
              skipSceneStateCheck: opts?.guidedGenerationInternal,
              normalizeCandidate: (text) =>
                applyStoryLocalIdentityToSavedAssistantText({
                  text,
                  playerCharacter,
                  playerIdentity,
                  storyStateData: parsedStoryStateForIdentity,
                  transcriptText: `${transcriptRepairContext}\n\n${text}`,
                  storyIndexCharacters: storyIndex?.characters,
                  importedCharacters: importedStoryCharacters,
                }),
              hiddenDialoguePattern: hiddenDialogueInferencePattern,
              knownTies: normalizePlayerCharacterKnownTies(playerCharacter.knownTies),
              checkDirection,
              transcriptText: transcriptRepairContext,
              rewritePrompts: {
                format: formatRewritePrompt,
                ownership: ownershipRewritePrompt,
                hiddenDialogue: hiddenDialogueRewritePrompt,
                sceneState: sceneStateRewritePrompt,
              },
              freshGenerationMessages: context,
              freshGenerationMaxTokens: opts?.guidedChapterContext ? 4096 : undefined,
              allowProviderRewrites,
              redactContent: redactSensitiveContent,
              providerType,
              provider,
              apiKey,
              model,
              signal: opts?.signal,
              onChunk: opts?.onChunk,
              onChunkReset: opts?.onChunkReset,
              initialProviderAttemptsUsed: streamAttempt.current,
              reportStreamAttempt,
              streamIdleTimeoutMs: getStoryStreamIdleTimeoutMs(model),
              traceId,
              storyId,
              geminiMatureFictionMode: adultContentMode !== "standard",
            });

          const validatedScene = await applyOptionalValidatedRewrite({
            initialText: assistantContent.content,
            validate: validateCandidate,
            shouldRewrite: (validated) => {
              if (
                !validated.usedRecoveryPath ||
                redactSensitiveContent ||
                sceneDepth !== "light"
              ) return false;
              const wordCount = validated.text.split(/\s+/).filter(Boolean).length;
              return wordCount > target.maxWords * 2;
            },
            rewrite: async (validatedText) => {
              opts?.onChunkReset?.();
              return (
                await generateResponseWithRetry({
                  providerType,
                  provider,
                  apiKey,
                  model,
                  messages: [
                    {
                      role: "system",
                      content: buildLightSceneRewritePrompt({
                        target,
                        speakerRegistry,
                        resolvedParticipants,
                        allowDirectedPlayerControl,
                      }),
                    },
                    { role: "user", content: validatedText },
                  ],
                  signal: opts?.signal,
                  onChunk: opts?.onChunk,
                  onChunkReset: opts?.onChunkReset,
                  idleTimeoutMs: getStoryStreamIdleTimeoutMs(model),
                  geminiMatureFictionMode: adultContentMode !== "standard",
                  debugTrace: {
                    traceId,
                    mode: "story",
                    storyId,
                    stage: "size-rewrite",
                    lastUserText: validatedText,
                    redactContent: redactSensitiveContent,
                  },
                })
              ).content;
            },
            signal: opts?.signal,
            onFallback: (validated, error) => {
              opts?.onChunkReset?.();
              opts?.onChunk?.(validated.text);
              const classified = classifyAIGenerationError(error);
              reportGenerationAudit({
                hypothesisId: "optional-rewrite-fallback",
                traceId,
                location: "StoryEngineProvider.tsx:sendChatMessage:size-fallback",
                msg: "optional size rewrite failed; retaining validated original",
                runId: "post-fix",
                data: {
                  storyId,
                  providerType,
                  classifiedKind: classified.kind,
                  validatedLength: validated.text.length,
                },
              });
            },
          });
          const {
            text: finalStreamText,
            speakerResolutionChanges,
          } = validatedScene.result;

          // #region debug-point B:transcript-stages
          reportGenerationAudit({
            hypothesisId: "B",
            traceId,
            location: "StoryEngineProvider.tsx:sendChatMessage:transcript-stages",
            msg: "assistant transcript at raw, post-validation, and final save stages",
            data: {
              storyId,
              playerSceneName: playerIdentity.sceneName,
              rawGeminiResponse: assistantContent.content,
              postProcessedResponse: finalStreamText,
              finalStoredResponse: finalStreamText,
            },
          });
          // #endregion

          assistantMessage = {
            id: createEntityId("story-message"),
            storyId,
            role: "assistant",
            content: finalStreamText,
            timestamp: new Date().toISOString(),
            speakerType: "narrator",
            speakerAttribution: buildSpeakerAttributionAudit(speakerResolutionChanges),
          };

          await repository.saveStoryMessage(assistantMessage);
          // #region debug-point C:story-save
          reportGenerationAudit({
            hypothesisId: "C",
            traceId,
            location: "StoryEngineProvider.tsx:sendChatMessage:save",
            msg: "story assistant response saved",
            data: {
              storyId,
              savedOutput: formatGenerationAuditText(
                assistantMessage.content,
                redactSensitiveContent,
                1200,
              ),
              savedLength: assistantMessage.content?.length ?? 0,
            },
          });
          // #endregion

        } else {
          // #region debug-point D:story-skip
          reportGenerationAudit({
            hypothesisId: "D",
            traceId,
            location: "StoryEngineProvider.tsx:sendChatMessage:skip-assistant",
            msg: "assistant reply skipped because user message declared a chapter boundary",
            data: {
              storyId,
              chapterBoundary,
            },
          });
          // #endregion
        }

        updatedMessages = await repository.listStoryMessages(storyId);

        // Check automatic indexing cadence
        const cadence = story.indexingCadence ?? settings.indexingCadence ?? "every_5_messages";
        const pendingCount = calculatePendingMessages(updatedMessages, storyIndex).length;
        if (
          shouldTriggerAutomaticIndexing(
            cadence,
            pendingCount,
            Boolean(createdChapter),
          )
        ) {
          void updateStoryIndex(storyId).catch(() => undefined);
        }

        await touchStory(storyId);
        await hydrate(false);
        void syncStoryMoney(storyId);
        void syncStoryPhone(storyId);
        void syncStoryHeat(storyId);
        void syncStorySchedule(storyId);
        void syncStoryRpg(storyId);

        return { message: assistantMessage };
      },
    };
  }, [
    aiSettings,
    assertStoryWritable,
    errorMessage,
    hydrate,
    loading,
    messages,
    playerCharacters,
    repository,
    stories,
    touchStory,
    universes,
    getNormalizedAISettings,
    getStoryImportedCharacterContext,
    formatDraftLinkedCharacterSheets,
    resolveAIProfile,
    developerBugs,
    developerFeatureRequests,
    developerTestingNotes,
    storyIndexes,
    backgroundJobs,
    queueGuidedChapterJob,
    rebuildStatus,
    guidedGenerationStatus,
    getStoryIndex,
    updateStoryIndex,
    fullReindexStory,
    cancelStoryIndexing,
    clearStoryIndex,
    saveStoryIndexLocations,
    saveStoryIndexItems,
    saveStoryIndexRunningBits,
    saveStoryIndexEntries,
    vaultStories,
    vaultCharacters,
    restoreFromVault,
    deleteFromVault,
    updateStoryMoney,
    payStoryRecurring,
    syncStoryMoney,
    syncStoryPhone,
    syncStoryHeat,
    setStoryHeatLevel,
    scheduleNotice,
    syncStorySchedule,
    changeStorySchedule,
    setStorySchedule,
    syncStoryRpg,
    updateStoryRpg,
    setStoryRpgSystem,
    tidyStoryIndexIdentities,
  ]);

  sendChatMessageRef.current = value.sendChatMessage;

  return (
    <StoryEngineContext.Provider value={value}>
      {children}
    </StoryEngineContext.Provider>
  );
}

export function useStoryEngine() {
  const context = useContext(StoryEngineContext);

  if (!context) {
    throw new Error("useStoryEngine must be used inside StoryEngineProvider.");
  }

  return context;
}
