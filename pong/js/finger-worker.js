// Finds the hand in each camera frame, away from the main thread so that a slow frame never makes the game
// stutter. Frames are looked at here and dropped: nothing is stored, and nothing is sent anywhere.
//
//   in:   { type: 'load' }                  out:  { type: 'progress', done }  … then { type: 'ready' }
//   in:   { type: 'frame', frame, time }    out:  { type: 'hand', time, points }  (null when there is none)
//   out:  { type: 'error', message }        loading failed
import { HandLandmarker } from '../vendor/vision_bundle.js';
import '../vendor/vision_wasm_module_internal.js'; // sets self.ModuleFactory, which the line above then uses
import { fromBase64, modelBundle } from './model-bundle.js';

const VENDOR = new URL('../vendor/', import.meta.url);
const ENGINE = { file: 'vision_wasm_module_internal.wasm', bytes: 11153641 };
const MODELS = [{ file: 'hand_detector.json', bytes: 3120061 }, { file: 'hand_landmarks_detector.json', bytes: 7305499 }];
const TOTAL = [ENGINE, ...MODELS].reduce((sum, { bytes }) => sum + bytes, 0);

let landmarker = null;
let received = 0;
let reported = 0;

async function download({ file, bytes }) {
  const reply = await fetch(new URL(file, VENDOR));
  if (!reply.ok) throw new Error(`${file}: ${reply.status}`);
  const chunks = [];
  let size = 0;
  for (const reader = reply.body.getReader(); ; ) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    size += value.length;
    received += value.length;
    if (received - reported > TOTAL / 100) {
      reported = received;
      postMessage({ type: 'progress', done: Math.min(1, received / TOTAL) });
    }
  }
  if (size !== bytes) throw new Error(`${file}: expected ${bytes} bytes, got ${size}`);
  return new Blob(chunks);
}

async function load() {
  const [engine, ...models] = await Promise.all([ENGINE, ...MODELS].map(download));
  const parts = await Promise.all(models.map(async (blob) => {
    const { name, crc32, base64 } = JSON.parse(await blob.text());
    return { name, crc32, data: fromBase64(base64) };
  }));
  self.Module = { wasmBinary: await engine.arrayBuffer() }; // already downloaded, so don't fetch it again
  landmarker = await HandLandmarker.createFromOptions(
    { wasmLoaderPath: '', wasmBinaryPath: new URL(ENGINE.file, VENDOR).href },
    // CPU on purpose: it runs the same everywhere, starts quickly, and leaves the GPU to the drawing.
    { baseOptions: { modelAssetBuffer: modelBundle(parts), delegate: 'CPU' }, runningMode: 'VIDEO', numHands: 1 },
  );
  // The first look is several times slower than the rest. Get it over with before the game starts.
  landmarker.detectForVideo(new ImageData(64, 64), 1);
  postMessage({ type: 'ready' });
}

self.onmessage = ({ data }) => {
  if (data.type === 'load') {
    load().catch((error) => postMessage({ type: 'error', message: String(error?.message ?? error) }));
  } else if (data.type === 'frame') {
    let points = null;
    try {
      points = landmarker.detectForVideo(data.frame, data.time).landmarks[0]?.map(({ x, y }) => [x, y]) ?? null;
    } finally {
      data.frame.close?.();
      postMessage({ type: 'hand', time: data.time, seen: data.seen, points });
    }
  }
};
