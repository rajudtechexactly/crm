// Story 12.6 — Call orchestrator: WebRTC mesh + Socket.IO signaling.
//
// One Zustand store owns every active local call (only one at a time —
// browsers can't really do two simultaneously anyway). Maintains a
// per-peer RTCPeerConnection map; signaling rides the existing chat
// socket. Server is a dumb SDP/ICE relay — it never sees media.
//
// The signaling listeners are bound at module load (matching the
// `useChatSocket` pattern) so StrictMode's mount-cleanup-mount doesn't
// drop them.

import { create } from "zustand";
import { toast } from "sonner";
import type {
  CallEndedPayload,
  CallIcePayload,
  CallIncomingPayload,
  CallMode,
  CallOfferPayload,
  CallAnswerPayload,
  CallParticipantLeftPayload,
  CallParticipantsPayload,
  CallRejectedPayload,
  CallStatePayload,
} from "@crm/shared-types";
import { useChatSocket } from "./useChatSocket";
import { useAuthStore } from "@/shared/auth/store";
import { RTC_CONFIG, getUserMediaErrorMessage } from "../utils/rtc";
import {
  createRecordingSession,
  downloadBlob,
  type RecordingSession,
} from "../utils/recorder";
import { api } from "@/shared/api/client";
import { queryClient } from "@/app/providers";

export type CallStatus = "idle" | "inviting" | "ringing" | "in-call" | "ended";

export interface PeerEntry {
  userId: string;
  name: string;
  pc: RTCPeerConnection;
  remoteStream: MediaStream;
  audio: boolean; // remote mic on?
  video: boolean; // remote cam on?
  /** Story 12.7 — peer is sharing their screen. */
  screenSharing?: boolean;
  /** Story 12.7 — peer is recording the call. */
  recording?: boolean;
}

interface CallStore {
  status: CallStatus;
  callId: string | null;
  conversationId: string | null;
  mode: CallMode;
  localStream: MediaStream | null;
  /** Local mic on? */
  localAudio: boolean;
  /** Local cam on? */
  localVideo: boolean;
  /** Stable insertion order, keyed by userId. */
  peers: Map<string, PeerEntry>;
  /** Bumped whenever peers map mutates so React selectors invalidate. */
  rev: number;

  /** Story 12.7 — local screen share (replaces video sender's track). */
  screenStream: MediaStream | null;
  /** Story 12.7 — original camera track stored to swap back on stop. */
  originalCameraTrack: MediaStreamTrack | null;
  /** Story 12.7 — true while we are the recorder. */
  isRecording: boolean;
  /** Story 12.7 — true if the initiator is the local user (gates Record button). */
  isInitiator: boolean;

  // Actions (initiator + invitee paths)
  start: (conversationId: string, mode: CallMode) => Promise<void>;
  accept: () => Promise<void>;
  cancel: () => void;
  hangup: () => void;
  toggleAudio: () => void;
  toggleVideo: () => void;
  startScreenShare: () => Promise<void>;
  stopScreenShare: () => Promise<void>;
  startRecording: () => Promise<void>;
  stopRecording: () => Promise<void>;

  // Internal — used by signaling handlers
  _onIncoming: (p: CallIncomingPayload) => void;
  _onParticipants: (p: CallParticipantsPayload) => Promise<void>;
  _onParticipantLeft: (p: CallParticipantLeftPayload) => void;
  _onOffer: (p: CallOfferPayload) => Promise<void>;
  _onAnswer: (p: CallAnswerPayload) => Promise<void>;
  _onIce: (p: CallIcePayload) => Promise<void>;
  _onRemoteState: (p: CallStatePayload) => void;
  _onEnded: (p: CallEndedPayload) => void;
  _onRejected: (p: CallRejectedPayload) => void;
  /** Pending invite a user can `accept()` — surfaced to IncomingCallModal. */
  _pendingIncoming: CallIncomingPayload | null;
  setPendingIncoming: (p: CallIncomingPayload | null) => void;
}

