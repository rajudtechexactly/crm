// Story 12.7 — Client-side call recording.
//
// Composites all participant video tiles onto a hidden <canvas> via a
// requestAnimationFrame loop, mixes everyone's audio through Web Audio,
// and feeds the combined MediaStream to MediaRecorder. The output is a
// single .webm (or .mp4 on Safari) Blob the recorder can download +
// optionally attach to the conversation.

const PREFERRED_MIMES = [
  "video/webm;codecs=vp9,opus",
  "video/webm;codecs=vp8,opus",
  "video/webm",
  "video/mp4",
];

function pickMime(): string | null {
  if (typeof MediaRecorder === "undefined") return null;
  for (const mime of PREFERRED_MIMES) {
    if (MediaRecorder.isTypeSupported(mime)) return mime;
  }
  return null;
}

export interface RecorderPeer {
  userId: string;
  name: string;
  remoteStream: MediaStream;
}

export interface RecordingSessionOpts {
  width?: number;
  height?: number;
  /** Returns the current peers each frame (lazy — peers can join/leave). */
  getPeers: () => RecorderPeer[];
  localStream: MediaStream | null;
  /** Auto-stop after this many ms. Default 30 min. */
  maxDurationMs?: number;
}

export interface RecordingSession {
  start(): boolean;
  stop(): Promise<Blob | null>;
  isRecording(): boolean;
  mimeType(): string | null;
  /** Length in ms of the recording so far (live counter). */
  elapsedMs(): number;
}

/**
 * Build a recording session for a live mesh call.
 * Returns null-blob on stop if the browser does not support recording.
 */
