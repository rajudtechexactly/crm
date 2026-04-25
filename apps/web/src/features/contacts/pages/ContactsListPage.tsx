import { useMemo, useState } from "react";
import { Contact2, Link2, Plus, RotateCcw, Search } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/shared/ui/Button";
import { Card } from "@/shared/ui/Card";
import { FieldInput } from "@/shared/ui/FieldInput";
import { Pagination } from "@/shared/ui/Pagination";
import { Switch } from "@/shared/ui/Switch";
import { useBranding } from "@/shared/branding/useBranding";
import { useCurrentRole } from "@/shared/auth/useRole";
import { ApiClientError } from "@/shared/api/client";
import { CreateContactDialog } from "../components/CreateContactDialog";
import { ContactDrawer } from "../components/ContactDrawer";
import { useContacts, type ContactsQuery } from "../api/useContacts";
import { useRestoreContact } from "../api/useRestoreContact";

const PAGE_SIZE = 20;

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

export function ContactsListPage() {
  useBranding("Contacts");
  const [page, setPage] = useState(1);
  const [q, setQ] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [openContactId, setOpenContactId] = useState<string | null>(null);
  const [showDeleted, setShowDeleted] = useState(false);

  const role = useCurrentRole();
  const isAdmin = role === "OWNER" || role === "ADMIN";

  const query: ContactsQuery = useMemo(
    () => ({
      page,
      limit: PAGE_SIZE,
      q: q.trim() || undefined,
      sort: "createdAt",
      order: "desc",
      includeDeleted: showDeleted,
    }),
    [page, q, showDeleted],
  );

  const { data, isLoading, isFetching, isError } = useContacts(query);
  const restore = useRestoreContact();
  const rows = data?.rows ?? [];
  const meta = data?.meta;

  async function onRestore(id: string, e: React.MouseEvent) {
    e.stopPropagation();
    if (!window.confirm("Restore this contact?")) return;
    try {
      await restore.mutateAsync(id);
      toast.success("Contact restored");
    } catch (err) {
      toast.error(
        err instanceof ApiClientError ? err.message : "Couldn't restore contact",
      );
    }
  }

  return (
    <div className="mx-auto max-w-6xl space-y-5 px-6 py-8">
      <div className="flex items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-brand-600">
            People
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900">
            Contacts
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            People at your customers — converted leads land here.
          </p>
        </div>
        <Button onClick={() => setCreateOpen(true)}>
          <Plus className="mr-1.5 h-4 w-4" />
          New contact
        </Button>
      </div>

      <Card className="p-3">
        <div className="sm:max-w-xs sm:flex-1">
          <FieldInput
            type="search"
            placeholder="Search by name, email, or phone…"
            leadingIcon={<Search className="h-4 w-4" />}
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setPage(1);
            }}
          />
        </div>
        {isAdmin && (
          <div className="mt-3 flex items-center justify-end gap-2 border-t border-slate-100 pt-3">
            <span className="text-xs text-slate-500">Show deleted</span>
            <Switch
              checked={showDeleted}
              onCheckedChange={(v) => {
                setShowDeleted(v);
                setPage(1);
              }}
              aria-label="Show deleted contacts"
            />
          </div>
        )}
      </Card>

      <Card className="overflow-hidden p-0">
        {isLoading ? (
          <div className="space-y-2 p-5">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="h-10 animate-pulse rounded bg-slate-100" />
            ))}
          </div>
        ) : isError ? (
          <div className="p-10 text-center text-sm text-red-600">
            Could not load contacts.
          </div>
        ) : rows.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-3 p-12 text-center">
            <div className="flex h-14 w-14 items-center justify-center rounded-full bg-brand-50 text-brand-600">
              <Contact2 className="h-7 w-7" />
            </div>
            <h3 className="text-sm font-semibold text-slate-900">
              No contacts yet
            </h3>
            <p className="max-w-sm text-xs text-slate-500">
              Add a contact directly, or convert a qualified lead — it'll create
              a contact and link both ways.
            </p>
            <Button onClick={() => setCreateOpen(true)} size="sm">
              <Plus className="mr-1.5 h-4 w-4" />
              New contact
            </Button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50/80 text-left text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-3 font-medium">Name</th>
                  <th className="px-4 py-3 font-medium">Contact</th>
                  <th className="px-4 py-3 font-medium">Company</th>
                  <th className="px-4 py-3 font-medium">From lead</th>
                  <th className="px-4 py-3 font-medium">Created</th>
                  {showDeleted && <th className="px-4 py-3 text-right font-medium">Actions</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((row) => {
                  const isDeleted = row.deletedAt !== null;
                  return (
                    <tr
                      key={row.id}
                      onClick={() => !isDeleted && setOpenContactId(row.id)}
                      className={`transition-colors ${
                        isDeleted
                          ? "bg-slate-50/40 text-slate-400"
                          : "cursor-pointer hover:bg-slate-50"
                      }`}
                    >
                      <td className={`px-4 py-3 font-medium ${isDeleted ? "text-slate-400 line-through" : "text-slate-900"}`}>
                        {row.name}
                      </td>
                      <td className="px-4 py-3 text-slate-600">
                        <div className="truncate">{row.email ?? "—"}</div>
                        <div className="text-xs text-slate-400">
                          {row.phone ?? "—"}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-slate-600">
                        {row.company ?? "—"}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-500">
                        {row.leadId ? (
                          <span className="inline-flex items-center gap-1">
                            <Link2 className="h-3 w-3" />
                            Yes
                          </span>
                        ) : (
                          "—"
                        )}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-500">
                        {formatDate(row.createdAt)}
                      </td>
                      {showDeleted && (
                        <td className="px-4 py-3 text-right">
                          {isDeleted && (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={(e) => onRestore(row.id, e)}
                              disabled={restore.isPending}
                            >
                              <RotateCcw className="mr-1 h-3.5 w-3.5" />
                              Restore
                            </Button>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {meta && (
              <Pagination
                page={meta.page}
                limit={meta.limit}
                total={meta.total}
                onPageChange={setPage}
              />
            )}
          </div>
        )}
        {isFetching && !isLoading && (
          <div className="border-t border-slate-100 px-4 py-1.5 text-[10px] uppercase tracking-wide text-slate-400">
            Refreshing…
          </div>
        )}
      </Card>

      <CreateContactDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        onViewExisting={(id) => setOpenContactId(id)}
      />
      <ContactDrawer
        contactId={openContactId}
        onClose={() => setOpenContactId(null)}
      />
    </div>
  );
}