function emptyState(): Partial<CallStore> {
  return {
    status: "idle",
    callId: null,
    conversationId: null,
    mode: "VIDEO",
    localStream: null,
    localAudio: true,
    localVideo: true,
    peers: new Map(),
    rev: 0,
    screenStream: null,
    originalCameraTrack: null,
    isRecording: false,
    isInitiator: false,
  };
}

let _recordingSession: RecordingSession | null = null;

function meId(): string | null {
  return useAuthStore.getState().user?.id ?? null;
}

export const useCall = create<CallStore>((set, get) => ({
  ...(emptyState() as CallStore),
  _pendingIncoming: null,

  setPendingIncoming: (p) => set({ _pendingIncoming: p }),

  start: async (conversationId, mode) => {
    if (get().status !== "idle") return;
    const localStream = await acquireLocalMedia(mode);
    if (!localStream) return;
    set({
      status: "inviting",
      conversationId,
      mode,
      localStream,
      localAudio: true,
      localVideo: mode === "VIDEO",
      peers: new Map(),
      rev: 0,
      isInitiator: true,
    });
    useChatSocket.getState().emit("call:invite", { conversationId, mode });
  },

  accept: async () => {
    const pending = get()._pendingIncoming;
    if (!pending) return;
    const localStream = await acquireLocalMedia(pending.mode);
    if (!localStream) {
      // Permission denied — don't pretend we're in the call.
      useChatSocket
        .getState()
        .emit("call:reject", { callId: pending.callId, reason: "DECLINED" });
      set({ _pendingIncoming: null });
      return;
    }
    set({
      status: "in-call",
      callId: pending.callId,
      conversationId: pending.conversationId,
      mode: pending.mode,
      localStream,
      localAudio: true,
      localVideo: pending.mode === "VIDEO",
      peers: new Map(),
      rev: 0,
      isInitiator: false,
      _pendingIncoming: null,
    });
    useChatSocket.getState().emit("call:accept", { callId: pending.callId });
  },

  cancel: () => {
    const { callId, status } = get();
    if (status === "inviting" && callId) {
      useChatSocket.getState().emit("call:cancel", { callId });
    }
    teardown(set, get);
  },

  hangup: () => {
    const { callId, status } = get();
    if (callId && (status === "in-call" || status === "inviting")) {
      useChatSocket.getState().emit("call:leave", { callId });
    }
    teardown(set, get);
  },

  toggleAudio: () => {
    const { localStream, localAudio, localVideo, callId } = get();
    if (!localStream) return;
    const next = !localAudio;
    for (const t of localStream.getAudioTracks()) t.enabled = next;
    set({ localAudio: next });
    if (callId) {
      useChatSocket.getState().emit("call:state", {
        callId,
        audio: next,
        video: localVideo,
      });
    }
  },

  toggleVideo: () => {
    const { localStream, localAudio, localVideo, callId } = get();
    if (!localStream) return;
    const next = !localVideo;
    for (const t of localStream.getVideoTracks()) t.enabled = next;
    set({ localVideo: next });
    if (callId) {
      useChatSocket.getState().emit("call:state", {
        callId,
        audio: localAudio,
        video: next,
      });
    }
  },

  // ─── Story 12.7 — Screen share ─────────────────────────────────────────

  startScreenShare: async () => {
    const { mode, peers, localStream, screenStream, callId, localAudio, localVideo } =
      get();
    if (mode !== "VIDEO") {
      toast.error("Screen sharing is only available in video calls.");
      return;
    }
    if (screenStream) return; // already sharing
    let display: MediaStream;
    try {
      display = await navigator.mediaDevices.getDisplayMedia({
        video: true,
        audio: true,
      });
    } catch (err) {
      toast.error(getUserMediaErrorMessage(err));
      return;
    }
    const screenVideoTrack = display.getVideoTracks()[0];
    if (!screenVideoTrack) {
      toast.error("Couldn't pick up a screen video track.");
      return;
    }
    // Capture the original camera track for swap-back.
    const originalCameraTrack = localStream?.getVideoTracks()[0] ?? null;
    // Replace the video track on every peer's video sender.
    for (const peer of peers.values()) {
      const videoSender = peer.pc
        .getSenders()
        .find((s) => s.track?.kind === "video");
      if (videoSender) await videoSender.replaceTrack(screenVideoTrack);
    }
    // Auto-stop on browser-native "Stop sharing" button.
    screenVideoTrack.onended = () => {
      void get().stopScreenShare();
    };
    set({ screenStream: display, originalCameraTrack });
    if (callId) {
      useChatSocket.getState().emit("call:state", {
        callId,
        audio: localAudio,
        video: localVideo,
        screenSharing: true,
      });
    }
  },

  stopScreenShare: async () => {
    const { peers, screenStream, originalCameraTrack, callId, localAudio, localVideo } =
      get();
    if (!screenStream) return;
    // Swap each peer's video sender back to the camera track.
    for (const peer of peers.values()) {
      const videoSender = peer.pc
        .getSenders()
        .find((s) => s.track?.kind === "video");
      if (videoSender && originalCameraTrack) {
        await videoSender.replaceTrack(originalCameraTrack);
      }
    }
    for (const t of screenStream.getTracks()) t.stop();
    set({ screenStream: null, originalCameraTrack: null });
    if (callId) {
      useChatSocket.getState().emit("call:state", {
        callId,
        audio: localAudio,
        video: localVideo,
        screenSharing: false,
      });
    }
  },

  // ─── Story 12.7 — Recording (initiator-only) ───────────────────────────

  startRecording: async () => {
    const { isInitiator, callId, localStream, isRecording } = get();
    if (!isInitiator) {
      toast.error("Only the call initiator can record.");
      return;
    }
    if (!callId || !localStream || isRecording) return;
    if (_recordingSession) {
      try {
        await _recordingSession.stop();
      } catch {
        /* */
      }
      _recordingSession = null;
    }
    _recordingSession = createRecordingSession({
      getPeers: () =>
        Array.from(get().peers.values()).map((p) => ({
          userId: p.userId,
          name: p.name,
          remoteStream: p.remoteStream,
        })),
      localStream,
    });
    if (!_recordingSession.start()) {
      toast.error("Recording isn't supported in this browser.");
      _recordingSession = null;
      return;
    }
    set({ isRecording: true });
    useChatSocket
      .getState()
      .emit("call:recording-start", { callId });
    toast.success("Recording started");
  },

  stopRecording: async () => {
    const { isRecording, callId, conversationId } = get();
    if (!isRecording || !_recordingSession) return;
    const session = _recordingSession;
    _recordingSession = null;
    set({ isRecording: false });
    if (callId) {
      useChatSocket
        .getState()
        .emit("call:recording-stop", { callId });
    }
    const elapsed = session.elapsedMs();
    const blob = await session.stop();
    if (!blob) {
      toast.error("Recording produced no data.");
      return;
    }
    const mm = String(Math.floor(elapsed / 60000)).padStart(2, "0");
    const ss = String(Math.floor((elapsed % 60000) / 1000)).padStart(2, "0");
    const ext = (session.mimeType() ?? "video/webm").includes("mp4")
      ? "mp4"
      : "webm";
    const filename = `call-recording-${new Date().toISOString().replace(/[:.]/g, "-")}.${ext}`;
    // Always download a local copy first.
    downloadBlob(blob, filename);
    toast.success("Recording saved to Downloads");
    // Auto-attach to chat if small enough (matches Cloudinary 10MB cap).
    const MAX = 10 * 1024 * 1024;
    if (blob.size <= MAX && conversationId) {
      try {
        const fd = new FormData();
        fd.append("file", blob, filename);
        const upRes = await api.post("/chat/uploads", fd, {
          headers: { "Content-Type": "multipart/form-data" },
        });
        const upload = upRes.data as {
          url: string;
          mimeType: string;
          name: string;
          sizeBytes: number;
          width: number | null;
          height: number | null;
        };
        await api.post(`/chat/conversations/${conversationId}/messages`, {
          body: `Recording · ${mm}:${ss}`,
          attachmentUrl: upload.url,
          attachmentMimeType: upload.mimeType,
          attachmentName: upload.name,
          attachmentSizeBytes: upload.sizeBytes,
          attachmentWidth: upload.width,
          attachmentHeight: upload.height,
        });
        toast.success("Recording attached to conversation");
      } catch {
        toast.message(
          "Saved to Downloads — couldn't auto-attach (too big or upload failed).",
        );
      }
    } else if (blob.size > MAX) {
      toast.message(
        "Recording too large to attach (>10MB). Saved to Downloads.",
      );
    }
  },

  _onIncoming: (p) => {
    // If we're already in a call, auto-decline so we don't trample state.
    if (get().status !== "idle") {
      useChatSocket
        .getState()
        .emit("call:reject", { callId: p.callId, reason: "DECLINED" });
      return;
    }
    set({ _pendingIncoming: p });
  },

  _onParticipants: async (p) => {
    const me = meId();
    if (!me) return;
    // Echoed roster on call:invite (only initiator) — capture callId so the
    // initiator's `cancel()` knows what to send.
    if (get().status === "inviting" && p.callId && !get().callId) {
      set({ status: "in-call", callId: p.callId });
    }
    // Story 12.7 — refresh history so the in-progress row appears now.
    const cid = get().conversationId;
    if (cid) {
      void queryClient.invalidateQueries({ queryKey: ["chat", "calls", cid] });
    }
    const peers = new Map(get().peers);
    const myJoinTimes = peers.size; // existing peers I already know about
    for (const part of p.participants) {
      if (part.userId === me) continue;
      if (peers.has(part.userId)) {
        // Update name if needed
        const existing = peers.get(part.userId)!;
        existing.name = part.name;
        continue;
      }
      // New peer — create the PC and (if I'm an existing participant)
      // initiate the offer toward them.
      const entry = await createPeerConnection(get, part.userId, part.name);
      peers.set(part.userId, entry);
    }
    // Drop peers that disappeared from the roster (server-side dedup).
    const rosterIds = new Set(p.participants.map((q) => q.userId));
    for (const [uid, entry] of peers) {
      if (uid !== me && !rosterIds.has(uid)) {
        entry.pc.close();
        peers.delete(uid);
      }
    }
    set({ peers, rev: get().rev + 1 });
    void myJoinTimes; // (kept for clarity — see comment above)
    // Existing-participant-offers-new-joiner rule: if I was already in the
    // call and a new peer just appeared in the roster, I open the offer.
    // We detect "new" by: peer entry has no localDescription yet AND the
    // peer's roster-position is later than mine.
    const myIndex = p.participants.findIndex((q) => q.userId === me);
    for (let i = 0; i < p.participants.length; i++) {
      const part = p.participants[i]!;
      if (part.userId === me) continue;
      const entry = peers.get(part.userId);
      if (!entry) continue;
      if (entry.pc.localDescription) continue; // already negotiating / done
      // Offer if my position is earlier than the new joiner's.
      if (myIndex >= 0 && myIndex < i) {
        await sendOffer(entry, get().callId!);
      }
    }
  },

  _onParticipantLeft: (p) => {
    const peers = new Map(get().peers);
    const entry = peers.get(p.userId);
    if (entry) {
      entry.pc.close();
      peers.delete(p.userId);
      set({ peers, rev: get().rev + 1 });
    }
  },

  _onOffer: async (p) => {
    const me = meId();
    if (!me || !p.fromUserId) return;
    let entry = get().peers.get(p.fromUserId);
    if (!entry) {
      // Late offer for a peer we haven't seen yet — create the PC.
      entry = await createPeerConnection(get, p.fromUserId, "Peer");
      const peers = new Map(get().peers);
      peers.set(p.fromUserId, entry);
      set({ peers, rev: get().rev + 1 });
    }
    await entry.pc.setRemoteDescription(p.sdp);
    const answer = await entry.pc.createAnswer();
    await entry.pc.setLocalDescription(answer);
    useChatSocket.getState().emit("call:answer", {
      callId: p.callId,
      toUserId: p.fromUserId,
      sdp: answer,
    });
  },

  _onAnswer: async (p) => {
    if (!p.fromUserId) return;
    const entry = get().peers.get(p.fromUserId);
    if (!entry) return;
    await entry.pc.setRemoteDescription(p.sdp);
  },

  _onIce: async (p) => {
    if (!p.fromUserId) return;
    const entry = get().peers.get(p.fromUserId);
    if (!entry) return;
    try {
      await entry.pc.addIceCandidate(p.candidate);
    } catch {
      // Stale candidate after PC closed — ignore.
    }
  },

  _onRemoteState: (p) => {
    if (!p.fromUserId) return;
    const peers = new Map(get().peers);
    const entry = peers.get(p.fromUserId);
    if (!entry) return;
    entry.audio = p.audio;
    entry.video = p.video;
    if (p.screenSharing !== undefined) entry.screenSharing = p.screenSharing;
    if (p.recording !== undefined) entry.recording = p.recording;
    set({ peers, rev: get().rev + 1 });
  },

  _onEnded: () => {
    const convoId = get().conversationId;
    teardown(set, get);
    toast.message("Call ended");
    // Story 12.7 — refresh the call-history rows in this conversation's
    // thread so the just-ended call appears immediately.
    if (convoId) {
      void queryClient.invalidateQueries({
        queryKey: ["chat", "calls", convoId],
      });
    }
  },

  _onRejected: (p) => {
    if (p.reason === "CALL_FULL") {
      toast.error("Call is full (4 participants max).");
      teardown(set, get);
    } else if (p.reason === "GROUP_TOO_LARGE") {
      toast.error("Group calls are limited to 4 participants in this build.");
      teardown(set, get);
    } else if (p.reason === "DECLINED") {
      toast.message("Call declined");
    }
  },
}));