export function createRecordingSession(
  opts: RecordingSessionOpts,
): RecordingSession {
  const width = opts.width ?? 1280;
  const height = opts.height ?? 720;
  const maxDurationMs = opts.maxDurationMs ?? 30 * 60 * 1000;

  const mime = pickMime();
  let recording = false;
  let startedAt = 0;
  let stopTimer: ReturnType<typeof setTimeout> | null = null;
  let rafId: number | null = null;
  let recorder: MediaRecorder | null = null;
  let chunks: Blob[] = [];

  // Hidden video elements that hold each participant's MediaStream so we
  // can paint them onto the canvas (canvas.drawImage works on video els).
  const videoEls = new Map<string, HTMLVideoElement>();

  function ensureVideoEl(peerId: string, stream: MediaStream): HTMLVideoElement {
    let el = videoEls.get(peerId);
    if (!el) {
      el = document.createElement("video");
      el.autoplay = true;
      el.muted = true; // we mix audio via WebAudio; this prevents echo
      el.playsInline = true;
      videoEls.set(peerId, el);
    }
    if (el.srcObject !== stream) {
      el.srcObject = stream;
      void el.play().catch(() => {});
    }
    return el;
  }

  function disposeVideoEls(): void {
    for (const el of videoEls.values()) {
      try {
        el.pause();
        el.srcObject = null;
      } catch {
        /* */
      }
    }
    videoEls.clear();
  }

  // Off-DOM canvas (no need to insert; captureStream still works).
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");

  function paint(): void {
    if (!ctx) return;
    ctx.fillStyle = "#0f172a"; // slate-900
    ctx.fillRect(0, 0, width, height);

    const peers = opts.getPeers();
    // Include the local stream as a tile too.
    const tiles: { stream: MediaStream | null; label: string; id: string }[] = [
      ...peers.map((p) => ({ stream: p.remoteStream, label: p.name, id: p.userId })),
    ];
    if (opts.localStream) {
      tiles.push({
        stream: opts.localStream,
        label: "You",
        id: "__local__",
      });
    }

    const n = tiles.length;
    if (n === 0) {
      ctx.fillStyle = "#94a3b8";
      ctx.font = "bold 32px sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("Waiting for participants…", width / 2, height / 2);
      return;
    }

    // Tile layout — 1, 2, 3-4 → 1×1 / 2×1 / 2×2 / 2×2.
    const cols = n === 1 ? 1 : 2;
    const rows = Math.ceil(n / cols);
    const tileW = width / cols;
    const tileH = height / rows;

    for (let i = 0; i < n; i++) {
      const tile = tiles[i]!;
      const x = (i % cols) * tileW;
      const y = Math.floor(i / cols) * tileH;
      ctx.fillStyle = "#1e293b";
      ctx.fillRect(x + 4, y + 4, tileW - 8, tileH - 8);
      const v = tile.stream ? ensureVideoEl(tile.id, tile.stream) : null;
      if (v && v.videoWidth > 0 && v.videoHeight > 0) {
        // object-cover fit
        const sAspect = v.videoWidth / v.videoHeight;
        const dAspect = (tileW - 8) / (tileH - 8);
        let sx = 0, sy = 0, sw = v.videoWidth, sh = v.videoHeight;
        if (sAspect > dAspect) {
          // crop horizontally
          sw = v.videoHeight * dAspect;
          sx = (v.videoWidth - sw) / 2;
        } else {
          sh = v.videoWidth / dAspect;
          sy = (v.videoHeight - sh) / 2;
        }
        try {
          ctx.drawImage(v, sx, sy, sw, sh, x + 4, y + 4, tileW - 8, tileH - 8);
        } catch {
          /* drawImage can throw if the video isn't ready yet — fine. */
        }
      } else {
        // Avatar fallback
        ctx.fillStyle = "#475569";
        ctx.beginPath();
        ctx.arc(x + tileW / 2, y + tileH / 2, Math.min(tileW, tileH) / 6, 0, Math.PI * 2);
        ctx.fill();
      }
      // Label
      ctx.fillStyle = "rgba(15, 23, 42, 0.7)";
      ctx.fillRect(x + 12, y + tileH - 32, ctx.measureText(tile.label).width + 16, 22);
      ctx.fillStyle = "#fff";
      ctx.font = "12px sans-serif";
      ctx.textAlign = "left";
      ctx.fillText(tile.label, x + 20, y + tileH - 16);
    }

    // Tiny "REC" indicator + elapsed time
    const t = Math.floor((Date.now() - startedAt) / 1000);
    const mm = String(Math.floor(t / 60)).padStart(2, "0");
    const ss = String(t % 60).padStart(2, "0");
    ctx.fillStyle = "rgba(220, 38, 38, 0.9)";
    ctx.beginPath();
    ctx.arc(width - 80, 28, 8, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#fff";
    ctx.font = "bold 14px sans-serif";
    ctx.textAlign = "left";
    ctx.fillText(`REC ${mm}:${ss}`, width - 64, 33);
  }

  function loop(): void {
    if (!recording) return;
    paint();
    rafId = requestAnimationFrame(loop);
  }

  // Build the audio mixer the first time `start()` runs — AudioContext
  // construction must happen post-user-gesture per autoplay policy.
  let audioCtx: AudioContext | null = null;
  let audioDest: MediaStreamAudioDestinationNode | null = null;
  function buildMixedAudio(): MediaStream | null {
    try {
      const Ctx = window.AudioContext;
      if (!Ctx) return null;
      audioCtx = new Ctx();
      audioDest = audioCtx.createMediaStreamDestination();
      const peers = opts.getPeers();
      for (const p of peers) {
        if (p.remoteStream.getAudioTracks().length === 0) continue;
        const src = audioCtx.createMediaStreamSource(p.remoteStream);
        src.connect(audioDest);
      }
      if (opts.localStream && opts.localStream.getAudioTracks().length > 0) {
        const src = audioCtx.createMediaStreamSource(opts.localStream);
        src.connect(audioDest);
      }
      return audioDest.stream;
    } catch {
      return null;
    }
  }

  function start(): boolean {
    if (recording || !mime) return false;
    chunks = [];
    const videoStream = canvas.captureStream(30);
    const audioStream = buildMixedAudio();
    const combined = new MediaStream();
    for (const t of videoStream.getVideoTracks()) combined.addTrack(t);
    if (audioStream) for (const t of audioStream.getAudioTracks()) combined.addTrack(t);
    try {
      recorder = new MediaRecorder(combined, { mimeType: mime });
    } catch {
      return false;
    }
    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) chunks.push(ev.data);
    };
    recorder.start(1000);
    recording = true;
    startedAt = Date.now();
    rafId = requestAnimationFrame(loop);
    stopTimer = setTimeout(() => {
      // Auto-stop at the cap. The owner of the session is expected to
      // observe `isRecording()` flipping to false and react.
      void stop();
    }, maxDurationMs);
    return true;
  }

  async function stop(): Promise<Blob | null> {
    if (!recording || !recorder) return null;
    recording = false;
    if (rafId) cancelAnimationFrame(rafId);
    rafId = null;
    if (stopTimer) clearTimeout(stopTimer);
    stopTimer = null;
    const stopped = new Promise<void>((resolve) => {
      recorder!.onstop = () => resolve();
    });
    try {
      recorder.stop();
    } catch {
      /* */
    }
    await stopped;
    disposeVideoEls();
    if (audioCtx) {
      try {
        await audioCtx.close();
      } catch {
        /* */
      }
      audioCtx = null;
      audioDest = null;
    }
    if (chunks.length === 0) return null;
    return new Blob(chunks, { type: mime ?? "video/webm" });
  }

  return {
    start,
    stop,
    isRecording: () => recording,
    mimeType: () => mime,
    elapsedMs: () => (recording ? Date.now() - startedAt : 0),
  };
}

/** Trigger a browser download of a Blob via a hidden <a download> link. */
export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  // Revoke after the click event has been processed.
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
