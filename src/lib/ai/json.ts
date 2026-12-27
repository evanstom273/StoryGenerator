export function extractFirstJsonObject(text: string) {
  const trimmed = text.trim();
  const start = trimmed.indexOf("{");
  if (start === -1) {
    return null;
  }

  let depth = 0;
  let inString = false;
  let stringChar = '"';
  let escape = false;

  for (let i = start; i < trimmed.length; i += 1) {
    const char = trimmed[i];

    if (escape) {
      escape = false;
      continue;
    }
    if (char === "\\") {
      escape = true;
      continue;
    }
    if (inString) {
      if (char === stringChar) {
        inString = false;
      }
      continue;
    }
    if (char === '"' || char === "'") {
      inString = true;
      stringChar = char;
      continue;
    }

    if (char === "{") {
      depth += 1;
    } else if (char === "}") {
      depth -= 1;
      if (depth === 0) {
        return trimmed.slice(start, i + 1);
      }
    }
  }

  return null;
}

function fixSingleQuotedJson(text: string): string {
  let result = "";
  let i = 0;
  while (i < text.length) {
    const char = text[i];
    if (char === "'") {
      result += '"';
      i++;
      while (i < text.length) {
        const c = text[i];
        if (c === "\\") {
          const next = text[i + 1];
          if (next === "'") {
            result += "'";
            i += 2;
          } else if (next === '"') {
            result += '\\"';
            i += 2;
          } else {
            result += c + (next ?? "");
            i += 2;
          }
        } else if (c === '"') {
          result += '\\"';
          i++;
        } else if (c === "'") {
          result += '"';
          i++;
          break;
        } else {
          result += c;
          i++;
        }
      }
    } else if (char === '"') {
      result += '"';
      i++;
      while (i < text.length) {
        const c = text[i];
        if (c === "\\") {
          result += c + (text[i + 1] ?? "");
          i += 2;
        } else if (c === '"') {
          result += '"';
          i++;
          break;
        } else {
          result += c;
          i++;
        }
      }
    } else {
      result += char;
      i++;
    }
  }
  return result;
}

// Attempts to recover a valid JSON object from a truncated string by finding the
// last position where all open braces can be safely closed. Drops incomplete
// trailing fields rather than failing entirely.
export function tryRepairTruncatedJson(text: string): string | null {
  const trimmed = text.trim();
  const start = trimmed.indexOf("{");
  if (start === -1) return null;

  let depth = 0;
  let inString = false;
  let stringChar = '"';
  let escape = false;
  // safePoints[d] = last position (exclusive) where depth was d and we just closed an object/array
  const safePoints: number[] = [];

  for (let i = start; i < trimmed.length; i++) {
    const char = trimmed[i];

    if (escape) {
      escape = false;
      continue;
    }
    if (char === "\\") {
      escape = true;
      continue;
    }
    if (inString) {
      if (char === stringChar) {
        inString = false;
      }
      continue;
    }
    if (char === '"' || char === "'") {
      inString = true;
      stringChar = char;
      continue;
    }

    if (char === "{") {
      depth += 1;
    } else if (char === "}") {
      depth -= 1;
      if (depth === 0) {
        return trimmed.slice(start, i + 1);
      }
      safePoints[depth] = i + 1;
    } else if (char === "]") {
      safePoints[depth] = i + 1;
    }
  }

  if (depth <= 0) return null;

  // Try each recorded safe point from deepest to shallowest
  for (let d = depth; d >= 1; d--) {
    const pos = safePoints[d];
    if (pos === undefined) continue;
    const candidate = trimmed.slice(start, pos) + "}".repeat(d);
    try {
      JSON.parse(candidate);
      return candidate;
    } catch {
      // try shallower
    }
  }

  return null;
}

export function safeParseJsonObject<T>(text: string): T | null {
  const tryParse = (str: string): T | null => {
    try {
      const value = JSON.parse(str) as unknown;
      if (!value || typeof value !== "object" || Array.isArray(value)) {
        return null;
      }
      return value as T;
    } catch {
      return null;
    }
  };

  const direct = tryParse(text);
  if (direct !== null) return direct;

  const fixed = fixSingleQuotedJson(text);
  if (fixed !== text) return tryParse(fixed);

  return null;
}


/**
 * Escapes speech marks (and raw line breaks) a model left bare inside a JSON string, e.g.
 * {"a":"Jake said "no" twice"}. A quote only ends a string when what follows it could be
 * JSON. Only for text that already failed to parse; the caller parses the result.
 */
export function escapeBareQuotes(text: string): string {
	let out = "";
	let inString = false;
	for (let i = 0; i < text.length; i += 1) {
		const char = text[i]!;
		if (!inString) {
			if (char === '"') inString = true;
			out += char;
		} else if (char === "\\") {
			out += char + (text[i + 1] ?? "");
			i += 1;
		} else if (char === "\n" || char === "\r") {
			out += char === "\n" ? "\\n" : "\\r";
		} else if (char === '"') {
			if (/^\s*(?:$|[:}\]]|,\s*(?:["{[}\]\d-]|true\b|false\b|null\b))/.test(text.slice(i + 1, i + 200))) {
				inString = false;
				out += char;
			} else {
				out += '\\"';
			}
		} else {
			out += char;
		}
	}
	return out;
}