async function acquireLocalMedia(mode: CallMode): Promise<MediaStream | null> {
  try {
    return await navigator.mediaDevices.getUserMedia({
      audio: true,
      video: mode === "VIDEO",
    });
  } catch (err) {
    toast.error(getUserMediaErrorMessage(err));
    return null;
  }
}

async function createPeerConnection(
  get: () => CallStore,
  remoteUserId: string,
  remoteName: string,
): Promise<PeerEntry> {
  const pc = new RTCPeerConnection(RTC_CONFIG);
  const remoteStream = new MediaStream();

  // Wire up local tracks so the peer can see / hear us.
  const localStream = get().localStream;
  if (localStream) {
    for (const track of localStream.getTracks()) pc.addTrack(track, localStream);
  }

  pc.ontrack = (ev) => {
    // Add each incoming track to our remote stream container. The
    // ParticipantTile binds the stream to <video srcObject>.
    for (const track of ev.streams[0]?.getTracks() ?? []) {
      if (!remoteStream.getTracks().includes(track)) remoteStream.addTrack(track);
    }
    // Bump rev so React re-renders the tile (the MediaStream object identity
    // doesn't change but its contents do).
    useCall.setState({ rev: useCall.getState().rev + 1 });
  };

  pc.onicecandidate = (ev) => {
    if (!ev.candidate) return;
    const callId = get().callId;
    if (!callId) return;
    useChatSocket.getState().emit("call:ice", {
      callId,
      toUserId: remoteUserId,
      candidate: ev.candidate.toJSON(),
    });
  };

  pc.onconnectionstatechange = () => {
    if (pc.connectionState === "failed" || pc.connectionState === "closed") {
      useCall.setState({ rev: useCall.getState().rev + 1 });
    }
  };

  return {
    userId: remoteUserId,
    name: remoteName,
    pc,
    remoteStream,
    audio: true,
    video: true,
  };
}

