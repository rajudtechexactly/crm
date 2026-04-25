// Story 10.1 — generic audit log shared types.

export type AuditAction =
  | "UPDATED"
  | "SENT"
  | "CANCELLED"
  | "DELETED"
  | "RECORDED"
  | "ROLE_CHANGED";

export type AuditEntity = "INVOICE" | "PAYMENT" | "USER";

export type AuditActor = {
  id: string;
  name: string | null;
  email: string;
};

export type AuditDiffEntry = { from: unknown; to: unknown };
export type AuditDiff = Record<string, AuditDiffEntry>;

export type AuditLogEntry = {
  id: string;
  actorUserId: string | null;
  actorRole: "OWNER" | "ADMIN" | "MEMBER" | null;
  actor: AuditActor | null;
  action: AuditAction;
  entityType: AuditEntity;
  entityId: string;
  diff: AuditDiff | null;
  metadata: Record<string, unknown> | null;
  createdAt: string;
};

export type AuditListQuery = {
  actorUserId?: string;
  entityType?: AuditEntity;
  entityId?: string;
  page?: number;
  limit?: number;
};
