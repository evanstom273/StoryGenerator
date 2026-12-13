/** Main-thread side of the Kokoro worker. */

export type ModelProgress = { file?: string; loaded?: number; total?: number; status?: string; progress?: number };

type Pending = { resolve: (value: any) => void; reject: (error: Error) => void };

let worker: Worker | null = null;
let nextId = 1;
const pending = new Map<number, Pending>();
const progressListeners = new Set<(progress: ModelProgress) => void>();

function getWorker(): Worker {
  if (worker) return worker;
  worker = new Worker(new URL("./kokoroWorker.ts", import.meta.url), { type: "module" });
  worker.onmessage = (event: MessageEvent) => {
    const data = event.data;
    if (data.type === "progress") {
      progressListeners.forEach((listener) => listener(data.info as ModelProgress));
      return;
    }
    const entry = pending.get(data.id);
    if (!entry) return;
    pending.delete(data.id);
    if (data.type === "error") entry.reject(new Error(data.message));
    else entry.resolve(data);
  };
  worker.onerror = (event) => {
    pending.forEach((entry) => entry.reject(new Error(event.message || "The voice engine stopped.")));
    pending.clear();
    worker = null;
  };
  return worker;
}

function call<T>(message: Record<string, unknown>): Promise<T> {
  const id = nextId++;
  return new Promise<T>((resolve, reject) => {
    pending.set(id, { resolve, reject });
    getWorker().postMessage({ ...message, id });
  });
}

export function onKokoroProgress(listener: (progress: ModelProgress) => void) {
  progressListeners.add(listener);
  return () => progressListeners.delete(listener);
}

/** Downloads (first time) and starts the model; resolves with the device it's running on. */
export async function loadKokoro(): Promise<"webgpu" | "wasm"> {
  const result = await call<{ device: "webgpu" | "wasm" }>({ type: "load" });
  return result.device;
}

/** Kokoro reads up to a few hundred characters well; longer text is read sentence by sentence. */
export function splitForKokoro(text: string, max = 380): string[] {
  const sentences = text.match(/[^.!?…]+[.!?…]+[”’"')\]]*\s*|[^.!?…]+$/g) ?? [text];
  const chunks: string[] = [];
  let current = "";
  for (const sentence of sentences) {
    if ((current + sentence).length > max && current) {
      chunks.push(current.trim());
      current = "";
    }
    if (sentence.length > max) {
      // A single very long sentence: break at commas, then spaces.
      const words = sentence.split(/(?<=,)\s+|\s+/);
      for (const word of words) {
        if ((current + " " + word).length > max && current) {
          chunks.push(current.trim());
          current = "";
        }
        current = current ? `${current} ${word}` : word;
      }
      continue;
    }
    current += sentence;
  }
  if (current.trim()) chunks.push(current.trim());
  return chunks;
}

export async function kokoroSpeak(text: string, voice: string): Promise<{ samples: Float32Array; rate: number }> {
  const parts = splitForKokoro(text);
  const pieces: Float32Array[] = [];
  let rate = 24_000;
  for (const part of parts) {
    const result = await call<{ samples: Float32Array; rate: number }>({ type: "generate", text: part, voice });
    pieces.push(result.samples);
    rate = result.rate;
  }
  const total = pieces.reduce((sum, piece) => sum + piece.length, 0);
  const samples = new Float32Array(total);
  let offset = 0;
  for (const piece of pieces) {
    samples.set(piece, offset);
    offset += piece.length;
  }
  return { samples, rate };
}
