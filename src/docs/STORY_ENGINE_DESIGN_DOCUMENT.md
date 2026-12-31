# Story Engine — Technical Architecture & Design Document (TAD)

**Document version:** 2.0  
**Application version:** 4.29.5  
**Last updated:** 2026-12-15  
**Repository:** StoryGenerator (package name: `story-engine`)  
**Canonical path:** `src/docs/STORY_ENGINE_DESIGN_DOCUMENT.md`

---

## Document purpose

This is the **single authoritative design reference** for Story Engine. It is written for:

- Developers onboarding to the codebase
- Architects evaluating extensions or integrations
- Power users who want a complete mental model of how the app works
- AI assistants connected through the AI connection (`get_design_document`)
- Future maintainers deciding where new features belong

It describes the system **as implemented** at v4.17.4, not aspirational features. Version 2.0 of this document replaces v1.0 (written at app v3.5.0): RP Mode, Gemini text-to-speech, the Media Library and the AI Document Generator have been removed from the app and from this document, and the Story Index, cloud sync, the Vault, the AI connection, reading mode, skins and the experimental story systems have been added. [Appendix E](#appendix-e-removed-features) records what was removed and when.

---

## Table of contents

1. [Executive summary](#1-executive-summary)
2. [Product vision and design philosophy](#2-product-vision-and-design-philosophy)
3. [System context](#3-system-context)
4. [High-level architecture](#4-high-level-architecture)
5. [Technology stack](#5-technology-stack)
6. [Application bootstrap and shell](#6-application-bootstrap-and-shell)
7. [Routing and pages](#7-routing-and-pages)
8. [State management and providers](#8-state-management-and-providers)
9. [Data persistence](#9-data-persistence)
10. [Domain model](#10-domain-model)
11. [Story generation pipeline](#11-story-generation-pipeline)
12. [Story text format and processing](#12-story-text-format-and-processing)
13. [Director, Continue, and Author directives](#13-director-continue-and-author-directives)
14. [Validation, sanitization, and rewrite loop](#14-validation-sanitization-and-rewrite-loop)
15. [The Story Index (long-term memory)](#15-the-story-index-long-term-memory)
16. [Experimental story systems](#16-experimental-story-systems)
17. [Guided chapter generation](#17-guided-chapter-generation)
18. [MetaChat](#18-metachat)
19. [Reading mode, the book and audiobooks](#19-reading-mode-the-book-and-audiobooks)
20. [Skins, theming and accessibility](#20-skins-theming-and-accessibility)
21. [Cloud: sync, backups and the Vault](#21-cloud-sync-backups-and-the-vault)
22. [The AI connection (MCP)](#22-the-ai-connection-mcp)
23. [Import, export and local backup](#23-import-export-and-local-backup)
24. [Settings and configuration](#24-settings-and-configuration)
25. [PWA and mobile (Capacitor)](#25-pwa-and-mobile-capacitor)
26. [Background jobs and task queue](#26-background-jobs-and-task-queue)
27. [Security, privacy and content policy](#27-security-privacy-and-content-policy)
28. [Testing strategy](#28-testing-strategy)
29. [Build, deployment and release](#29-build-deployment-and-release)
30. [File structure reference](#30-file-structure-reference)
31. [Key modules quick reference](#31-key-modules-quick-reference)
32. [Extension points and conventions](#32-extension-points-and-conventions)
33. [Glossary](#33-glossary)
34. [Appendix A: IndexedDB schema detail](#appendix-a-indexeddb-schema-detail)
35. [Appendix B: Background job types](#appendix-b-background-job-types)
36. [Appendix C: Story message speaker types](#appendix-c-story-message-speaker-types)
37. [Appendix D: Export format matrix](#appendix-d-export-format-matrix)
38. [Appendix E: Removed features](#appendix-e-removed-features)

---

## 1. Executive summary

**Story Engine** is a local-first, single-user **collaborative storytelling** application. A player creates **Universes** (canon containers), **Player Characters** (character sheets) and **Stories** (play sessions). The AI writes the world, the other characters and the narration while enforcing strict **player authorship**: the player owns their character's thoughts, words and voluntary actions.

All story data lives on-device in **IndexedDB**. The app works with no server of its own: AI calls go straight from the browser to the provider the player chose, with the player's own key. An **optional, self-hosted Cloudflare Worker** adds cross-device sync (D1), cloud backups, an archive called the Vault and audiobook storage (R2), and an **AI connection (MCP)** that lets ChatGPT or Claude read the library. The app ships as a **Progressive Web App** and an **Android Capacitor** wrapper.

### What makes Story Engine distinctive

| Concern | Story Engine approach |
|---------|----------------------|
| Player agency | Post-generation validation blocks the AI from writing the player's actions or dialogue |
| Canon | Transcript, character sheets and universe imports are authoritative |
| Memory | The **Story Index**: chapter summaries, characters, relationships, places and rooms, belongings, running bits, who-knows-what and open threads, kept up to date as the story runs |
| Format | Screenplay-style transcript with speaker labels, `*action*` beats and quoted dialogue |
| Director mode | Out-of-character staging notes drive the scene without appearing in the prose |
| Optional systems | Per-story experiments: money, bets, scoreboards, health, a phone, dice and police heat, all off by default |
| Reading | Reading mode as a typeset book with page turns, plus ElevenLabs audiobooks |
| Multi-device | Optional self-hosted sync, backups, Vault and an AI connection on Cloudflare |
| Long sessions | Background job queue, streaming with visible rewrite attempts, automatic indexing |

---

## 2. Product vision and design philosophy

### 2.1 Core narrative contract

1. **The player authors their character.** The AI never narrates the player character's inner thoughts, voluntary actions or spoken dialogue, except where a Director note stages them.
2. **The user is the author.** Whatever they explicitly establish, about anyone or anything, is canon the moment they write it ([section 13.4](#134-narrative-authority)). The AI owns only what they leave open: other characters, consequences, environment and scene progression.
3. **The transcript is truth,** below the author's own direction. The message history is the canonical record. Everything derived from it (the Story Index, money, heat, the phone) follows the transcript: deleting or regenerating a reply undoes what it caused.
4. **The character sheet is authoritative** for identity: name, aliases, age, gender, pronouns, species, background. The AI must not contradict it or infer pronouns from stereotypes.
5. **It is a storytelling tool, not a game.** Optional systems add stakes and texture but never take the story away from the writer. Every system can be switched off per story; dice can be skipped per turn; a roll keeps the writer's intent even when it fails.

### 2.2 Engineering principles

| Principle | Implementation |
|-----------|----------------|
| Local-first | IndexedDB is the primary store; the app is fully usable with no backend |
| Bring your own key | AI calls go from the browser to the chosen provider; keys never leave the device or reach the cloud |
| Optional cloud | Sync, backups, Vault and the AI connection run on the owner's own Worker, behind one sync key |
| Thin repository | `repository.ts` centralises persistence; pages consume providers |
| Provider orchestration | `StoryEngineProvider` is the domain brain |
| Safety rails | Sanitisation, validation and rewrite loops on every assistant turn |
| Stream as source of truth | The live stream is shown during generation; good streams are saved |
| Cheap by default | Extra AI calls (money, phone, dice, heat) are gated by quick word checks, so most replies cost nothing extra |
| Hand edits win | Anything the player adds or edits in the Story Index is pinned and survives re-indexing |
| Maintainability | Plain React + TypeScript; minimal abstraction layers |

### 2.3 Content modes

Each story has an `adultContentMode`:

| Mode | Behaviour |
|------|-----------|
| `standard` | Default safety behaviour |
| `mature_non_graphic` | Crime, combat, trauma and recovery are treated as legitimate narrative material, written non-graphically |
| `explicit_consensual_adults` | Explicit content between consenting adults, where the provider allows it (not supported with Anthropic) |

The same policy block is shared across generation, indexing and MetaChat (`matureFictionPolicy.ts`). `matureFictionMode` is a legacy flag kept for compatibility.

---

## 3. System context

```mermaid
flowchart LR
  User[Player]
  App[Story Engine PWA / Android]
  IDB[(IndexedDB)]
  LS[(localStorage)]
  AI[AI providers]
  EL[ElevenLabs]
  Wiki[Wiki pages via allorigins]
  Worker[Owner's Cloudflare Worker]
  D1[(D1: sync)]
  R2[(R2: backups, Vault, audio)]
  MCP[ChatGPT / Claude]

  User <--> App
  App <--> IDB
  App <--> LS
  App <-->|HTTPS, player's key| AI
  App <-->|HTTPS, player's key| EL
  App -->|HTTPS| Wiki
  App <-->|sync key| Worker
  Worker <--> D1
  Worker <--> R2
  MCP <-->|private link| Worker
```

**External dependencies:**

- **AI providers:** Google Gemini and Anthropic are shown in the UI; OpenAI and OpenRouter remain supported in code and saved configs (`providerConfig.ts`).
- **ElevenLabs** (optional): audiobook voices, using the player's own key, stored only on the device.
- **allorigins.win:** a public CORS proxy used to fetch wiki pages for universe imports.
- **The owner's Cloudflare Worker** (optional): serves the built app and provides `/api/*` (sync, backups, Vault, audio, AI connection link) and `/mcp` (the AI connection).

---

## 4. High-level architecture

```mermaid
flowchart TB
  subgraph UI["Presentation"]
    Pages[Pages /src/pages]
    Components[Components /src/components]
    Shell[V2Shell + drawers]
  end

  subgraph State["Application state"]
    SEP[StoryEngineProvider]
    Meta[MetaChatProvider]
    Theme[ThemeProvider]
    CL[ChangelogProvider]
    Sched[CloudSyncScheduler + CharacterTagScheduler]
  end

  subgraph Domain["Domain logic /src/lib"]
    Repo[repository.ts + idb.ts]
    AI[ai/*]
    ST[storyText/*]
    Index[storyIndexManager + storyIndexingPipeline]
    Sys[storyMoney / storySystems / storyDice]
    Book[book/* + audiobook/*]
    Sync[sync/* + vault.ts]
  end

  subgraph Device["Device storage"]
    IDB[(IndexedDB v15)]
    LS[(localStorage)]
  end

  subgraph Cloud["Optional: Cloudflare Worker /worker"]
    API[api.ts]
    MCPep[mcp/*]
  end

  Pages --> SEP
  Shell --> SEP
  SEP --> Repo
  SEP --> AI
  SEP --> Index
  SEP --> Sys
  AI --> ST
  Repo --> IDB
  Theme --> LS
  Sched --> Sync
  Sync --> API
  MCPep --> API
```

### Layer responsibilities

| Layer | Responsibility |
|-------|----------------|
| **Pages** | Route-level composition; wire providers to feature UI |
| **Components** | Reusable UI: workspace, Story State, drawers, book, settings, Vault |
| **Providers** | Load and cache entities, orchestrate AI, jobs, money/phone/heat syncs |
| **lib/** | Pure domain logic: parsing, validation, indexing, systems, export, sync |
| **types/** | Shared TypeScript contracts (`models.ts`) |
| **idb + repository** | Schema, migrations, CRUD, bundle import/export, sync outbox |
| **worker/** | Cloudflare Worker: static app, private API, AI connection |

---

## 5. Technology stack

| Category | Technology | Version (approx.) |
|----------|------------|-------------------|
| UI | React | 18.3 |
| Language | TypeScript | 5.6 |
| Routing | React Router DOM | 6.28 |
| Build | Vite | 5.4 |
| CSS | Tailwind CSS | 3.4 |
| Testing | Vitest | 4.1 |
| End-to-end | Playwright | (e2e/) |
| PWA | vite-plugin-pwa + Workbox | 1.3 |
| Mobile | Capacitor | 8.3 |
| PDF | jsPDF | 4.2 |
| Markdown | marked + DOMPurify | 18.0 / 3.4 |
| Compression | fflate | 0.8 |
| Hosting and cloud | Cloudflare Workers, D1, R2 | — |

**Not used:** Redux, Zustand, Next.js, GraphQL, user accounts.

---

## 6. Application bootstrap and shell

### 6.1 Entry chain

```
index.html
  → src/main.tsx
      → registerPwaServiceWorker()   // skipped on Capacitor native
      → <App />
```

### 6.2 Provider nesting (`src/app/App.tsx`)

Outermost to innermost:

1. `ThemeProvider`: accent themes and skins
2. `StoryEngineProvider`: all domain data and AI orchestration
3. `CloudSyncScheduler`: runs cloud sync every minute and when the app becomes visible (only when sync is set up)
4. `CharacterTagScheduler`: background tagging of same-named character sheets
5. `MetaChatProvider`: the independent MetaChat subsystem
6. `ChangelogProvider`: welcome and version changelog modals
7. `AppBootstrap`: splash screen, then `RouterProvider`

### 6.3 AppBootstrap (`src/app/bootstrap/AppBootstrap.tsx`)

- Waits for `StoryEngineProvider.loading === false`
- Shows `LaunchSplash` (respects `prefers-reduced-motion`)
- Mounts the router after data load

### 6.4 V2Shell (`src/app/layout/V2Shell.tsx`)

The responsive application chrome:

- Left sidebar navigation and mobile nav overlay
- Right contextual sidebar
- Library search overlay (`LibrarySearchContext`)
- PWA install and update banners
- Background tasks button and job notices
- Story settings drawer (`StorySettingsDrawer.tsx`)
- `UiPrefsContext` provider (reader mode, text size, chrome visibility)

---

## 7. Routing and pages

**Router:** `src/app/router.tsx`. All routes render inside `V2Shell`.

| Path | Page | Primary responsibility |
|------|------|------------------------|
| `/` | `HomePage` | Dashboard: recent stories, library at a glance |
| `/metachat` | `MetaChatPage` | Out-of-canon conversation about the library |
| `/stories` | `StoriesPage` | Story list with archive and favourites |
| `/stories/new` | `StoryCreatePage` | New story, sequel mode, guided history option, quick setup |
| `/stories/:storyId` | `StoryWorkspacePage` | **Core UX:** transcript or book, composer, streaming, Story State, bottom bar |
| `/player-characters` | `PlayerCharactersPage` | Character library |
| `/player-characters/new` | `PlayerCharacterFormPage` | Create a sheet, with AI fill |
| `/player-characters/:characterId` | `PlayerCharacterDetailPage` | Read-only sheet |
| `/player-characters/:characterId/edit` | `PlayerCharacterFormPage` | Edit a sheet |
| `/universes` | `UniversesPage` | Universe library |
| `/universes/new` | `UniverseFormPage` | Create a universe |
| `/universes/import` | `UniverseFormPage` | Import a universe pack |
| `/universes/:universeId` | `UniverseDetailPage` | Universe detail and linked stories |
| `/universes/:universeId/edit` | `UniverseFormPage` | Edit a universe |
| `/settings` | `SettingsPage` | Theme, AI, data, storage, tutorial |
| `/vault` | `VaultPage` | Stories and sheets archived to the cloud |
| `/developer-notes/*` | Developer notes | Bugs, feature requests, testing notes, export |
| `*` | `NotFoundPage` | 404 |

### StoryWorkspacePage, the heart of the product

`src/pages/StoryWorkspacePage.tsx` coordinates:

- The transcript (default or skinned) and the bubble view (shows Director and Continue turns)
- Reading mode as a book (`StoryBook`)
- The composer: player turns, Director, Continue, Author directives, player assist, the dice button
- The streaming draft with its validation attempt counter
- The bottom bar: entry count, money, heat stars, phone, settings, Story State
- Drawers, portalled above the bottom bar: Story State (`StoryIndexDrawer`), money, phone
- Guided chapter generation and chapter navigation

---

## 8. State management and providers

### 8.1 StoryEngineProvider

**File:** `src/app/providers/StoryEngineProvider.tsx`

The central application brain. On mount it loads the IndexedDB entities into React state.

**Entity caches:** `universes`, `playerCharacters`, `stories`, `messages`, `chapters`, `storyIndexes`, `backgroundJobs`, `aiSettings`, developer notes.

**Major API surface (grouped):**

| Group | Examples |
|-------|----------|
| Entity CRUD | `createStory`, `updateStory`, `updatePlayerCharacter`, `deleteMessage`, `restoreDeletedMessage` |
| Chat | `sendChatMessage` (with `forceRoll` / `skipRoll`), `regenerateLastAssistantMessage`, `editAssistantMessage`, `selectAssistantMessageCandidate` |
| Story Index | `updateStoryIndex`, `fullReindexStory`, `clearStoryIndex`, `saveStoryIndexEntries` and per-section savers |
| Story systems | `updateStoryMoney`, `payStoryRecurring`, `syncStoryMoney`, `syncStoryPhone`, `syncStoryHeat`, `setStoryHeatLevel` |
| Background jobs | `queueGuidedChapterJob`, index jobs, export jobs |
| Lineage | sequels and branches |
| Vault | `vaultStories`, `vaultCharacters`, `restoreFromVault`, `deleteFromVault` |
| Generation helpers | player assist, character concept and sheet generation |

After a reply is saved, edited, regenerated, deleted or restored, the provider runs the follow-up syncs in the background: `syncStoryMoney`, `syncStoryPhone` and `syncStoryHeat` (each a no-op unless its system is switched on), and automatic indexing when the cadence says so.

### 8.2 ThemeProvider

**File:** `src/app/theming/ThemeContext.tsx`. Global accent theme and custom accent, per-story accent override, and the app skin (see [section 20](#20-skins-theming-and-accessibility)).

### 8.3 UiPrefsContext

**File:** `src/app/ui/UiPrefsContext.tsx` (provided by V2Shell).

| Preference | localStorage key |
|------------|------------------|
| Right sidebar collapsed | `story-engine:v2:right-collapsed` |
| Reader mode | `story-engine:v2:reader-mode` |
| Show chrome | `story-engine:v2:show-chrome` |
| Show archived stories | `story-engine:v2:show-archived-stories` |
| Text size | `story-engine:v2:text-size` |

### 8.4 ChangelogProvider

**File:** `src/app/versioning/ChangelogContext.tsx`. Auto-opens the welcome modal on first launch, shows missed versions on upgrade, tracks `story-engine:changelog:last-viewed`.

### 8.5 MetaChatProvider

**File:** `src/features/metachat/MetaChatProvider.tsx`. See [section 18](#18-metachat).

---

## 9. Data persistence

### 9.1 IndexedDB

**Database:** `story-engine-db`  
**Version:** 15  
**Schema file:** `src/lib/idb.ts`  
**Repository:** `src/lib/repository.ts`

See [Appendix A](#appendix-a-indexeddb-schema-detail) for the full store list. Writes to synced stores also record a change in `syncOutbox`, which cloud sync uploads (see [section 21](#21-cloud-sync-backups-and-the-vault)).

### 9.2 localStorage (non-entity)

| Key | Purpose |
|-----|---------|
| `story-engine:theme`, `story-engine:theme:customAccent` | Accent theme |
| `story-engine:skin`, `story-engine:skin:accent` | App skin |
| `story-engine:v2:*` | UI preferences |
| `story-engine:changelog:last-viewed`, `story-engine:welcome:dismissed` | Changelog and welcome |
| `story-engine:backup:*` | Auto-backup schedule |
| `story-engine:sync:*` | Cloud sync key, device ID, cursor, status |
| `story-engine:mcp:lastLink` | The last AI connection link shown |
| `story-engine:elevenlabs:key`, `story-engine:elevenlabs:rates` | ElevenLabs key (device only) and learned credit rates |
| `story-engine:book:font-size`, `story-engine:book:place:<storyId>` | Reading mode size and saved place |
| `story-engine:pwa-*` | PWA install and update banners |

### 9.3 Repository pattern

`createIndexedDbStoryEngineRepository()` implements `StoryEngineRepository`:

- CRUD for all entity types
- Bundle import with deduplication
- `exportWorkspaceBackup()` / `importWorkspaceBackup()` (merge or replace)
- Cascade deletes for bulk operations
- Story vault records (`getStoryVaultRecords`) for archiving to the Vault

### 9.4 Deleted messages bin

Deleted transcript messages are kept in `deletedMessages` for 30 days and can be restored to their original place (`StoryDeletedMessagesBin.tsx`).

### 9.5 Auto-backup

**Files:** `src/lib/autoBackup.ts`, `autoBackupSchedule.ts`, `autoBackupStorage.ts`

- Scheduled JSON backups to the IndexedDB `autoBackups` store
- Android: written to the filesystem with a share prompt
- Uploaded to the cloud too when cloud backups are on (with AI settings and keys removed)

---

## 10. Domain model

**Primary types file:** `src/types/models.ts`

### 10.1 Universe ecosystem

| Type | Purpose |
|------|---------|
| `Universe` | Canon container: name, description, wiki URLs, mode (`referenced` or `custom`), blueprint fields |
| `UniverseImport` | Fetched wiki page text linked to a universe |
| `UniversePackSnapshotV1` | Frozen universe state bound to a story |
| `UniverseExportBundleV1` | Portable universe export |

### 10.2 Player character

| Field group | Fields |
|-------------|--------|
| Identity | `name`, `aliases`, `age`, `gender`, `pronouns`, `species` |
| Sheet | `characterConcept`, `appearance`, `personality`, `speechStyle`, `background`, `goals`, `notes` |
| Scope | `scope`: `library` (reusable) or `story` (single-story) |
| Links | `universeId`, `universeIds`, `linkedCharacterIds`, known ties |
| Variants | A short tag telling apart sheets that share a name ("Skipped a grade") |

**Generate character details** (`characterGenerator.ts`) sends one scope rule and a short guide for each written box being generated (`characterFieldGuide.ts`). **The concept picks the subjects:** the AI goes deeper on what it mentions and never starts a new one, so there are no hobbies, possessions, routines, jobs, school or past events unless the concept has them. **Depth without new facts:** instead of reading the concept's adjectives back, it works out what each is like in practice (how it shows, where it goes too far, how it differs with each person, what happens when they're upset). Background is as long as the concept gives it reason to be, and Notes is usually empty. Only basic looks may be made up. Whole sheets, single-box Regenerate, the AI connection and every provider use the same prompt. No example sentences: they got copied onto new sheets. Canon characters are only mentioned when they are in the concept, Known ties or linked sheets.

Sheets can be imported into a story as extra characters (`Story.importedCharacterIds`). The player's sheet, imported sheets and sheets they link to form the story's **setup context**, used by generation and by the indexer's starting cast.

### 10.3 Story

| Field | Purpose |
|-------|---------|
| `universeId`, `universeIds`, `playerCharacterId` | Required links |
| `importedCharacterIds` | Extra character sheets in this story |
| `parentStoryId`, `lineageKind` | Sequel or branch lineage |
| `adultContentMode` | Content mode ([section 2.3](#23-content-modes)) |
| `indexingCadence`, `autoIndexMode`, `autoIndexInterval` | When the Story Index updates |
| `accentThemeKey`, `skinKey` | Per-story accent and skin |
| `audiobook` | Audiobook voice settings (no keys) |
| `money` | Money state ([section 16.1](#161-money)) |
| `experiments` | Switched-on systems: `dice`, `heat`, `bets`, `scoreboards`, `health`, `phone` |
| `heat` | Police heat state ([section 16.7](#167-heat)) |
| `isArchived`, `isFavorite` | Archive and favourite (favourites are protected from deletion) |

### 10.4 StoryMessage

The atomic unit of the transcript.

| Field | Purpose |
|-------|---------|
| `role` | `user`, `assistant` or `system` |
| `content` | Transcript text (screenplay format) |
| `speakerType` | See [Appendix C](#appendix-c-story-message-speaker-types) |
| `speakerName` | Display label |
| `directorIntent` | Parsed Director metadata (time skips, scene cuts, targets) |
| `authorDirective` | Canon / Secret / Reveal / Retcon |
| `chapterBoundary` | Chapter start or end marker |
| `guidedChapterSetup` | Embedded guided generation plan |
| `roll` | A dice roll made for this player turn ([section 16.6](#166-dice)) |
| `editedAt`, `regeneratedAt`, `revision` | Edit history |

### 10.5 Story Index

`StoryIndex` (one per story, keyed by `storyId`) is the long-term memory. See [section 15](#15-the-story-index-long-term-memory) for its sections and lifecycle.

### 10.6 AI configuration

| Type | Purpose |
|------|---------|
| `AISettings` | Global: active provider, keys, per-role models, max concurrent tasks |
| `StoryAIConfig` | Per-story override of provider and model |

**Model roles** (`src/lib/ai/models.ts`):

| Role | Used for |
|------|----------|
| `story` | Live generation, Director, Continue, guided chapters |
| `indexing` | The Story Index, and the small checks: money, phone, dice judging, heat |
| `metachat` | MetaChat |
| `creation` | Character and universe generation, titles |

### 10.7 Background jobs

`BackgroundJob`: typed async work with progress steps and a result for UI navigation. See [Appendix B](#appendix-b-background-job-types).

---

## 11. Story generation pipeline

### 11.1 End-to-end flow

```mermaid
sequenceDiagram
  participant User
  participant Workspace as StoryWorkspacePage
  participant SEP as StoryEngineProvider
  participant Judge as Dice judge (indexing model)
  participant Ctx as contextBuilder
  participant Prov as AI provider
  participant Val as transcriptSanitizer
  participant IDB as IndexedDB

  User->>Workspace: Submit composer text
  Workspace->>SEP: sendChatMessage(storyId, content, opts)
  SEP->>SEP: Parse speaker prefix, Director, Continue, Author, chapter markers
  SEP->>IDB: save the player turn
  opt dice on and the turn looks like an attempt (or forced)
    SEP->>Judge: risky? bonus? police matter?
    SEP->>IDB: save the roll on the turn
  end
  SEP->>Ctx: buildStoryChatContext()
  Ctx-->>SEP: system + timeline messages
  SEP->>Prov: stream chat completion
  Prov-->>Workspace: onChunk (live stream)
  SEP->>Val: validateAssistantTranscriptForSave()
  alt validation fails
    SEP->>Prov: targeted rewrite prompt
    Prov-->>Workspace: rewrite stream
  end
  SEP->>IDB: save StoryMessage
  SEP->>SEP: money, phone and heat syncs; auto-index if due
```

### 11.2 Input preprocessing

Before context assembly, `sendChatMessage` detects:

| Input type | Module | Effect |
|------------|--------|--------|
| Speaker prefix (`Jamie:`) | `extractSpeakerPrefix.ts` | Who the turn is from; the prefix is optional for the player |
| Director note | `directorMode.ts`, `directorSyntax.ts` | The author deciding what happens; hidden from prose |
| Continue | `continueMode.ts` | The AI continues the scene without a player turn |
| Author directive | `authorDirectives.ts` | Canon / Secret / Reveal / Retcon |
| Director intent | `directorIntent.ts` | Time skips and scene cuts, applied as temporal guidance |
| Chapter markers | `chapterDetection.ts` | Chapter start and end |
| Dice | `storyDice.ts` | Judge and roll for risky attempts ([section 16.6](#166-dice)) |
| Input safety | `storyInputSafety.ts` | Fictional-roleplay cue analysis |

### 11.3 Context assembly

**File:** `src/lib/ai/contextBuilder.ts`, `buildStoryChatContext()`

Assembles the system messages and timeline from:

1. Universe lore and imports (capped)
2. Player character identity (aliases, scene name, pronouns, sheet) and imported or linked sheets
3. Story Index memory (`buildDirectorIndexedMemory`): summaries, characters, relationships and nicknames, places and the rooms in recent scenes, belongings, running bits with rest nudges, who-knows-what, open threads
4. Recent messages (rolled turns carry a `[DICE for this turn: …]` line)
5. The content mode policy block
6. Author declarations, Director intent and temporal consequences
7. Story systems when switched on: money, the systems block (bets, scoreboards, health, recent texts), police heat, and the binding dice block with game-master guidance
8. Scene sizing (`sceneSizing.ts`) and Director syntax guidance

**Scene name resolution:** `resolvePlayerCharacterSceneName()` prefers an in-story name over the legal sheet name.

**Prompt size guard:** `narrativeQualityPrompt.test.ts` pins the size of the player-turn and Director-turn prompts so they can't grow by accident; deliberate growth raises the baseline with a comment.

### 11.4 AI providers

| File | Provider |
|------|----------|
| `geminiProvider.ts` | Google Gemini |
| `anthropicProvider.ts` | Anthropic: Haiku 5.5 (default), Sonnet 5.6 and 5.5, and older models. Sonnet 5.6 always thinks, so Minimal means low effort there; small output caps get extra room for thinking |
| `openaiProvider.ts` | OpenAI |
| `openrouterProvider.ts` | OpenRouter |

Factory: `src/lib/ai/providerFactory.ts`. UI visibility: `providerConfig.ts` (`VISIBLE_AI_PROVIDERS` = Gemini and Anthropic); the others remain usable from saved configs. Calls go directly from the browser to the provider.

### 11.5 Streaming policy

- **Stream is source of truth:** a good streamed response is saved rather than discarded for a hidden retry
- **Max attempts:** `STREAM_VALIDATION_MAX_ATTEMPTS = 10` (`streamValidationPolicy.ts`)
- **UI feedback:** the streaming panel shows "Attempt N/10"; rewrites stream visibly

### 11.6 Player assist

When the composer is empty and the story has scenes, **Generate Response** defaults to a Director note with full transcript context (`playerAssistContext.ts`, `playerAssist.ts`). A draft that starts with `Director:` stays a Director note.

### 11.7 After the reply

Each runs in the background after a reply is saved, edited, regenerated, deleted or restored, and does nothing unless its system is on:

| Sync | What it does |
|------|--------------|
| `syncStoryMoney` | Undoes money from changed or deleted replies, checks new replies that mention money, pays out settled money bets |
| `syncStoryPhone` | Removes texts whose message is gone or edited, then reads the newest exchange for texts (only if it mentions texting) |
| `syncStoryHeat` | Undoes heat from changed or deleted replies, then checks the newest reply (only if it mentions police or crime) |
| Auto-index | Updates the Story Index when the cadence says so |

---

## 12. Story text format and processing

### 12.1 Canonical transcript format

Story Engine uses a **screenplay-style transcript**:

```
Jake: *He leans in slightly, his voice dropping low.* "Did you get a look at his face?"

Narrator: *The squad watches as the man stands motionless in the centre of the room.*

Dr. Henderson: *He checks the chart.* "Pulse is coming down nicely."
```

**Rules:**

- Speaker label followed by a colon (or em dash)
- Action beats in `*asterisks*`, dialogue in `"double quotes"`
- Asterisks never mean emphasis. `stripDialogueEmphasis()` (`dialogueEmphasis.ts`) takes them off stressed words and titles inside speech, on new replies before they're checked and saved, whenever text is shown or exported, and in the history sent to the AI. An action left inside the quote marks by mistake keeps its asterisks
- Narrator blocks: prose with no speaker shown in the UI
- Director and Continue turns are hidden from the default transcript and the book; visible in the bubble view
- Every speaker gets a label that tells them apart: names with titles where known ("Officer Dan:", "Nurse Gwen:"), otherwise distinct labels ("Older officer:", "Paramedic 2:")

### 12.2 Processing pipeline modules

| Module | Path | Responsibility |
|--------|------|----------------|
| `parseSceneBlocks` | `storyText/parseSceneBlocks.ts` | Split transcript into speaker blocks; validate labels; rejoin split title labels |
| `parseActionSegments` | `storyText/parseActionSegments.ts` | Parse `*action*`, prose and `"dialogue"` segments |
| `storyStandardizer` | `storyText/storyStandardizer.ts` | Normalise assistant output to the transcript format |
| `transcriptSanitizer` | `storyText/transcriptSanitizer.ts` | Generation-time validation |
| `transcriptFormatRepair` | `storyText/transcriptFormatRepair.ts` | Repair new output before it is accepted (run-on speaker lines, orphan actions) |
| `transcriptRepairPipeline` | `storyText/transcriptRepairPipeline.ts` | Orders the repair passes |
| `speakerLabels` | `storyText/speakerLabels.ts` | Label normalisation, denylist, title abbreviations |
| `playerSceneName` | `storyText/playerSceneName.ts` | Player-authored in-story name and pronoun changes |
| `playerProtection` | `storyText/playerProtection.ts` | Player authorship violation detection |
| `directorSyntax` | `storyText/directorSyntax.ts` | Director beat syntax with the gist convention |
| `dialogueQuoteRegions` | `storyText/dialogueQuoteRegions.ts` | Quote-aware text processing |
| `clockTimeInProse` | `storyText/clockTimeInProse.ts` | Keeps clock times ("10:30") from being read as speaker labels |

### 12.3 Canonical transcript rendering

`StoryMessage.content` is the canonical saved text. The transcript and bubble views parse it structurally into narrator, speaker, action and dialogue blocks; rendering preserves its wording. Assistant validation runs on newly generated output only, never when rendering stored messages or saving a user edit. A manual edit replaces the canonical content and increments the message revision.

Consecutive blocks with the same label are merged into one bubble, which is why distinct labels for different people matter.

### 12.4 Speaker labels

`parseSceneBlocks.ts` rejects labels that are denylisted words (`He`, `The`, weather words), possessive pseudo-labels (`Jamie's:`), longer than four words, or continuations of narration.

`normalizeSceneSpeakerLabel()` shortens a plain full name to the first name ("Jake Peralta" → "Jake") but keeps titles, roles and descriptive labels whole ("Nurse Gwen", "Officer Dan", "Dr. Henderson", "Older officer", "Paramedic 2"). It runs both when a reply is saved and when it is shown.

Titles written with a full stop (`Dr`, `Mr`, `Mrs`, `Sgt`, `Det`, …, `TITLE_ABBREVIATIONS`) are never treated as sentence ends when splitting run-on lines, and `rejoinSplitTitleLabels()` repairs older replies that were split as "Dr.⏎Henderson:".

---

## 13. Director, Continue, and Author directives

### 13.1 Director mode

**Purpose:** the author says what happens, out of character; the AI writes the scene. What a note establishes is canon in itself, not only if the generated scene goes along with it.

**Syntax** (`directorSyntax.ts`):

```
Director: *beat description* ("approximate dialogue gist")
```

Director notes are hidden from the prose view and the book, and visible in the bubble view with edit and delete. With dice on, a Director note that stages a risky attempt is rolled like any other attempt.

### 13.2 Continue mode

The AI continues the current scene without a player turn (`continueMode.ts`). Hidden from the transcript like Director.

### 13.3 Author directives

| Directive | Effect |
|-----------|--------|
| Canon | Establishes a fact |
| Secret | Hidden from the AI until revealed |
| Reveal | Promotes a secret to active canon |
| Retcon | Overrides prior canon with an audit trail |

**Module:** `authorDirectives.ts`, merged into the story's runtime state (`storyRuntimeState.ts`) and shown to the AI as Author Declarations, built from the turns themselves so a new entry counts immediately. When one is the newest turn, it's sent as the author's entry, not as the player character's turn.

### 13.4 Narrative authority

**Module:** `src/lib/storyText/authorAuthority.ts`. Every generation path takes its wording from here, so prompts can't contradict each other.

Order of authority:

1. The author's newest explicit direction
2. Their earlier directions
3. Generated replies and story memory
4. Character sheets, NPC motives, show canon
5. Realism, law, medicine, procedure, and the model's own idea of a better story

- **Direction** is a Director note, a Canon or Retcon entry, or the narration (outside quotation marks) in a player turn. **Facts said aloud are true too,** however daft: nobody doubts them or shrinks them into a game or misunderstanding, unless the player character is clearly lying or joking. People can still object to the idea. Asking, arguing or claiming someone agreed leaves NPCs free, and "I try" leaves the result open. Only narration and notes count for the direction check and the standing list. The index follows the same rule.
- **Yes, and:** replies build on what the player established, in the mood they set, without undoing or blocking it. If the player says things are quiet or nothing is wrong, no new problem is added, however small, and nothing new has to happen.
- Anything undecided still belongs to the AI, including disagreement.
- **Where it's stated:** once at the top of Scene Direction (`AUTHOR_AUTHORITY_RULES`), beside the newest turn (`AUTHOR_TURN_REMINDER`), and in every retry and rewrite (`AUTHOR_RETRY_RULE`). All providers get the same text. (The only differences between providers' story prompts: Claude is told to carry on the story's narrative voice, where Gemini is told not to copy earlier replies, and to write fewer, fuller dialogue turns, where Gemini is told to keep answers short. It also judges each reply's length itself (`JUDGE_THE_LENGTH`), where Gemini gets a word target from `sceneSizing.ts`; guided chapters keep the target for both. It is told that people cope in their own way and usually only one shows it (`KEEP_THE_MOMENT`), and that people with nothing new to add stay silent (`CHOOSE_WHO_REACTS`); `keepVoice` in `storyProseGuidance.ts`.)
- **Settled by the Author:** `standingDirections()` lists up to 14 recent directions (3,600 characters) from the whole story, because only the last 30 entries are sent as transcript. It's derived from the turns, so deleting, editing or branching updates it. A directed mood or state ("he's not himself") lasts until the author changes it or the story earns the change. From ordinary turns only outcomes are kept.
- **The check:** only for a reply that *fights* a decision. It needs a decision-level direction (agrees, discharged, settled…, not staging like "Robert gets the key") in this turn or the last 6 entries, and pushback wording in the reply; without both, no AI call is made (`shouldCheckDirection`). Then one call to the indexing model must name a kind of fight (refuses, condition, obstacle, keeps arguing, reopens) and quote words that are really in the reply (`parseDirectionCheck`). Missing or different details never count. The reply is regenerated once (`MAX_DIRECTION_RETRIES`); after that, or if the check fails, it's let through.
- **Dice:** a roll decides the one attempt it was made for. Everything else the turn establishes stands.
- **The index:** the author's turns are labelled in the indexer's transcript, outrank generated replies as evidence, and close the threads and statuses they settle ([section 15.4](#154-what-the-indexer-is-told)).
- **Limits:** provider safety rules and player-character control still apply.

---

## 14. Validation, sanitization, and rewrite loop

### 14.1 Save-time validation stages

`validateAssistantTranscriptForSave()` (`transcriptSanitizer.ts`):

| Stage | Code | Trigger |
|-------|------|---------|
| Insubstantial | `insubstantial` | Text too short |
| Speaker attribution | `speaker_attribution` | Misattributed player-labelled content or repeated unlabelled dialogue |
| Format | `format` | `storyStandardizer` failures |
| Ownership | `ownership` | Player authorship violation |
| Hidden dialogue | `hidden_dialogue` | Dialogue without quotes |
| Scene state | `scene_state` | Re-narration of the player's scene. Needs at least 6 distinct words on each side, and only the first 2 attempts can be rejected for it |
| Direction | `direction` | Fights a decision the author made ([section 13.4](#134-narrative-authority)); checked last, by the indexing model, on well-formed replies only |

Story replies are checked with `keepStyleIssues`, so style alone never costs a regeneration: `hidden_dialogue` and `scene_state` don't reject, `format` only rejects when dialogue has lost its speaker, and `ownership` only rejects lines written as the player's own, not narration that mentions them.

Speaker-attribution failures expose content-free structured metadata (kind, line, block, speaker, evidence, confidence, reason).

### 14.2 Rewrite loop

Each provider response first runs deterministic normalisation, semantic speaker repair and validation to a local fixed point; local passes do not consume a provider attempt.

For rewriteable failures in `standard` and `mature_non_graphic` modes, `StoryEngineProvider` issues a stage-specific correction prompt, within a budget of 10 provider generations. `explicit_consensual_adults` never sends generated prose back for a rewrite (budget shown as 1/1); an unresolved draft is kept for recovery but not saved.

Outside explicit mode, a turn or reroll that Claude declines gets one retry that openly asks for a milder, non-graphic version (`tryGentlerClaudeRetry`). The author's words are sent unchanged; if Claude declines again, the original refusal is shown.

A confirmed Gemini prompt-level `PROHIBITED_CONTENT` refusal may trigger one separate mature non-graphic fallback, assembled from a constant continuation directive and the speaker-name registry only. It asks for a neutral transition beat and never retries or disguises the refused request.

Claude calls always stream, with no non-streaming fallback (the SDK refuses one at the story output cap). Dropped connections and mid-stream service errors are retryable, so `generateResponseWithRetry` handles them.

### 14.3 Ingestion sanitization

`sanitizeAssistantTranscript()` runs on save: strips reasoning preambles and echoes of the player's turn, fixes bare name headers, dialogue colons and action periods, normalises third-person actions, repairs unlabelled narration, and standardises the format.

### 14.4 Player protection

`getPlayerCharacterAuthorshipViolation()` (`playerProtection.ts`) detects the AI writing player dialogue, narrating the player's inner thoughts, or attributing actions to the player's speaker block.

---

## 15. The Story Index (long-term memory)

The Story Index replaced the older story-state memory in v4.0. It is one `StoryIndex` record per story, built by an indexing model reading the transcript chapter by chapter.

### 15.1 Sections

| Section | Type | What it holds |
|---------|------|---------------|
| Chapter summaries | `StoryIndexChapterSummary` | A detailed summary per chapter, scoped to that chapter only |
| Characters | `StoryIndexCharacter` | Name, aliases, pronouns, description, current status, developments |
| Relationships | `StoryIndexRelationship` | Nature, current state, developments, what they call each other (with hand-added and removed nicknames) |
| Places | `StoryIndexLocation` | Kind, who lives or works there, description, status, changes; **rooms** (`StoryIndexRoom`) with owner, moments and changes; an optional locked room layout |
| Belongings | `StoryIndexItem` | Owner, whereabouts, current or gone, developments |
| Running bits | `StoryIndexRunningBit` | Verbal, situational or topic jokes, whose they are, keep/rest status |
| Who knows what | `StoryIndexKnowledge` | Facts where knowing matters, known by and unknown to |
| Open threads | `StoryIndexThread` | Promises, plans, events, debts, deadlines; due only when stated; open or resolved |
| Experimental | bets, scoreboards, health, phone | See [section 16](#16-experimental-story-systems) |

### 15.2 Lifecycle

```mermaid
flowchart LR
  Messages[New messages] --> Group[Group by chapter]
  Group --> Prompt[buildIndexingPrompt]
  Prompt --> Model[Indexing model, JSON]
  Model --> Parse[parseAndValidateIndexingExtraction]
  Parse --> Merge[applyExtractionToIndex + merge functions]
  Merge --> Carry[carryPinnedLocations: keep hand edits]
  Carry --> Save[(storyIndexes)]
  Save --> Context[contextBuilder memory]
```

- **Request limits:** Claude models get 48,000 output tokens because thinking counts towards the limit, and any model can be silent for 180 seconds. A reply that won't parse has unescaped speech marks repaired, then is asked for once more (Claude at low effort). If that is also cut off, the error says it ran out of room and the saved index is unchanged.
- **Files:** `src/lib/storyIndexManager.ts` (update, rebuild, clear, carry), `src/lib/ai/storyIndexingPipeline.ts` (prompt, parse, merge), `src/lib/ai/storyIndexRetrieval.ts` (memory for the story AI), `src/lib/storySystems.ts` (experimental sections).
- **Update** indexes only messages after the last indexed one, chapter by chapter, and saves once at the end, so a failed batch leaves the saved index untouched.
- **Rebuild** starts from a fresh staging index (or the parent's, for sequels), re-indexes everything and replaces the saved index only on success.

### 15.2a Quick setup (new stories)

The new-story form has a **Quick setup** box: a free-text note about the story's places, belongings and money. One indexing-model call (`readQuickSetup`, prompt in `src/lib/storyQuickSetup.ts`) turns it into a draft Lyra previews and ticks through (`QuickSetupPanel`). On create, `applyQuickSetup` saves kept places (with rooms) and belongings as **pinned** index entries, and kept money as a fresh money setup (player wallet, other wallets, regular payments, usual prices), which switches money on. Creating without previewing reads and saves the whole note. The note is read before the story is made, so a failed read doesn't leave a half-made story. The call has room for at least 32,000 output tokens, since a big note is written out again as JSON; a reply that's still cut short is an error, never half a setup (`parseQuickSetupReply`). Each room's `floor` is put at the front of its description. Payments find their wallets by exact name, or by a shorter or longer form of it when only one wallet fits (`matchWallet`).

The draft is fully editable by hand (`SetupEditor`): places with kind, description, associations and rooms (name, owner, contents); belongings (owner, starting whereabouts, description); money (currency, wallets and starting balances, the player wallet, regular payments and transfers with schedules, usual prices); the start day (weekday and/or date); and the RPG party, which can only be kept or dropped per member (stats and gear are edited in the party drawer after creation). A note read when there's already a setup is **merged** into it rather than replacing it. The kept setup is stored on the story as `startingSetup`; sequels don't inherit it.

### 15.2b Setup templates

**Files:** `src/lib/setupTemplates.ts`, `SetupTemplates.tsx`, `SetupEditor.tsx`, `QuickSetupPanel.tsx`, `StoryIndexDrawer.tsx`

- **What:** a `SetupTemplate` is a named `QuickSetupDraft` (with an optional description and, when saved from a story, its source). Stored in the `setupTemplates` store, **synced** and included in workspace backups.
- **Managed in Quick Setup:** New template, Edit, Duplicate, Delete, and "Save as a template" (new, or replacing an existing one) for the current draft. Templates can be made without starting a story; an editor can also read a note in.
- **Applying:** tap a template, pick its sections (places, belongings, money, start day, RPG), and it's merged into the draft with no AI call. Several templates can be combined. `findSetupConflicts` matches by name (places, belongings, wallets — the player wallet by role — payments by wallet and label, prices, start day, party members); each clash offers keep current (default), use the new one, or for places, add the missing rooms. Identical entries never clash. A different currency or RPG template keeps the current one with a note.
- **Independence:** applying deep-copies the template, and creating the story mints new ids, so editing or deleting a template never touches a story, and changes for one story never reach the template unless saved back.
- **From a story:** "Save as template" in Story State builds a setup with `setupFromStory` (current places, rooms, belongings, money and day, and the party) without moments, developments, provenance, ledger history, summaries, relationships, knowledge, running bits or threads. Stories created from 4.23.0 on can also save their starting setup instead.

### 15.3 Cadence

Per story, `indexingCadence`: `every_message`, `every_5_messages` (default), `every_10_messages`, `every_15_messages`, `every_20_messages` or `every_chapter`. Updates can also be run by hand from Story State.

### 15.4 What the indexer is told

The indexing prompt (`buildIndexingPrompt`) carries the existing index with IDs (so the model matches rather than duplicates) and strict rules. The main ones:

- **The author's word first:** what Director notes, Canon/Retcon entries and player narration establish happened, even if the reply after it hedged. Conflicts record only the author's version, and settled threads are resolved.
- **What happens is real:** magic, powers and anything else impossible are recorded as literally real, never as pretend, a toy or a joke unless the story says so, whatever the show or sheet says.
- **Big reveals:** something important about who a character is, stated or clearly implied, goes in `reveal`. `withReveal()` puts it at the front of their description, keeping the rest, and it's kept as a development. A wrong belonging can be replaced with `corrected`, even by a shorter description.
- **Canonise conservatively:** never upgrade symptoms to diagnoses, tension to hostility or plans to completed actions; record what happened in plain words, not the jokes used to say it.
- **Places:** every place a scene is set, including crime scenes, stashes, hideouts and streets where something big happened; smaller spots become rooms; places named in a description get their rooms.
- **Characters:** anyone with a real scene with the player character, even unnamed, under a stable descriptive name until the story names them.
- **Belongings:** gifts and treats always (one per item, kept when used up), vehicles from the first mention, everyday things from the second, each person's things as separate entries, money left to the money system.
- **Running bits:** topic bits after three jokes; rests set by StoryEngine end after two chapters.
- **Starting cast:** the player's character (first, as "Active") and the other sheeted characters are seeded before indexing, and the indexer is told to always update the player's status and developments; characters the sheets name with a role are created as "Not yet appeared", with the relationships the sheets state.

### 15.5 Pinning and hand edits

Anything added or edited by hand in Story State is **pinned**. `carryPinnedLocations()` runs on every save in three modes:

| Mode | When | Pinned entries |
|------|------|----------------|
| `update` | Normal index update | The player's wording is kept; new aliases, developments and live fields (whereabouts, scores, readings, texts, a bet's result) come from the indexer |
| `seed` | Start of a full rebuild | Put back with the player's wording and no developments, so the rebuild re-derives them |
| `rebuild` | End of a full rebuild | The player's wording, with developments only from the rebuild |

Manual nicknames and deletions on relationships, pinned rooms, and **locked room layouts** (a place whose exact rooms survive a full rebuild while normal updates can still add) are carried the same way.

### 15.6 The story AI's memory

`buildDirectorIndexedMemory()` formats the index for generation: summaries, characters, relationships and nicknames, places with their rooms (and the last few moments in rooms mentioned recently), belongings, running bits with rest nudges, knowledge and threads.

### 15.7 Sequels and branches

- **Sequel:** `createInheritedStoryIndex()` seeds the new story's index from its parent, tagging inherited summaries with their origin.
- **Branch:** `buildBranchRecords()` copies the transcript up to the branch point; the branch is then re-indexed from its own transcript so nothing after the branch point leaks in.

### 15.8 Story State UI

`StoryIndexSection.tsx` inside `StoryIndexDrawer` shows every section, with add, edit, pin, unpin and delete (`StoryIndexLocations.tsx` holds the shared pinnable section; `PlaceRooms.tsx` the rooms; `StoryScoreboards.tsx` the boards; `RelationshipNicknames.tsx` the nicknames). Update, full rebuild and clear live here too.

---

## 16. Experimental story systems

Per-story systems, all **off by default**, switched on in Story Settings → Experimental (`StoryExperimentalSettings.tsx`). They follow three rules: they never take the story away from the writer, hand edits win, and extra AI calls are gated by quick word checks.

| System | Stored in | Updated by | Extra AI calls |
|--------|-----------|------------|----------------|
| Money | `Story.money` | Money check after replies | Only on replies that mention money |
| Bets | `StoryIndex.bets` | The indexer | None |
| Scoreboards | `StoryIndex.scoreboards` | The indexer and by hand | None |
| Health | `StoryIndex.health` | The indexer | None |
| Phone | `StoryIndex.phone` | The indexer and a live check after replies | Only on exchanges that mention texting |
| Dice | `StoryMessage.roll` | A judge before the reply | Only on turns that look like attempts |
| Heat | `Story.heat` | A heat check after replies | Only on replies that mention police or crime |
| Story Schedule | `Story.schedule`, payment schedules, `dueOn` on threads and bets | A day check on turns, the indexer, by hand | Only on turns that mention days or time passing |
| RPG: character sheet, resources, inventory | `Story.rpg` (three switches) | The dice step, a mechanics check after replies, rest, by hand | Only on exchanges that mention items, injuries, magic, rest or rewards |

### 16.1 Money

**Files:** `src/lib/storyMoney.ts`, `StoryMoneyBar.tsx`, `StoryMoneyDrawer.tsx`

- **Wallets** with balances; the player's is shown on the bottom bar.
- **Currencies:** a symbol, a named currency, or several coins (Galleons/Sickles/Knuts), with whole-number option.
- **Ledger:** every change with its reason and source (`story`, `manual`, `payday`), undoable; changes from a deleted or edited reply are undone automatically.
- **Regular payments** (rent, allowance) with a payday button that writes a "Money:" note into the transcript. A payment can be a **transfer** (`toWalletId`): paying it takes the amount out of one wallet and puts it into the other, as one payment.
- **Usual prices** (`prices`): set prices such as a Pay 'n' Spray at $150, charged automatically when the story has the thing happen without naming a price.
- **Pending charges:** prices quoted but not yet paid.
- **Detection:** after each reply, `mentionsMoney()` gates a small extraction call that reads the player's turn and the reply (first-person turns count, spelled-out amounts count) and returns transactions, pending charges and paydays.
- The story AI sees the balances, regular payments and usual prices, and is told characters can't spend money they don't have.

### 16.2 Bets

Real wagers with agreed stakes (`StoryIndexBet`): parties, stakes, money amount, status (open, settled, off), winner and loser.

- A settled **money** bet pays out between wallets once (`payOutBets`, keyed by `betKey` in `money.betsPaid`), skipped if the money check already caught the cash changing hands. Wallets are matched to people by name, first name, or an owner's name ("Mia's savings account"), preferring a personal account.
- A bet can be **linked to a scoreboard** (`settleBoard`, `settlePoints`): `settleBetsFromScoreboards` settles it when the winner's score (anyone's, with no winner set) reaches the target. It runs on every index save, so taps and indexer points both count. A hand save pays out straight away; an indexer settle pays out at the next money check. With **Repeats** (`settleRepeat`) the bet stays open and pays once per lot reached (5, 10, 15…), tracked in `settledTimes` and paid under per-lot keys; the indexer never settles a repeating bet.
- A settled bet with **other stakes** ("a week of washing up") opens a thread for the loser until it's paid (`deriveSystemThreads`).

### 16.3 Scoreboards

Running tallies (`StoryIndexScoreboard`): the bets record (computed from settled bets), recurring contests found by the indexer (heists, game nights), and boards the player makes with a rule for what earns a point. Points can be nudged by hand, which pins the board. A full rebuild recounts points from the story.

### 16.4 Health

`StoryIndexHealth` per person: conditions with how they are managed, readings over time (blood sugar, oxygen, temperature), medications and supplies linked to belongings, injuries, illnesses and appointments. Appointments open a thread and resolve it when they happen.

### 16.5 Phone

`StoryIndexPhoneChat`: one-to-one and group chats with members and texts.

- **Phone drawer** (`StoryPhoneDrawer.tsx`) from a bottom-bar button: read any character's phone; send texts from the player's own.
- **Sending** posts a Director turn, `Director: *Jamie texts Mac: ("…")*`, and the story replies.
- **Live:** `syncStoryPhone` reads the newest exchange for texts straight after the reply; the indexer later confirms them.
- **Texts follow the transcript:** each text records its source message (`messageId`, `quoted`); a text whose message is deleted, or whose words are edited out, is removed (`reconcileTexts`); texts are shown in story order (`orderTexts`); a chat left empty disappears.
- **Privacy:** the story AI is told each chat is private to its members unless the story shows it being passed on.

### 16.6 Dice

**Files:** `src/lib/storyDice.ts`, `StoryRollCard.tsx`

- **When:** a turn that looks like an attempt (`looksLikeAttempt`), or any turn with the dice button set to "Roll this". "No roll" skips the dice for a turn.
- **Judge:** a small call (indexing model) decides whether the attempt is genuinely risky, what it is, a bonus from −2 to +2 from the character sheet and the situation, and whether the police could notice.
- **Roll:** 2d6 + bonus (− heat penalty for police matters): **10+** success, **7–9** success with a cost, **6 or less** miss. Random from `crypto.getRandomValues`.
- **Binding but fair:** the result sits beside the turn in the timeline and in a "Dice (binding)" block. If the writer's turn already wrote the ending, a hit plays it as written, a mixed result adds a cost, and a miss keeps the setup and spirit but turns the ending against them, in proportion and failing forward. The player character is never killed outright.
- **Game master:** with dice on, the story AI is told to add its own complications, make escapes earned and keep consequences, but only where the author has left things open.
- **Sticky:** the roll is stored on the player turn, so regenerating the reply keeps it; deleting the turn clears it.

### 16.7 Heat

`StoryHeatState` on the story: a 0–5 wanted level with history.

- **Stars** on the bottom bar (`StoryHeatBar.tsx`); tap to see why and set by hand.
- **Raised** by reported thefts, chases, robberies and being identified; **lowered** by time lying low, a respray or ditching the car, and paying someone off. Judged by `syncStoryHeat` on replies that mention police, crime or the passage of time.
- **Follows the transcript:** each change records its reply; deleting or regenerating the reply undoes it (`reconcileHeat`).
- **Effects:** at 3+ stars, police-related rolls take a −1 (−2 at 5), and the story AI is told how present the police are.

### 16.8 Story Schedule

Not a clock. The story moves the calendar ("It's now Thursday", "three days later", "Christmas Day"), and the calendar runs what falls due. Code: `src/lib/storySchedule.ts` (pure), `syncStorySchedule` / `changeStorySchedule` / `setStorySchedule` in the provider, `StoryScheduleDrawer.tsx`.

- **State** (`StoryScheduleState` on the story): `enabledAt`, a `start` (weekday and/or date for day 0), a `history` of changes and `processed` turn hashes. Days are counted from day 0; the weekday and date are anchored to day numbers once the story or Lyra gives them (`currentCalendar` replays the history). Nothing is invented: no date or year until one is given.
- **Changes** (`StoryScheduleInstruction`): `advance` n days, to a `weekday`, to a `date`, `vague` (flagged in the drawer for Lyra to set), and by hand `move` ±n, `setWeekday`, `setDate`. Story changes only go forward; a date that passed within the last 60 days is treated as the past, not next year. Hand corrections can go back.
- **Detection:** `mentionsTime` gates turns (player, Director and accepted replies) by phrases that can move the day; only those get a small check (`buildScheduleCheckPrompt`, indexing model) that ignores plans, memories, flashbacks and hypotheticals. A turn is checked before its reply (so the reply knows what's due) and replies after.
- **Payments:** a regular payment can have a `schedule` (weekly, every two weeks from a `startDay`, monthly on a day — the 31st falls on a short month's last day — or once on a day or date). When a change moves the calendar forward, `runScheduleFrom` pays every occurrence in between in date order through `payRecurring` (transfers stay one atomic payment), each with a stable key `recurringId@day` in `paidOccurrences`, and writes one "Money:" note after the turn. Pay now on a scheduled payment pays the next occurrence early. Story mentions never pay a scheduled payment. Monthly and dated payments wait ("needs a date") until a date is known.
- **Lifecycle:** each change records its turn and timestamp; `reconcileSchedule` drops changes whose turn was deleted, edited or regenerated, undoes their payments and note, and re-runs the later changes from the corrected day. Going back by hand undoes payments after the new day so they run again. Branches remap turns and notes (`remapScheduleForBranch`). Index rebuilds don't touch payments.
- **Threads and bets** get an optional `dueOn` (weekday, date or in-n-days from `fromDay`), from the indexer when the story states a concrete day or from the Story State forms. Due and overdue ones go into the story AI's "Story calendar" block until the story resolves them; reaching the day never resolves a thread or decides a bet.
- **UI (schedule):** a calendar button on the bottom bar opens the drawer (today, ±1 day, set weekday or date, due today, overdue, coming up, recently); payment schedules in the Money drawer; "Due on" in the thread and bet forms; a small pop-up when the calendar moves. Quick Setup reads a start day and payment schedules from the note and switches it on without running anything.

### 16.9 RPG systems

Optional tabletop-style mechanics for the **party** only (the player plus companions Lyra adds); everyone else stays story. Three separate switches: **Character sheet** (`sheet`), **Health and resources** (`resources`), **Inventory** (`inventory`). The first one on builds `Story.rpg` from a template (Fantasy, Modern / crime, Superhero, Blank). Code: `src/lib/storyRpg.ts` (pure), `syncStoryRpg` / `updateStoryRpg` / `setStoryRpgSystem` and the dice step in the provider, `StoryPartyDrawer.tsx`.

- **State** (`StoryRpgState`): attribute names, skill definitions, resource definitions (`restores` for stamina/magicka-like pools), the party (`StoryRpgMember`: XP, boosts spent, attribute and skill bonuses, resources current/max, inventory), a `history` of entries and `processed` reply hashes.
- **Entries** (`StoryRpgEntry`) are the only way automatic changes happen: an item delta with a snapshot (so a used-up stack comes back on undo), a resource delta (stored after clamping), or XP. Each records its turn; `reconcileRpg` undoes entries from deleted turns, and mechanics-check entries from edited or regenerated replies (which are then checked again). Roll damage stays with its turn's roll.
- **Character sheet:** attributes about −1 to +3, skills +1/+2. Level comes from XP (100, 300, 600…); each level adds 5 max health and a boost Lyra spends on +1 to an attribute or skill. XP only for milestones (small 10, medium 25, large 50).
- **Dice:** with a sheet, the judge picks the attribute, skill and danger; `rollBonuses` works out attribute + skill + equipped item bonuses + active Health `rollModifier`s, plus at most ±1 for the situation. Without a sheet, dice are unchanged.
- **Damage:** with resources on, `rollDamage` sets the cost of a failure that could hurt: a 7–9 is light (10% of max health), a miss heavy (25%) or severe (40%); worn armour takes some off. Enemies have no numbers; the roll decides the fight.
- **Resources:** spells and exertion spend them, potions and healing restore them, a full rest (or a new day with Story Schedule) refills restoring pools and gives back half of max health.
- **Inventory:** quantities, categories, equipped gear (bonus, armour), consumable effects saved on the item, containers for storage. The party's carried things live here; the indexer is told not to add them to Belongings, and the drawer offers to move existing ones over. Using something the party doesn't have makes the story push back; a Director note always counts.
- **Mechanics check** (`buildMechanicsCheckPrompt`, gated by `mentionsMechanics`): one call per exchange returns items gained or lost, items used (effects applied from the item), resource changes not covered by a roll, rest and XP. Money for purchases stays with the money check; quests resolve through open threads.
- **Story AI:** a "The Party" block with stats, resources and what each member carries and stores, and the rules (only use what's listed, nobody spends what they haven't got).
- **UI:** a shield button on the bottom bar with a compact health bar (stamina/magicka as thin lines) opens the drawer (Character, Inventory, History with undo); roll cards show the bonus breakdown and damage; Health entries get a roll modifier; Quick Setup reads the party's template, stats, resources and gear from the note.
- **Lifecycle:** branches undo entries from turns not in the branch (`remapRpgForBranch`); sequels keep the party with a fresh history (`carryRpgIntoSequel`).

---

## 17. Guided chapter generation

**Directory:** `src/lib/guidedChapterGeneration/`

### 17.1 Entry points

- Story creation: optional "Story History"
- Workspace: "Generate Chapters" → `GuidedChapterSetupModal` / `GuidedChapterPlanModal`

### 17.2 Flow per chapter

```mermaid
flowchart TD
  Plan[AI chapter plan] --> Banner[Chapter start banner]
  Banner --> Scene1[Scene I: Director beat]
  Scene1 --> Gen1[sendChatMessage guidedGenerationInternal]
  Gen1 --> Scene2[Scene II...]
  Scene2 --> End[Chapter end]
  End --> Index[Story Index update]
```

### 17.3 Key modules

| File | Role |
|------|------|
| `planGeneration.ts` | AI chapter plan |
| `runGuidedChapters.ts` | Main orchestrator |
| `directorBeat.ts`, `directorBeatPolish.ts` | AI-generated Director staging per scene |
| `guidedChapterContinuity.ts` | Per-chapter continuity ledger |
| `priorChapterContext.ts` | Context from closed chapters |
| `eligibility.ts` | When workspace generation is allowed |
| `storyHistoryDivider.ts` | Divider message for story-history mode |

Runs as a `guided_chapter_generate` background job.

---

## 18. MetaChat

MetaChat is a separate out-of-canon conversation in `src/features/metachat`, with its own provider, services and page (`/metachat`).

| Aspect | Detail |
|--------|--------|
| Persistence | `metaChatThreads` in IndexedDB; legacy stores retained |
| Model role | Dedicated `metachat` configuration |
| Context | Intent-aware retrieval over stories, chapters and sheets with bounded evidence |
| Library changes | Structured character and universe proposals, reviewed and confirmed by the player |
| Isolation | Read-only story access; never edits transcripts or the Story Index |

For most library questions the AI connection ([section 22](#22-the-ai-connection-mcp)) now covers the same ground from ChatGPT or Claude. See `src/features/metachat/README.md` for MetaChat internals.

---

## 19. Reading mode, the book and audiobooks

### 19.1 The book

Reading mode (`story-engine:v2:reader-mode`) shows the story as a book (`src/components/book/StoryBook.tsx`, `src/lib/book/*`):

- **Layout:** CSS-column pages with a 3D page turn; a two-page spread on wide screens (foldables); title and contents pages; chapter openings.
- **Typesetting:** `BookProse.tsx` and `novelize.ts` turn screenplay lines into novel prose with "said/asked" tags; Director and Continue turns are left out.
- **Place:** the reading position is saved per story with a ribbon in the margin (`loadBookPlace`, `saveBookPlace`).
- Follows the active skin.

### 19.2 Audiobooks (ElevenLabs)

**Files:** `src/lib/audiobook/*`, `src/components/book/BookListenPanel.tsx`, `useBookAudiobook.ts`

- Available only in reading mode, from the Listen panel.
- **Voices:** a narrator, or a cast with a voice per character (`voices.ts`, `script.ts`).
- **Key:** the player's own ElevenLabs key in `story-engine:elevenlabs:key`, on the device only, never synced or backed up.
- **Cost:** an estimate shown before generating, refined from learned credit-per-character rates (`story-engine:elevenlabs:rates`).
- **Storage:** generated chapters are stored in R2 under `audio/<storyId>/` through the Worker (`/api/audio`), so they play on any device.

---

## 20. Skins, theming and accessibility

### 20.1 Skins

Whole-app looks, chosen globally or per story (`Story.skinKey`): **Default**, **Manuscript**, **Case File**, **Starship**, **Grimoire**, **Retro** and **Neon** (`src/app/theming/skins.ts`, `skins.css`). Skins restyle the transcript (`StorySkinTranscript.tsx`), drawers and the book, can use accent themes, and give player lines (including AI-written ones) the player's style.

### 20.2 Accent themes

Preset accents plus a custom hex, with a per-story override (`Story.accentThemeKey`). CSS variables are applied to `:root` and the workspace.

### 20.3 Text size and reader mode

Four text sizes (`sm`, `md`, `lg`, `xl`). Reader mode switches the workspace to the book.

### 20.4 Accessibility

- Focus rings on interactive elements
- `prefers-reduced-motion` respected in the splash, page turns and animations
- Semantic transcript structure (speaker labels, narration blocks)
- Help tooltips with viewport-aware positioning

---

## 21. Cloud: sync, backups and the Vault

All cloud features are optional and run on the owner's own Cloudflare Worker (`worker/`), deployed with the app. Every `/api/*` request needs the **sync key** (`SYNC_TOKEN`, a Worker secret set by the owner) as a Bearer token, compared in constant time.

### 21.1 Worker bindings (`wrangler.jsonc`)

| Binding | Type | Purpose |
|---------|------|---------|
| `ASSETS` | Static assets | The built app (`dist`), single-page fallback |
| `SYNC_DB` | D1 | Sync records and the AI connection link |
| `BACKUPS` | R2 | Cloud backups, the Vault and audiobook audio |

Requests to `/api/*`, `/mcp` and `/.well-known/oauth*` run the Worker first; everything else serves the app.

### 21.2 Cloud sync

**Files:** `src/lib/sync/syncEngine.ts`, `syncStores.ts`, `syncConfig.ts`, `CloudSyncScheduler.tsx`, `CloudSyncPanel.tsx`

- **Synced stores:** universes, player characters, stories, messages, deleted messages, chapters, summaries, story states, story AI configs, universe imports, Story Indexes and setup templates. **AI settings and keys are never synced.**
- **Outbox:** local writes to synced stores are queued in `syncOutbox`; switching sync on seeds the outbox with everything.
- **Push / pull:** batches of up to 100 changes pushed, up to 500 pulled from a cursor; each record carries `updatedAt` and the later write wins; records over ~1.8 MB are rejected.
- **Schedule:** every minute and when the app becomes visible.

### 21.3 Cloud backups

Workspace backups can be uploaded to R2 under `backups/` (`cloudBackup.ts`), with AI settings and keys stripped (`stripSecretsFromBackup`). The newest 30 are kept. Backups can be listed and downloaded from Settings → Data.

### 21.4 The Vault

**Files:** `src/lib/vault.ts`, `vaultShared.ts`, `VaultPage.tsx`, `VaultDialogs.tsx`

- Moves stories (with their messages, chapters, index and characters only they use) or unused character sheets off the device into R2.
- Nothing is deleted locally until the vault copy is uploaded and its SHA-256 checked against what R2 holds.
- Vaulted items are read-only, listed on `/vault`, and can be restored to the library or deleted.
- Suggests stories untouched for three months (favourites excluded) and sheets no story uses.
- The AI connection can read vaulted items.

---

## 22. The AI connection (MCP)

**Files:** `worker/mcp/*` (`endpoint.ts`, `rpc.ts`, `tools.ts`, `storyData.ts`, `vaultData.ts`, `link.ts`, `reviewGuide.ts`, `designDocument.ts`), `src/lib/connectorStory.ts`, `src/lib/sync/aiConnection.ts`, `AiConnectionSection.tsx`, `ReviewGuideSection.tsx`

An MCP server on the Worker at `/mcp/<secret>` that lets ChatGPT or Claude read (and optionally edit) the library, from the synced copy in D1 plus the Vault.

- **Link:** created in Settings → Data (under cloud sync) with `read` or `edit` access; the secret path is the credential (no OAuth). Turning it off deletes the link.
- **Tools:**

| Tool | Purpose |
|------|---------|
| `search` | Stories, sheets and universes by words |
| `list_stories`, `get_story`, `read_chapter` | Stories, chapter lists and transcripts (with dice rolls marked) |
| `get_story_index` | The full Story Index, including rooms, pins, locked layouts and the experimental sections |
| `get_story_systems` | Money (balances, regular payments, usual prices, recent ledger), Story Schedule (today, due, overdue, next two weeks, recent changes), RPG party and police heat |
| `review_story` | Lyra's review guide, plus the chapter list with turns and edited replies per chapter |
| `list_characters`, `get_character` | All character sheets, newest first, no cut-off |
| `list_universes`, `get_universe` | Universes |
| `get_changelog`, `get_design_document` | Version history and this document |
| `generate_character` (edit) | Queues a sheet for StoryEngine's own generator, run on the device |
| `create_character`, `update_character` (edit) | Create or change sheets |
| `create_story` (edit) | A new story from a setup worked out in chat: the story, its "Chapter I." marker and the Quick Setup facts (pinned places and belongings, money, start day, RPG party), built by `buildNewStory` the way the New Story page does |

- Transcripts mark the player's own turns (YOU) separately from StoryEngine's replies.
- **Review guide:** one row in D1 (`review_guide`), edited in Settings → Cloud under the AI connection (saves on blur; empty goes back to the default in `reviewGuide.ts`). `review_story` sends it, so every connected AI uses the latest version. Not part of sync and holds no secrets.

---

## 23. Import, export and local backup

### 23.1 Story export formats

JSON, Markdown, plain text and PDF (`ExportFormat`), from Story Settings. See [Appendix D](#appendix-d-export-format-matrix). **Implementation:** `src/lib/storyExport.ts`, `storyExportPdf.ts`, `pdfLayout.ts`.

**Screenplay** (Story Settings > Screenplay) turns one chapter or the whole story into a script, as a PDF or as Fountain text. It rearranges saved text only, with no AI call. `buildScreenplay()` (`src/lib/screenplay.ts`) returns typed elements (chapter, scene, action, character, parenthetical, dialogue, end), which `serializeScreenplayFountain()` and `serializeScreenplayPdf()` (`screenplayPdf.ts`) lay out. `screenplayText.ts` turns the player's first-person actions into third person. Director, Canon, Secret, Continue and system entries never appear; Director notes are only read for the place and time of a scene. A scene starts at a chapter, a time jump, or when the text puts people in another room; while the player and everyone else are apart, it cuts between the two rooms. Lines from another room are marked (O.S.). In the player's directions, "Mum" and "Dad" become names from the index. A cue such as "*Mac snorts.*" is dropped when the reply plays it out. If the room isn't clear, the heading gives only the building.

### 23.2 Entity bundles

| Bundle | Type |
|--------|------|
| Story + messages + chapters + index | `StoryExportBundle` |
| Universe + imports | `UniverseExportBundleV1` |
| Player character | `PlayerCharacterExportBundleV1` |
| Full workspace | `StoryEngineBackupV1` |
| Vault item | `VaultBundle` |

### 23.3 Support bundle

`src/lib/supportBundle.ts`: a ZIP with the story JSON and diagnostics, made only on request.

### 23.4 Universe import

Wiki URLs are fetched through allorigins (`src/lib/ingestion/fetchHtml.ts`), reduced to text and attached as `UniverseImport` records. Universe packs import with version validation.

---

## 24. Settings and configuration

**Page:** `src/pages/SettingsPage.tsx`

### 24.1 Tabs

| Tab | Content |
|-----|---------|
| `appearance` | Skins, accent themes, text size |
| `ai` | Provider, API keys, per-role models, thinking level, max concurrent tasks, Validate Connection, and a Voices section (ElevenLabs key) |
| `stories` | Automatic indexing cadence |
| `cloud` | Cloud sync, cloud backups, the AI connection, and a link to the Vault |
| `data` | Workspace backup and restore, auto-backup schedule, per-item export and import, storage stats, bulk delete |
| `about` | Version, changelog, design document download, tutorial |

There is no Save button: every setting saves as it changes (API keys save a moment after you stop typing). `?tab=` accepts the current ids and the old ones (`theme`, `storage`, `tutorial`).

### 24.2 Per-story settings

`StorySettingsDrawer.tsx`: AI override, content mode, accent and skin, imported characters, swap the player character, sequel and branch, export, and **Experimental** (money and the six systems). The indexing cadence is set in Story State.

### 24.3 Changelog

- Source: `src/app/versioning/version.ts`, `CHANGELOG` keyed by version
- Modals: `ChangelogModal`, `ChangelogHistoryModal`, `WelcomeModal`
- Export: `changelogExport.ts` (JSON, Markdown, TXT, PDF)

---

## 25. PWA and mobile (Capacitor)

### 25.1 PWA (`vite.config.ts`)

- `registerType: "autoUpdate"`, Workbox caching of the app shell
- `navigateFallback: /index.html`
- `PwaUpdateBanner` and `PwaInstallBanner`
- Service worker skipped on Capacitor native

### 25.2 Capacitor Android

| File | Detail |
|------|--------|
| `capacitor.config.ts` | `appId: com.storyengine.app`, `webDir: dist` |
| `android/app/build.gradle` | `versionCode` and `versionName` follow the app version |
| Plugins | App, Filesystem, Share, Media Session |

**Workflow:** `npm run build` → `npx cap sync android` → Android Studio.

---

## 26. Background jobs and task queue

**File:** `src/lib/backgroundTasks.ts`

- Default max concurrent: **2** (1–5 in Settings → AI)
- Global queue in `StoryEngineProvider`; the Background Tasks button shows progress, cancel and tap-to-navigate
- Jobs live in the `backgroundJobs` store and resume on reload

See [Appendix B](#appendix-b-background-job-types) for job types. The money, phone, heat and dice checks are not jobs: they are short calls run inline after (or before) a reply.

---

## 27. Security, privacy and content policy

### 27.1 Privacy model

- Story data stays on the device unless the owner sets up their own Worker.
- **No accounts.** Nothing passes through a Story Engine server: AI calls go from the browser to the provider the player chose.
- **Keys never leave the device:** AI keys in IndexedDB `aiSettings`, the ElevenLabs key in localStorage; both are excluded from sync and stripped from cloud backups.
- The cloud API is locked behind the owner's sync key; the AI connection behind its secret link, which can be turned off at any time.
- Support bundles are made only on request.

### 27.2 Input and output safety

- `storyInputSafety.ts`: fictional-roleplay cue analysis before generation
- `transmitSafe.ts`: sanitise content before it goes to a provider
- `matureFictionPolicy.ts`: the shared content policy block
- Markdown rendered as HTML (MetaChat) is sanitised with DOMPurify; everything else is rendered as text by React

### 27.3 Known gaps before a public release

- The public site should be a separate Worker with no D1 or R2 bindings, so the owner's data endpoint isn't published.
- `navigator.storage.persist()` is not requested yet; browsers (Safari especially) may clear IndexedDB.
- No Content Security Policy header yet.
- Wiki imports rely on a third-party proxy (allorigins).
- Some user-facing text and connector descriptions refer to the owner by name.
- A privacy note and terms would be needed even without accounts.

---

## 28. Testing strategy

### 28.1 Runners

```bash
npm test          # vitest run (unit)
npm run typecheck # tsc --noEmit
npm run test:e2e  # playwright test
```

The Worker is type-checked separately: `npx tsc --noEmit -p tsconfig.worker.json`.

### 28.2 Coverage

About 105 Vitest files and 860 tests, under `src/**/__tests__/`. Covered:

- Story text parsing, repair, sanitisation, speaker labels and Director syntax
- Context building and the prompt size guard
- The Story Index pipeline, merges, pinning and carry modes, rooms, nicknames, starting cast
- Money, bets, scoreboards, health, phone reconciliation and ordering, dice and heat
- The book layout and novelising, audiobook scripting
- Guided chapters, player assist, background tasks, export, sync stores

End-to-end tests live in `e2e/` (Playwright). React component tests are limited.

### 28.3 Pattern

Pure-function unit tests with Vitest `describe` / `it` / `expect`; jsdom only where browser APIs are needed (`// @vitest-environment jsdom`).

---

## 29. Build, deployment and release

### 29.1 Scripts

| Script | Command |
|--------|---------|
| Dev | `npm run dev` |
| Build | `npm run build` (`tsc --noEmit && vite build`) |
| Test | `npm test` |
| Typecheck | `npm run typecheck` |
| End-to-end | `npm run test:e2e` |
| Preview | `npm run preview` |
| Icons, iOS splash | `npm run icons:generate`, `npm run splash:generate` |

### 29.2 Version wiring

The version is updated in:

- `src/app/versioning/version.ts` (`APP_VERSION` and a `CHANGELOG` entry)
- `package.json` and `package-lock.json`
- `android/app/build.gradle` (`versionCode`, `versionName`)

`versionCode` = `major * 10000 + minor * 100 + patch` (4.17.4 → 41704).

### 29.3 Deploy

- **Web and Worker:** Cloudflare Workers Builds deploys `main` automatically (the app as static assets plus `worker/index.ts`). Secrets such as `SYNC_TOKEN` are set by the owner in Cloudflare, never in the repository.
- **Android:** local Gradle build.

### 29.4 Release checklist

1. Work on a branch from `main`
2. Add a `CHANGELOG` entry and bump the version everywhere
3. `npm run typecheck`, the Worker typecheck, `npm test`, `npm run build`
4. Merge to `main` (squash)
5. Workers Builds deploys
6. `npx cap sync android` for mobile when needed

---

## 30. File structure reference

```
/
├── android/                    # Capacitor Android project
├── e2e/                        # Playwright end-to-end tests
├── public/                     # Static assets, PWA icons
├── scripts/                    # Icon and splash generation
├── worker/                     # Cloudflare Worker
│   ├── index.ts                # Entry: /api, /mcp, static app
│   ├── api.ts                  # Sync, backups, Vault, audio, AI connection link
│   └── mcp/                    # AI connection (MCP) server and tools
├── src/
│   ├── app/
│   │   ├── bootstrap/          # AppBootstrap, LaunchSplash
│   │   ├── layout/             # V2Shell, sidebars, StorySettingsDrawer
│   │   ├── providers/          # StoryEngineProvider
│   │   ├── theming/            # ThemeContext, skins
│   │   ├── ui/                 # UiPrefsContext, motion
│   │   ├── versioning/         # version.ts, changelog, design document export
│   │   └── router.tsx
│   ├── components/
│   │   ├── book/               # StoryBook, BookProse, Listen panel
│   │   ├── story/              # Transcript, Story State, money, phone, heat, dice
│   │   ├── settings/           # Settings panels (sync, AI connection, skins)
│   │   ├── vault/              # Vault dialogs
│   │   └── ui/, forms/, cards/, library/, characters/
│   ├── docs/                   # This document
│   ├── features/metachat/      # MetaChat subsystem
│   ├── lib/
│   │   ├── ai/                 # Providers, context, indexing pipeline, retrieval
│   │   ├── audiobook/          # ElevenLabs audiobooks
│   │   ├── book/               # Book layout and novelising
│   │   ├── guidedChapterGeneration/
│   │   ├── ingestion/          # Wiki fetch and text extraction
│   │   ├── storyText/          # Parsing, repair, validation
│   │   ├── sync/               # Cloud sync, backups, AI connection client
│   │   ├── storyIndexManager.ts
│   │   ├── storyMoney.ts, storySystems.ts, storyDice.ts
│   │   ├── vault.ts, idb.ts, repository.ts
│   │   └── storyExport.ts
│   ├── pages/                  # Route pages
│   ├── types/models.ts         # Domain types
│   └── utils/
├── wrangler.jsonc              # Worker config and bindings
├── vite.config.ts
├── capacitor.config.ts
└── TECHNICAL_ARCHITECTURE.md   # Pointer to this document
```

---

## 31. Key modules quick reference

| Concern | Primary file(s) |
|---------|-----------------|
| App entry | `src/main.tsx`, `src/app/App.tsx` |
| Routing | `src/app/router.tsx` |
| Global state | `src/app/providers/StoryEngineProvider.tsx` |
| Types | `src/types/models.ts` |
| IndexedDB | `src/lib/idb.ts`, `src/lib/repository.ts` |
| AI context | `src/lib/ai/contextBuilder.ts` |
| Generation | `StoryEngineProvider.sendChatMessage` |
| Validation | `src/lib/storyText/transcriptSanitizer.ts` |
| Speaker labels | `src/lib/storyText/speakerLabels.ts`, `parseSceneBlocks.ts` |
| Story Index | `src/lib/storyIndexManager.ts`, `src/lib/ai/storyIndexingPipeline.ts`, `storyIndexRetrieval.ts` |
| Story State UI | `src/components/story/StoryIndexSection.tsx`, `StoryIndexLocations.tsx` |
| Money | `src/lib/storyMoney.ts` |
| Bets, scoreboards, health, phone | `src/lib/storySystems.ts` |
| Dice and heat | `src/lib/storyDice.ts` |
| Book | `src/components/book/StoryBook.tsx`, `src/lib/book/*` |
| Audiobooks | `src/lib/audiobook/*` |
| Skins | `src/app/theming/skins.ts` |
| Cloud sync | `src/lib/sync/syncEngine.ts` |
| Vault | `src/lib/vault.ts` |
| Worker API | `worker/api.ts` |
| AI connection | `worker/mcp/tools.ts` |
| Guided chapters | `src/lib/guidedChapterGeneration/runGuidedChapters.ts` |
| Changelog | `src/app/versioning/version.ts` |
| Design document | `src/docs/STORY_ENGINE_DESIGN_DOCUMENT.md` |

---

## 32. Extension points and conventions

### 32.1 Adding a new AI provider

1. Create `src/lib/ai/{provider}Provider.ts` implementing the provider interface
2. Register it in `providerFactory.ts`
3. Add its models to `models.ts`
4. Add it to `ALL_AI_PROVIDERS` (and `VISIBLE_AI_PROVIDERS` to show it) in `providerConfig.ts`
5. Add an API key field in Settings → AI

### 32.2 Adding a Story Index section

1. Add the type and an optional field on `StoryIndex` in `models.ts`
2. Add extraction types, prompt guidance and schema, parse and merge (`storyIndexingPipeline.ts`, or `storySystems.ts` for an experimental one)
3. Carry pinned entries in `carryPinnedLocations()` (`storyIndexManager.ts`), with live fields if the story updates them
4. Show it in Story State and in `buildDirectorIndexedMemory()`
5. Add it to `get_story_index` in `worker/mcp/tools.ts`
6. Unit tests

### 32.3 Adding an experimental system

1. Add a key to `StoryExperiments` and a toggle in `StoryExperimentalSettings.tsx`
2. Prefer the indexer (no extra calls); if it must be live, gate the call with a cheap word check
3. Tie every change to the message that caused it, and undo it when that message is deleted or regenerated
4. Feed it to the story AI in `contextBuilder.ts`, mind the prompt size guard
5. Let hand edits pin

### 32.4 Adding a new story text rule

1. Add validation in `transcriptSanitizer.ts` or `storyStandardizer.ts`
2. Add a repair in `transcriptFormatRepair.ts` if auto-fixable
3. Add the rewrite prompt in `StoryEngineProvider`
4. Add tests in `src/lib/storyText/__tests__/`
5. Update guidance in `contextBuilder.ts` if prevention is better

### 32.5 Code conventions

- Strict TypeScript; avoid `any`
- Prefer existing lib modules over duplicating logic
- Tailwind + `cn()`; declarative components
- Plain British English in user-facing text; no secrets or model identifiers in the repository

---

## 33. Glossary

| Term | Definition |
|------|------------|
| **Transcript** | The ordered `StoryMessage` records forming the story |
| **Scene block** | A parsed unit of the transcript: optional speaker + text |
| **Action beat** | Stage direction in `*asterisks*` |
| **Director** | Out-of-character staging note; hidden from prose |
| **Continue** | AI scene continuation without a player turn |
| **Bubble view** | Behind-the-scenes message list showing Director and Continue |
| **Story Index** | The story's long-term memory, shown as Story State |
| **Pinned** | An index entry added or edited by hand; its wording survives re-indexing |
| **Locked layout** | A place whose exact rooms survive a full rebuild |
| **Starting cast** | Characters seeded into the index from sheets before the story mentions them |
| **Running bit** | A recurring joke tracked so it doesn't spread to everyone |
| **Open thread** | Unfinished business the story set up |
| **Experiments** | Per-story optional systems: money, bets, scoreboards, health, phone, dice, heat |
| **Roll** | A 2d6 + bonus result stored on a player turn |
| **Heat** | The 0–5 police wanted level |
| **Skin** | A whole-app look (Manuscript, Case File, Starship, Grimoire, Retro, Neon) |
| **Vault** | Cloud archive for stories and sheets taken off the device |
| **AI connection** | The MCP server that lets ChatGPT or Claude read the library |
| **Sync key** | The owner's `SYNC_TOKEN` protecting the Worker's API |
| **Scene name** | In-story name for the player character |
| **Guided generation** | AI-orchestrated multi-chapter generation |
| **MetaChat** | Out-of-canon AI chat about the library |

---

## Appendix A: IndexedDB schema detail

**Database:** `story-engine-db` v15. ✓ = included in cloud sync.

| Store | Sync | Contents |
|-------|------|----------|
| `universes` | ✓ | Universe records |
| `playerCharacters` | ✓ | Character sheets |
| `stories` | ✓ | Story metadata, money, heat, experiments |
| `messages` | ✓ | Transcript messages (with rolls) |
| `deletedMessages` | ✓ | Deleted messages, restorable for 30 days |
| `storyChapters` | ✓ | Chapter records |
| `storySummaries` | ✓ | AI summaries |
| `storyStates` | ✓ | Runtime state (author declarations, scene identity) |
| `storyAiConfigs` | ✓ | Per-story AI overrides |
| `universeImports` | ✓ | Fetched wiki pages |
| `storyIndexes` | ✓ | The Story Index (keyed by `storyId`) |
| `syncOutbox` | | Changes waiting to upload |
| `aiSettings` | | Global AI configuration and keys (never synced) |
| `backgroundJobs` | | Async job queue |
| `storyUiStates` | | Per-story UI state |
| `metaChatThreads` | | MetaChat conversations |
| `storyMetaMessages`, `metaChatConversations` | | Legacy MetaChat, kept for migration |
| `developerBugs`, `developerFeatureRequests`, `developerTestingNotes` | | Developer notes |
| `autoBackups` | | Scheduled backup snapshots |
| `geminiTtsCache`, `mediaLibrary` | | Legacy, from removed features; kept so old databases open cleanly |

---

## Appendix B: Background job types

| Type | Purpose |
|------|---------|
| `story_index` | Story Index update or full rebuild |
| `guided_chapter_generate` | Guided multi-chapter generation |
| `story_export` | Async story export |
| `story_archive_export` | Legacy archive export shape |
| `metachat_generate` | Retired; legacy persisted shape only |

---

## Appendix C: Story message speaker types

| `speakerType` | Meaning |
|---------------|---------|
| `player` | Player character turn |
| `director` | Director staging note |
| `continue` | Continue command |
| `author` | Author directive |
| `canon` | Canon reference message |
| `narrator` | Narrator content |
| `system` | System message (paydays, dividers) |

---

## Appendix D: Export format matrix

| Format | Extension | Use case |
|--------|-----------|----------|
| JSON | `.json` | Full structured bundle, re-import |
| Markdown | `.md` | Human-readable story |
| Plain text | `.txt` | Simple transcript |
| PDF | `.pdf` | Formatted story |
| Screenplay | `.pdf/.txt` | TV-style script; the text is Fountain |
| Workspace backup | `.json` | Full local data snapshot |
| Support bundle | `.zip` | Diagnostics package |
| Changelog | `.json/.md/.txt/.pdf` | Version history |
| Design document | `.md/.txt/.pdf` | This document |

---

## Appendix E: Removed features

| Feature | Removed | Replaced by |
|---------|---------|-------------|
| RP Mode (HP, STR/DEX/CON/INT/WIS/CHA, gold, d12 dice, in-story clock and calendar, recurring events, character sheet overlay, RP export) | Between 3.5 and 4.0 | Money (4.7), Health (4.16), Dice and Heat (4.17) as separate per-story experiments |
| Story state memory (`storyStateExtractor`, relationship index with numeric metrics) | 4.0 | The Story Index |
| Gemini text-to-speech, per-message speech and the Media Library | 4.0 | ElevenLabs audiobooks in the book (4.13) |
| AI Document Generator, podcasts and novelisation/EPUB export | 4.0 | — |
| Archive PDF export | 4.x | Story export and the AI connection |
| Kokoro on-device voices | 4.14.1 | ElevenLabs only |

---

*End of Story Engine Technical Architecture & Design Document v2.0*
