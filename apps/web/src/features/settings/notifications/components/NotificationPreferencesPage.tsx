import { Bell, Mail, MessageSquare } from "lucide-react";
import { toast } from "sonner";
import type {
  NotificationChannel,
  NotificationPreferenceRow,
  UpdateNotificationPreferenceInput,
} from "@crm/shared-types";
import { Card } from "@/shared/ui/Card";
import { Switch } from "@/shared/ui/Switch";
import { ApiClientError } from "@/shared/api/client";
import { useBranding } from "@/shared/branding/useBranding";
import { SettingsTabs } from "../../components/SettingsTabs";
import { useNotificationPreferences } from "../api/useNotificationPreferences";
import { useUpdatePreference } from "../api/useUpdatePreference";

const CHANNEL_META: Record<
  NotificationChannel,
  { label: string; icon: typeof Mail; field: keyof UpdateNotificationPreferenceInput }
> = {
  EMAIL: { label: "Email", icon: Mail, field: "email" },
  IN_APP: { label: "In-app", icon: Bell, field: "inApp" },
  SMS: { label: "SMS", icon: MessageSquare, field: "sms" },
};

function PreferenceRow({
  row,
  onToggle,
  pendingChannel,
}: {
  row: NotificationPreferenceRow;
  onToggle: (channel: NotificationChannel, next: boolean) => void;
  pendingChannel: NotificationChannel | null;
}) {
  return (
    <div className="flex items-start justify-between gap-6 border-b border-slate-100 py-4 last:border-0">
      <div className="min-w-0 flex-1">
        <div className="text-sm font-semibold text-slate-900">{row.label}</div>
        <div className="mt-0.5 text-xs text-slate-500">{row.description}</div>
      </div>
      <div className="flex flex-shrink-0 items-center gap-5">
        {row.channels.map((ch) => {
          const meta = CHANNEL_META[ch];
          const Icon = meta.icon;
          const checked =
            ch === "EMAIL"
              ? row.current.email
              : ch === "SMS"
              ? row.current.sms
              : row.current.inApp;
          return (
            <div key={ch} className="flex items-center gap-2">
              <Icon className="h-3.5 w-3.5 text-slate-400" />
              <span className="text-xs text-slate-600">{meta.label}</span>
              <Switch
                checked={checked}
                disabled={pendingChannel === ch}
                onCheckedChange={(next) => onToggle(ch, next)}
                aria-label={`${meta.label} for ${row.label}`}
              />
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function NotificationPreferencesPage() {
  useBranding("Notification preferences");
  const { data, isLoading, isError } = useNotificationPreferences();
  const update = useUpdatePreference();

  async function onToggle(
    eventType: string,
    channel: NotificationChannel,
    next: boolean,
  ) {
    const field = CHANNEL_META[channel].field;
    try {
      await update.mutateAsync({
        eventType,
        patch: { [field]: next } as UpdateNotificationPreferenceInput,
      });
    } catch (err) {
      const msg =
        err instanceof ApiClientError ? err.message : "Could not update preference";
      toast.error(msg);
    }
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6 px-6 py-10">
      <div>
        <p className="text-xs font-semibold uppercase tracking-wide text-brand-600">
          Settings
        </p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900">
          Notification preferences
        </h1>
        <p className="mt-1 text-sm text-slate-500">
          Choose which channels deliver each event. Changes save automatically.
        </p>
      </div>

      <SettingsTabs />

      <Card>
        {isLoading ? (
          <div className="space-y-3">
            <div className="h-12 animate-pulse rounded bg-slate-100" />
            <div className="h-12 animate-pulse rounded bg-slate-100" />
          </div>
        ) : isError || !data ? (
          <p className="text-sm text-red-600">
            Could not load notification preferences.
          </p>
        ) : (
          <div>
            {data.events.map((row) => {
              const pendingChannel =
                update.isPending && update.variables?.eventType === row.key
                  ? channelFromField(update.variables.patch)
                  : null;
              return (
                <PreferenceRow
                  key={row.key}
                  row={row}
                  pendingChannel={pendingChannel}
                  onToggle={(ch, next) => onToggle(row.key, ch, next)}
                />
              );
            })}
          </div>
        )}
      </Card>
    </div>
  );
}

function channelFromField(
  patch: UpdateNotificationPreferenceInput,
): NotificationChannel | null {
  if (patch.email !== undefined) return "EMAIL";
  if (patch.sms !== undefined) return "SMS";
  if (patch.inApp !== undefined) return "IN_APP";
  return null;
}