async function sendOffer(entry: PeerEntry, callId: string): Promise<void> {
  const offer = await entry.pc.createOffer();
  await entry.pc.setLocalDescription(offer);
  useChatSocket.getState().emit("call:offer", {
    callId,
    toUserId: entry.userId,
    sdp: offer,
  });
}

function teardown(
  set: (s: Partial<CallStore>) => void,
  get: () => CallStore,
): void {
  const { peers, localStream, screenStream } = get();
  for (const entry of peers.values()) {
    entry.pc.close();
    for (const t of entry.remoteStream.getTracks()) t.stop();
  }
  if (localStream) {
    for (const t of localStream.getTracks()) t.stop();
  }
  if (screenStream) {
    for (const t of screenStream.getTracks()) t.stop();
  }
  if (_recordingSession) {
    void _recordingSession.stop().catch(() => {});
    _recordingSession = null;
  }
  set({
    ...emptyState(),
    _pendingIncoming: get()._pendingIncoming, // preserve any pending invite
  } as Partial<CallStore>);
}

// ─── Module-level signaling subscription (StrictMode-safe) ───────────────

function bindSignaling(): () => void {
  const onSocket = useChatSocket.getState().on;
  const offs = [
    onSocket<CallIncomingPayload>("call:incoming", (p) =>
      useCall.getState()._onIncoming(p),
    ),
    onSocket<CallParticipantsPayload>("call:participants", (p) => {
      void useCall.getState()._onParticipants(p);
    }),
    onSocket<CallParticipantLeftPayload>("call:participant-left", (p) =>
      useCall.getState()._onParticipantLeft(p),
    ),
    onSocket<CallOfferPayload>("call:offer", (p) => {
      void useCall.getState()._onOffer(p);
    }),
    onSocket<CallAnswerPayload>("call:answer", (p) => {
      void useCall.getState()._onAnswer(p);
    }),
    onSocket<CallIcePayload>("call:ice", (p) => {
      void useCall.getState()._onIce(p);
    }),
    onSocket<CallStatePayload>("call:state", (p) =>
      useCall.getState()._onRemoteState(p),
    ),
    onSocket<CallEndedPayload>("call:ended", (p) =>
      useCall.getState()._onEnded(p),
    ),
    onSocket<CallRejectedPayload>("call:rejected", (p) =>
      useCall.getState()._onRejected(p),
    ),
  ];
  return () => {
    for (const off of offs) off();
  };
}

