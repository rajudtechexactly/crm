import { useEffect, useRef } from "react";
import {
  Circle,
  Mic,
  MicOff,
  Monitor,
  MonitorOff,
  PhoneOff,
  Square,
  Video,
  VideoOff,
} from "lucide-react";
import { useCall } from "../socket/useCall";
import { ParticipantTile } from "./ParticipantTile";

/**
 * Story 12.6 — full-screen call overlay. Shows when a call is active or
 * being placed; teardown happens in the store on hangup / call:ended.
 *
 * Grid auto-lays-out: 1 remote → 1 large tile, 2 remotes → 2-col, 3+ →
 * 2x2. Local stream is a 200-wide PiP in the bottom-right corner.
 */
export function CallView() {
  const status = useCall((s) => s.status);
  const peers = useCall((s) => s.peers);
  // Force re-render when the rev counter bumps (peers Map mutated in-place).
  void useCall((s) => s.rev);
  const localStream = useCall((s) => s.localStream);
  const localAudio = useCall((s) => s.localAudio);
  const localVideo = useCall((s) => s.localVideo);
  const mode = useCall((s) => s.mode);
  const toggleAudio = useCall((s) => s.toggleAudio);
  const toggleVideo = useCall((s) => s.toggleVideo);
  const hangup = useCall((s) => s.hangup);
  const screenStream = useCall((s) => s.screenStream);
  const startScreenShare = useCall((s) => s.startScreenShare);
  const stopScreenShare = useCall((s) => s.stopScreenShare);
  const isRecording = useCall((s) => s.isRecording);
  const isInitiator = useCall((s) => s.isInitiator);
  const startRecording = useCall((s) => s.startRecording);
  const stopRecording = useCall((s) => s.stopRecording);

  const localRef = useRef<HTMLVideoElement | null>(null);
  useEffect(() => {
    const v = localRef.current;
    if (!v || !localStream) return;
    if (v.srcObject !== localStream) v.srcObject = localStream;
  }, [localStream]);

  if (status !== "in-call" && status !== "inviting") return null;

  const peerArray = Array.from(peers.values());
  const gridCols =
    peerArray.length <= 1 ? "grid-cols-1" : "grid-cols-2";
  const someoneRecording = isRecording || peerArray.some((p) => p.recording);
  const someoneSharing =
    !!screenStream || peerArray.some((p) => p.screenSharing);

  return (
    <div className="fixed inset-0 z-40 flex flex-col bg-slate-950">
      {/* Header — status + recording / screen-share indicators */}
      <div className="flex shrink-0 items-center justify-between border-b border-slate-800 bg-slate-900/80 px-6 py-3 backdrop-blur">
        <div className="flex items-center gap-3 text-sm font-medium text-white">
          <span>
            {status === "inviting"
              ? "Calling…"
              : `${peerArray.length + 1} on call`}
          </span>
          {someoneRecording && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-rose-600/90 px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide text-white">
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-white" />
              REC
            </span>
          )}
          {someoneSharing && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-500/90 px-2 py-0.5 text-[11px] font-semibold text-slate-900">
              <Monitor className="h-3 w-3" />
              Screen sharing
            </span>
          )}
        </div>
        <div className="text-xs text-slate-400">
          {mode === "VIDEO" ? "Video call" : "Voice call"}
        </div>
      </div>

      {/* Grid — empty state during invite */}
      <div className="flex flex-1 items-center justify-center p-6">
        {peerArray.length === 0 ? (
          <div className="text-center text-slate-300">
            <div className="text-lg font-medium">Ringing…</div>
            <div className="mt-1 text-sm text-slate-500">
              Waiting for the other side to pick up.
            </div>
          </div>
        ) : (
          <div className={`grid w-full gap-4 ${gridCols} max-w-5xl`}>
            {peerArray.map((peer) => (
              <ParticipantTile key={peer.userId} peer={peer} />
            ))}
          </div>
        )}
      </div>

      {/* Local PiP */}
      {localStream && mode === "VIDEO" && (
        <div className="absolute bottom-24 right-6 h-36 w-52 overflow-hidden rounded-xl bg-slate-800 shadow-2xl ring-2 ring-white/20">
          <video
            ref={localRef}
            autoPlay
            playsInline
            muted
            className={`h-full w-full object-cover ${localVideo ? "" : "opacity-0"}`}
          />
          {!localVideo && (
            <div className="absolute inset-0 flex items-center justify-center text-white/80">
              <VideoOff className="h-6 w-6" />
            </div>
          )}
          <div className="absolute bottom-1 left-1 rounded bg-slate-900/70 px-1.5 py-0.5 text-[10px] font-medium text-white">
            You
          </div>
        </div>
      )}

      {/* Controls bar */}
      <div className="flex shrink-0 items-center justify-center gap-4 border-t border-slate-800 bg-slate-900/80 py-5 backdrop-blur">
        <button
          type="button"
          onClick={toggleAudio}
          aria-label={localAudio ? "Mute microphone" : "Unmute microphone"}
          title={localAudio ? "Mute microphone" : "Unmute microphone"}
          className={`flex h-12 w-12 items-center justify-center rounded-full transition-colors ${
            localAudio
              ? "bg-slate-700 text-white hover:bg-slate-600"
              : "bg-rose-600 text-white hover:bg-rose-500"
          }`}
        >
          {localAudio ? <Mic className="h-5 w-5" /> : <MicOff className="h-5 w-5" />}
        </button>
        {mode === "VIDEO" && (
          <button
            type="button"
            onClick={toggleVideo}
            aria-label={localVideo ? "Turn camera off" : "Turn camera on"}
            title={localVideo ? "Turn camera off" : "Turn camera on"}
            className={`flex h-12 w-12 items-center justify-center rounded-full transition-colors ${
              localVideo
                ? "bg-slate-700 text-white hover:bg-slate-600"
                : "bg-rose-600 text-white hover:bg-rose-500"
            }`}
          >
            {localVideo ? <Video className="h-5 w-5" /> : <VideoOff className="h-5 w-5" />}
          </button>
        )}
        {/* Story 12.7 — screen share (video calls only). */}
        {mode === "VIDEO" && (
          <button
            type="button"
            onClick={() =>
              screenStream
                ? void stopScreenShare()
                : void startScreenShare()
            }
            aria-label={screenStream ? "Stop sharing screen" : "Share screen"}
            title={screenStream ? "Stop sharing screen" : "Share screen"}
            className={`flex h-12 w-12 items-center justify-center rounded-full transition-colors ${
              screenStream
                ? "bg-amber-500 text-slate-900 hover:bg-amber-400"
                : "bg-slate-700 text-white hover:bg-slate-600"
            }`}
          >
            {screenStream ? (
              <MonitorOff className="h-5 w-5" />
            ) : (
              <Monitor className="h-5 w-5" />
            )}
          </button>
        )}
        {/* Story 12.7 — recording (initiator-only). */}
        {isInitiator && (
          <button
            type="button"
            onClick={() =>
              isRecording
                ? void stopRecording()
                : void startRecording()
            }
            aria-label={isRecording ? "Stop recording" : "Start recording"}
            title={isRecording ? "Stop recording" : "Record this call"}
            className={`flex h-12 w-12 items-center justify-center rounded-full transition-colors ${
              isRecording
                ? "bg-rose-600 text-white hover:bg-rose-500"
                : "bg-slate-700 text-white hover:bg-slate-600"
            }`}
          >
            {isRecording ? (
              <Square className="h-4 w-4 fill-current" />
            ) : (
              <Circle className="h-5 w-5 fill-rose-500 text-rose-500" />
            )}
          </button>
        )}
        <button
          type="button"
          onClick={hangup}
          aria-label="Hang up"
          title="Hang up"
          className="flex h-14 w-14 items-center justify-center rounded-full bg-rose-600 text-white shadow-lg transition-transform hover:scale-105 active:scale-95"
        >
          <PhoneOff className="h-6 w-6" />
        </button>
      </div>
    </div>
  );
}
