// Story 12.6 — In-memory registry of active video / audio calls.
//
// Calls are ephemeral: state lives in this process for the lifetime of the
// call. API restart cancels all in-flight calls (acceptable MVP trade-off;
// no `Call` table needed). Cap of 4 participants per call (mesh limit).
//
// Reverse index `userCalls` lets us clean up O(1) per user when a socket
// disconnects, instead of scanning every active call.

import { randomUUID } from "node:crypto";
import { logger } from "../logger.js";

const MAX_PARTICIPANTS = 4;
/** Oldest a CallState can live before the GC sweep drops it. */
const CALL_MAX_AGE_MS = 30 * 60 * 1000;
const GC_INTERVAL_MS = 30 * 1000;

export interface CallParticipant {
  userId: string;
  name: string;
  socketId: string;
  joinedAt: number;
}

export interface CallState {
  callId: string;
  tenantId: string;
  conversationId: string;
  conversationType: "DIRECT" | "GROUP";
  mode: "AUDIO" | "VIDEO";
  initiatorUserId: string;
  /** Everyone who got `call:incoming` (initiator excluded). Stays the same
   *  for the lifetime of the call — used to reach pending invitees on
   *  cancel / end. */
  invitedUserIds: string[];
  participants: Map<string, CallParticipant>;
  invitedAt: number;
}

const calls = new Map<string, CallState>();
const userCalls = new Map<string, Set<string>>(); // userId → set of callIds

function indexUser(userId: string, callId: string): void {
  let set = userCalls.get(userId);
  if (!set) {
    set = new Set();
    userCalls.set(userId, set);
  }
  set.add(callId);
}

function unindexUser(userId: string, callId: string): void {
  const set = userCalls.get(userId);
  if (!set) return;
  set.delete(callId);
  if (set.size === 0) userCalls.delete(userId);
}

export function createCall(opts: {
  tenantId: string;
  conversationId: string;
  conversationType: "DIRECT" | "GROUP";
  mode: "AUDIO" | "VIDEO";
  initiator: { userId: string; name: string; socketId: string };
  invitedUserIds: string[];
}): CallState {
  const callId = randomUUID();
  const now = Date.now();
  const initiator: CallParticipant = {
    userId: opts.initiator.userId,
    name: opts.initiator.name,
    socketId: opts.initiator.socketId,
    joinedAt: now,
  };
  const state: CallState = {
    callId,
    tenantId: opts.tenantId,
    conversationId: opts.conversationId,
    conversationType: opts.conversationType,
    mode: opts.mode,
    initiatorUserId: opts.initiator.userId,
    invitedUserIds: opts.invitedUserIds,
    participants: new Map([[opts.initiator.userId, initiator]]),
    invitedAt: now,
  };
  calls.set(callId, state);
  indexUser(opts.initiator.userId, callId);
  return state;
}

/** Union of current participants + everyone originally invited. Use for
 *  fan-out on `call:ended` so pending modals close. */
export function notifiableUserIds(state: CallState): string[] {
  const set = new Set<string>(state.invitedUserIds);
  set.add(state.initiatorUserId);
  for (const userId of state.participants.keys()) set.add(userId);
  return Array.from(set);
}

export type AddParticipantResult =
  | { ok: true; state: CallState }
  | { ok: false; reason: "CALL_NOT_FOUND" | "CALL_FULL" };

export function addParticipant(
  callId: string,
  participant: { userId: string; name: string; socketId: string },
): AddParticipantResult {
  const state = calls.get(callId);
  if (!state) return { ok: false, reason: "CALL_NOT_FOUND" };
  if (state.participants.has(participant.userId)) {
    // Idempotent — same user accepting twice (e.g. across two tabs).
    state.participants.set(participant.userId, {
      ...state.participants.get(participant.userId)!,
      socketId: participant.socketId,
    });
    return { ok: true, state };
  }
  if (state.participants.size >= MAX_PARTICIPANTS) {
    return { ok: false, reason: "CALL_FULL" };
  }
  state.participants.set(participant.userId, {
    userId: participant.userId,
    name: participant.name,
    socketId: participant.socketId,
    joinedAt: Date.now(),
  });
  indexUser(participant.userId, callId);
  return { ok: true, state };
}

export type RemoveParticipantResult = {
  state: CallState | null;
  ended: boolean;
};

export function removeParticipant(
  callId: string,
  userId: string,
): RemoveParticipantResult {
  const state = calls.get(callId);
  if (!state) return { state: null, ended: false };
  if (!state.participants.delete(userId)) {
    return { state, ended: false };
  }
  unindexUser(userId, callId);
  if (state.participants.size === 0) {
    calls.delete(callId);
    return { state, ended: true };
  }
  return { state, ended: false };
}

/** End the call and return the participants that were in it. */
export function endCall(callId: string): CallState | null {
  const state = calls.get(callId);
  if (!state) return null;
  for (const userId of state.participants.keys()) unindexUser(userId, callId);
  calls.delete(callId);
  return state;
}

export function getCall(callId: string): CallState | null {
  return calls.get(callId) ?? null;
}

export function isParticipant(callId: string, userId: string): boolean {
  const state = calls.get(callId);
  return state ? state.participants.has(userId) : false;
}

/** Snapshot for `call:participants` broadcast (insertion order preserved). */
export function rosterSnapshot(
  callId: string,
): { userId: string; name: string }[] {
  const state = calls.get(callId);
  if (!state) return [];
  return Array.from(state.participants.values()).map((p) => ({
    userId: p.userId,
    name: p.name,
  }));
}

/** Returns every callId the user is currently in. */
export function getCallIdsForUser(userId: string): string[] {
  return Array.from(userCalls.get(userId) ?? []);
}

let gcTimer: NodeJS.Timeout | null = null;

export function startCallsGc(): void {
  if (gcTimer) return;
  gcTimer = setInterval(() => {
    const now = Date.now();
    for (const [callId, state] of calls) {
      if (now - state.invitedAt > CALL_MAX_AGE_MS) {
        for (const userId of state.participants.keys())
          unindexUser(userId, callId);
        calls.delete(callId);
        logger.warn({ callId }, "calls: GC dropped stale call");
      }
    }
  }, GC_INTERVAL_MS);
  // Don't keep the process alive on shutdown.
  if (typeof gcTimer.unref === "function") gcTimer.unref();
}

export function stopCallsGc(): void {
  if (gcTimer) {
    clearInterval(gcTimer);
    gcTimer = null;
  }
}

/** Test-only — wipe the registry between vitest cases. */
export function _resetCallsForTest(): void {
  calls.clear();
  userCalls.clear();
  stopCallsGc();
}

export const _MAX_PARTICIPANTS = MAX_PARTICIPANTS;
