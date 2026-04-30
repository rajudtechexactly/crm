import { useState } from "react";
import { toast } from "sonner";
import { MoreHorizontal, RotateCcw, Shield, UserPlus, Users as UsersIcon } from "lucide-react";
import type { MemberDTO } from "@crm/shared-types";
import { Card } from "@/shared/ui/Card";
import { Button } from "@/shared/ui/Button";
import { useBranding } from "@/shared/branding/useBranding";
import { useAuthStore } from "@/shared/auth/store";
import { ApiClientError } from "@/shared/api/client";
import { useMembers } from "../api/useMembers";
import { useRestoreMember } from "../api/useRestoreMember";
import { InviteMemberDialog } from "../components/InviteMemberDialog";
import { EditMemberDialog } from "../components/EditMemberDialog";
import { RemoveMemberDialog } from "../components/RemoveMemberDialog";

type Tab = "active" | "removed";

const ROLE_TONE: Record<string, string> = {
  OWNER: "bg-violet-50 text-violet-700 ring-violet-200",
  ADMIN: "bg-brand-50 text-brand-700 ring-brand-200",
  MEMBER: "bg-slate-100 text-slate-700 ring-slate-200",
};

function initials(member: MemberDTO): string {
  const base = member.name ?? member.email;
  return base
    .split(/\s+|@/)
    .map((s) => s[0])
    .filter(Boolean)
    .slice(0, 2)
    .join("")
    .toUpperCase();
}

function joinedDate(iso?: string | null): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

