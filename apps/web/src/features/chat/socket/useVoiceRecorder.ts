import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Story 12.5+ — voice messages via MediaRecorder.
 *
 * Records mic input to a single Blob; consumer wraps it in a File and
 * uploads through the existing /chat/uploads pipeline. Browser format
 * lottery:
 *  - Chrome/Edge → audio/webm;codecs=opus
 *  - Firefox     → audio/ogg;codecs=opus
 *  - Safari 14+  → audio/mp4 (with AAC)
 * The server allowlist accepts all of these; Cloudinary's `video`
 * resource_type serves them with the correct Content-Type for <audio>
 * playback.
 *
 * The hook does NOT manage upload — it just produces a `File` when the
 * user stops recording. The composer takes over from there using the
 * same `useUploadAttachment` mutation as paperclip-picked files.
 */

export interface VoiceRecorderState {
  status: "idle" | "permission" | "recording" | "stopped" | "error";
  elapsedMs: number;
  error: string | null;
  start: () => Promise<void>;
  stop: () => Promise<File | null>;
  cancel: () => void;
}

const MAX_DURATION_MS = 5 * 60 * 1000; // 5 min hard cap → matches Cloudinary's free-tier sanity

function pickMimeType(): string {
  if (typeof MediaRecorder === "undefined") return "audio/webm";
  for (const t of [
    "audio/webm;codecs=opus",
    "audio/webm",
    "audio/ogg;codecs=opus",
    "audio/mp4",
  ]) {
    if (MediaRecorder.isTypeSupported(t)) return t;
  }
  return "audio/webm";
}

function extensionFor(mime: string): string {
  if (mime.includes("webm")) return "webm";
  if (mime.includes("ogg")) return "ogg";
  if (mime.includes("mp4")) return "m4a";
  return "bin";
}

export function useVoiceRecorder(): VoiceRecorderState {
  const [status, setStatus] = useState<VoiceRecorderState["status"]>("idle");
  const [elapsedMs, setElapsedMs] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const streamRef = useRef<MediaStream | null>(null);
  const startedAtRef = useRef<number>(0);
  const tickRef = useRef<number | null>(null);
  const stopResolveRef = useRef<((file: File | null) => void) | null>(null);

  const cleanupStream = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (tickRef.current !== null) {
      window.clearInterval(tickRef.current);
      tickRef.current = null;
    }
  }, []);

  const cancel = useCallback(() => {
    if (recorderRef.current && recorderRef.current.state !== "inactive") {
      try {
        recorderRef.current.stop();
      } catch {
        /* noop */
      }
    }
    chunksRef.current = [];
    cleanupStream();
    recorderRef.current = null;
    setStatus("idle");
    setElapsedMs(0);
    setError(null);
    if (stopResolveRef.current) {
      stopResolveRef.current(null);
      stopResolveRef.current = null;
    }
  }, [cleanupStream]);

  const start = useCallback(async () => {
    if (typeof navigator === "undefined" || !navigator.mediaDevices) {
      setError("Voice recording isn't supported in this browser");
      setStatus("error");
      return;
    }
    try {
      setStatus("permission");
      setError(null);
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const mimeType = pickMimeType();
      const recorder = new MediaRecorder(stream, { mimeType });
      chunksRef.current = [];
      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) chunksRef.current.push(e.data);
      };
      recorder.onstop = () => {
        const blob = new Blob(chunksRef.current, { type: mimeType });
        chunksRef.current = [];
        cleanupStream();
        // Mint a File the upload pipeline can consume directly.
        const filename = `voice-message-${Date.now()}.${extensionFor(mimeType)}`;
        const file = new File([blob], filename, { type: mimeType });
        if (stopResolveRef.current) {
          stopResolveRef.current(file);
          stopResolveRef.current = null;
        }
        setStatus("stopped");
      };
      recorderRef.current = recorder;
      startedAtRef.current = Date.now();
      setElapsedMs(0);
      tickRef.current = window.setInterval(() => {
        const ms = Date.now() - startedAtRef.current;
        setElapsedMs(ms);
        if (ms >= MAX_DURATION_MS) {
          // Auto-stop at the cap so the upload can never exceed the 10MB
          // server limit.
          recorder.stop();
        }
      }, 100);
      recorder.start();
      setStatus("recording");
    } catch (err) {
      cleanupStream();
      const msg = err instanceof Error ? err.message : "Couldn't access mic";
      setError(msg);
      setStatus("error");
    }
  }, [cleanupStream]);

  const stop = useCallback(async (): Promise<File | null> => {
    const recorder = recorderRef.current;
    if (!recorder || recorder.state === "inactive") {
      return null;
    }
    return new Promise<File | null>((resolve) => {
      stopResolveRef.current = resolve;
      try {
        recorder.stop();
      } catch {
        cleanupStream();
        resolve(null);
      }
    });
  }, [cleanupStream]);

  // Defensive cleanup if the component unmounts mid-recording.
  useEffect(
    () => () => {
      cleanupStream();
    },
    [cleanupStream],
  );

  return { status, elapsedMs, error, start, stop, cancel };
}
