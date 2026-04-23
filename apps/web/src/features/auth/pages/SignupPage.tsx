import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Link, useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { Building2, Eye, EyeOff, Mail, Lock, User } from "lucide-react";
import { Button } from "@/shared/ui/Button";
import { FieldInput } from "@/shared/ui/FieldInput";
import { Label } from "@/shared/ui/Label";
import { ApiClientError } from "@/shared/api/client";
import { signupSchema, type SignupInput } from "../schema";
import { useSignup } from "../api/useSignup";
import { AuthLayout } from "../components/AuthLayout";

function strength(pw: string): { score: 0 | 1 | 2 | 3 | 4; label: string } {
  let s = 0;
  if (pw.length >= 10) s++;
  if (/[a-z]/.test(pw) && /[A-Z]/.test(pw)) s++;
  if (/\d/.test(pw)) s++;
  if (/[^A-Za-z0-9]/.test(pw) && pw.length >= 12) s++;
  const labels = ["", "Weak", "Fair", "Good", "Strong"];
  return { score: s as 0 | 1 | 2 | 3 | 4, label: labels[s]! };
}

export function SignupPage() {
  const navigate = useNavigate();
  const signup = useSignup();
  const [showPw, setShowPw] = useState(false);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
    setError,
    watch,
  } = useForm<SignupInput>({
    resolver: zodResolver(signupSchema),
    defaultValues: { name: "", email: "", password: "", orgName: "" },
    mode: "onBlur",
  });

  const pw = watch("password");
  const pwStrength = pw ? strength(pw) : null;

  const onSubmit = handleSubmit(async (data) => {
    try {
      await signup.mutateAsync(data);
      toast.success("Account created — check your inbox to verify.");
      navigate(`/verify-email?sent=1&email=${encodeURIComponent(data.email)}`);
    } catch (err) {
      if (err instanceof ApiClientError) {
        if (err.code === "EMAIL_IN_USE") {
          setError("email", { message: "An account with this email already exists" });
          toast.error("That email already has an account.");
          return;
        }
        if (err.code === "VALIDATION_ERROR" && err.details) {
          for (const d of err.details) {
            setError(d.field as keyof SignupInput, { message: d.message });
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
      eyebrow="Get started"
      title="Create your workspace"
      subtitle="Free to try — no credit card. Takes about 30 seconds."
      footer={
        <>
          Already have an account?{" "}
          <Link to="/login" className="font-medium text-brand-600 hover:underline">
            Sign in
          </Link>
        </>
      }
    >
      <form onSubmit={onSubmit} className="space-y-4" noValidate>
        <div className="space-y-1.5">
          <Label htmlFor="name">Your name</Label>
          <FieldInput
            id="name"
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
          <Label htmlFor="orgName">Organization name</Label>
          <FieldInput
            id="orgName"
            autoComplete="organization"
            placeholder="Acme Pvt Ltd"
            leadingIcon={<Building2 className="h-4 w-4" />}
            invalid={!!errors.orgName}
            {...register("orgName")}
          />
          {errors.orgName && (
            <p className="text-xs text-red-600">{errors.orgName.message}</p>
          )}
        </div>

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

        <div className="space-y-1.5">
          <Label htmlFor="password">Password</Label>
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
          {pwStrength && pwStrength.score > 0 && (
            <div className="mt-1 flex items-center gap-2">
              <div className="flex flex-1 gap-1">
                {[1, 2, 3, 4].map((i) => (
                  <span
                    key={i}
                    className={`h-1 flex-1 rounded-full transition-colors ${
                      i <= pwStrength.score
                        ? pwStrength.score <= 1
                          ? "bg-red-400"
                          : pwStrength.score === 2
                            ? "bg-amber-400"
                            : pwStrength.score === 3
                              ? "bg-emerald-400"
                              : "bg-emerald-500"
                        : "bg-slate-200"
                    }`}
                  />
                ))}
              </div>
              <span className="text-[11px] font-medium text-slate-500">
                {pwStrength.label}
              </span>
            </div>
          )}
        </div>

        <Button
          type="submit"
          className="w-full"
          size="lg"
          disabled={isSubmitting || signup.isPending}
        >
          {isSubmitting || signup.isPending ? "Creating workspace…" : "Create workspace"}
        </Button>

        <p className="pt-1 text-center text-[11px] text-slate-400">
          By continuing you agree to our{" "}
          <a href="#" className="underline hover:text-slate-600">Terms</a> and{" "}
          <a href="#" className="underline hover:text-slate-600">Privacy Policy</a>.
        </p>
      </form>
    </AuthLayout>
  );
}
