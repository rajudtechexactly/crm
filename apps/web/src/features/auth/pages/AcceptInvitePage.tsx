import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { z } from "zod";
import { Building2, Clock, Eye, EyeOff, Lock, Users, XCircle } from "lucide-react";
import { acceptInviteSchema } from "@crm/shared-types";
import { Button } from "@/shared/ui/Button";
import { FieldInput } from "@/shared/ui/FieldInput";
import { Label } from "@/shared/ui/Label";
import { ApiClientError } from "@/shared/api/client";
import { AuthLayout } from "../components/AuthLayout";
import { PasswordStrength } from "../components/PasswordStrength";
import { useInviteInfo } from "../api/useInviteInfo";
import { useAcceptInvite } from "../api/useAcceptInvite";

const formSchema = acceptInviteSchema
  .extend({ confirmPassword: z.string().min(1, "Please confirm your password") })
  .refine((d) => d.password === d.confirmPassword, {
    path: ["confirmPassword"],
    message: "Passwords do not match",
  });

type FormShape = z.infer<typeof formSchema>;

const ROLE_BADGE: Record<string, string> = {
  OWNER: "bg-indigo-50 text-indigo-700 ring-indigo-200",
  ADMIN: "bg-amber-50 text-amber-700 ring-amber-200",
  MEMBER: "bg-slate-100 text-slate-600 ring-slate-200",
};

export function AcceptInvitePage() {
  const [params] = useSearchParams();
  const token = params.get("token") ?? "";
  const navigate = useNavigate();
  const [showPw, setShowPw] = useState(false);

  const info = useInviteInfo(token || null);
  const accept = useAcceptInvite();

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
    setError,
    watch,
  } = useForm<FormShape>({
    resolver: zodResolver(formSchema),
    defaultValues: { token, password: "", confirmPassword: "" },
    mode: "onBlur",
  });

  const pw = watch("password");

  if (!token) {
    return (
      <AuthLayout
        eyebrow="Missing token"
        title="This invite link is incomplete"
        subtitle="Open the exact link from your email."
      >
        <Link to="/login" className="block">
          <Button className="w-full" size="lg" variant="outline">
            Back to sign in
          </Button>
        </Link>
      </AuthLayout>
    );
  }

  if (info.isLoading) {
    return (
      <AuthLayout eyebrow="One moment" title="Loading invitation…">
        <div className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white p-5">
          <Clock className="h-5 w-5 animate-pulse text-slate-400" />
          <div className="flex-1 space-y-2">
            <div className="h-3 w-1/2 animate-pulse rounded bg-slate-100" />
            <div className="h-3 w-1/3 animate-pulse rounded bg-slate-100" />
          </div>
        </div>
      </AuthLayout>
    );
  }

  if (info.error || !info.data) {
    const expired =
      info.error?.code === "TOKEN_EXPIRED" ||
      info.error?.code === "TOKEN_ALREADY_USED";
    return (
      <AuthLayout
        eyebrow={expired ? "Expired" : "Invalid"}
        title={expired ? "This invitation has expired" : "We couldn't load this invite"}
        subtitle={
          expired
            ? "Ask an admin on the workspace to send a fresh invitation."
            : info.error?.message ?? "The invite token isn't recognized."
        }
      >
        <div className="rounded-xl border border-red-200 bg-red-50 p-5">
          <div className="flex items-center gap-3">
            <XCircle className="h-5 w-5 text-red-600" />
            <p className="text-sm font-medium text-red-900">
              {expired ? "Invitation expired" : "Invalid invitation"}
            </p>
          </div>
        </div>
        <Link to="/login" className="mt-6 block">
          <Button className="w-full" size="lg" variant="outline">
            Back to sign in
          </Button>
        </Link>
      </AuthLayout>
    );
  }

  const onSubmit = handleSubmit(async (data) => {
    try {
      await accept.mutateAsync({
        token: data.token,
        password: data.password,
        remember: true,
      });
      toast.success(`Welcome to ${info.data.tenantName} 👋`);
      navigate("/", { replace: true });
    } catch (err) {
      if (err instanceof ApiClientError) {
        if (err.code === "TOKEN_EXPIRED" || err.code === "TOKEN_ALREADY_USED") {
          toast.error("This invitation is no longer valid.");
          info.refetch();
          return;
        }
        if (err.code === "ALREADY_MEMBER") {
          toast.error("This email is already part of the workspace.");
          return;
        }
        if (err.code === "VALIDATION_ERROR" && err.details) {
          for (const d of err.details) {
            setError(d.field as keyof FormShape, { message: d.message });
          }
          return;
        }
        toast.error(err.message);
      } else {
        toast.error("Something went wrong. Please try again.");
      }
    }
  });

  return (
    <AuthLayout
      eyebrow="Invitation"
      title={`Join ${info.data.tenantName}`}
      subtitle={
        <>
          <span className="font-medium text-slate-900">{info.data.invitedBy}</span>{" "}
          invited you. Set a password to accept.
        </>
      }
      footer={
        <Link to="/login" className="text-sm text-slate-500 hover:text-slate-800">
          ← Back to sign in
        </Link>
      }
    >
      <div className="mb-5 rounded-xl border border-slate-200 bg-slate-50 p-4">
        <div className="flex items-start gap-3">
          <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-600">
            <Building2 className="h-4 w-4" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between gap-2">
              <div className="truncate text-sm font-medium text-slate-900">
                {info.data.tenantName}
              </div>
              <span
                className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ring-1 ring-inset ${
                  ROLE_BADGE[info.data.role] ?? ROLE_BADGE.MEMBER
                }`}
              >
                {info.data.role}
              </span>
            </div>
            <div className="mt-1 flex items-center gap-1.5 text-xs text-slate-500">
              <Users className="h-3.5 w-3.5" />
              <span className="truncate">{info.data.email}</span>
            </div>
          </div>
        </div>
      </div>

      <form onSubmit={onSubmit} className="space-y-4" noValidate>
        <input type="hidden" {...register("token")} />

        <div className="space-y-1.5">
          <Label htmlFor="ai-password">Set a password</Label>
          <FieldInput
            id="ai-password"
            type={showPw ? "text" : "password"}
            autoComplete="new-password"
            placeholder="At least 10 characters"
            leadingIcon={<Lock className="h-4 w-4" />}
            invalid={!!errors.password}
            trailing={
              <button
                type="button"
                onClick={() => setShowPw((v) => !v)}
                tabIndex={-1}
                aria-label={showPw ? "Hide password" : "Show password"}
                className="rounded p-1.5 text-slate-400 transition-colors hover:text-slate-700"
              >
                {showPw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            }
            {...register("password")}
          />
          {errors.password && (
            <p className="text-xs text-red-600">{errors.password.message}</p>
          )}
          <PasswordStrength password={pw} />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="ai-confirm">Confirm password</Label>
          <FieldInput
            id="ai-confirm"
            type={showPw ? "text" : "password"}
            autoComplete="new-password"
            placeholder="Type it again"
            leadingIcon={<Lock className="h-4 w-4" />}
            invalid={!!errors.confirmPassword}
            {...register("confirmPassword")}
          />
          {errors.confirmPassword && (
            <p className="text-xs text-red-600">{errors.confirmPassword.message}</p>
          )}
        </div>

        <Button
          type="submit"
          className="w-full"
          size="lg"
          disabled={isSubmitting || accept.isPending}
        >
          {isSubmitting || accept.isPending ? "Joining…" : "Accept & join"}
        </Button>
      </form>
    </AuthLayout>
  );
}
