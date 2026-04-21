import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import {
  CheckCircle2,
  ShieldCheck,
  Sparkles,
  Zap,
} from "lucide-react";

type Props = {
  children: ReactNode;
  eyebrow?: string;
  title: string;
  subtitle?: ReactNode;
  footer?: ReactNode;
};

const bullets = [
  {
    Icon: Zap,
    title: "Leads → invoices in one flow",
    desc: "Move deals from first touch to paid without juggling five tools.",
  },
  {
    Icon: ShieldCheck,
    title: "Multi-tenant by design",
    desc: "Hard-wall data isolation, audit trail, and granular roles.",
  },
  {
    Icon: CheckCircle2,
    title: "GST & Razorpay, out of the box",
    desc: "CGST/SGST/IGST auto-split. Payment links in the PDF.",
  },
];

export function AuthLayout({ children, eyebrow, title, subtitle, footer }: Props) {
  return (
    <div className="grid min-h-screen lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      {/* Brand panel */}
      <aside className="relative hidden overflow-hidden bg-gradient-to-br from-indigo-700 via-brand-600 to-violet-500 p-10 text-white lg:flex lg:flex-col lg:justify-between xl:p-14">
        {/* decorative blobs */}
        <div className="pointer-events-none absolute -right-40 -top-40 h-[28rem] w-[28rem] rounded-full bg-white/15 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-40 -left-24 h-[28rem] w-[28rem] rounded-full bg-indigo-300/25 blur-3xl" />
        <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-white/30 to-transparent" />

        <Link
          to="/"
          className="relative z-10 inline-flex items-center gap-2 text-sm font-semibold"
        >
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/15 ring-1 ring-white/25 backdrop-blur">
            <Sparkles className="h-4 w-4" />
          </span>
          CRM SaaS
          <span className="ml-2 rounded-full border border-white/25 bg-white/10 px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide">
            Beta
          </span>
        </Link>

        <div className="relative z-10 max-w-md">
          <h2 className="text-3xl font-semibold leading-[1.15] tracking-tight xl:text-4xl">
            Run sales, billing and clients — from one clean workspace.
          </h2>
          <p className="mt-4 text-sm text-white/80 xl:text-base">
            Built for Indian freelancers, agencies and SMBs. GST-ready invoices,
            a visual pipeline, and online payments — without the enterprise tax.
          </p>

          <ul className="mt-10 space-y-5 text-sm">
            {bullets.map(({ Icon, title: t, desc }) => (
              <li key={t} className="flex gap-3">
                <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-white/15 ring-1 ring-white/20">
                  <Icon className="h-3.5 w-3.5" />
                </span>
                <div>
                  <div className="font-medium">{t}</div>
                  <div className="mt-0.5 text-white/70">{desc}</div>
                </div>
              </li>
            ))}
          </ul>
        </div>

        <div className="relative z-10 flex items-center justify-between text-xs text-white/70">
          <div className="flex -space-x-2">
            {["bg-rose-400", "bg-amber-300", "bg-emerald-400", "bg-sky-300"].map(
              (c, i) => (
                <span
                  key={i}
                  className={`h-7 w-7 rounded-full ring-2 ring-brand-600/80 ${c}`}
                />
              ),
            )}
          </div>
          <span>Trusted by teams shipping faster.</span>
        </div>
      </aside>

      {/* Form panel */}
      <main className="flex min-h-screen items-center justify-center bg-white px-5 py-10 sm:px-8 lg:px-12">
        <div className="w-full max-w-md">
          {/* mobile brand chip */}
          <Link
            to="/"
            className="mb-8 inline-flex items-center gap-2 text-sm font-semibold text-slate-900 lg:hidden"
          >
            <span className="flex h-7 w-7 items-center justify-center rounded-md bg-brand-600 text-white">
              <Sparkles className="h-4 w-4" />
            </span>
            CRM SaaS
          </Link>

          {eyebrow && (
            <p className="mb-2 text-xs font-semibold uppercase tracking-[0.14em] text-brand-600">
              {eyebrow}
            </p>
          )}
          <h1 className="text-[28px] font-semibold leading-tight tracking-tight text-slate-900">
            {title}
          </h1>
          {subtitle && (
            <p className="mt-2 text-sm leading-relaxed text-slate-500">
              {subtitle}
            </p>
          )}

          <div className="mt-8">{children}</div>

          {footer && (
            <div className="mt-8 text-center text-sm text-slate-500">{footer}</div>
          )}
        </div>
      </main>
    </div>
  );
}
