import { Link, useSearchParams } from "react-router-dom";
import { CheckCircle2, Clock, MailCheck, XCircle } from "lucide-react";
import { Button } from "@/shared/ui/Button";
import { useVerify } from "../api/useVerify";
import { AuthLayout } from "../components/AuthLayout";

export function VerifyEmailPage() {
  const [params] = useSearchParams();
  const token = params.get("token");
  const sent = params.get("sent");
  const email = params.get("email");

  if (!token) {
    return (
      <AuthLayout
        eyebrow="Almost there"
        title="Check your inbox"
        subtitle={
          sent === "1" ? (
            <>
              We sent a verification link to{" "}
              <span className="font-medium text-slate-900">
                {email ?? "your email"}
              </span>
              . Click it to activate your workspace.
            </>
          ) : (
            "Open the verification link from your inbox to continue."
          )
        }
      >
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-6 text-center">
          <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-full bg-brand-50 text-brand-600 ring-1 ring-brand-100">
            <MailCheck className="h-5 w-5" />
          </div>
          <p className="text-sm text-slate-600">
            The link expires in <strong>24 hours</strong>. Didn't get it? Check
            your spam folder.
          </p>
        </div>

        <div className="mt-6 flex items-center justify-between text-sm">
          <Link to="/login" className="text-slate-500 hover:text-slate-800">
            ← Back to sign in
          </Link>
          <Link
            to="/resend-verification"
            className="font-medium text-brand-600 hover:underline"
          >
            Resend link
          </Link>
        </div>
      </AuthLayout>
    );
  }

  return <VerifyWithToken token={token} />;
}

function VerifyWithToken({ token }: { token: string }) {
  const { data, error, isLoading } = useVerify(token);

  if (isLoading) {
    return (
      <AuthLayout eyebrow="One moment" title="Verifying your email">
        <div className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white p-5">
          <Clock className="h-5 w-5 animate-pulse text-slate-400" />
          <div className="flex-1">
            <div className="h-3 w-1/2 animate-pulse rounded bg-slate-100" />
            <div className="mt-2 h-3 w-1/3 animate-pulse rounded bg-slate-100" />
          </div>
        </div>
      </AuthLayout>
    );
  }

  if (data?.verified) {
    return (
      <AuthLayout
        eyebrow="You're in"
        title="Email verified"
        subtitle="Your workspace is live. Sign in to get started."
      >
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-5">
          <div className="flex items-center gap-3">
            <CheckCircle2 className="h-5 w-5 text-emerald-600" />
            <p className="text-sm font-medium text-emerald-900">
              Your account has been activated.
            </p>
          </div>
        </div>
        <Link to="/login" className="mt-6 block">
          <Button className="w-full" size="lg">
            Continue to sign in
          </Button>
        </Link>
      </AuthLayout>
    );
  }

  const isExpired =
    error?.code === "TOKEN_EXPIRED" || error?.code === "TOKEN_ALREADY_USED";

  return (
    <AuthLayout
      eyebrow={isExpired ? "Expired" : "Oops"}
      title={isExpired ? "This link is no longer valid" : "We couldn't verify this link"}
      subtitle={
        isExpired
          ? "Verification links expire after 24 hours. Request a new one below."
          : error?.message ?? "The verification token doesn't match our records."
      }
    >
      <div className="rounded-xl border border-red-200 bg-red-50 p-5">
        <div className="flex items-center gap-3">
          <XCircle className="h-5 w-5 text-red-600" />
          <p className="text-sm font-medium text-red-900">
            {isExpired ? "Link expired" : "Invalid link"}
          </p>
        </div>
      </div>
      <Link to="/resend-verification" className="mt-6 block">
        <Button className="w-full" size="lg" variant="outline">
          Send me a new link
        </Button>
      </Link>
    </AuthLayout>
  );
}
