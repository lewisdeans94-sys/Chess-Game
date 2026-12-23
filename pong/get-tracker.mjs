// Fetches the hand-tracking engine and its model into vendor/, pinned and checksummed.
//
//   node get-tracker.mjs
//
// Engine: MediaPipe Tasks Vision 0.10.35 (Apache-2.0, see licences/mediapipe.txt). Stay on this version unless you have a reason not
// to: every release from 1.0.0 on reports usage metrics to Google, and this one does not.
//
// The two model files are written as JSON text because some hosts refuse unknown binary types;
// js/finger-worker.js puts them back together in memory.
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ENGINE = '@mediapipe/tasks-vision@0.10.35';
const MODEL = 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';
const SHA256 = {
  'vision_bundle.mjs': '55d7ab624fbb70dcc5adc4ae6d7ea9cfcb569139d3dbfbf2b1deafcb966bc0fe',
  'vision_wasm_module_internal.js': '1f1d6215324a1fe62f6742d49a3db911170987ca18ad8c1b75f1a1c82acf2b44',
  'vision_wasm_module_internal.wasm': '617b8e0248dbd27e9d7ece4218004eae4cefb499196d1bb4fa0e3fef21708756',
  'hand_landmarker.task': 'fbc2a30080c3c557093b5ddfc334698132eb341044ccee322ccf8bcf3607cde1',
};

const out = join(dirname(fileURLToPath(import.meta.url)), 'vendor');
const tmp = mkdtempSync(join(tmpdir(), 'pong-tracker-'));

function verified(bytes, name) {
  const sum = createHash('sha256').update(bytes).digest('hex');
  if (sum !== SHA256[name]) throw new Error(`${name} does not match its checksum (got ${sum})`);
  return bytes;
}

try {
  mkdirSync(out, { recursive: true });

  const tgz = execFileSync('npm', ['pack', ENGINE, '--silent'], { cwd: tmp, encoding: 'utf8' }).trim().split('\n').pop();
  execFileSync('tar', ['-xzf', tgz], { cwd: tmp });
  const pkg = join(tmp, 'package');
  const bundle = verified(readFileSync(join(pkg, 'vision_bundle.mjs')), 'vision_bundle.mjs').toString('utf8');
  writeFileSync(join(out, 'vision_bundle.js'), bundle.replace(/^\/\/# sourceMappingURL=.*$/m, ''));
  for (const name of ['vision_wasm_module_internal.js', 'vision_wasm_module_internal.wasm']) {
    writeFileSync(join(out, name), verified(readFileSync(join(pkg, 'wasm', name)), name));
  }

  const reply = await fetch(MODEL);
  if (!reply.ok) throw new Error(`Model download failed: ${reply.status}`);
  const task = verified(Buffer.from(await reply.arrayBuffer()), 'hand_landmarker.task');
  // The .task file is two stored (uncompressed) entries with a little padding. Write each one out as JSON.
  const HEADER = Buffer.from('PK\x03\x04', 'latin1');
  const written = [];
  for (let p = task.indexOf(HEADER); p >= 0; ) {
    const size = task.readUInt32LE(p + 18);
    const nameLength = task.readUInt16LE(p + 26);
    const start = p + 30 + nameLength + task.readUInt16LE(p + 28);
    const name = task.toString('utf8', p + 30, p + 30 + nameLength);
    const entry = { name, from: MODEL, licence: 'Apache-2.0', bytes: size, crc32: task.readUInt32LE(p + 14), base64: task.toString('base64', start, start + size) };
    writeFileSync(join(out, name.replace('.tflite', '.json')), JSON.stringify(entry));
    written.push(name);
    p = task.indexOf(HEADER, start + size);
  }
  if (written.join() !== 'hand_detector.tflite,hand_landmarks_detector.tflite') throw new Error(`Unexpected model contents: ${written}`);
  console.log(`Tracker ready in ${out}`);
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
