// The camera, and the worker that reads it. The picture is never shown: this hands out hand points only.

/** Why the camera could not start: 'blocked', 'missing', 'busy', 'unsupported' or 'tracker'. */
export class CameraProblem extends Error {
  constructor(why, cause) {
    super(why, { cause });
    this.why = why;
  }
}

const WHY = {
  NotAllowedError: 'blocked', SecurityError: 'blocked',
  NotFoundError: 'missing', OverconstrainedError: 'missing',
  NotReadableError: 'busy', AbortError: 'busy',
};

/**
 * onHand({ points, shape, seen }) gets every reading: 21 [x, y] points as fractions of the picture, or null
 * when there is no hand; the picture's height over its width; and when the camera saw it, in seconds on the
 * performance.now() clock. onProgress(0–1) follows the tracker's download. onLost() means the camera itself
 * went away.
 */
export function createFinger({ onHand, onProgress, onLost }) {
  let worker = null;
  let ready = null;
  let stream = null;
  let video = null;
  let busy = false;
  let waiting = false;
  let last = 0;

  function load() {
    ready ??= new Promise((resolve, reject) => {
      worker = new Worker(new URL('./finger-worker.js', import.meta.url), { type: 'module' });
      worker.onerror = (e) => reject(new CameraProblem('tracker', e.message));
      worker.onmessage = ({ data }) => {
        if (data.type === 'progress') onProgress?.(data.done);
        else if (data.type === 'ready') resolve();
        else if (data.type === 'error') reject(new CameraProblem('tracker', data.message));
        else {
          busy = false;
          if (stream) onHand({ points: data.points, shape: video.videoHeight / video.videoWidth, seen: data.seen / 1000 });
          if (waiting) grab(); // a newer frame came in meanwhile: take it now rather than wait for the next
        }
      };
      worker.postMessage({ type: 'load' });
    }).catch((error) => { worker?.terminate(); worker = ready = null; throw error; });
    ready.catch(() => {});
    return ready;
  }

  /** Call from a click: this is what makes the browser ask for the camera. */
  async function start() {
    if (stream) return;
    if (!navigator.mediaDevices?.getUserMedia) throw new CameraProblem('unsupported');
    const tracker = load(); // kept, because `ready` is cleared if it fails while the camera is still being allowed
    let got;
    try {
      got = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 60 } },
      });
    } catch (error) {
      throw new CameraProblem(WHY[error.name] ?? 'blocked', error);
    }
    try {
      video = document.createElement('video');
      video.muted = video.playsInline = true;
      video.srcObject = got;
      // Safari only decodes a video that is on the page, so it sits there as one invisible pixel.
      Object.assign(video.style, { position: 'fixed', left: '0', bottom: '0', width: '1px', height: '1px', opacity: '0', pointerEvents: 'none' });
      video.setAttribute('aria-hidden', 'true');
      document.body.append(video);
      await video.play();
      await tracker;
    } catch (error) {
      got.getTracks().forEach((track) => track.stop());
      video.remove();
      throw error instanceof CameraProblem ? error : new CameraProblem('busy', error);
    }
    stream = got;
    stream.getVideoTracks()[0].addEventListener('ended', () => { if (stream === got) { stop(); onLost?.(); } });
    busy = waiting = false;
    watch(got);
  }

  /** Ask for every new camera frame, for as long as this stream is the current one. */
  function watch(mine) {
    if (stream !== mine) return;
    if (video.requestVideoFrameCallback) {
      video.requestVideoFrameCallback((now, meta) => { watch(mine); if (stream === mine) arrived(meta.captureTime ?? now - 30); });
    } else {
      let shown = -1;
      const look = () => {
        if (stream !== mine) return;
        requestAnimationFrame(look);
        if (video.currentTime !== shown) { shown = video.currentTime; arrived(performance.now() - 30); }
      };
      look();
    }
  }

  let seen = 0;
  function arrived(time) {
    seen = time;
    if (busy) waiting = true;
    else grab();
  }

  async function grab() {
    waiting = false;
    if (!stream || document.hidden) return;
    busy = true;
    const mine = stream;
    const at = seen;
    try {
      const frame = await createImageBitmap(video);
      if (stream !== mine) { frame.close(); busy = false; return; }
      last = Math.max(last + 1, Math.round(performance.now())); // the tracker needs times that only go up
      worker.postMessage({ type: 'frame', frame, time: last, seen: at }, [frame]);
    } catch {
      busy = false; // the video had no picture to give yet
    }
  }

  function stop() {
    stream?.getTracks().forEach((track) => track.stop());
    video?.remove();
    stream = video = null;
  }

  return { load, start, stop, get on() { return stream !== null; } };
}
