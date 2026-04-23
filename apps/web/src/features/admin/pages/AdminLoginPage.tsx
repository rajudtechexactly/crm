import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Link, Navigate, useLocation, useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { Eye, EyeOff, Lock, Mail, ShieldAlert } from "lucide-react";
import { Button } from "@/shared/ui/Button";
import { FieldInput } from "@/shared/ui/FieldInput";
import { Label } from "@/shared/ui/Label";
import { ApiClientError } from "@/shared/api/client";
import { adminLoginSchema, type AdminLoginInput } from "@crm/shared-types";
import { useAdminLogin } from "../api/useAdminLogin";
import { useAdminAuthStore } from "../store/adminAuth";

export function AdminLoginPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const [showPw, setShowPw] = useState(false);
  const login = useAdminLogin();
  const token = useAdminAuthStore((s) => s.accessToken);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
    setError,
  } = useForm<AdminLoginInput>({
    resolver: zodResolver(adminLoginSchema),
    defaultValues: { email: "", password: "" },
    mode: "onBlur",
  });

  if (token) {
    return <Navigate to="/admin/tenants" replace />;
  }

  const redirectTo =
    (location.state as { from?: string } | null)?.from ?? "/admin/tenants";

  const onSubmit = handleSubmit(async (data) => {
    try {
      await login.mutateAsync(data);
      toast.success("Welcome, admin");
      navigate(redirectTo, { replace: true });
    } catch (err) {
      if (err instanceof ApiClientError) {
        if (err.code === "INVALID_CREDENTIALS") {
          setError("password", { message: "Invalid email or password" });
          toast.error("Invalid email or password.");
          return;
        }
        if (err.code === "ADMIN_DEACTIVATED") {
          toast.error("This admin account has been deactivated.");
          return;
        }
        if (err.code === "RATE_LIMITED") {
          toast.error("Too many attempts. Try again in a minute.");
          return;
        }
        toast.error(err.message);
      } else {
        toast.error("Something went wrong. Please try again.");
      }
    }
  });

  return (
    <div className="grid min-h-screen lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <aside className="relative hidden overflow-hidden bg-gradient-to-br from-rose-700 via-rose-600 to-orange-500 p-10 text-white lg:flex lg:flex-col lg:justify-between xl:p-14">
        <div className="pointer-events-none absolute -right-40 -top-40 h-[28rem] w-[28rem] rounded-full bg-white/15 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-40 -left-24 h-[28rem] w-[28rem] rounded-full bg-rose-300/25 blur-3xl" />

        <div className="relative z-10 inline-flex items-center gap-2 text-sm font-semibold">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/15 ring-1 ring-white/25 backdrop-blur">
            <ShieldAlert className="h-4 w-4" />
          </span>
          Platform Console
          <span className="ml-2 rounded-full border border-white/25 bg-white/10 px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide">
            Restricted
          </span>
        </div>

        <div className="relative z-10 max-w-md">
          <h2 className="text-3xl font-semibold leading-[1.15] tracking-tight xl:text-4xl">
            Operate the platform — every tenant, every workspace.
          </h2>
          <p className="mt-4 text-sm text-white/80 xl:text-base">
            Suspend abusive accounts, audit usage, and keep the system healthy.
            Tenant data stays inside its tenant — you only see metadata, not
            content.
          </p>
        </div>

        <div className="relative z-10 text-xs text-white/70">
          Need a tenant login instead?{" "}
          <Link to="/login" className="underline">
            Go to /login
          </Link>
        </div>
      </aside>

      <main className="flex min-h-screen items-center justify-center bg-white px-5 py-10 sm:px-8 lg:px-12">
        <div className="w-full max-w-md">
          <Link
            to="/admin/login"
            className="mb-8 inline-flex items-center gap-2 text-sm font-semibold text-slate-900 lg:hidden"
          >
            <span className="flex h-7 w-7 items-center justify-center rounded-md bg-rose-600 text-white">
              <ShieldAlert className="h-4 w-4" />
            </span>
            Platform Admin
          </Link>

          <p className="mb-2 text-xs font-semibold uppercase tracking-[0.14em] text-rose-600">
            Platform Console
          </p>
          <h1 className="text-[28px] font-semibold leading-tight tracking-tight text-slate-900">
            Sign in as super admin
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-slate-500">
            This realm is separate from tenant accounts. Use your platform admin
            credentials.
          </p>

          <form onSubmit={onSubmit} className="mt-8 space-y-4" noValidate>
            <div className="space-y-1.5">
              <Label htmlFor="email">Email</Label>
              <FieldInput
                id="email"
                type="email"
                autoComplete="email"
                placeholder="admin@platform.com"
                leadingIcon={<Mail className="h-4 w-4" />}
                invalid={!!errors.email}
                {...register("email")}
              />
              {errors.email && (
                <p className="text-xs text-red-600">{errors.email.message}</p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="password">Password</Label>
              <FieldInput
                id="password"
                type={showPw ? "text" : "password"}
                autoComplete="current-password"
                placeholder="Your password"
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
            </div>

            <Button
              type="submit"
              className="w-full bg-rose-600 hover:bg-rose-700"
              size="lg"
              disabled={isSubmitting || login.isPending}
            >
              {isSubmitting || login.isPending ? "Signing in…" : "Sign in"}
            </Button>
          </form>
        </div>
      </main>
    </div>
  );
}