let _bound: (() => void) | null = null;
function rebindOnSocket(): void {
  if (_bound) {
    _bound();
    _bound = null;
  }
  if (useChatSocket.getState().status === "connected") {
    _bound = bindSignaling();
  }
}

useChatSocket.subscribe((s) => {
  if (s.status === "connected" && !_bound) {
    rebindOnSocket();
  } else if (s.status !== "connected" && _bound) {
    _bound();
    _bound = null;
  }
});
// In case the socket is already connected at import time.
if (useChatSocket.getState().status === "connected") rebindOnSocket();

// ─── Ringtone + 45s auto-decline for incoming calls ──────────────────────

void (async () => {
  // Lazy-import so SSR/test environments don't choke on the WAV synth.
  const { playRingtone, stopRingtone } = await import("../utils/ringtone");

  let timeoutId: ReturnType<typeof setTimeout> | null = null;
  let lastPending: CallIncomingPayload | null = null;

  useCall.subscribe((s) => {
    const next = s._pendingIncoming;
    if (next === lastPending) return;
    lastPending = next;
    if (timeoutId) {
      clearTimeout(timeoutId);
      timeoutId = null;
    }
    if (next) {
      playRingtone();
      timeoutId = setTimeout(() => {
        // Auto-decline if still pending after 45s — matches WhatsApp.
        if (useCall.getState()._pendingIncoming?.callId === next.callId) {
          useChatSocket
            .getState()
            .emit("call:reject", { callId: next.callId, reason: "TIMEOUT" });
          useCall.getState().setPendingIncoming(null);
          stopRingtone();
        }
      }, 45_000);
    } else {
      stopRingtone();
    }
  });
})();
