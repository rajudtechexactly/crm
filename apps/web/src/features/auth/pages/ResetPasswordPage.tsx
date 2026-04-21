import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { z } from "zod";
import { CheckCircle2, Eye, EyeOff, Lock, XCircle } from "lucide-react";
import { Button } from "@/shared/ui/Button";
import { FieldInput } from "@/shared/ui/FieldInput";
import { Label } from "@/shared/ui/Label";
import { ApiClientError } from "@/shared/api/client";
import { resetPasswordSchema } from "../schema";
import { useResetPassword } from "../api/useResetPassword";
import { AuthLayout } from "../components/AuthLayout";
import { PasswordStrength } from "../components/PasswordStrength";

const formSchema = resetPasswordSchema
  .extend({ confirmPassword: z.string().min(1, "Please confirm your password") })
  .refine((d) => d.password === d.confirmPassword, {
    path: ["confirmPassword"],
    message: "Passwords do not match",
  });

type FormShape = z.infer<typeof formSchema>;

export function ResetPasswordPage() {
  const [params] = useSearchParams();
  const token = params.get("token") ?? "";
  const navigate = useNavigate();
  const reset = useResetPassword();
  const [showPw, setShowPw] = useState(false);
  const [tokenError, setTokenError] = useState<"expired" | "invalid" | null>(null);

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
        eyebrow="Invalid link"
        title="This reset link is missing a token"
        subtitle="Make sure you opened the link from your email."
      >
        <Link to="/forgot-password" className="block">
          <Button className="w-full" size="lg" variant="outline">
            Request a new link
          </Button>
        </Link>
      </AuthLayout>
    );
  }

  if (tokenError) {
    const expired = tokenError === "expired";
    return (
      <AuthLayout
        eyebrow={expired ? "Expired" : "Invalid"}
        title={expired ? "This link has expired" : "We couldn't use this link"}
        subtitle={
          expired
            ? "Reset links are valid for 1 hour. Request a fresh one."
            : "The reset token is invalid or already used."
        }
      >
        <div className="rounded-xl border border-red-200 bg-red-50 p-5">
          <div className="flex items-center gap-3">
            <XCircle className="h-5 w-5 text-red-600" />
            <p className="text-sm font-medium text-red-900">
              {expired ? "Link expired" : "Invalid link"}
            </p>
          </div>
        </div>
        <Link to="/forgot-password" className="mt-6 block">
          <Button className="w-full" size="lg">
            Request a new link
          </Button>
        </Link>
      </AuthLayout>
    );
  }

  const onSubmit = handleSubmit(async (data) => {
    try {
      await reset.mutateAsync({ token: data.token, password: data.password });
      toast.success("Password updated. Please sign in.");
      navigate("/login", { replace: true });
    } catch (err) {
      if (err instanceof ApiClientError) {
        if (err.code === "TOKEN_EXPIRED") {
          setTokenError("expired");
          return;
        }
        if (err.code === "TOKEN_INVALID" || err.code === "TOKEN_ALREADY_USED") {
          setTokenError("invalid");
          return;
        }
        if (err.code === "VALIDATION_ERROR" && err.details) {
          for (const d of err.details) {
            setError(d.field as keyof FormShape, { message: d.message });
          }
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
    <AuthLayout
      eyebrow="New password"
      title="Set a new password"
      subtitle="Pick something strong — you'll use it to sign in next time."
      footer={
        <Link to="/login" className="text-sm text-slate-500 hover:text-slate-800">
          ← Back to sign in
        </Link>
      }
    >
      <form onSubmit={onSubmit} className="space-y-4" noValidate>
        <input type="hidden" {...register("token")} />

        <div className="space-y-1.5">
          <Label htmlFor="password">New password</Label>
          <FieldInput
            id="password"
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
          {errors.password ? (
            <p className="text-xs text-red-600">{errors.password.message}</p>
          ) : (
            <p className="text-xs text-slate-400">
              Mix upper &amp; lower case, include a digit.
            </p>
          )}
          <PasswordStrength password={pw} />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="confirmPassword">Confirm new password</Label>
          <FieldInput
            id="confirmPassword"
            type={showPw ? "text" : "password"}
            autoComplete="new-password"
            placeholder="Type it again"
            leadingIcon={<CheckCircle2 className="h-4 w-4" />}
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
          disabled={isSubmitting || reset.isPending}
        >
          {isSubmitting || reset.isPending ? "Updating…" : "Update password"}
        </Button>
      </form>
    </AuthLayout>
  );
}
