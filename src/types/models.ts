export type EntityId = string;
export type Timestamp = string;

export type StoryMessageRole = "user" | "assistant" | "system";
export type StoryMessageSpeakerType =
  | "player"
  | "continue"
  | "director"
  | "author"
  | "canon"
  | "narrator"
  | "system";
export type StorySpeakerAttributionEvidence =
  | "named-player-action-target"
  | "dialogue-second-person-address"
  | "dialogue-imperative-address"
  | "dialogue-player-vocative";
export interface StorySpeakerAttributionAudit {
  version: 1;
  repairedAt: Timestamp;
  repairs: Array<{
    lineNumber: number;
    from: string;
    to: string;
    evidence: StorySpeakerAttributionEvidence[];
  }>;
}
export type StoryAuthorDirectiveKind = "canon" | "secret" | "reveal" | "retcon";
export type ExportFormat = "json" | "markdown" | "txt" | "pdf";
export type AIProviderType = "openai" | "gemini" | "openrouter" | "anthropic";
export type StoryAdultContentMode =
  | "standard"
  | "mature_non_graphic"
  | "explicit_consensual_adults";
export type DeveloperBugStatus = "open" | "in-progress" | "resolved" | "closed";
export type DeveloperFeaturePriority = "low" | "medium" | "high";
export type BackgroundJobStatus =
  | "queued"
  | "running"
  | "complete"
  | "failed"
  | "cancelled";
export type BackgroundJobType =
  | "story_index"
  | "guided_chapter_generate"
  | "metachat_generate"
  | "story_export"
  | "story_archive_export";
export type MaxConcurrentBackgroundTasks = 1 | 2 | 3 | 4 | 5;
export type MetaChatReferenceKind = "story" | "character" | "universe";

export type SceneParticipantCapabilities = {
  canSpeak: boolean;
  canPerformPhysicalActions: boolean;
  canBeAddressed: boolean;
  canBePhysicallyInteractedWith: boolean;
};

export type SceneParticipantCapabilityOverrideSource =
  | "live_scene_state"
  | "director_instruction";

/**
 * Explicit, scene-scoped capability constraints.
 * Created only by structured live scene-state updates or structured Director
 * instructions. Never inferred from transcript, indexing, or memory.
 */
export type SceneParticipantCapabilityOverride = {
  participantKey: string;
  capabilities: Partial<SceneParticipantCapabilities>;
  source: SceneParticipantCapabilityOverrideSource;
};

export type DirectorIntent = {
  timeSkip?: { unit: "hours" | "days" | "weeks" | "months"; amount: number };
  sceneCut?: boolean;
  target?: string;
  /** Structured participation directives only. Never inferred from free text. */
  participantCapabilityOverrides?: SceneParticipantCapabilityOverride[];
  /** Explicit Director clear of all current-scene capability overrides. */
  clearParticipantCapabilityOverrides?: boolean;
  /** Explicit Director clear of named participant overrides only. */
  clearedParticipantKeys?: string[];
};

export type StoryAuthorDirective = {
  kind: StoryAuthorDirectiveKind;
};

export type StoryAuthorDirectiveState = {
  canon: string[];
  retcons: string[];
  hiddenSecrets: string[];
  revealedSecrets: string[];
  revealDirectives: string[];
};

export interface UniverseWikiSource {
  url: string;
  label?: string;
  order: number;
}

export interface Universe {
  id: EntityId;
  name: string;
  description: string;
  wikiUrl: string;
  wikiUrls?: UniverseWikiSource[];
  mode?: "referenced" | "custom";
  concept?: string;
  genreTheme?: string;
  tone?: string;
  universeBlueprint?: string;
  notes?: string;
  importedLore: string[];
  importedCharacters: string[];
  importedLocations: string[];
  importedRelationships: string[];
  createdAt: Timestamp;
}

export interface PlayerCharacter {
  id: EntityId;
  name: string;
  aliases?: string[];
  knownTies?: string[];
  /** IDs of other character sheets this sheet refers to; no limit. */
  linkedCharacterIds?: EntityId[];
  age: string;
  gender: string;
  species: string;
  pronouns: string;
  characterConcept?: string;
  appearance: string;
  personality: string;
  /** How they talk: rhythm, vocabulary, humour, verbal habits. Keeps voices distinct in scenes. */
  speechStyle?: string;
  background: string;
  goals: string;
  notes: string;
  universeId: EntityId;
  universeIds?: EntityId[];
  scope?: "library" | "story";
  storyId?: EntityId;
  createdAt: Timestamp;
  /**
   * Set when an outside AI (through the AI connection) asked StoryEngine to generate
   * the rest of this sheet from its concept. The app does it with the same code as the
   * Generate character details button, then clears this.
   */
  pendingGeneration?: PendingCharacterGeneration;
  /** Short label telling this sheet apart from others with the same name, e.g. "Cystic fibrosis". */
  variantTag?: string;
  /** "ai" tags are refreshed when the sheet changes; "user" tags are never replaced. */
  variantTagSource?: "ai" | "user";
  /** Fingerprint of the sheet text an AI tag was written from. */
  variantTagHash?: string;
  /** The tagger's age estimate, used for age filters when the age field is blank. */
  inferredAge?: number;
}

export type PendingCharacterGeneration = {
  requestedAt: Timestamp;
  /** Who asked, e.g. "chatgpt". */
  requestedBy?: string;
  attempts?: number;
  lastAttemptAt?: Timestamp;
  lastError?: string;
};

export type PlayerIdentityBasis = {
  playerCharacterId: EntityId;
  sceneName: string;
  pronouns: string;
};

