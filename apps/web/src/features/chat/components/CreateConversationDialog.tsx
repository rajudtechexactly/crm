import { useEffect, useMemo, useState } from "react";
import { Check, Search, UserPlus, Users } from "lucide-react";
import { toast } from "sonner";
import { useNavigate } from "react-router-dom";
import { Button } from "@/shared/ui/Button";
import { Dialog } from "@/shared/ui/Dialog";
import { FieldInput } from "@/shared/ui/FieldInput";
import { ApiClientError } from "@/shared/api/client";
import { useAuthStore } from "@/shared/auth/store";
import { useMembers } from "@/features/team/api/useMembers";
import { cn } from "@/shared/utils/cn";
import { useCreateConversation } from "../api/useCreateConversation";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

type Mode = "DIRECT" | "GROUP";

export function CreateConversationDialog({ open, onOpenChange }: Props) {
  const navigate = useNavigate();
  const me = useAuthStore((s) => s.user);
  const { data: members } = useMembers();
  const create = useCreateConversation();

  const [mode, setMode] = useState<Mode>("DIRECT");
  const [search, setSearch] = useState("");
  const [groupName, setGroupName] = useState("");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  // Reset on open.
  useEffect(() => {
    if (open) {
      setMode("DIRECT");
      setSearch("");
      setGroupName("");
      setSelectedIds(new Set());
    }
  }, [open]);

  const teammates = useMemo(
    () => (members ?? []).filter((m) => m.id !== me?.id),
    [members, me?.id],
  );
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return teammates;
    return teammates.filter((m) =>
      [m.name, m.email].some((v) => v?.toLowerCase().includes(q)),
    );
  }, [teammates, search]);

  function toggle(id: string) {
    if (mode === "DIRECT") {
      setSelectedIds(new Set([id])); // single select for DMs
    } else {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        return next;
      });
    }
  }

  async function submit() {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) {
      toast.error("Pick at least one teammate");
      return;
    }
    if (mode === "GROUP" && groupName.trim().length === 0) {
      toast.error("Give the group a name");
      return;
    }
    try {
      const convo =
        mode === "DIRECT"
          ? await create.mutateAsync({ type: "DIRECT", otherUserId: ids[0]! })
          : await create.mutateAsync({
              type: "GROUP",
              name: groupName.trim(),
              memberIds: ids,
            });
      toast.success(
        mode === "DIRECT" ? "Conversation opened" : "Group created",
      );
      onOpenChange(false);
      navigate(`/messages/${convo.id}`);
    } catch (err) {
      toast.error(
        err instanceof ApiClientError ? err.message : "Couldn't create",
      );
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Start a conversation"
      description="Pick a teammate for a direct message, or several to start a group."
      className="max-w-lg"
    >
      <div className="space-y-4">
        <div className="inline-flex rounded-md border border-slate-200 bg-slate-50 p-0.5 text-xs font-medium">
          <button
            type="button"
            onClick={() => {
              setMode("DIRECT");
              setSelectedIds(new Set());
            }}
            className={cn(
              "inline-flex items-center gap-1.5 rounded px-3 py-1.5 transition-colors",
              mode === "DIRECT"
                ? "bg-white text-slate-900 shadow-sm"
                : "text-slate-500 hover:text-slate-700",
            )}
          >
            <UserPlus className="h-3.5 w-3.5" />
            Direct
          </button>
          <button
            type="button"
            onClick={() => {
              setMode("GROUP");
              setSelectedIds(new Set());
            }}
            className={cn(
              "inline-flex items-center gap-1.5 rounded px-3 py-1.5 transition-colors",
              mode === "GROUP"
                ? "bg-white text-slate-900 shadow-sm"
                : "text-slate-500 hover:text-slate-700",
            )}
          >
            <Users className="h-3.5 w-3.5" />
            Group
          </button>
        </div>

        {mode === "GROUP" && (
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-700">
              Group name
            </label>
            <FieldInput
              placeholder="sales, engineering, #general…"
              value={groupName}
              onChange={(e) => setGroupName(e.target.value)}
              maxLength={100}
            />
            <p className="mt-1 text-[10px] text-slate-400">
              Channels render with a `#` prefix automatically — type
              `sales` or `#sales`, both work.
            </p>
          </div>
        )}

        <FieldInput
          type="search"
          placeholder="Search teammates by name or email…"
          leadingIcon={<Search className="h-4 w-4" />}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />

        <div className="max-h-72 overflow-y-auto rounded-md border border-slate-200">
          {filtered.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500">
              No teammates match.
            </div>
          ) : (
            <ul className="divide-y divide-slate-100">
              {filtered.map((m) => {
                const checked = selectedIds.has(m.id);
                return (
                  <li key={m.id}>
                    <button
                      type="button"
                      onClick={() => toggle(m.id)}
                      className={cn(
                        "flex w-full items-center gap-3 px-3 py-2.5 text-left transition-colors",
                        checked ? "bg-brand-50" : "hover:bg-slate-50",
                      )}
                    >
                      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand-600 text-[11px] font-semibold text-white">
                        {(m.name ?? m.email).slice(0, 2).toUpperCase()}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-medium text-slate-900">
                          {m.name ?? m.email}
                        </div>
                        {m.name && (
                          <div className="truncate text-xs text-slate-500">
                            {m.email}
                          </div>
                        )}
                      </div>
                      {checked && (
                        <Check className="h-4 w-4 text-brand-600" />
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className="flex items-center justify-between gap-3 pt-2">
          <div className="text-xs text-slate-500">
            {selectedIds.size > 0
              ? `${selectedIds.size} selected`
              : "Pick at least one"}
          </div>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              onClick={() => void submit()}
              disabled={create.isPending || selectedIds.size === 0}
            >
              {mode === "DIRECT" ? "Start chat" : "Create group"}
            </Button>
          </div>
        </div>
      </div>
    </Dialog>
  );
}
