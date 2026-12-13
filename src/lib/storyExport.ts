import type { ExportFormat, PlayerCharacter, StoryExportBundle, StoryMessage } from "../types/models";
import { formatDateTime } from "./dates";
import { serializeStoryExportPdf } from "./storyExportPdf";
import { parseActionSegments } from "./storyText/parseActionSegments";
import { parseSceneBlocks } from "./storyText/parseSceneBlocks";
import {
  normalizePlayerCharacterAliases,
  normalizePlayerCharacterKnownTies,
  resolvePlayerCharacterSceneName,
} from "./playerCharacterPrompt";
import { resolveUserTranscriptSpeaker } from "./storyText/directorMode";

function resolveSpeakerLabel(
  message: StoryMessage,
  playerCharacter: PlayerCharacter,
  playerSceneName?: string,
) {
  if (message.role === "user") {
    return resolveUserTranscriptSpeaker(message, {
      legalName: playerCharacter.name,
      sceneName: playerSceneName,
    });
  }

  if (message.speakerName?.trim()) {
    return message.speakerName.trim();
  }

  if (message.speakerType === "narrator") {
    return "";
  }

  if (message.role === "system" || message.speakerType === "system") {
    return "System";
  }

  return "Assistant";
}

function buildTranscriptLines(bundle: StoryExportBundle) {
  const playerSceneName = resolvePlayerCharacterSceneName(bundle.playerCharacter, {
    recentMessages: bundle.messages,
  });

  return [...bundle.messages].sort((a, b) => a.timestamp.localeCompare(b.timestamp)).flatMap((message) => {
    const timestamp = `[${formatDateTime(message.timestamp)}] `;
    if (message.role !== "assistant") {
      const speaker = resolveSpeakerLabel(message, bundle.playerCharacter, playerSceneName);
      const prefix = speaker ? `${speaker}: ` : "";
      const plain = parseActionSegments(message.content)
        .map((segment) => segment.text)
        .join("")
        .replace(/\*\*/g, "");
      return [`${timestamp}${prefix}${plain}`];
    }

    const metadataSpeaker = resolveSpeakerLabel(message, bundle.playerCharacter, playerSceneName);
    return parseSceneBlocks(message.content).map((block) => {
      const blockSpeaker = block.speakerLabel?.trim();
      const speaker = blockSpeaker && !/^narrator$/i.test(blockSpeaker)
        ? blockSpeaker
        : !blockSpeaker && !/^narrator$/i.test(metadataSpeaker) && metadataSpeaker !== "Assistant"
          ? metadataSpeaker
          : "";
      const prefix = speaker ? `${speaker}: ` : "";
      const plain = parseActionSegments(block.text)
        .map((segment) => segment.text)
        .join("")
        .replace(/\*\*/g, "");
      return `${timestamp}${prefix}${plain}`;
    });
  });
}

function toJson(bundle: StoryExportBundle) {
  return JSON.stringify(bundle, null, 2);
}

/**
 * Clean story transcript export: no metadata, Story State, indexes, summaries,
 * character sheets, or relationship data. This is intentionally just the
 * chronological transcript.
 */
export function serializeStoryTranscriptMarkdown(bundle: StoryExportBundle) {
  const transcript = buildTranscriptLines(bundle);
  return transcript.length ? `${transcript.join("\n")}\n` : "";
}

