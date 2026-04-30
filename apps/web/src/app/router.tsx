import { createBrowserRouter, Navigate } from "react-router-dom";
import { SignupPage } from "@/features/auth/pages/SignupPage";
import { VerifyEmailPage } from "@/features/auth/pages/VerifyEmailPage";
import { LoginPage } from "@/features/auth/pages/LoginPage";
import { ForgotPasswordPage } from "@/features/auth/pages/ForgotPasswordPage";
import { ResetPasswordPage } from "@/features/auth/pages/ResetPasswordPage";
import { AcceptInvitePage } from "@/features/auth/pages/AcceptInvitePage";
import { DashboardPage } from "@/features/dashboard/pages/DashboardPage";
import { TenantSettings } from "@/features/settings/pages/TenantSettings";
import { NotificationPreferencesPage } from "@/features/settings/notifications/components/NotificationPreferencesPage";
import { AuditLogPage } from "@/features/audit-log/components/AuditLogPage";
import { MessagesPage } from "@/features/chat/pages/MessagesPage";
import { LeadsListPage } from "@/features/leads/pages/LeadsListPage";
import { ContactsListPage } from "@/features/contacts/pages/ContactsListPage";
import { InvoicesListPage } from "@/features/invoices/pages/InvoicesListPage";
import { InvoiceFormPage } from "@/features/invoices/pages/InvoiceFormPage";
import { DealsListPage } from "@/features/deals/pages/DealsListPage";
import { DealFormPage } from "@/features/deals/pages/DealFormPage";
import { TeamPage } from "@/features/team/pages/TeamPage";
import { AppShell } from "./AppShell";
import { RequireAuth } from "./RequireAuth";
import { RedirectIfAuthed } from "./RedirectIfAuthed";
import { AdminLoginPage } from "@/features/admin/pages/AdminLoginPage";
import { TenantsListPage } from "@/features/admin/pages/TenantsListPage";
import { TenantDetailPage } from "@/features/admin/pages/TenantDetailPage";
import { DlqListPage } from "@/features/admin/pages/DlqListPage";
import { AdminShell } from "@/features/admin/components/AdminShell";
import { RequireAdminAuth } from "@/features/admin/components/RequireAdminAuth";

function Placeholder({ title }: { title: string }) {
  return (
    <div className="flex min-h-[60vh] items-center justify-center">
      <div className="text-center">
        <h1 className="text-xl font-semibold">{title}</h1>
        <p className="mt-2 text-sm text-slate-500">Coming soon in a later story.</p>
      </div>
    </div>
  );
}

export const router = createBrowserRouter([
  {
    path: "/signup",
    element: (
      <RedirectIfAuthed>
        <SignupPage />
      </RedirectIfAuthed>
    ),
  },
  {
    path: "/login",
    element: (
      <RedirectIfAuthed>
        <LoginPage />
      </RedirectIfAuthed>
    ),
  },
  { path: "/verify-email", element: <VerifyEmailPage /> },
  {
    path: "/forgot-password",
    element: (
      <RedirectIfAuthed>
        <ForgotPasswordPage />
      </RedirectIfAuthed>
    ),
  },
  {
    path: "/reset-password",
    element: (
      <RedirectIfAuthed>
        <ResetPasswordPage />
      </RedirectIfAuthed>
    ),
  },
  {
    path: "/accept-invite",
    element: (
      <RedirectIfAuthed>
        <AcceptInvitePage />
      </RedirectIfAuthed>
    ),
  },
  {
    path: "/resend-verification",
    element: (
      <RedirectIfAuthed>
        <Placeholder title="Resend verification" />
      </RedirectIfAuthed>
    ),
  },
  {
    element: (
      <RequireAuth>
        <AppShell />
      </RequireAuth>
    ),
    children: [
      { path: "/", element: <DashboardPage /> },
      { path: "/leads", element: <LeadsListPage /> },
      { path: "/contacts", element: <ContactsListPage /> },
      { path: "/invoices", element: <InvoicesListPage /> },
      { path: "/invoices/new", element: <InvoiceFormPage /> },
      { path: "/invoices/:id", element: <InvoiceFormPage /> },
      { path: "/deals", element: <DealsListPage /> },
      { path: "/deals/new", element: <DealFormPage /> },
      { path: "/deals/:id", element: <DealFormPage /> },
      { path: "/settings/tenant", element: <TenantSettings /> },
      { path: "/team", element: <TeamPage /> },
      { path: "/settings/notifications", element: <NotificationPreferencesPage /> },
      { path: "/audit-log", element: <AuditLogPage /> },
      { path: "/messages", element: <MessagesPage /> },
      { path: "/messages/:conversationId", element: <MessagesPage /> },
    ],
  },
  // Platform admin realm — separate auth store + shell. Tenant tokens cannot
  // access these routes (server-side 403); FE bounces to /admin/login on 401.
  { path: "/admin/login", element: <AdminLoginPage /> },
  {
    path: "/admin",
    element: (
      <RequireAdminAuth>
        <AdminShell />
      </RequireAdminAuth>
    ),
    children: [
      { index: true, element: <Navigate to="/admin/tenants" replace /> },
      { path: "tenants", element: <TenantsListPage /> },
      { path: "tenants/:id", element: <TenantDetailPage /> },
      { path: "dlq", element: <DlqListPage /> },
    ],
  },
  { path: "*", element: <Navigate to="/" replace /> },
]);