export function TeamPage() {
  useBranding("Team");
  const me = useAuthStore((s) => s.user);
  const [tab, setTab] = useState<Tab>("active");
  const [inviteOpen, setInviteOpen] = useState(false);
  const [editTarget, setEditTarget] = useState<MemberDTO | null>(null);
  const [removeTarget, setRemoveTarget] = useState<MemberDTO | null>(null);

  const includeDeleted = tab === "removed";
  const { data: members, isLoading, isError } = useMembers({ includeDeleted });
  const restore = useRestoreMember();

  const filtered = (members ?? []).filter((m) =>
    tab === "removed" ? m.deletedAt !== null : !m.deletedAt,
  );

  async function onRestore(m: MemberDTO) {
    try {
      await restore.mutateAsync({ id: m.id });
      toast.success(`${m.email} restored.`);
    } catch (err) {
      if (err instanceof ApiClientError) toast.error(err.message);
      else toast.error("Couldn't restore member.");
    }
  }

  return (
    <div className="mx-auto max-w-5xl px-6 py-10">
      <header className="mb-6 flex items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium uppercase tracking-wide text-brand-600">
            Workspace
          </p>
          <h1 className="mt-1 flex items-center gap-2 text-2xl font-semibold tracking-tight text-slate-900">
            <UsersIcon className="h-5 w-5 text-slate-400" />
            Team
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Manage your workspace members. Removed teammates can be restored
            from the Removed tab.
          </p>
        </div>
        <Button onClick={() => setInviteOpen(true)} className="shrink-0">
          <UserPlus className="mr-1.5 h-4 w-4" />
          Invite teammate
        </Button>
      </header>

      <InviteMemberDialog open={inviteOpen} onOpenChange={setInviteOpen} />
      <EditMemberDialog
        open={editTarget !== null}
        member={editTarget}
        onOpenChange={(o) => !o && setEditTarget(null)}
      />
      <RemoveMemberDialog
        open={removeTarget !== null}
        member={removeTarget}
        onOpenChange={(o) => !o && setRemoveTarget(null)}
      />

      <div className="mb-4 inline-flex rounded-md border border-slate-200 bg-white p-0.5 shadow-sm">
        {(["active", "removed"] as Tab[]).map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setTab(t)}
            className={`rounded px-3 py-1 text-xs font-medium transition ${
              tab === t
                ? "bg-brand-50 text-brand-700"
                : "text-slate-600 hover:bg-slate-50"
            }`}
          >
            {t === "active" ? "Active" : "Removed"}
          </button>
        ))}
      </div>

      <Card className="overflow-hidden">
        {isLoading ? (
          <div className="space-y-2 p-4">
            {Array.from({ length: 5 }).map((_, i) => (
              <div
                key={i}
                className="h-12 animate-pulse rounded bg-slate-100"
              />
            ))}
          </div>
        ) : isError ? (
          <div className="p-8 text-center text-sm text-rose-600">
            Couldn't load team members.
          </div>
        ) : filtered.length === 0 ? (
          <div className="flex flex-col items-center gap-2 p-12 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-full bg-slate-100 text-slate-400">
              <UsersIcon className="h-5 w-5" />
            </div>
            <p className="text-sm font-medium text-slate-900">
              {tab === "active"
                ? "No active members yet"
                : "No removed members"}
            </p>
            <p className="text-xs text-slate-500">
              {tab === "active"
                ? "Invite your first teammate above."
                : "Removed teammates show up here for restore."}
            </p>
          </div>
        ) : (
          <table className="w-full">
            <thead className="border-b border-slate-200 bg-slate-50/50 text-left text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-2">Member</th>
                <th className="px-4 py-2">Role</th>
                <th className="px-4 py-2">Joined</th>
                <th className="px-4 py-2">Status</th>
                <th className="px-4 py-2 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.map((m) => {
                const isMe = m.id === me?.id;
                const removed = m.deletedAt !== null;
                return (
                  <tr key={m.id} className="hover:bg-slate-50/40">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-3">
                        <div className="flex h-8 w-8 items-center justify-center rounded-full bg-gradient-to-br from-brand-500 to-brand-700 text-[11px] font-semibold text-white">
                          {initials(m)}
                        </div>
                        <div className="min-w-0">
                          <div className="truncate text-sm font-medium text-slate-900">
                            {m.name ?? m.email.split("@")[0]}
                            {isMe && (
                              <span className="ml-2 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-normal text-slate-600">
                                you
                              </span>
                            )}
                          </div>
                          <div className="truncate text-xs text-slate-500">
                            {m.email}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ring-inset ${
                          ROLE_TONE[m.role] ?? ROLE_TONE.MEMBER
                        }`}
                      >
                        {m.role === "OWNER" && <Shield className="h-3 w-3" />}
                        {m.role}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-500">
                      {joinedDate(m.createdAt)}
                    </td>
                    <td className="px-4 py-3">
                      {removed ? (
                        <span className="inline-flex rounded-full bg-rose-50 px-2 py-0.5 text-[11px] font-medium text-rose-700 ring-1 ring-inset ring-rose-200">
                          Removed
                        </span>
                      ) : m.isVerified ? (
                        <span className="inline-flex rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700 ring-1 ring-inset ring-emerald-200">
                          Active
                        </span>
                      ) : (
                        <span className="inline-flex rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-700 ring-1 ring-inset ring-amber-200">
                          Pending invite
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right">
                      {removed ? (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => onRestore(m)}
                          disabled={restore.isPending}
                        >
                          <RotateCcw className="mr-1 h-3 w-3" />
                          Restore
                        </Button>
                      ) : (
                        <MemberActions
                          member={m}
                          isSelf={isMe}
                          onEdit={() => setEditTarget(m)}
                          onRemove={() => setRemoveTarget(m)}
                        />
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </Card>
    </div>
  );
}

interface MemberActionsProps {
  member: MemberDTO;
  isSelf: boolean;
  onEdit: () => void;
  onRemove: () => void;
}

function MemberActions({ member, isSelf, onEdit, onRemove }: MemberActionsProps) {
  void member;
  const [open, setOpen] = useState(false);
  return (
    <div className="relative inline-block text-left">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-700"
        aria-label="Member actions"
      >
        <MoreHorizontal className="h-4 w-4" />
      </button>
      {open && (
        <div className="absolute right-0 z-20 mt-1 w-44 origin-top-right rounded-md border border-slate-200 bg-white py-1 shadow-lg">
          <button
            type="button"
            onClick={() => {
              setOpen(false);
              onEdit();
            }}
            className="block w-full px-3 py-1.5 text-left text-sm text-slate-700 hover:bg-slate-50"
          >
            Edit name &amp; role
          </button>
          <button
            type="button"
            onClick={() => {
              setOpen(false);
              if (!isSelf) onRemove();
            }}
            disabled={isSelf}
            title={isSelf ? "You can't remove yourself" : ""}
            className="block w-full px-3 py-1.5 text-left text-sm text-rose-600 hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            Remove from workspace
          </button>
        </div>
      )}
    </div>
  );
}
