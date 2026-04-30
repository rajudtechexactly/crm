// Story 12.7 — Call-history persistence helpers.
//
// All functions are fire-and-forget side effects of the in-memory call
// state machine. They MUST NOT throw — a DB blip cannot break a live
// call. Errors are logged at warn level; the worst-case outcome is a
// missing or stale row in the history view.

import { rawPrisma } from "../db-escape.js";
import { logger } from "../logger.js";
import type { CallState } from "./calls.js";

export async function persistCallStarted(state: CallState): Promise<void> {
  try {
    await rawPrisma().call.create({
      data: {
        id: state.callId,
        tenantId: state.tenantId,
        conversationId: state.conversationId,
        mode: state.mode,
        initiatorUserId: state.initiatorUserId,
        participants: {
          create: Array.from(state.participants.values()).map((p) => ({
            userId: p.userId,
            name: p.name,
          })),
        },
      },
    });
  } catch (err) {
    logger.warn(
      { err, callId: state.callId },
      "calls-history: persist start failed",
    );
  }
}

export async function persistParticipantJoined(
  callId: string,
  p: { userId: string; name: string },
): Promise<void> {
  try {
    // Upsert handles the rejoin case (user left then rejoined).
    await rawPrisma().callParticipant.upsert({
      where: { callId_userId: { callId, userId: p.userId } },
      create: { callId, userId: p.userId, name: p.name },
      update: { leftAt: null }, // rejoin clears the left timestamp
    });
  } catch (err) {
    logger.warn(
      { err, callId, userId: p.userId },
      "calls-history: persist join failed",
    );
  }
}

export async function persistParticipantLeft(
  callId: string,
  userId: string,
): Promise<void> {
  try {
    await rawPrisma().callParticipant.updateMany({
      where: { callId, userId, leftAt: null },
      data: { leftAt: new Date() },
    });
  } catch (err) {
    logger.warn(
      { err, callId, userId },
      "calls-history: persist leave failed",
    );
  }
}

export async function persistCallEnded(
  callId: string,
  reason?: string,
): Promise<void> {
  try {
    const now = new Date();
    await rawPrisma().$transaction([
      rawPrisma().call.updateMany({
        where: { id: callId, endedAt: null },
        data: { endedAt: now, endedReason: reason ?? null },
      }),
      // Catch any participants that didn't leave cleanly (e.g. crashed tabs).
      rawPrisma().callParticipant.updateMany({
        where: { callId, leftAt: null },
        data: { leftAt: now },
      }),
    ]);
  } catch (err) {
    logger.warn({ err, callId }, "calls-history: persist end failed");
  }
}
