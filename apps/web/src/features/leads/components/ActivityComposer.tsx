import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { Plus } from "lucide-react";
import { Button } from "@/shared/ui/Button";
import { Label } from "@/shared/ui/Label";
import { Select } from "@/shared/ui/Select";
import { Textarea } from "@/shared/ui/Textarea";
import { ApiClientError } from "@/shared/api/client";
import {
  LEAD_ACTIVITY_TYPES,
  leadActivityCreateSchema,
  type LeadActivityCreateInput,
} from "@crm/shared-types";
import { useCreateLeadActivity } from "../api/useCreateLeadActivity";

type Props = { leadId: string };

const TYPE_LABEL: Record<(typeof LEAD_ACTIVITY_TYPES)[number], string> = {
  NOTE: "Note",
  CALL: "Call",
  MEETING: "Meeting",
};

/** Returns the current local time as `YYYY-MM-DDTHH:mm` for an `<input type=datetime-local>`. */
function nowLocalIso(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function ActivityComposer({ leadId }: Props) {
  const create = useCreateLeadActivity();
  const [occurredLocal, setOccurredLocal] = useState(nowLocalIso());

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
    setError,
    reset,
  } = useForm<LeadActivityCreateInput>({
    resolver: zodResolver(leadActivityCreateSchema),
    defaultValues: { type: "NOTE", body: "" },
  });

  const onSubmit = handleSubmit(async (values) => {
    try {
      // Convert the datetime-local value into an ISO-with-offset string the
      // API's zod schema accepts. `new Date(local).toISOString()` handles the
      // tz conversion; if the user left it untouched we ship "now".
      const occurredAt = new Date(occurredLocal).toISOString();
      await create.mutateAsync({
        leadId,
        input: { ...values, occurredAt },
      });
      toast.success("Activity logged");
      reset({ type: "NOTE", body: "" });
      setOccurredLocal(nowLocalIso());
    } catch (err) {
      if (err instanceof ApiClientError) {
        if (err.code === "VALIDATION_ERROR" && err.details) {
          for (const d of err.details) {
            setError(d.field as keyof LeadActivityCreateInput, {
              message: d.message,
            });
          }
          return;
        }
        toast.error(err.message);
      } else {
        toast.error("Could not log activity");
      }
    }
  });

  return (
    <form
      onSubmit={onSubmit}
      noValidate
      className="space-y-3 rounded-lg border border-slate-200 bg-slate-50/60 p-3"
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1">
          <Label htmlFor="ac-type" className="text-xs">
            Type
          </Label>
          <Select id="ac-type" {...register("type")}>
            {LEAD_ACTIVITY_TYPES.map((t) => (
              <option key={t} value={t}>
                {TYPE_LABEL[t]}
              </option>
            ))}
          </Select>
        </div>
        <div className="space-y-1">
          <Label htmlFor="ac-when" className="text-xs">
            When
          </Label>
          <input
            id="ac-when"
            type="datetime-local"
            value={occurredLocal}
            onChange={(e) => setOccurredLocal(e.target.value)}
            className="h-11 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm shadow-sm transition-shadow hover:border-slate-300 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/40"
          />
        </div>
      </div>

      <div className="space-y-1">
        <Label htmlFor="ac-body" className="text-xs">
          Details
        </Label>
        <Textarea
          id="ac-body"
          rows={3}
          placeholder="What happened? Decisions, next steps, …"
          invalid={!!errors.body}
          {...register("body")}
        />
        {errors.body && (
          <p className="text-xs text-red-600">{errors.body.message}</p>
        )}
      </div>

      <div className="flex justify-end">
        <Button type="submit" size="sm" disabled={isSubmitting || create.isPending}>
          <Plus className="mr-1.5 h-4 w-4" />
          {isSubmitting || create.isPending ? "Logging…" : "Log activity"}
        </Button>
      </div>
    </form>
  );
}
