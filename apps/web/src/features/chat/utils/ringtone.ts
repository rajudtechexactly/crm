// Story 12.6 — looping ringtone for incoming-call modal.
//
// Same base64-WAV trick as `sound.ts` (no asset bundle), but synthesizes a
// 1.5s two-tone ring and loops the audio element until `stopRingtone()`.
// Reuses the user-gesture-unlock from `sound.ts` — by the time someone
// clicks the call button, autoplay policy is already satisfied for the
// invitee's tab too (the chat page has had user interaction).

const SAMPLE_RATE = 44100;
const DURATION_SEC = 1.5; // one ring cycle (2 tones + silence)
const VOLUME = 0.55;
const TONE1_HZ = 480; // classic phone ring tones
const TONE2_HZ = 620;

function generateRingtoneWav(): string {
  const numSamples = Math.floor(SAMPLE_RATE * DURATION_SEC);
  const dataSize = numSamples * 2;
  const fileSize = 44 + dataSize;
  const buf = new ArrayBuffer(fileSize);
  const view = new DataView(buf);

  // RIFF/WAVE header (PCM 16-bit mono).
  view.setUint8(0, 0x52); view.setUint8(1, 0x49);
  view.setUint8(2, 0x46); view.setUint8(3, 0x46); // RIFF
  view.setUint32(4, fileSize - 8, true);
  view.setUint8(8, 0x57); view.setUint8(9, 0x41);
  view.setUint8(10, 0x56); view.setUint8(11, 0x45); // WAVE
  view.setUint8(12, 0x66); view.setUint8(13, 0x6d);
  view.setUint8(14, 0x74); view.setUint8(15, 0x20); // "fmt "
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, SAMPLE_RATE, true);
  view.setUint32(28, SAMPLE_RATE * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  view.setUint8(36, 0x64); view.setUint8(37, 0x61);
  view.setUint8(38, 0x74); view.setUint8(39, 0x61); // data
  view.setUint32(40, dataSize, true);

  // Two tones for 800ms, then silence — classic landline ring cadence.
  const ringEnd = 0.8;
  for (let i = 0; i < numSamples; i++) {
    const t = i / SAMPLE_RATE;
    let sample = 0;
    if (t < ringEnd) {
      // Mix two sine waves with gentle envelope.
      const env = Math.min(1, t / 0.04) * Math.min(1, (ringEnd - t) / 0.04);
      sample =
        (Math.sin(2 * Math.PI * TONE1_HZ * t) +
          Math.sin(2 * Math.PI * TONE2_HZ * t)) *
        0.5 *
        env *
        VOLUME;
    }
    const int16 = Math.max(-1, Math.min(1, sample)) * 0x7fff;
    view.setInt16(44 + i * 2, int16, true);
  }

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
    if (!dataUri) dataUri = generateRingtoneWav();
    audio = new Audio(dataUri);
    audio.loop = true;
    audio.preload = "auto";
  } catch {
    return null;
  }
  return audio;
}

export function playRingtone(): void {
  const a = getAudio();
  if (!a) return;
  try {
    a.currentTime = 0;
  } catch {
    /* not loaded yet — fine */
  }
  const p = a.play();
  if (p && typeof p.catch === "function") {
    p.catch(() => {
      // Autoplay-blocked — the call modal is still visible, user just won't
      // hear the ring. Acceptable degradation.
    });
  }
}

export function stopRingtone(): void {
  if (!audio) return;
  audio.pause();
  try {
    audio.currentTime = 0;
  } catch {
    /* */
  }
}
