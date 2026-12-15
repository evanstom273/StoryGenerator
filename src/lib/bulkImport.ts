import { strFromU8, unzipSync } from "fflate";

/**
 * Bulk import: turns the picked files into the export documents inside them. A file can be one
 * JSON export, a JSON array of exports, or a .zip of them (like the app's own bulk exports).
 */

export interface ImportDocument {
  /** Where it came from: "Jake.json", or "characters.zip › Jake.json". */
  source: string;
  data: unknown;
}

export interface ImportProblem {
  source: string;
  reason: string;
}

const isZip = (name: string, bytes: Uint8Array) =>
  name.toLowerCase().endsWith(".zip") || (bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04);

function parseJson(source: string, text: string, documents: ImportDocument[], problems: ImportProblem[]) {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    problems.push({ source, reason: "isn't valid JSON" });
    return;
  }
  if (Array.isArray(parsed)) {
    parsed.forEach((data, at) => documents.push({ source: `${source} #${at + 1}`, data }));
  } else {
    documents.push({ source, data: parsed });
  }
}

export function readImportFiles(files: Array<{ name: string; bytes: Uint8Array }>): { documents: ImportDocument[]; problems: ImportProblem[] } {
  const documents: ImportDocument[] = [];
  const problems: ImportProblem[] = [];
  for (const file of files) {
    if (!isZip(file.name, file.bytes)) {
      parseJson(file.name, strFromU8(file.bytes), documents, problems);
      continue;
    }
    let entries: Record<string, Uint8Array>;
    try {
      entries = unzipSync(file.bytes);
    } catch {
      problems.push({ source: file.name, reason: "couldn't be opened as a zip" });
      continue;
    }
    for (const [path, bytes] of Object.entries(entries).sort(([a], [b]) => a.localeCompare(b))) {
      const base = path.split("/").pop() ?? path;
      // Skip folders and the hidden files zips pick up on a Mac.
      if (!base || path.endsWith("/") || base.startsWith(".") || path.startsWith("__MACOSX/")) continue;
      if (!base.toLowerCase().endsWith(".json")) continue;
      parseJson(`${file.name} › ${base}`, strFromU8(bytes), documents, problems);
    }
  }
  return { documents, problems };
}

/** One line summing up a bulk import: "Imported 7 character sheets. Skipped 1: Notes.json (isn't valid JSON)." */
export function describeImportResult(count: number, nouns: [singular: string, plural: string], problems: ImportProblem[]): string {
  const imported = count ? `Imported ${count} ${count === 1 ? nouns[0] : nouns[1]}.` : `Nothing imported.`;
  if (!problems.length) return imported;
  const listed = problems.slice(0, 5).map((p) => `${p.source} (${p.reason})`).join("; ");
  return `${imported} Skipped ${problems.length}: ${listed}${problems.length > 5 ? "; …" : ""}.`;
}
