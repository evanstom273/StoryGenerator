import { ArrayBufferTarget, Muxer } from "webm-muxer";

/**
 * Turns generated speech into one compact audio file per chapter:
 * Opus in WebM (about 0.2 MB a minute) where the browser can encode it,
 * otherwise 16-bit WAV.
 */

export const SPEECH_RATE = 24_000;
const OPUS_RATE = 48_000;
const OPUS_BITRATE = 32_000;
const FRAME = 960;

export type AudioPiece = { para: number; samples: Float32Array; pauseAfterMs: number };
export type ParagraphTiming = { para: number; start: number; end: number };

/** Joins the pieces with short pauses and notes when each paragraph starts and ends (seconds). */
export function assemble(pieces: AudioPiece[], rate = SPEECH_RATE): { samples: Float32Array; timings: ParagraphTiming[] } {
  const total = pieces.reduce((sum, piece) => sum + piece.samples.length + Math.round((piece.pauseAfterMs / 1000) * rate), 0);
  const samples = new Float32Array(total);
  const timings: ParagraphTiming[] = [];
  let offset = 0;
  for (const piece of pieces) {
    const start = offset / rate;
    samples.set(piece.samples, offset);
    offset += piece.samples.length;
    const last = timings[timings.length - 1];
    if (last && last.para === piece.para) last.end = offset / rate;
    else timings.push({ para: piece.para, start, end: offset / rate });
    offset += Math.round((piece.pauseAfterMs / 1000) * rate);
  }
  return { samples, timings };
}

/** Decodes MP3 (or anything the browser plays) to mono samples at the speech rate. */
export async function decodeToSpeechRate(bytes: ArrayBuffer): Promise<Float32Array> {
  const context = new OfflineAudioContext(1, 1, SPEECH_RATE);
  const buffer = await context.decodeAudioData(bytes.slice(0));
  if (buffer.numberOfChannels === 1) return buffer.getChannelData(0).slice();
  const mono = new Float32Array(buffer.length);
  for (let channel = 0; channel < buffer.numberOfChannels; channel += 1) {
    const data = buffer.getChannelData(channel);
    for (let i = 0; i < data.length; i += 1) mono[i]! += data[i]! / buffer.numberOfChannels;
  }
  return mono;
}

async function resample(samples: Float32Array, from: number, to: number): Promise<Float32Array> {
  if (from === to) return samples;
  const length = Math.max(1, Math.ceil((samples.length / from) * to));
  const offline = new OfflineAudioContext(1, length, to);
  const buffer = offline.createBuffer(1, samples.length, from);
  buffer.copyToChannel(new Float32Array(samples), 0);
  const source = offline.createBufferSource();
  source.buffer = buffer;
  source.connect(offline.destination);
  source.start(0);
  return (await offline.startRendering()).getChannelData(0);
}

async function opusSupported() {
  if (typeof AudioEncoder === "undefined") return false;
  try {
    const result = await AudioEncoder.isConfigSupported({ codec: "opus", sampleRate: OPUS_RATE, numberOfChannels: 1, bitrate: OPUS_BITRATE });
    return Boolean(result.supported);
  } catch {
    return false;
  }
}

async function encodeOpus(samples: Float32Array, rate: number): Promise<Uint8Array | null> {
  if (!(await opusSupported())) return null;
  const pcm = await resample(samples, rate, OPUS_RATE);
  const chunks: EncodedAudioChunk[] = [];
  let failed = false;
  const encoder = new AudioEncoder({ output: (chunk) => chunks.push(chunk), error: () => (failed = true) });
  encoder.configure({ codec: "opus", sampleRate: OPUS_RATE, numberOfChannels: 1, bitrate: OPUS_BITRATE });
  for (let offset = 0; offset < pcm.length; offset += FRAME) {
    const frames = Math.min(FRAME, pcm.length - offset);
    const data = new AudioData({
      format: "f32-planar",
      sampleRate: OPUS_RATE,
      numberOfChannels: 1,
      numberOfFrames: frames,
      timestamp: Math.round((offset / OPUS_RATE) * 1_000_000),
      data: new Float32Array(pcm.subarray(offset, offset + frames)),
    });
    encoder.encode(data);
    data.close();
    if (offset % (FRAME * 500) === 0) await new Promise((resolve) => setTimeout(resolve, 0));
  }
  await encoder.flush();
  encoder.close();
  if (failed || !chunks.length) return null;
  const target = new ArrayBufferTarget();
  const muxer = new Muxer({ target, audio: { codec: "A_OPUS", sampleRate: OPUS_RATE, numberOfChannels: 1 }, firstTimestampBehavior: "offset" });
  chunks.forEach((chunk) => muxer.addAudioChunk(chunk));
  muxer.finalize();
  return new Uint8Array(target.buffer);
}

export function encodeWav(samples: Float32Array, rate: number): Uint8Array {
  const buffer = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(buffer);
  const write = (offset: number, text: string) => [...text].forEach((char, i) => view.setUint8(offset + i, char.charCodeAt(0)));
  write(0, "RIFF");
  view.setUint32(4, 36 + samples.length * 2, true);
  write(8, "WAVE");
  write(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  write(36, "data");
  view.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i += 1) {
    const sample = Math.max(-1, Math.min(1, samples[i]!));
    view.setInt16(44 + i * 2, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
  }
  return new Uint8Array(buffer);
}

export async function encodeSpeech(samples: Float32Array, rate = SPEECH_RATE): Promise<{ bytes: Uint8Array; mime: "audio/webm" | "audio/wav" }> {
  try {
    const opus = await encodeOpus(samples, rate);
    if (opus) return { bytes: opus, mime: "audio/webm" };
  } catch {}
  return { bytes: encodeWav(samples, rate), mime: "audio/wav" };
}
