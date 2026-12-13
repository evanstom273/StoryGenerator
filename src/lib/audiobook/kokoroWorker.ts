/// <reference lib="webworker" />
/**
 * Runs Kokoro off the main thread. The model is downloaded once from
 * Hugging Face and cached by the browser; after that it works offline.
 * Uses the GPU (WebGPU) when the device has it, otherwise the CPU.
 */
import { KokoroTTS } from "kokoro-js";

type Request =
  | { type: "load"; id: number }
  | { type: "generate"; id: number; text: string; voice: string; speed?: number };

const MODEL_ID = "onnx-community/Kokoro-82M-v1.0-ONNX";
let ttsPromise: Promise<KokoroTTS> | null = null;
let device: "webgpu" | "wasm" = "wasm";

const scope = self as unknown as DedicatedWorkerGlobalScope;

// "Failed to fetch" on its own doesn't say what failed; name the file and site.
const originalFetch = scope.fetch.bind(scope);
scope.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
  try {
    return await originalFetch(input, init);
  } catch (error) {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    let where = url;
    try {
      const parsed = new URL(url, scope.location.href);
      where = `${parsed.pathname.split("/").pop() || parsed.pathname} from ${parsed.host}`;
    } catch {}
    throw new Error(`Couldn't download ${where} (${error instanceof Error ? error.message : String(error)}). Check your connection, or whether something on the phone is blocking that site.`);
  }
};

/** Phones get the smaller (~90 MB) model: far less to download, and steadier than the GPU build. */
function isPhone() {
  const agent = scope.navigator.userAgent ?? "";
  const data = (scope.navigator as Navigator & { userAgentData?: { mobile?: boolean } }).userAgentData;
  return Boolean(data?.mobile) || /Android|iPhone|iPad|Mobile/i.test(agent);
}

function load(): Promise<KokoroTTS> {
  if (ttsPromise) return ttsPromise;
  const progress = (info: unknown) => scope.postMessage({ type: "progress", info });
  ttsPromise = (async () => {
    // Only use the GPU when the device actually offers one (some browsers expose WebGPU without an adapter).
    let hasGpu = false;
    if (!isPhone()) {
      try {
        const gpu = (navigator as Navigator & { gpu?: { requestAdapter(): Promise<unknown> } }).gpu;
        hasGpu = Boolean(gpu && (await gpu.requestAdapter()));
      } catch {
        hasGpu = false;
      }
    }
    if (hasGpu) {
      try {
        device = "webgpu";
        return await KokoroTTS.from_pretrained(MODEL_ID, { dtype: "fp32", device: "webgpu", progress_callback: progress });
      } catch {
        // Some phones advertise WebGPU but can't run the model; fall back to the CPU.
      }
    }
    device = "wasm";
    return KokoroTTS.from_pretrained(MODEL_ID, { dtype: "q8", device: "wasm", progress_callback: progress });
  })();
  ttsPromise.catch(() => {
    ttsPromise = null;
  });
  return ttsPromise;
}

scope.onmessage = async (event: MessageEvent<Request>) => {
  const message = event.data;
  try {
    const tts = await load();
    if (message.type === "load") {
      scope.postMessage({ type: "loaded", id: message.id, device });
      return;
    }
    const audio = await tts.generate(message.text, {
      // Voice ids are checked against KOKORO_VOICES before they get here.
      voice: message.voice as never,
      speed: message.speed ?? 1,
    });
    const samples = audio.audio as Float32Array;
    scope.postMessage({ type: "audio", id: message.id, samples, rate: audio.sampling_rate }, [samples.buffer]);
  } catch (error) {
    scope.postMessage({ type: "error", id: message.id, message: error instanceof Error ? error.message : String(error) });
  }
};
