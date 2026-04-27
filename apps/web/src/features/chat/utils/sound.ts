/**
 * Story 12.4 — message-arrival chime.
 *
 * Generates a short two-tone "bing" WAV at module load (pure JS, no asset
 * bundle) and plays it via HTML5 Audio. We were originally using Web
 * Audio synthesis, but it turned out to be unreliable across browsers
 * (Brave Shields, Chrome on some setups, etc.). HTML5 Audio with a
 * pre-generated WAV is the same shape Slack/Discord use and Just Works.
 */

const SAMPLE_RATE = 44100;
const DURATION_SEC = 0.45;
const VOLUME = 0.7; // 0.0–1.0, system volume on top
const TONE1_HZ = 659.25; // E5 — first 200ms
const TONE2_HZ = 880;    // A5 — next 250ms

function generateWavDataUri(): string {
  const numSamples = Math.floor(SAMPLE_RATE * DURATION_SEC);
  const bytesPerSample = 2; // 16-bit PCM
  const dataSize = numSamples * bytesPerSample;
  const fileSize = 44 + dataSize;

  const buf = new ArrayBuffer(fileSize);
  const view = new DataView(buf);

  // RIFF header
  view.setUint8(0, 0x52); view.setUint8(1, 0x49); view.setUint8(2, 0x46); view.setUint8(3, 0x46); // "RIFF"
  view.setUint32(4, fileSize - 8, true);
  view.setUint8(8, 0x57); view.setUint8(9, 0x41); view.setUint8(10, 0x56); view.setUint8(11, 0x45); // "WAVE"
  // fmt chunk
  view.setUint8(12, 0x66); view.setUint8(13, 0x6D); view.setUint8(14, 0x74); view.setUint8(15, 0x20); // "fmt "
  view.setUint32(16, 16, true);            // fmt chunk size
  view.setUint16(20, 1, true);             // PCM
  view.setUint16(22, 1, true);             // mono
  view.setUint32(24, SAMPLE_RATE, true);   // sample rate
  view.setUint32(28, SAMPLE_RATE * bytesPerSample, true); // byte rate
  view.setUint16(32, bytesPerSample, true);// block align
  view.setUint16(34, 16, true);            // bits per sample
  // data chunk
  view.setUint8(36, 0x64); view.setUint8(37, 0x61); view.setUint8(38, 0x74); view.setUint8(39, 0x61); // "data"
  view.setUint32(40, dataSize, true);

  // Synth samples — two tones with attack/release envelope.
  const tone1End = 0.2;
  const releaseStart = DURATION_SEC - 0.08;
  const attack = 0.01;
  for (let i = 0; i < numSamples; i++) {
    const t = i / SAMPLE_RATE;
    const freq = t < tone1End ? TONE1_HZ : TONE2_HZ;
    let env: number;
    if (t < attack) env = t / attack;
    else if (t > releaseStart) env = Math.max(0, (DURATION_SEC - t) / 0.08);
    else env = 1;
    const sample = Math.sin(2 * Math.PI * freq * t) * env * VOLUME;
    const int16 = Math.max(-1, Math.min(1, sample)) * 0x7fff;
    view.setInt16(44 + i * 2, int16, true);
  }

  // Convert to base64 data URI.
  let binary = "";
  const bytes = new Uint8Array(buf);
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]!);
  return "data:audio/wav;base64," + btoa(binary);
}

let audio: HTMLAudioElement | null = null;
let dataUri: string | null = null;

function getAudio(): HTMLAudioElement | null {
  if (typeof window === "undefined") return null;
  if (audio) return audio;
  try {
    if (!dataUri) dataUri = generateWavDataUri();
    audio = new Audio(dataUri);
    audio.preload = "auto";
    audio.volume = 1.0; // WAV samples are already at VOLUME; HTMLAudio at 1
  } catch (err) {
    // eslint-disable-next-line no-console
    console.warn("[chat] failed to construct audio element", err);
    return null;
  }
  return audio;
}

export function playMessageChime(): void {
  const a = getAudio();
  if (!a) {
    // eslint-disable-next-line no-console
    console.warn("[chat] no audio element");
    return;
  }
  // Reset playback head so rapid messages each get a clean chime.
  try {
    a.currentTime = 0;
  } catch {
    /* some browsers throw if not loaded yet — fine */
  }
  const p = a.play();
  if (p && typeof p.catch === "function") {
    p.catch((err: unknown) => {
      // Autoplay policy or user-not-interacted — log so we can see it
      // in DevTools, swallow so the app stays quiet.
      // eslint-disable-next-line no-console
      console.info(
        "[chat] chime suppressed (likely autoplay policy):",
        err,
      );
    });
  }
}

// First user gesture anywhere in the app primes the audio element so the
// browser's autoplay-policy gate is satisfied for subsequent .play() calls.
let primed = false;
if (typeof window !== "undefined") {
  const onFirstGesture = () => {
    if (primed) return;
    primed = true;
    const a = getAudio();
    if (!a) return;
    // A muted .play() + immediate pause cleanly counts as "user-gestured
    // playback" without making any sound; subsequent .play() calls work.
    const prevVolume = a.volume;
    a.volume = 0;
    const p = a.play();
    if (p && typeof p.then === "function") {
      p.then(() => {
        a.pause();
        a.currentTime = 0;
        a.volume = prevVolume;
      }).catch(() => {
        a.volume = prevVolume;
      });
    }
    window.removeEventListener("pointerdown", onFirstGesture);
    window.removeEventListener("keydown", onFirstGesture);
  };
  window.addEventListener("pointerdown", onFirstGesture);
  window.addEventListener("keydown", onFirstGesture);
}
