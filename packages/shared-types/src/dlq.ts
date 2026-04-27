// Story 11.1+11.2+11.3 — DLQ admin view payload.
// One entry per dead-lettered message across all registered consumers.
// Read-only — viewing the DLQ doesn't drain it.

export interface DlqMessage {
  consumer: string;
  eventId: string | null;
  routingKey: string;
  attempts: number;
  lastError: string | null;
  lastAttemptAt: string | null;
  payload: unknown;
}

export interface DlqListResponse {
  messages: DlqMessage[];
  total: number;
}
