import { useEffect } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { Building2, FileBadge, MapPin, User } from "lucide-react";
import { Button } from "@/shared/ui/Button";
import { Card } from "@/shared/ui/Card";
import { FieldInput } from "@/shared/ui/FieldInput";
import { Label } from "@/shared/ui/Label";
import { ApiClientError } from "@/shared/api/client";
import { useCurrentRole } from "@/shared/auth/useRole";
import { useAuthStore } from "@/shared/auth/store";
import {
  profileUpdateSchema,
  type ProfileUpdateInput,
} from "@crm/shared-types";
import { tenantUpdateSchema, type TenantUpdateInput } from "../schema";
import { useTenant } from "../api/useTenant";
import { useUpdateTenant } from "../api/useUpdateTenant";
import { useUpdateProfile } from "../api/useUpdateProfile";
import { LogoDropzone } from "../components/LogoDropzone";
import { SettingsTabs } from "../components/SettingsTabs";
import { useBranding } from "@/shared/branding/useBranding";

function ProfileCard() {
  const user = useAuthStore((s) => s.user);
  const update = useUpdateProfile();

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting, isDirty },
    setError,
    reset,
  } = useForm<ProfileUpdateInput>({
    resolver: zodResolver(profileUpdateSchema),
    defaultValues: { name: user?.name ?? "" },
  });

  useEffect(() => {
    reset({ name: user?.name ?? "" });
  }, [user?.name, reset]);

  const onSubmit = handleSubmit(async (values) => {
    try {
      await update.mutateAsync(values);
      toast.success("Profile updated");
    } catch (err) {
      if (err instanceof ApiClientError) {
        if (err.code === "VALIDATION_ERROR" && err.details) {
          for (const d of err.details) {
            setError(d.field as keyof ProfileUpdateInput, { message: d.message });
          }
          return;
        }
        toast.error(err.message);
      } else {
        toast.error("Save failed");
      }
    }
  });

  return (
    <Card>
      <form onSubmit={onSubmit} className="space-y-4" noValidate>
        <div>
          <h2 className="text-sm font-semibold text-slate-900">Your profile</h2>
          <p className="mt-1 text-xs text-slate-500">
            How your name appears in the app and on outgoing emails.
          </p>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="me-name">Display name</Label>
          <FieldInput
            id="me-name"
            autoComplete="name"
            placeholder="Raju Debnath"
            leadingIcon={<User className="h-4 w-4" />}
            invalid={!!errors.name}
            {...register("name")}
          />
          {errors.name && (
            <p className="text-xs text-red-600">{errors.name.message}</p>
          )}
        </div>

        <div className="space-y-1.5">
          <Label>Email</Label>
          <FieldInput value={user?.email ?? ""} disabled readOnly />
          <p className="text-xs text-slate-500">
            Email is your sign-in identity and can't be changed here.
          </p>
        </div>

        <div className="flex items-center justify-end pt-1">
          <Button
            type="submit"
            disabled={!isDirty || isSubmitting || update.isPending}
          >
            {isSubmitting || update.isPending ? "Saving…" : "Save profile"}
          </Button>
        </div>
      </form>
    </Card>
  );
}

