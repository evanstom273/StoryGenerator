# Cloud sync & backup

StoryEngine still works local-first: everything lives in the browser's IndexedDB and
the app works offline. Cloud sync adds two things on top, both hosted on the same
Cloudflare Worker that serves the app:

| Piece | Cloudflare product | What it does |
| --- | --- | --- |
| **Sync** | D1 database `storyengine-sync` (binding `SYNC_DB`) | Keeps universes, characters, stories, messages, chapters, Story State, Story Index and the Recently deleted bin the same on every device. |
| **Cloud backups** | R2 bucket `storyengine-backups` (binding `BACKUPS`) | Whole-workspace backup files. The latest 30 are kept. |
| **The lock** | Worker secret `SYNC_TOKEN` | Every `/api/*` request must carry this key. Without the secret set, the APIs refuse everything (503) and store nothing. |

Never synced or uploaded: **AI settings and API keys** (they stay on each device; the
server also rejects them), background jobs, per-device UI state, local auto-backups,
developer notes and MetaChat conversations.

## One-time setup

1. **Set the sync key on the Worker.** Cloudflare dashboard → Workers & Pages →
   `storygenerator` → Settings → Variables and Secrets → Add → type **Secret**, name
   `SYNC_TOKEN`, value: a long random password (use a password manager; 30+
   characters). Save and deploy.
2. **Turn it on, on each device.** StoryEngine → Settings → Data → Cloud sync &
   backup → paste the same key → *Turn on cloud sync*. Do the device with the most
   up-to-date stories first; every other device then downloads them.

The D1 database, its `records` table and the R2 bucket already exist and are wired up
in `wrangler.jsonc`.

## How sync works

- Every write to a synced store (`src/lib/idb.ts`) also records "this record changed
  at this time" in a local `syncOutbox` store, in the same transaction, so nothing can
  be saved without being queued.
- `src/lib/sync/syncEngine.ts` runs a pass: **pull** other devices' changes from D1,
  apply them, then **push** the queue. It runs at start-up, ~4 seconds after you change
  something, every minute while the app is open, and when you come back online
  (`src/lib/sync/CloudSyncScheduler.tsx`). *Sync now* in Settings runs one immediately.
- **Last write wins, per record.** Each change carries the time it was made; the server
  (`worker/api.ts`) never lets an older change overwrite a newer one, and a device never
  lets an older remote change overwrite a newer unsent local one.
- **Deletes sync** as deletes (tombstones), so a message deleted on the phone disappears
  on the laptop too, and appears in its Recently deleted bin.
- **Turning sync on** first queues everything already on the device (stamped with each
  record's own time), then pulls, so edits made while sync was off are not lost.

## How cloud backups work

- Every scheduled automatic backup (Settings → Data → Automatic backups) also uploads
  a copy to R2 while sync is on, plus whenever you press *Back up to cloud now*.
- *Restore* on a cloud backup adds back anything missing on this device; it never
  deletes or overwrites what is already there.

## Things to know

- "Delete All Stories" and similar clear-outs sync too: they empty every device.
  Cloud backups are the safety net for that.
- Two devices editing the *same* message at the same moment: the later edit wins.
- Single records over ~1.8 MB can't sync (D1's limit); Settings reports how many were
  skipped. Normal stories are nowhere near this.
- Optional extra lock: Cloudflare Zero Trust → Access can put a login in front of the
  whole site. Not required; the sync key already protects the data.

## Code map

- `worker/index.ts`: Worker entry (serves the app, sends `/api/*` to the API).
- `worker/api.ts`: auth, `/api/sync/push`, `/api/sync/pull`, `/api/backups`.
- `src/lib/sync/`: shared store list, per-device settings, sync engine, scheduler, cloud backups.
- `src/components/settings/CloudSyncPanel.tsx`: the Settings → Data panel.

## AI connection (ChatGPT, Claude)

A secret connector link that lets ChatGPT or Claude read StoryEngine directly, so story
archives don't need uploading. It reads the synced copy in D1, so it sees whatever your
devices have synced.

**Set up:** Settings → Data → Cloud sync & backup → AI connection → choose *Look only* or
*Look and edit* → *Turn on and make a link* → *Copy*. In ChatGPT (developer mode):
Settings → Connectors → add a custom connector, paste the link, authentication **none**.
In Claude: add a custom connector with the same link.

**Tools:** `search`, `list_stories`, `get_story` (with its chapter list), `read_chapter`
(a chapter's transcript, `latest` for the newest; entries headed **YOU** are your own
turns and Director notes, **STORYENGINE** ones were generated), `get_story_index`,
`list_characters`, `get_character`, `list_universes`, `get_universe`, `get_changelog`,
`get_design_document`. With *Look and edit* also `generate_character`,
`create_character` and `update_character`; those sheets reach your devices at their next
sync.

**`generate_character`** is the one to use for new characters: the AI gives a name and a
character concept, and StoryEngine writes the rest with its own generator, the same code as
the *Generate character details* button, on your device with your AI settings. The sheet
is queued until StoryEngine is open on one of your devices (within a minute if it is open
now), then synced back; the AI can read the finished sheet with `get_character`. Only empty
fields are filled. A failure (e.g. no API key on that device) is retried every 10 minutes,
up to 5 times, and shown on the sheet.

**Safety:** the link is the key, so keep it private. *New link* stops the old one
straight away, and *Turn off* stops it completely. Only a hash of the key is stored. The
AI connection never sees API keys or AI settings, and can't write or delete story
content.

**Code:** `worker/mcp/` (protocol, tools, D1 access, link storage) and
`src/components/settings/AiConnectionSection.tsx`.
