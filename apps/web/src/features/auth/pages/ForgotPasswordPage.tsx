import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { Mail, MailCheck } from "lucide-react";
import { Button } from "@/shared/ui/Button";
import { FieldInput } from "@/shared/ui/FieldInput";
import { Label } from "@/shared/ui/Label";
import { ApiClientError } from "@/shared/api/client";
import { forgotPasswordSchema, type ForgotPasswordInput } from "../schema";
import { useForgotPassword } from "../api/useForgotPassword";
import { AuthLayout } from "../components/AuthLayout";

export function ForgotPasswordPage() {
  const forgot = useForgotPassword();
  const [sentTo, setSentTo] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
    setError,
  } = useForm<ForgotPasswordInput>({
    resolver: zodResolver(forgotPasswordSchema),
    defaultValues: { email: "" },
    mode: "onBlur",
  });

  const onSubmit = handleSubmit(async (data) => {
    try {
      await forgot.mutateAsync(data);
      setSentTo(data.email);
      toast.success("If that email is registered, we sent a reset link.");
    } catch (err) {
      if (err instanceof ApiClientError) {
        if (err.code === "VALIDATION_ERROR" && err.details) {
          for (const d of err.details) {
            setError(d.field as keyof ForgotPasswordInput, { message: d.message });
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

  if (sentTo) {
    return (
      <AuthLayout
        eyebrow="Sent"
        title="Check your inbox"
        subtitle={
          <>
            If <span className="font-medium text-slate-900">{sentTo}</span> is
            registered, a password reset link is on its way. The link expires in
            1 hour.
          </>
        }
      >
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-6 text-center">
          <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-full bg-brand-50 text-brand-600 ring-1 ring-brand-100">
            <MailCheck className="h-5 w-5" />
          </div>
          <p className="text-sm text-slate-600">
            Didn't receive it? Check your spam folder, or{" "}
            <button
              type="button"
              onClick={() => setSentTo(null)}
              className="font-medium text-brand-600 hover:underline"
            >
              try a different email
            </button>
            .
          </p>
        </div>
        <div className="mt-6 text-center">
          <Link to="/login" className="text-sm text-slate-500 hover:text-slate-800">
            ← Back to sign in
          </Link>
        </div>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout
      eyebrow="Forgot password"
      title="Reset your password"
      subtitle="Enter the email tied to your workspace and we'll send a reset link."
      footer={
        <>
          Remembered it?{" "}
          <Link to="/login" className="font-medium text-brand-600 hover:underline">
            Back to sign in
          </Link>
        </>
      }
    >
      <form onSubmit={onSubmit} className="space-y-4" noValidate>
        <div className="space-y-1.5">
          <Label htmlFor="email">Work email</Label>
          <FieldInput
            id="email"
            type="email"
            autoComplete="email"
            placeholder="you@company.com"
            leadingIcon={<Mail className="h-4 w-4" />}
            invalid={!!errors.email}
            {...register("email")}
          />
          {errors.email && (
            <p className="text-xs text-red-600">{errors.email.message}</p>
          )}
        </div>

        <Button
          type="submit"
          className="w-full"
          size="lg"
          disabled={isSubmitting || forgot.isPending}
        >
          {isSubmitting || forgot.isPending ? "Sending link…" : "Send reset link"}
        </Button>
      </form>
    </AuthLayout>
  );
}
