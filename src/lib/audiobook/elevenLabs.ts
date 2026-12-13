import type { VoiceGender, VoiceOption } from "./voices";

/**
 * ElevenLabs, with the person's own key. The key stays on this device only:
 * it is never synced, backed up or sent anywhere but ElevenLabs.
 */

const KEY = "story-engine:elevenlabs:key";
const API = "https://api.elevenlabs.io/v1";

export function readElevenLabsKey(): string {
  try {
    return localStorage.getItem(KEY)?.trim() ?? "";
  } catch {
    return "";
  }
}

export function saveElevenLabsKey(key: string) {
  try {
    if (key.trim()) localStorage.setItem(KEY, key.trim());
    else localStorage.removeItem(KEY);
  } catch {}
}

async function request(path: string, key: string, init: RequestInit = {}): Promise<Response> {
  const response = await fetch(`${API}${path}`, {
    ...init,
    headers: { "xi-api-key": key, ...(init.headers ?? {}) },
  });
  if (!response.ok) {
    let detail = "";
    try {
      const body = await response.json();
      detail = body?.detail?.message ?? body?.detail?.status ?? (typeof body?.detail === "string" ? body.detail : "");
    } catch {}
    if (response.status === 401) throw new Error("ElevenLabs didn't accept the key. Check it in Settings → AI.");
    if (response.status === 402 || /quota|credits/i.test(detail)) throw new Error("Not enough ElevenLabs credits left for this.");
    throw new Error(detail || `ElevenLabs request failed (${response.status}).`);
  }
  return response;
}

export async function elevenLabsVoices(key: string): Promise<VoiceOption[]> {
  const body = await (await request("/voices", key)).json();
  return (body?.voices ?? []).map((voice: any): VoiceOption => {
    const gender = String(voice?.labels?.gender ?? "").toLowerCase();
    return {
      id: String(voice.voice_id),
      name: String(voice.name ?? voice.voice_id),
      gender: (gender === "female" ? "female" : gender === "male" ? "male" : "unknown") as VoiceGender,
      accent: String(voice?.labels?.accent ?? ""),
    };
  });
}

export type ElevenModel = { id: string; name: string; costPerCharacter: number };

export async function elevenLabsModels(key: string): Promise<ElevenModel[]> {
  const body = await (await request("/models", key)).json();
  return (Array.isArray(body) ? body : [])
    .filter((model: any) => model?.can_do_text_to_speech !== false)
    .map((model: any) => ({
      id: String(model.model_id),
      name: String(model.name ?? model.model_id),
      costPerCharacter: Number(model?.model_rates?.character_cost_multiplier ?? 1) || 1,
    }));
}

/** Credits left this month. */
export async function elevenLabsCredits(key: string): Promise<{ used: number; limit: number; remaining: number }> {
  const body = await (await request("/user/subscription", key)).json();
  const used = Number(body?.character_count ?? 0);
  const limit = Number(body?.character_limit ?? 0);
  return { used, limit, remaining: Math.max(0, limit - used) };
}

/** One line of speech as MP3 bytes. */
export async function elevenLabsSpeak(key: string, text: string, voiceId: string, modelId: string): Promise<ArrayBuffer> {
  const response = await request(`/text-to-speech/${encodeURIComponent(voiceId)}?output_format=mp3_44100_128`, key, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "audio/mpeg" },
    body: JSON.stringify({ text, model_id: modelId }),
  });
  return response.arrayBuffer();
}

/** The cheapest sensible model: Flash or Turbo if the account has one. */
export function defaultElevenModel(models: ElevenModel[]): string | undefined {
  const english = models.filter((model) => !/sts|speech[-_ ]to/i.test(model.id));
  const sorted = [...english].sort((a, b) => a.costPerCharacter - b.costPerCharacter);
  return (sorted.find((model) => /flash|turbo/i.test(model.id)) ?? sorted[0])?.id;
}
