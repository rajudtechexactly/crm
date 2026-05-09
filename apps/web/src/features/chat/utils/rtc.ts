// Story 12.6 — WebRTC config + helpers shared by useCall.
//
// We use Google's free public STUN servers (no signup, no rate limit, been
// up since 2010). No TURN — calls behind strict corporate NAT may fail; the
// FE catches this and surfaces a "couldn't connect" toast. Adding TURN is a
// future config-only change (extend `iceServers`).

export const RTC_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: "stun:stun.l.google.com:19302" },
    { urls: "stun:stun1.l.google.com:19302" },
  ],
  // Bundle all media on a single transport — slightly cheaper.
  bundlePolicy: "max-bundle",
};

/** Map a getUserMedia error to a user-friendly toast message. */
export function getUserMediaErrorMessage(err: unknown): string {
  if (!(err instanceof Error)) return "Couldn't access camera or microphone";
  switch (err.name) {
    case "NotAllowedError":
    case "SecurityError":
      return "Camera/microphone permission denied. Update site settings to allow access.";
    case "NotFoundError":
    case "OverconstrainedError":
      return "No camera or microphone found.";
    case "NotReadableError":
      return "Camera or microphone is in use by another app.";
    default:
      return err.message || "Couldn't access camera or microphone";
  }
}