export type PlayerIdentityOverride = {
  playerCharacterId: EntityId;
  sourceMessageId: EntityId;
  source: "player_turn" | "director_instruction" | "author_instruction";
  sceneName?: string;
  pronouns?: string;
};

export interface Story {
  id: EntityId;
  title: string;
  universeId: EntityId;
  universeIds?: EntityId[];
  playerCharacterId: EntityId;
  openingPrompt?: string;
  /** Legacy fields accepted only while migrating persisted records. */
  currentSummary: string;
  autoIndexMode?: "disabled" | "messages" | "chapter";
  autoIndexInterval?: 5 | 10 | 15 | 20 | "disabled";
  indexingCadence?: IndexingCadence;
  universePackSnapshot?: UniversePackSnapshotV1;
  universePackSnapshots?: UniversePackSnapshotV1[];
  isArchived?: boolean;
  /** Favorited stories are protected from individual and bulk deletion. */
  isFavorite?: boolean;
  adultContentMode?: StoryAdultContentMode;
  /** Legacy compatibility flag. Prefer adultContentMode for new writes. */
  matureFictionMode?: boolean;
  accentThemeKey?: string;
  accentThemeCustom?: string;
  /** This story's own skin (see app/theming/skins.ts); absent = follow the app skin. */
  skinKey?: string;
  /** Audiobook voices for this story (engine, cast or narrator, chosen voices). No keys. */
  audiobook?: import("../lib/audiobook/script").StoryAudiobookSettings;
  /** Experimental systems switched on for this story (bets, scoreboards, health, phone). */
  experiments?: StoryExperiments;
  /** Experimental police heat (wanted level). */
  heat?: StoryHeatState;
  importedCharacterIds?: EntityId[];
  /** Story lineage. Sequels inherit indexed continuity from their parent story. */
  parentStoryId?: EntityId;
  lineageKind?: "sequel" | "branch";
  /** For branches: the original story's message the branch was cut at (inclusive). */
  branchedFromMessageId?: EntityId;
  /** Experimental: money tracking for this story (wallets, ledger, paydays). */
  money?: StoryMoneyState;
  /** The Quick Setup the story was created with (templates can be saved from it later). */
  startingSetup?: import("../lib/storyQuickSetup").QuickSetupDraft;
  /** Experimental Story Schedule: what day it is in the story and how it got there. */
  schedule?: StoryScheduleState;
  /** Experimental RPG systems: the party's sheets, resources and inventories. */
  rpg?: StoryRpgState;
  guidedGenerationMeta?: {
    historyChapterCount?: number;
    historyDividerMessageId?: string;
    lastGuidedBatchAt?: Timestamp;
  };
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface StoryWallet {
  id: EntityId;
  /** e.g. "Jamie", "Family joint account". */
  name: string;
  balance: number;
  /** The player character's wallet is the one shown on the bottom bar. */
  isPlayer?: boolean;
}

export type StoryMoneyEntrySource = "story" | "manual" | "payday";

export interface StoryMoneyEntry {
  id: EntityId;
  walletId: EntityId;
  /** Signed: positive in, negative out. */
  amount: number;
  balanceAfter: number;
  reason: string;
  source: StoryMoneyEntrySource;
  /** For "story" entries: the reply it came from. For "payday": the transcript note. */
  messageId?: EntityId;
  recurringId?: EntityId;
  /** Story Schedule: the scheduled occurrence this paid ("recurringId@day"). */
  occurrence?: string;
  at: Timestamp;
  /** Set when undone (by hand, or because its message was deleted/regenerated). */
  undoneAt?: Timestamp;
}

export type StoryItemCategory = "weapon" | "armour" | "clothing" | "tool" | "consumable" | "material" | "misc";

/** One thing (or a stack of them) a party member carries or keeps in storage. */
export interface StoryInventoryItem {
  id: EntityId;
  name: string;
  quantity: number;
  category: StoryItemCategory;
  description?: string;
  /** Where it's kept when not on them: "Satchel", "Chest at home", "Car boot". Empty = carried. */
  container?: string;
  equipped?: boolean;
  /** While equipped: a roll bonus to a skill or attribute (a good bow: +1 Archery). */
  bonus?: { stat: string; amount: number };
  /** While equipped: health a hit costs is reduced by this much. */
  armour?: number;
  /** When used up (one at a time): what it does to resources (Healing potion: +25 health). */
  effect?: Array<{ resource: string; amount: number }>;
}

export interface StoryRpgResource {
  current: number;
  max: number;
}

/** Someone in the party: tracked with numbers. Everyone else stays story. */
export interface StoryRpgMember {
  id: EntityId;
  name: string;
  isPlayer?: boolean;
  /** Total XP; the level comes from it (levelForXp). */
  xp: number;
  /** Level-up boosts already picked (the rest are waiting). */
  boostsSpent?: number;
  /** Attribute name -> bonus (about −1 to +3). */
  attributes: Record<string, number>;
  /** Skill name -> bonus (+1 or +2). */
  skills: Record<string, number>;
  /** Resource key -> current/max. */
  resources: Record<string, StoryRpgResource>;
  inventory: StoryInventoryItem[];
}

export interface StoryRpgSkillDef {
  name: string;
  /** The attribute it usually goes with (Archery: Agility). */
  attribute?: string;
}

export interface StoryRpgResourceDef {
  key: string;
  label: string;
  /** Comes back with rest (stamina, magicka); health comes back partly. */
  restores?: boolean;
}

/** One change to the party, tied to the turn that caused it so it can be undone. */
export interface StoryRpgEntry {
  id: EntityId;
  memberId: EntityId;
  reason: string;
  /** story: the mechanics check; roll: a dice result; rest: recovery; manual: by hand. */
  source: "story" | "roll" | "rest" | "manual";
  messageId?: EntityId;
  /** Items: the item as it was (to restore it) and the change in quantity. */
  item?: { snapshot: StoryInventoryItem; delta: number };
  /** Resources: the change actually applied (after clamping). */
  resource?: { key: string; delta: number };
  xp?: number;
  at: Timestamp;
  undoneAt?: Timestamp;
}

export interface StoryRpgState {
  enabledAt: Timestamp;
  /** Which template it started from ("fantasy", "modern", "superhero", "blank"). */
  template: string;
  attributes: string[];
  skills: StoryRpgSkillDef[];
  resources: StoryRpgResourceDef[];
  party: StoryRpgMember[];
  history: StoryRpgEntry[];
  /** messageId -> content hash of turns already checked by the mechanics check. */
  processed: Record<EntityId, string>;
}

/** A calendar date the story established. The year is only set when the story gave one. */
export interface StoryCalendarDate {
  month: number;
  day: number;
  year?: number;
}

/** How a change moved the story's calendar. */
export type StoryScheduleInstruction =
  /** "Three days later", "the next morning". */
  | { kind: "advance"; days: number }
  /** "It's now Thursday": forward to the next Thursday (or today). */
  | { kind: "weekday"; weekday: number }
  /** "It's the 25th of June", "Christmas Day": forward to that date. */
  | { kind: "date"; date: StoryCalendarDate }
  /** "A few days later": time passed but not how much. Flagged for Lyra to set. */
  | { kind: "vague" }
  /** By hand: move by a number of days (can go back). */
  | { kind: "move"; days: number }
  /** By hand: today is this weekday / this date (can go back). */
  | { kind: "setWeekday"; weekday: number }
  | { kind: "setDate"; date: StoryCalendarDate };

export interface StoryScheduleChange {
  id: EntityId;
  instruction: StoryScheduleInstruction;
  source: "story" | "manual";
  /** What the story said ("It's now Thursday morning"), or "Set by hand". */
  reason: string;
  /** The turn that moved the calendar ("story" changes unwind if it's deleted, edited or regenerated). */
  messageId?: EntityId;
  /** That turn's timestamp, for ordering. */
  messageAt?: Timestamp;
  /** Story day before and after (worked out when the change is applied). */
  fromDay: number;
  toDay: number;
  /** Scheduled payment occurrences this change ran, and the transcript note that records them. */
  occurrences?: string[];
  noteId?: EntityId;
  at: Timestamp;
  undoneAt?: Timestamp;
}

/**
 * Experimental Story Schedule. Not a clock: the story moves the calendar ("It's now Thursday"),
 * and the calendar runs whatever falls due. Days are counted from when it was switched on (day 0).
 */
export interface StoryScheduleState {
  /** Only turns after this are checked, so switching it on doesn't replay old scenes. */
  enabledAt: Timestamp;
  /** The day the story was on when it was switched on (day 0), as far as it's known. */
  start: { weekday?: number; date?: StoryCalendarDate };
  history: StoryScheduleChange[];
  /** messageId -> content hash of turns already checked. */
  processed: Record<EntityId, string>;
}

/** When a payment runs on the story's calendar. */
export type StoryPaymentSchedule =
  /** Every week, or every two weeks, on a weekday. startDay anchors the two-weekly cycle. */
  | { kind: "weekly"; weekday: number; everyWeeks?: 1 | 2; startDay?: number }
  /** Every month on a date (the 31st falls on the last day of shorter months). */
  | { kind: "monthly"; dayOfMonth: number }
  /** Once, on a story day or a date. */
  | { kind: "once"; day?: number; date?: StoryCalendarDate };

/** A scheduled day for a thread or bet: a weekday, a date, or so many days after it was set. */
export interface StoryDueOn {
  weekday?: number;
  date?: StoryCalendarDate;
  inDays?: number;
  /** The story day it was set on (weekdays and inDays count from here). */
  fromDay?: number;
}

export interface StoryUsualPrice {
  id: EntityId;
  /** What it is: "Pay 'n' Spray", "Bus fare", "Coffee at Rosie's". */
  label: string;
  /** What it costs (positive). */
  amount: number;
}

export interface StoryRecurringPayment {
  id: EntityId;
  walletId: EntityId;
  /** e.g. "Allowance", "Rent". */
  label: string;
  /** Signed: positive pays in (allowance, wages), negative pays out (rent, bills). */
  amount: number;
  /** A transfer: the money leaves walletId and goes into this wallet (amount is then negative). */
  toWalletId?: EntityId;
  /** Story Schedule: when it runs by itself. Without one it's paid by hand, as before. */
  schedule?: StoryPaymentSchedule;
  /** Scheduled occurrences already paid (automatically or early by hand), so none runs twice. */
  paidOccurrences?: string[];
  lastPaidAt?: Timestamp;
  /** Newest transcript message when it was last paid; used to stop double paydays. */
  lastPaidAtMessageId?: EntityId;
}

export interface StoryPendingCharge {
  id: EntityId;
  walletId: EntityId;
  description: string;
  amount: number;
  messageId: EntityId;
  at: Timestamp;
}

export interface StoryCurrencyDenomination {
  /** Plural name: "Galleons". */
  name: string;
  /** "Galleon". Defaults to name. */
  singular?: string;
  /** How many of the next smaller coin make one of this (1 Galleon = 17 Sickles). Ignored on the smallest. */
  per?: number;
}

export interface StoryMoneyState {
  enabled: boolean;
  /** Only replies after this are checked, so switching it on doesn't re-bill old scenes. */
  enabledAt: Timestamp;
  /** Written before the amount ("£40") unless currencyName is set. */
  currencySymbol: string;
  /** A named currency written after the amount ("50 Septims", "200 Eddies", "12 Gold"). Overrides the symbol. */
  currencyName?: string;
  /** Singular form for exactly 1 ("1 Septim"). Defaults to currencyName. */
  currencyNameSingular?: string;
  /** No fractions (pence/cents): amounts are rounded to whole numbers. */
  wholeNumbers?: boolean;
  /**
   * Several coins (largest first), e.g. Galleons / Sickles / Knuts. When set (2+), all
   * amounts are stored as whole numbers of the smallest coin and shown broken down.
   */
  denominations?: StoryCurrencyDenomination[];
  wallets: StoryWallet[];
  ledger: StoryMoneyEntry[];
  recurring: StoryRecurringPayment[];
  /** Usual prices ("Pay 'n' Spray: $150"): charged automatically when the story has it happen without naming a price. */
  prices?: StoryUsualPrice[];
  pending: StoryPendingCharge[];
  /** messageId -> content hash of replies already checked for money. */
  processed: Record<EntityId, string>;
  /** Settled bets already paid out (by bet key), with the ledger entries made. Stops double payouts. */
  betsPaid?: Record<string, EntityId[]>;
}

/** A deleted transcript message kept so it can be restored; expires after 30 days. */
export interface DeletedStoryMessage {
  /** Same as the original message id. */
  id: EntityId;
  storyId: EntityId;
  deletedAt: Timestamp;
  message: StoryMessage;
}

export interface StoryMessage {
  id: EntityId;
  storyId: EntityId;
  role: StoryMessageRole;
  content: string;
  timestamp: Timestamp;
  speakerName?: string;
  speakerType?: StoryMessageSpeakerType;
  speakerAttribution?: StorySpeakerAttributionAudit;
  directorIntent?: DirectorIntent;
  authorDirective?: StoryAuthorDirective;
  chapterBoundary?: {
    kind: "start" | "end";
    label: string;
  };
  guidedChapterSetup?: {
    overallDirection?: string;
    chapterLabel: string;
    chapterOverview: string;
    scenesPerChapter: number;
    scenes: Array<{
      label: string;
      overview: string;
    }>;
    entry?: "story_history" | "workspace";
    generatedAt: Timestamp;
    jobId?: EntityId;
  };
  editedAt?: Timestamp;
  regeneratedAt?: Timestamp;
  revision?: number;
  /** Experimental dice: the roll for a risky attempt made in this (player) turn. Kept on regenerate. */
  roll?: StoryRoll;
}

export type StoryRollOutcome = "hit" | "mixed" | "miss";

export interface StoryRoll {
  /** What was tried: "Clone the Comet's key fob". */
  attempt: string;
  dice: [number, number];
  /** -2..+2, from the character's skills and the situation. */
  modifier: number;
  reason?: string;
  /** Taken off for high police heat when the police could notice. */
  heatPenalty?: number;
  total: number;
  outcome: StoryRollOutcome;
  /** Lyra pressed the dice button. */
  forced?: boolean;
  rolledAt: Timestamp;
  /** RPG: where the bonus came from (Strength +2, Athletics +1, Exhausted −1). */
  bonuses?: Array<{ label: string; amount: number }>;
  /** RPG: how much a failure hurts, and what it cost (set by the roll, not the AI). */
  danger?: "none" | "light" | "heavy" | "severe";
  damage?: { amount: number; armour: number };
}

export interface StoryHeatEntry {
  from: number;
  to: number;
  reason: string;
  source: "story" | "manual";
  /** The reply that caused it ("story" changes are undone if it's deleted or regenerated). */
  messageId?: EntityId;
  at: Timestamp;
  undoneAt?: Timestamp;
}

/** Experimental police heat: a 0–5 wanted level. */
export interface StoryHeatState {
  level: number;
  history: StoryHeatEntry[];
  /** replyId -> content hash of replies already checked for heat. */
  processed: Record<EntityId, string>;
}

/** Legacy storage shapes, retained for non-destructive migration and backup compatibility. */
export interface MetaChatConversation {
  id: EntityId;
  title: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface StoryMetaMessage {
  id: EntityId;
  storyId: EntityId;
  role: StoryMessageRole;
  content: string;
  timestamp: Timestamp;
  jobId?: EntityId;
  referenceSnapshot?: MetaChatReference[];
}

export interface MetaChatReference {
  id: EntityId;
  kind: MetaChatReferenceKind;
  label: string;
}

export interface StoryChapter {
  id: EntityId;
  storyId: EntityId;
  label: string;
  endsAtMessageId: EntityId;
  endsAtIndex: number;
  createdAt: Timestamp;
  summary?: string;
}

export type AIModelRole = "story" | "metachat" | "creation" | "indexing";

/** Gemini reasoning depth. "auto" keeps StoryEngine's per-task defaults. */
export type ThinkingLevelPreference = "auto" | "minimal" | "low" | "medium" | "high";

export type IndexingCadence =
  | "every_message"
  | "every_5_messages"
  | "every_10_messages"
  | "every_15_messages"
  | "every_20_messages"
  | "every_chapter";

export interface AISettings {
  id: "ai-settings";
  activeProviderType: AIProviderType;
  apiKeys: Partial<Record<AIProviderType, string>>;
  /** Story generation, Director, Continue, guided chapters, Story History */
  defaultModels: Partial<Record<AIProviderType, string>>;
  /** MetaChat only */
  metachatModels?: Partial<Record<AIProviderType, string>>;
  indexingModels?: Partial<Record<AIProviderType, string>>;
  /** Character/universe generation and related creation tools */
  creationModels?: Partial<Record<AIProviderType, string>>;
  indexingCadence?: IndexingCadence;
  /** Gemini thinking level for story generation and MetaChat; stories can override it. */
  thinkingLevel?: ThinkingLevelPreference;
  /** Max simultaneous long-running background tasks. */
  maxConcurrentBackgroundTasks?: MaxConcurrentBackgroundTasks;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface StoryAIConfig {
  id: EntityId;
  storyId: EntityId;
  providerType: AIProviderType;
  model?: string;
  /** Unset inherits the global thinking level from Settings. */
  thinkingLevel?: ThinkingLevelPreference;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface UniverseImport {
  id: EntityId;
  universeId: EntityId;
  sourceUrl: string;
  sourceLabel?: string;
  title: string;
  importedText: string;
  importedAt: Timestamp;
}

export interface StoryUiState {
  id: EntityId;
  storyId: EntityId;
  metaChatDraft?: string;
  metaChatReferences?: MetaChatReference[];
  updatedAt: Timestamp;
}

export type BackgroundJobStepStatus = "pending" | "running" | "done" | "failed";

export interface BackgroundJobStep {
	id: string;
	label: string;
	status: BackgroundJobStepStatus;
}

export interface BackgroundJob {
  id: EntityId;
  type: BackgroundJobType;
  storyId?: EntityId;
  createdAt: Timestamp;
  startedAt?: Timestamp;
  finishedAt?: Timestamp;
  status: BackgroundJobStatus;
  progress?: {
    current: number;
    total: number;
    label?: string;
    steps?: BackgroundJobStep[];
  };
  error?: string;
  dedupeKey?: string;
  /** Lower values run first among queued background tasks. */
  queueOrder?: number;
  payload?: {
    trigger?: "manual" | "auto";
    incremental?: boolean;
    rebuild?: boolean;
    content?: string;
    metaChatUserMessageId?: EntityId;
    metaChatOpenOnComplete?: boolean;
    metaChatReferences?: MetaChatReference[];
    exportFormat?: ExportFormat;
    guidedEntry?: "story_history" | "workspace";
    guidedPlan?: {
      overallDirection?: string;
      chapters: Array<{
        label: string;
        overview: string;
        scenesPerChapter: number;
      }>;
    };
  };
  result?: {
    messageId?: EntityId;
    notificationTitle?: string;
    notificationBody?: string;
    openMetaChat?: boolean;
  };
}

export interface StoryState {
  id: EntityId;
  storyId: EntityId;
  stateJson: string;
  updatedAt: Timestamp;
}

/** Legacy parse shape accepted only for permissive migration of old records. */
export type StoryStateCharacterState = any;
export type StorySceneSnapshotV2 = any;
export type StoryStateData = any;
export type StoryStateDataV2 = any;
export type IndexedEntity = any;
export type RelationshipIndexEntry = any;
export type StoryIndexesV2 = any;
export interface StorySummary {
  id: EntityId;
  storyId: EntityId;
  summary: string;
  generatedAt: Timestamp;
}

export interface StoryIndexChapterSummary {
  chapterId: EntityId;
  chapterLabel: string;
  /** Set when this summary originated in an inherited ancestor story. */
  originStoryId?: EntityId;
  originStoryTitle?: string;
  summary: string;
  sourceMessageIds: EntityId[];
  lastIndexedMessageId: EntityId;
  updatedAt: Timestamp;
}

export interface StoryIndexCharacter {
  id: EntityId;
  canonicalName: string;
  aliases: string[];
  /** Current story-established pronouns. Optional for indexes created before identity-state tracking. */
  pronouns?: string;
  description: string;
  status: string;
  developments: string[];
  provenance: EntityId[];
  updatedAt: Timestamp;
}

export interface StoryIndexRelationship {
  /** Nicknames Lyra added by hand; kept through re-indexing and rebuilds. */
  manualNicknames?: string[];
  /** Nicknames Lyra deleted; the indexer won't add them back. */
  removedNicknames?: string[];
  id: EntityId;
  characterIdA: EntityId;
  characterIdB: EntityId;
  nature: string;
  state: string;
  /** What they call each other, one line each: 'Jake calls Amy "Ames"'. */
  nicknames?: string[];
  developments: string[];
  provenance: EntityId[];
  updatedAt: Timestamp;
}

/**
 * A place the story has established: a home, workplace, hangout or recurring setting.
 * Story-established places outrank universe/show canon (e.g. a family that lives in a
 * brownstone in this story, even though the show had them in an apartment).
 */
export interface StoryIndexLocation {
  id: EntityId;
  name: string;
  aliases: string[];
  /** Short kind label, e.g. "home", "workplace", "school", "hangout". */
  kind?: string;
  description: string;
  /** Who lives at, owns, works at or regularly uses the place, and how. */
  associations: string[];
  /** "current" for places still in use; "former" once the story moves on (a move, a sale). */
  status: "current" | "former";
  developments: string[];
  provenance: EntityId[];
  /** True when Lyra added or edited the entry by hand; the indexer won't overwrite its text. */
  pinned?: boolean;
  /** Rooms and areas inside the place (the kitchen, Jamie's bedroom, the cafeteria, the parking lot). */
  rooms?: StoryIndexRoom[];
  /** Lyra locked the room layout: a full rebuild keeps exactly these rooms (normal updates can still add). */
  roomsLocked?: boolean;
  /** Notable moments at the place that don't belong to any particular room. */
  moments?: string[];
  updatedAt: Timestamp;
}

/** A room or area inside a place, with whose it is and the notable moments that happened there. */
export interface StoryIndexRoom {
  id: EntityId;
  name: string;
  aliases: string[];
  description: string;
  /** Whose room it is, when it's someone's ("Jamie", "Jake and Amy"). */
  owner?: string;
  /** Notable things that happened here, oldest first. */
  moments: string[];
  /** Changes to the room itself: someone moved in or out, redecorated, repurposed. */
  developments: string[];
  provenance: EntityId[];
  pinned?: boolean;
  updatedAt: Timestamp;
}

/**
 * A belonging or object the story has established: a phone, a ring, a car, a medical device.
 * Same pin/edit behaviour as locations.
 */
export interface StoryIndexItem {
  id: EntityId;
  name: string;
  aliases: string[];
  /** Who it belongs to, in plain words ("Jamie", "the Peralta family"). */
  owner?: string;
  description: string;
  /** Where it is / who has it right now ("with Jamie", "lent to Mac", "in the brownstone's garage"). */
  whereabouts?: string;
  /** "current" while it's around; "gone" once lost, broken beyond use, used up, sold or given away for good. */
  status: "current" | "gone";
  developments: string[];
  provenance: EntityId[];
  pinned?: boolean;
  updatedAt: Timestamp;
}

/**
 * A recurring joke, catchphrase or comic register (e.g. Jake's tactical/cop-ops banter),
 * with whose bit it is. Used to stop one character's joke spreading to the whole cast.
 */
/**
 * A fact where who knows it matters: a secret, a surprise, a lie, something some
 * characters saw and others didn't.
 */
export interface StoryIndexKnowledge {
  id: EntityId;
  /** The fact itself: "Ellie faked being sick to dodge the diorama". */
  name: string;
  aliases: string[];
  knownBy: string[];
  unknownTo: string[];
  description: string;
  /** "secret" while some people don't know; "out" once it's common knowledge. */
  status: "secret" | "out";
  developments: string[];
  provenance: EntityId[];
  pinned?: boolean;
  updatedAt: Timestamp;
}

/** Unfinished business: a promise, plan, upcoming event, debt or unanswered question. */
export interface StoryIndexThread {
  id: EntityId;
  name: string;
  aliases: string[];
  /** "promise", "plan", "event", "debt", "question", "conflict"… */
  kind?: string;
  /** When it's due, if the story said ("next Tuesday", "after dinner"). */
  due?: string;
  /** Story Schedule: the day it's due, when the story gave a day or date. */
  dueOn?: StoryDueOn;
  involves: string[];
  description: string;
  status: "open" | "resolved";
  developments: string[];
  provenance: EntityId[];
  pinned?: boolean;
  updatedAt: Timestamp;
}

export type StoryRunningBitStatus = "keep" | "rest" | "noted" | "active" | "retired";

export interface StoryIndexRunningBit {
  id: EntityId;
  /** Short label: "Tactical/cop-ops banter". */
  name: string;
  aliases: string[];
  /** Whose bit it is (who started it / whose character it fits). */
  owner?: string;
  /** Other characters who have started using it. */
  spreadTo: string[];
  /** A few example phrases. */
  description: string;
  /**
   * - "keep": a signature gag worth keeping; the story uses it when a scene fits.
   * - "rest": spreading or stale; the story is told to rest it and keep it to its owner.
   * - "noted": recorded only, no instruction either way (until Lyra picks).
   * Indexes from 4.8.0 may still hold "active" (treated as rest) or "retired" (noted).
   */
  status: StoryRunningBitStatus;
  /**
   * "verbal": catchphrase/jargon/joke register. "situational": a recurring setup, cutaway or sight gag.
   * "topic": a story subject that keeps being the punchline (Mac failing physics); resting it eases off
   * the jokes, not the subject.
   */
  kind?: "verbal" | "situational" | "topic";
  /** How many chapters were indexed when it was rested automatically; the rest ends two chapters later. */
  restedAtChapter?: number;
  developments: string[];
  provenance: EntityId[];
  pinned?: boolean;
  updatedAt: Timestamp;
}

/** Experimental per-story systems, each off unless switched on. */
export interface StoryExperiments {
  dice?: boolean;
  heat?: boolean;
  /** Story Schedule: the narrative day/date, scheduled payments, due threads and bets. */
  schedule?: boolean;
  /** RPG: attributes, skills, levels and XP for the party (feeds the dice). */
  sheet?: boolean;
  /** RPG: health, stamina, magicka and other resources for the party. */
  resources?: boolean;
  /** RPG: the party's inventory (quantities, equipped, containers). */
  inventory?: boolean;
  bets?: boolean;
  scoreboards?: boolean;
  health?: boolean;
  phone?: boolean;
}

/** A real wager with agreed stakes. */
export interface StoryIndexBet {
  id: EntityId;
  /** What was bet on: "Whether Mac can eat five hot dogs". */
  name: string;
  aliases: string[];
  /** Everyone in on it. */
  parties: string[];
  /** The agreed stakes in plain words: "$5", "a week of washing up". */
  stakes: string;
  /** Money stake per loser, when the stake is money. */
  amount?: number;
  status: "open" | "settled" | "off";
  winner?: string;
  loser?: string;
  /** Settles itself when a scoreboard (by name) reaches settlePoints for the winner, or for anyone if no winner is set. */
  settleBoard?: string;
  settlePoints?: number;
  /** Story Schedule: the day it's decided. Reaching it flags the bet as due; it never picks a winner. */
  dueOn?: StoryDueOn;
  /** Pays again every settlePoints (5, 10, 15…) and stays open. */
  settleRepeat?: boolean;
  /** For repeating bets: how many lots have been reached (and paid) so far. */
  settledTimes?: number;
  description: string;
  developments: string[];
  provenance: EntityId[];
  pinned?: boolean;
  updatedAt: Timestamp;
}

/** A running tally: a recurring contest (Halloween Heist, game night) or a board Lyra made. */
export interface StoryIndexScoreboard {
  id: EntityId;
  name: string;
  aliases: string[];
  /** "contest" = found by StoryEngine; "custom" = made by hand. */
  kind: "contest" | "custom";
  /** What earns a point, for custom boards ("Every time Jake says 'noice'"). */
  rule?: string;
  scores: Array<{ name: string; points: number }>;
  /** Results, newest last: "Halloween Heist 2027: Amy won". */
  history: string[];
  developments: string[];
  provenance: EntityId[];
  pinned?: boolean;
  updatedAt: Timestamp;
}

export type StoryHealthKind = "condition" | "injury" | "illness" | "medication" | "appointment";

export interface StoryHealthReading {
  /** "112 mg/dL, steady", "SpO2 94%", "38.2°C". */
  value: string;
  /** When/what: "before lunch", "after the run". */
  note?: string;
  chapter?: string;
}

/** Someone's health: a condition, injury, illness, medication/supply or appointment. */
export interface StoryIndexHealth {
  id: EntityId;
  /** Whose it is. */
  person: string;
  name: string;
  aliases: string[];
  kind: StoryHealthKind;
  description: string;
  /** How it's managed (conditions, meds): "CGM and pump, carb counts at meals". */
  management?: string;
  /** RPG: while active, added to this person's rolls (Exhausted: −1). */
  rollModifier?: number;
  /** Linked belonging, by name (meds and supplies). */
  item?: string;
  /** Appointments: when. */
  due?: string;
  status: "active" | "resolved";
  readings: StoryHealthReading[];
  developments: string[];
  provenance: EntityId[];
  pinned?: boolean;
  updatedAt: Timestamp;
}

export interface StoryPhoneText {
  id: EntityId;
  from: string;
  text: string;
  chapter?: string;
  /** Sent from the phone drawer and not yet seen by the indexer. */
  sentByPlayer?: boolean;
  /** The transcript message it was sent in or read from; texts show in story order by it. */
  messageId?: EntityId;
  /** Its words appear in that message as written, so editing them out of it removes the text. */
  quoted?: boolean;
  /** The revision of that message it was read from; regenerating the message drops texts it no longer has. */
  messageRevision?: number;
}

/** A text conversation (one-to-one or group) and its messages. */
export interface StoryIndexPhoneChat {
  id: EntityId;
  /** Group name, or blank for a one-to-one chat. */
  name: string;
  aliases: string[];
  members: string[];
  isGroup: boolean;
  messages: StoryPhoneText[];
  developments: string[];
  provenance: EntityId[];
  pinned?: boolean;
  updatedAt: Timestamp;
}

export interface StoryIndex {
  id?: EntityId;
  storyId: EntityId;
  chapterSummaries: StoryIndexChapterSummary[];
  characters: StoryIndexCharacter[];
  relationships: StoryIndexRelationship[];
  /** Optional for indexes created before locations were tracked. */
  locations?: StoryIndexLocation[];
  /** Belongings and significant objects. Optional for older indexes. */
  items?: StoryIndexItem[];
  /** Recurring jokes/catchphrases and whose they are. Optional for older indexes. */
  runningBits?: StoryIndexRunningBit[];
  /** Who knows what. Optional for older indexes. */
  knowledge?: StoryIndexKnowledge[];
  /** Open threads: promises, plans, upcoming events. Optional for older indexes. */
  threads?: StoryIndexThread[];
  /** Experimental systems (see StoryExperiments). */
  bets?: StoryIndexBet[];
  scoreboards?: StoryIndexScoreboard[];
  health?: StoryIndexHealth[];
  phone?: StoryIndexPhoneChat[];
  lastIndexedMessageId?: EntityId;
  lastIndexedAt?: Timestamp;
  /** Renamed characters whose pronouns have had their one-off sweep: character id -> the name it was done for. */
  identityTidied?: Record<EntityId, string>;
  indexedMessageCount: number;
  /** Immediate parent whose index seeded this story, when created as a sequel. */
  inheritedFromStoryId?: EntityId;
  inheritedAt?: Timestamp;
  updatedAt: Timestamp;
}

export interface DeveloperBug {
  id: EntityId;
  title: string;
  status: DeveloperBugStatus;
  reportedAt: Timestamp;
  description: string;
  reproductionSteps: string;
  expectedBehaviour: string;
  actualBehaviour: string;
  notes: string;
  updatedAt: Timestamp;
}

export interface DeveloperFeatureRequest {
  id: EntityId;
  title: string;
  priority: DeveloperFeaturePriority;
  description: string;
  notes: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface DeveloperTestingNote {
  id: EntityId;
  title: string;
  content: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface UniverseDraft {
  name: string;
  description: string;
  wikiUrl: string;
  wikiUrls?: UniverseWikiSource[];
  mode?: "referenced" | "custom";
  concept?: string;
  genreTheme?: string;
  tone?: string;
  universeBlueprint?: string;
  notes?: string;
}

export interface PlayerCharacterDraft {
  name: string;
  aliases?: string[];
  knownTies?: string[];
  linkedCharacterIds?: EntityId[];
  age: string;
  gender: string;
  species: string;
  pronouns: string;
  characterConcept?: string;
  appearance: string;
  personality: string;
  speechStyle?: string;
  background: string;
  goals?: string;
  notes: string;
  universeId: EntityId;
  universeIds?: EntityId[];
  scope?: "library" | "story";
  storyId?: EntityId;
  /** Edited variant tag; omitted by callers that do not edit it. */
  variantTag?: string;
}

export interface StoryDraft {
  title: string;
  universeId: EntityId;
  universeIds?: EntityId[];
  playerCharacterId: EntityId;
  isArchived?: boolean;
  isFavorite?: boolean;
  adultContentMode?: StoryAdultContentMode;
  /** Legacy compatibility flag. Prefer adultContentMode for new writes. */
  matureFictionMode?: boolean;
  accentThemeKey?: string;
  accentThemeCustom?: string;
  /** This story's own skin (see app/theming/skins.ts); absent = follow the app skin. */
  skinKey?: string;
  /** Audiobook voices for this story (engine, cast or narrator, chosen voices). No keys. */
  audiobook?: import("../lib/audiobook/script").StoryAudiobookSettings;
  /** Experimental systems switched on for this story (bets, scoreboards, health, phone). */
  experiments?: StoryExperiments;
  openingPrompt?: string;
  currentSummary: string;
  autoIndexMode?: "disabled" | "messages" | "chapter";
  autoIndexInterval?: 5 | 10 | 15 | 20 | "disabled";
  indexingCadence?: IndexingCadence;
  importedCharacterIds?: EntityId[];
  guidedStoryHistory?: {
    enabled: boolean;
    overallDirection?: string;
    chapterCount?: number;
    chapters?: Array<{
      label?: string;
      overview: string;
      scenesPerChapter: number;
    }>;
  };
}

export interface StoryMessageDraft {
  storyId: EntityId;
  role: StoryMessageRole;
  content: string;
  speakerName?: string;
  speakerType?: StoryMessageSpeakerType;
  directorIntent?: DirectorIntent;
  authorDirective?: StoryAuthorDirective;
  editedAt?: Timestamp;
  regeneratedAt?: Timestamp;
  revision?: number;
}

export interface DeveloperBugDraft {
  id: string;
  title: string;
  status: DeveloperBugStatus;
  description: string;
  reproductionSteps: string;
  expectedBehaviour: string;
  actualBehaviour: string;
  notes: string;
}

export interface DeveloperFeatureRequestDraft {
  id: string;
  title: string;
  priority: DeveloperFeaturePriority;
  description: string;
  notes: string;
}

export interface DeveloperTestingNoteDraft {
  id: string;
  title: string;
  content: string;
}

export interface StorageStatus {
  driver: "IndexedDB";
  ready: boolean;
  universesCount: number;
  playerCharactersCount: number;
  storiesCount: number;
  messagesCount: number;
  totalRecords: number;
  errorMessage?: string;
}

export interface StoryExportBundle {
  exportedAt: Timestamp;
  story: Story;
  universe: Universe;
  playerCharacter: PlayerCharacter;
  messages: StoryMessage[];
  storyState?: StoryState;
  chapters?: StoryChapter[];
  storyIndex?: StoryIndex;
}

export interface UniverseExportBundleV1 {
  exportVersion: 1;
  exportedAt: Timestamp;
  type: "universe" | "universe_pack";
  packVersion?: number;
  universe: Universe;
  universeImports: UniverseImport[];
}

export interface UniversePackSnapshotV1 {
  snapshotVersion: 1;
  exportedAt: Timestamp;
  packVersion: number;
  universe: Universe;
  universeImports: UniverseImport[];
}

export interface PlayerCharacterExportBundleV1 {
  exportVersion: 1;
  exportedAt: Timestamp;
  type: "playerCharacter";
  playerCharacter: PlayerCharacter;
}

export interface GuardedDeleteResult {
  ok: boolean;
  reason?: string;
}

/** A reusable Quick Setup: places, belongings, money, start day and RPG party, saved by name. */
export interface SetupTemplate {
  id: EntityId;
  name: string;
  description?: string;
  setup: import("../lib/storyQuickSetup").QuickSetupDraft;
  /** Saved from a story: which one, and whether from its starting setup or how it stood then. */
  source?: { storyId: EntityId; storyTitle: string; kind: "start" | "current" };
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export type StoryEngineBackupV1 = {
  backupVersion: 1;
  exportedAt: Timestamp;
  data: {
    universes: Universe[];
    playerCharacters: PlayerCharacter[];
    stories: Story[];
    messages: StoryMessage[];
    universeImports: UniverseImport[];
    storySummaries?: StorySummary[];
    storyStates: StoryState[];
    storyAiConfigs: StoryAIConfig[];
    storyUiStates?: StoryUiState[];
    storyIndexes?: StoryIndex[];
    setupTemplates?: SetupTemplate[];
    metaChatThreads?: import("../features/metachat/types").Conversation[];
    metaChatConversations?: MetaChatConversation[];
    storyMetaMessages?: StoryMetaMessage[];
    aiSettings: (Omit<AISettings, "apiKeys"> & { apiKeys?: Partial<Record<AIProviderType, string>> }) | null;
  };
  uiPrefs: {
    rightSidebarCollapsed: boolean;
    readerMode: boolean;
    showChrome: boolean;
    textSize: "sm" | "md" | "lg" | "xl";
  };
};

export type StoryEngineBackup = StoryEngineBackupV1;
