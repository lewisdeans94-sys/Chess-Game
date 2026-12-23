// MediaPipe wants its two model files wrapped in one uncompressed .task bundle. Some hosts refuse that file
// type, so vendor/ holds the models as JSON text and this puts the bundle back together in memory. The
// result is byte for byte Google's published hand_landmarker.task (there is a test for that).

const STAMP = { time: 7009, date: 22170 }; // as in the published file
const text = new TextEncoder();

/** `models` are { name, crc32, data } with `data` a Uint8Array. */
export function modelBundle(models) {
  const parts = [];
  const directory = [];
  let at = 0;
  const add = (bytes) => { parts.push(bytes); at += bytes.length; };
  const add2 = (...values) => add(new Uint8Array(Uint16Array.from(values).buffer));
  const add4 = (...values) => add(new Uint8Array(Uint32Array.from(values).buffer));

  for (const { name, crc32, data } of models) {
    const label = text.encode(name);
    add(new Uint8Array((4 - ((at + 30 + label.length) % 4)) % 4)); // the data must start on a 4-byte boundary
    directory.push({ label, crc32, size: data.length, offset: at });
    add4(0x04034b50);
    add2(20, 0, 0, STAMP.time, STAMP.date);
    add4(crc32, data.length, data.length);
    add2(label.length, 0);
    add(label);
    add(data);
  }
  const start = at;
  for (const { label, crc32, size, offset } of directory) {
    add4(0x02014b50);
    add2(0x0314, 20, 0, 0, STAMP.time, STAMP.date);
    add4(crc32, size, size);
    add2(label.length, 0, 0, 0, 0);
    add4(0x01800000, offset);
    add(label);
  }
  const length = at - start;
  add4(0x06054b50);
  add2(0, 0, directory.length, directory.length);
  add4(length, start);
  add2(0);

  const whole = new Uint8Array(at);
  let p = 0;
  for (const part of parts) { whole.set(part, p); p += part.length; }
  return whole;
}

export function fromBase64(string) {
  if (Uint8Array.fromBase64) return Uint8Array.fromBase64(string);
  const raw = atob(string);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}
