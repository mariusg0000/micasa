/*
WHAT:    Login route for MiCasa.
WHY:     The application is private and requires authentication before showing any dashboard.
HOW:     Redirect authenticated users to their dashboard and otherwise render the login form.
PARAMS:  none
RETURNS: Promise<JSX.Element> - login page.
*/
import { redirect } from "next/navigation";
import type { ReactElement } from "react";

import { LoginForm } from "@/components/admin/login-form";
import { getSessionUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

/**
 * WHAT:    Render the MiCasa login page.
 * WHY:     Unauthenticated users need a direct entry point into the private dashboard application.
 * HOW:     Check for an existing session before rendering a styled login panel.
 * PARAMS:  none
 * RETURNS: Promise<JSX.Element> - login route content.
 */
export default async function LoginPage(): Promise<ReactElement> {
  const username = await getSessionUser();
  if (username) {
    redirect("/");
  }

  return (
    <main className="theme-midnight flex min-h-screen items-center justify-center px-4 py-8 text-white">
      <div className="grid-surface w-full max-w-md rounded-[2rem] border border-white/10 p-6 shadow-panel sm:p-8">
        <div className="mb-6 space-y-2">
          <p className="text-xs uppercase tracking-[0.28em] text-white/55">MiCasa login</p>
          <h1 className="text-3xl font-semibold tracking-tight">Sign in to open your dashboard</h1>
          <p className="text-sm text-slate-300">On first run, sign in with the seeded administrator account.</p>
        </div>

        <LoginForm />
      </div>
    </main>
  );
}