function toMarkdown(bundle: StoryExportBundle) {
  const lines: string[] = [];

  lines.push(`# ${bundle.story.title}`);
  lines.push("");
  lines.push("## Story Details");
  lines.push(`- **Universe:** ${bundle.universe.name}`);
  lines.push(`- **Player Character:** ${bundle.playerCharacter.name}`);
  lines.push(`- **Created:** ${formatDateTime(bundle.story.createdAt)}`);
  lines.push(`- **Updated:** ${formatDateTime(bundle.story.updatedAt)}`);
  lines.push("");

  lines.push("## Universe");
  lines.push(`- **Name:** ${bundle.universe.name}`);
  lines.push(`- **Wiki URL:** ${bundle.universe.wikiUrl || "Not provided"}`);
  lines.push(`- **Description:** ${bundle.universe.description || "No description"}`);
  lines.push("");

  lines.push("## Player Character");
  lines.push(`- **Name:** ${bundle.playerCharacter.name}`);
  lines.push(`- **Age:** ${bundle.playerCharacter.age || "Not specified"}`);
  lines.push(`- **Gender:** ${bundle.playerCharacter.gender || "Not specified"}`);
  lines.push(`- **Species:** ${bundle.playerCharacter.species || "Not specified"}`);
  lines.push(`- **Pronouns:** ${bundle.playerCharacter.pronouns || "Not specified"}`);
  lines.push(`- **Appearance:** ${bundle.playerCharacter.appearance || "Not specified"}`);
  lines.push(`- **Personality:** ${bundle.playerCharacter.personality || "Not specified"}`);
  if (bundle.playerCharacter.speechStyle?.trim()) lines.push(`- **How they talk:** ${bundle.playerCharacter.speechStyle.trim()}`);
  lines.push(`- **Background:** ${bundle.playerCharacter.background || "Not specified"}`);
  lines.push(`- **Goals:** ${bundle.playerCharacter.goals || "Not specified"}`);
  const aliases = normalizePlayerCharacterAliases(bundle.playerCharacter.aliases);
  if (aliases.length) {
    lines.push(`- **Aliases:** ${aliases.join(", ")}`);
  }
  const ties = normalizePlayerCharacterKnownTies(bundle.playerCharacter.knownTies);
  if (ties.length) {
    lines.push(`- **Known ties:** ${ties.join("; ")}`);
  }
  lines.push(`- **Notes:** ${bundle.playerCharacter.notes || "Not specified"}`);
  lines.push("");

  if (bundle.storyIndex) {
    const idx = bundle.storyIndex;
    lines.push("## Story Index");
    lines.push("");

    lines.push("### Chapter Summaries");
    lines.push("");
    if (idx.chapterSummaries.length === 0) {
      lines.push("*No chapter summaries indexed.*");
      lines.push("");
    } else {
      for (const ch of idx.chapterSummaries) {
        lines.push(`#### ${ch.chapterLabel}`);
        lines.push(`*Source messages: ${ch.sourceMessageIds.length}*`);
        lines.push("");
        lines.push(ch.summary.trim());
        lines.push("");
      }
    }

    lines.push("### Characters");
    lines.push("");
    if (idx.characters.length === 0) {
      lines.push("*No characters indexed.*");
      lines.push("");
    } else {
      for (const char of idx.characters) {
        const status = char.status ? ` (${char.status})` : "";
        lines.push(`#### ${char.canonicalName}${status}`);
        lines.push(`- **Aliases:** ${char.aliases.length ? char.aliases.join(", ") : "None"}`);
        if (char.description) {
          lines.push(`- **Description:** ${char.description}`);
        }
        if (char.developments.length) {
          lines.push("- **Key Developments:**");
          for (const dev of char.developments) {
            lines.push(`  - ${dev}`);
          }
        }
        lines.push(`- **Provenance:** ${char.provenance.length} source message${char.provenance.length === 1 ? "" : "s"}`);
        lines.push("");
      }
    }

    lines.push("### Relationships");
    lines.push("");
    if (idx.relationships.length === 0) {
      lines.push("*No relationships indexed.*");
      lines.push("");
    } else {
      const charMap = new Map(idx.characters.map((c) => [c.id, c.canonicalName]));
      // Prefer the Story Index's current canonical identity. Only fall back to
      // the original player-character sheet name if the protagonist has no
      // indexed character record yet.
      if (bundle.playerCharacter && !charMap.has(bundle.playerCharacter.id)) {
        charMap.set(bundle.playerCharacter.id, bundle.playerCharacter.name);
      }
      for (const rel of idx.relationships) {
        const nameA = charMap.get(rel.characterIdA) || rel.characterIdA;
        const nameB = charMap.get(rel.characterIdB) || rel.characterIdB;
        const state = rel.state ? ` (${rel.state})` : "";
        lines.push(`#### ${nameA} & ${nameB}${state}`);
        lines.push(`- **Nature:** ${rel.nature}`);
        if (rel.nicknames?.length) lines.push(`- **What they call each other:** ${rel.nicknames.join("; ")}`);
        if (rel.developments.length) {
          lines.push("- **Key Developments:**");
          for (const dev of rel.developments) {
            lines.push(`  - ${dev}`);
          }
        }
        lines.push(`- **Provenance:** ${rel.provenance.length} source message${rel.provenance.length === 1 ? "" : "s"}`);
        lines.push("");
      }
    }

    lines.push("### Locations");
    lines.push("");
    const locations = idx.locations ?? [];
    if (locations.length === 0) {
      lines.push("*No locations indexed.*");
      lines.push("");
    } else {
      for (const place of locations) {
        const tags = [place.kind, place.status === "former" ? "former" : "", place.pinned ? "pinned" : ""].filter(Boolean).join(", ");
        lines.push(`#### ${place.name}${tags ? ` (${tags})` : ""}`);
        if (place.aliases.length) lines.push(`- **Also called:** ${place.aliases.join(", ")}`);
        if (place.associations.length) lines.push(`- **Who:** ${place.associations.join("; ")}`);
        if (place.description) lines.push(`- **Details:** ${place.description}`);
        if (place.developments.length) {
          lines.push("- **Changes:**");
          for (const dev of place.developments) lines.push(`  - ${dev}`);
        }
        lines.push("");
      }
    }

    const facts = idx.knowledge ?? [];
    if (facts.length) {
      lines.push("### Who knows what");
      lines.push("");
      for (const fact of facts) {
        lines.push(`- **${fact.name}**${fact.status === "out" ? " (common knowledge)" : ""}${fact.knownBy.length ? ` · knows: ${fact.knownBy.join(", ")}` : ""}${fact.unknownTo.length ? ` · doesn't know: ${fact.unknownTo.join(", ")}` : ""}`);
      }
      lines.push("");
    }

    const openThreads = idx.threads ?? [];
    if (openThreads.length) {
      lines.push("### Open threads");
      lines.push("");
      for (const thread of openThreads) {
        lines.push(`- **${thread.name}**${thread.kind ? ` (${thread.kind})` : ""}${thread.due ? ` · due ${thread.due}` : ""}${thread.status === "resolved" ? " · resolved" : ""}${thread.involves.length ? ` · ${thread.involves.join(", ")}` : ""}${thread.description ? ` · ${thread.description}` : ""}`);
        for (const dev of thread.developments) lines.push(`  - ${dev}`);
      }
      lines.push("");
    }

    const bits = idx.runningBits ?? [];
    if (bits.length) {
      lines.push("### Running bits");
      lines.push("");
      for (const bit of bits) {
        lines.push(`- **${bit.name}**${bit.owner ? ` (${bit.owner}'s)` : ""}${bit.status === "keep" ? " · keep" : bit.status === "rest" || bit.status === "active" ? " · rest" : ""}${bit.spreadTo.length ? ` · picked up by ${bit.spreadTo.join(", ")}` : ""}${bit.description ? ` · ${bit.description}` : ""}`);
      }
      lines.push("");
    }

    lines.push("### Belongings");
    lines.push("");
    const belongings = idx.items ?? [];
    if (belongings.length === 0) {
      lines.push("*No belongings indexed.*");
      lines.push("");
    } else {
      for (const thing of belongings) {
        const tags = [thing.status === "gone" ? "gone" : "", thing.pinned ? "pinned" : ""].filter(Boolean).join(", ");
        lines.push(`#### ${thing.name}${tags ? ` (${tags})` : ""}`);
        if (thing.aliases.length) lines.push(`- **Also called:** ${thing.aliases.join(", ")}`);
        if (thing.owner) lines.push(`- **Belongs to:** ${thing.owner}`);
        if (thing.whereabouts) lines.push(`- **Where it is now:** ${thing.whereabouts}`);
        if (thing.description) lines.push(`- **Details:** ${thing.description}`);
        if (thing.developments.length) {
          lines.push("- **Changes:**");
          for (const dev of thing.developments) lines.push(`  - ${dev}`);
        }
        lines.push("");
      }
    }
  }

  lines.push("## Transcript");
  lines.push("");
  const transcript = buildTranscriptLines(bundle);
  lines.push(transcript.length ? transcript.join("\n") : "No conversation history yet.");
  lines.push("");

  return lines.join("\n");
}

function toText(bundle: StoryExportBundle) {
  let text = `${bundle.story.title}

Story
- Universe: ${bundle.universe.name}
- Player Character: ${bundle.playerCharacter.name}
- Created: ${formatDateTime(bundle.story.createdAt)}
- Updated: ${formatDateTime(bundle.story.updatedAt)}

Universe
- Name: ${bundle.universe.name}
- Wiki URL: ${bundle.universe.wikiUrl || "Not provided"}
- Description: ${bundle.universe.description || "No description"}

Player Character
- Name: ${bundle.playerCharacter.name}
- Age: ${bundle.playerCharacter.age || "Not specified"}
- Gender: ${bundle.playerCharacter.gender || "Not specified"}
- Species: ${bundle.playerCharacter.species || "Not specified"}
- Pronouns: ${bundle.playerCharacter.pronouns || "Not specified"}
- Appearance: ${bundle.playerCharacter.appearance || "Not specified"}
- Personality: ${bundle.playerCharacter.personality || "Not specified"}
- Background: ${bundle.playerCharacter.background || "Not specified"}
- Goals: ${bundle.playerCharacter.goals || "Not specified"}
${normalizePlayerCharacterAliases(bundle.playerCharacter.aliases).length ? `- Aliases: ${normalizePlayerCharacterAliases(bundle.playerCharacter.aliases).join(", ")}` : ""}
${normalizePlayerCharacterKnownTies(bundle.playerCharacter.knownTies).length ? `- Known ties: ${normalizePlayerCharacterKnownTies(bundle.playerCharacter.knownTies).join("; ")}` : ""}
- Notes: ${bundle.playerCharacter.notes || "Not specified"}
`;

  if (bundle.storyIndex) {
    const idx = bundle.storyIndex;
    text += `
Story Index

Chapter Summaries:
${idx.chapterSummaries.length ? idx.chapterSummaries.map((ch) => `[${ch.chapterLabel}] (${ch.sourceMessageIds.length} messages):\n${ch.summary}`).join("\n\n") : "No chapter summaries indexed."}

Characters:
${idx.characters.length ? idx.characters.map((c) => `- ${c.canonicalName}${c.status ? ` (${c.status})` : ""}\n  Aliases: ${c.aliases.join(", ") || "None"}\n  Description: ${c.description || "None"}\n  Developments: ${c.developments.join("; ") || "None"}\n  Provenance: ${c.provenance.length} messages`).join("\n\n") : "No characters indexed."}

Relationships:
${idx.relationships.length ? idx.relationships.map((r) => {
  const charMap = new Map(idx.characters.map((c) => [c.id, c.canonicalName]));
  // Prefer the Story Index's current canonical identity. Only fall back to
  // the original player-character sheet name if the protagonist has no
  // indexed character record yet.
  if (bundle.playerCharacter && !charMap.has(bundle.playerCharacter.id)) {
    charMap.set(bundle.playerCharacter.id, bundle.playerCharacter.name);
  }
  const nameA = charMap.get(r.characterIdA) || r.characterIdA;
  const nameB = charMap.get(r.characterIdB) || r.characterIdB;
  return `- ${nameA} & ${nameB}${r.state ? ` (${r.state})` : ""}\n  Nature: ${r.nature}\n  Developments: ${r.developments.join("; ") || "None"}\n  Provenance: ${r.provenance.length} messages`;
}).join("\n\n") : "No relationships indexed."}

Locations:
${(idx.locations ?? []).length ? (idx.locations ?? []).map((l) => `- ${l.name}${l.kind ? ` [${l.kind}]` : ""}${l.status === "former" ? " (former)" : ""}\n  Also called: ${l.aliases.join(", ") || "None"}\n  Who: ${l.associations.join("; ") || "None"}\n  Details: ${l.description || "None"}\n  Changes: ${l.developments.join("; ") || "None"}`).join("\n\n") : "No locations indexed."}

Belongings:
${(idx.items ?? []).length ? (idx.items ?? []).map((i) => `- ${i.name}${i.status === "gone" ? " (gone)" : ""}\n  Belongs to: ${i.owner || "Unknown"}\n  Where it is now: ${i.whereabouts || "Unknown"}\n  Details: ${i.description || "None"}\n  Changes: ${i.developments.join("; ") || "None"}`).join("\n\n") : "No belongings indexed."}
`;
  }

  text += `
Transcript
${buildTranscriptLines(bundle).join("\n") || "No conversation history yet."}
`;

  return text;
}

export function serializeStoryExport(
  bundle: StoryExportBundle,
  format: ExportFormat,
) {
  const exporters: Record<
    ExportFormat,
    { serialize: (data: StoryExportBundle) => BlobPart; mimeType: string }
  > = {
    json: { serialize: toJson, mimeType: "application/json" },
    markdown: { serialize: toMarkdown, mimeType: "text/markdown" },
    txt: { serialize: toText, mimeType: "text/plain" },
    pdf: { serialize: serializeStoryExportPdf, mimeType: "application/pdf" },
  };

  const exporter = exporters[format] ?? exporters.txt;
  return { content: exporter.serialize(bundle), mimeType: exporter.mimeType };
}
