import { useEffect, useRef } from "react";
import { Circle, MicOff, Monitor, VideoOff } from "lucide-react";
import type { PeerEntry } from "../socket/useCall";

interface Props {
  peer: PeerEntry;
}

/**
 * Story 12.6 — one tile in the call grid. Binds the remote `MediaStream`
 * to a `<video>` element via `srcObject` (assignment must go through a
 * ref, not the DOM attribute, since browsers refuse to deserialize
 * MediaStream to a string).
 */
export function ParticipantTile({ peer }: Props) {
  const videoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    if (v.srcObject !== peer.remoteStream) {
      v.srcObject = peer.remoteStream;
    }
  }, [peer.remoteStream]);

  const initials = (peer.name || "?")
    .split(" ")
    .map((s) => s[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  const connecting =
    peer.pc.connectionState === "new" ||
    peer.pc.connectionState === "connecting";
  const failed =
    peer.pc.connectionState === "failed" ||
    peer.pc.connectionState === "disconnected";

  return (
    <div className="relative flex aspect-video items-center justify-center overflow-hidden rounded-xl bg-slate-800 shadow-lg ring-1 ring-slate-700/50">
      <video
        ref={videoRef}
        autoPlay
        playsInline
        className={`h-full w-full object-cover ${peer.video ? "" : "opacity-0"}`}
      />
      {!peer.video && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-3">
          <div className="flex h-20 w-20 items-center justify-center rounded-full bg-gradient-to-br from-slate-500 to-slate-700 text-xl font-semibold text-white shadow">
            {initials}
          </div>
          <VideoOff className="h-5 w-5 text-slate-300" />
        </div>
      )}
      {connecting && (
        <div className="absolute inset-0 flex items-center justify-center bg-slate-900/40 text-xs font-medium text-white">
          Connecting…
        </div>
      )}
      {failed && (
        <div className="absolute inset-0 flex items-center justify-center bg-rose-900/60 text-xs font-medium text-white">
          Connection lost
        </div>
      )}
      <div className="absolute bottom-2 left-2 flex items-center gap-1.5 rounded-md bg-slate-900/70 px-2 py-1 text-xs font-medium text-white backdrop-blur-sm">
        {peer.name}
        {!peer.audio && <MicOff className="h-3 w-3 text-rose-400" />}
        {peer.screenSharing && (
          <Monitor className="h-3 w-3 text-amber-300" />
        )}
        {peer.recording && (
          <Circle className="h-2.5 w-2.5 fill-rose-500 text-rose-500 animate-pulse" />
        )}
      </div>
      {peer.screenSharing && (
        <div className="absolute right-2 top-2 inline-flex items-center gap-1 rounded-full bg-amber-500/90 px-2 py-0.5 text-[10px] font-semibold text-slate-900">
          <Monitor className="h-3 w-3" />
          Sharing
        </div>
      )}
    </div>
  );
}