export function TenantSettings() {
  useBranding("Settings");
  const { data, isLoading, isError } = useTenant();
  const update = useUpdateTenant();
  const role = useCurrentRole();
  const canEdit = role === "OWNER";

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting, isDirty },
    setError,
    reset,
  } = useForm<TenantUpdateInput>({
    resolver: zodResolver(tenantUpdateSchema),
    defaultValues: { name: "", gstin: "", address: "" },
  });

  useEffect(() => {
    if (data) {
      reset({
        name: data.name,
        gstin: data.gstin ?? "",
        address: data.address ?? "",
      });
    }
  }, [data, reset]);

  const onSubmit = handleSubmit(async (values) => {
    try {
      await update.mutateAsync(values);
      toast.success("Workspace settings saved");
    } catch (err) {
      if (err instanceof ApiClientError) {
        if (err.code === "VALIDATION_ERROR" && err.details) {
          for (const d of err.details) {
            setError(d.field as keyof TenantUpdateInput, { message: d.message });
          }
          return;
        }
        toast.error(err.message);
      } else {
        toast.error("Save failed");
      }
    }
  });

  if (isLoading) {
    return (
      <div className="mx-auto max-w-3xl space-y-6 px-6 py-10">
        <div className="space-y-2">
          <div className="h-3 w-24 animate-pulse rounded bg-slate-200" />
          <div className="h-7 w-56 animate-pulse rounded bg-slate-200" />
        </div>
        <Card className="space-y-4">
          <div className="h-24 animate-pulse rounded-lg bg-slate-100" />
        </Card>
        <Card className="space-y-3">
          <div className="h-9 animate-pulse rounded bg-slate-100" />
          <div className="h-9 animate-pulse rounded bg-slate-100" />
          <div className="h-9 animate-pulse rounded bg-slate-100" />
        </Card>
      </div>
    );
  }

  if (isError || !data) {
    return (
      <div className="mx-auto max-w-3xl px-6 py-10">
        <Card>
          <p className="text-sm text-red-600">
            Could not load workspace settings.
          </p>
        </Card>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6 px-6 py-10">
      <div>
        <p className="text-xs font-semibold uppercase tracking-wide text-brand-600">
          Workspace
        </p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900">
          Tenant settings
        </h1>
        <p className="mt-1 text-sm text-slate-500">
          Org details and logo used on invoice headers and email footers.
        </p>
      </div>

      <SettingsTabs />

      <ProfileCard />

      <Card>
        <h2 className="text-sm font-semibold text-slate-900">Workspace logo</h2>
        <p className="mt-1 text-xs text-slate-500">
          Shown in invoice headers and the email footer.
        </p>
        <div className="mt-4">
          <LogoDropzone logoUrl={data.logoUrl} disabled={!canEdit} />
        </div>
      </Card>

      <Card>
        <form onSubmit={onSubmit} className="space-y-5" noValidate>
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Profile</h2>
            <p className="mt-1 text-xs text-slate-500">
              These appear on every invoice you issue.
            </p>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="t-name">Organization name</Label>
            <FieldInput
              id="t-name"
              leadingIcon={<Building2 className="h-4 w-4" />}
              invalid={!!errors.name}
              disabled={!canEdit}
              {...register("name")}
            />
            {errors.name && (
              <p className="text-xs text-red-600">{errors.name.message}</p>
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="t-gstin">
              GSTIN <span className="text-slate-400">(optional)</span>
            </Label>
            <FieldInput
              id="t-gstin"
              placeholder="27ABCDE1234F1Z5"
              leadingIcon={<FileBadge className="h-4 w-4" />}
              invalid={!!errors.gstin}
              disabled={!canEdit}
              autoCapitalize="characters"
              spellCheck={false}
              className="uppercase"
              {...register("gstin")}
            />
            {errors.gstin ? (
              <p className="text-xs text-red-600">{errors.gstin.message}</p>
            ) : (
              <p className="text-xs text-slate-500">
                15-character GSTIN. Leave blank to clear.
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="t-address">
              Address <span className="text-slate-400">(optional)</span>
            </Label>
            <FieldInput
              id="t-address"
              placeholder="Street, city, state, PIN"
              leadingIcon={<MapPin className="h-4 w-4" />}
              invalid={!!errors.address}
              disabled={!canEdit}
              {...register("address")}
            />
            {errors.address && (
              <p className="text-xs text-red-600">{errors.address.message}</p>
            )}
          </div>

          <div className="flex items-center justify-between pt-1">
            {!canEdit ? (
              <p className="text-xs text-slate-500">
                Only OWNER can edit workspace settings.
              </p>
            ) : (
              <span />
            )}
            <Button
              type="submit"
              disabled={!canEdit || !isDirty || isSubmitting || update.isPending}
            >
              {isSubmitting || update.isPending ? "Saving…" : "Save changes"}
            </Button>
          </div>
        </form>
      </Card>
    </div>
  );
}
