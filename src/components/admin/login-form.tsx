/*
WHAT:    Admin login form for local MiCasa authentication.
WHY:     The admin editor needs a simple entry point protected by username and password.
HOW:     Submit credentials to the login API and redirect on success.
PARAMS:  none
RETURNS: JSX.Element - interactive login form.
*/
"use client";

import { useState, type FormEvent, type ReactElement } from "react";
import { useRouter } from "next/navigation";

/**
 * WHAT:    Render the admin login form and handle submission state.
 * WHY:     Users need clear feedback when signing into the protected editor.
 * HOW:     Post credentials to the auth route, show any error, and navigate back to the homepage editor.
 * PARAMS:  none
 * RETURNS: JSX.Element - login card UI.
 */
export function LoginForm(): ReactElement {
  const router = useRouter();
  const [username, setUsername] = useState("admin");
  const [password, setPassword] = useState("pass");
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setError(null);
    setIsSaving(true);

    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password })
      });

      if (!response.ok) {
        const payload = (await response.json()) as { error?: string };
        throw new Error(payload.error ?? "Login failed.");
      }

      router.replace("/");
      router.refresh();
    } catch (caughtError) {
      setError(caughtError instanceof Error ? caughtError.message : "Login failed.");
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <form className="space-y-4" onSubmit={handleSubmit}>
      <div className="space-y-2">
        <label className="text-sm font-medium text-slate-200" htmlFor="username">
          Username
        </label>
        <input
           className="w-full rounded-2xl border border-white/10 bg-white/5 px-4 py-3 text-white outline-none ring-0 transition placeholder:text-white/35 focus:border-violet-400"
           autoComplete="username"
           id="username"
          onChange={(event) => setUsername(event.target.value)}
          placeholder="admin"
          required
          value={username}
        />
      </div>

      <div className="space-y-2">
        <label className="text-sm font-medium text-slate-200" htmlFor="password">
          Password
        </label>
        <input
           className="w-full rounded-2xl border border-white/10 bg-white/5 px-4 py-3 text-white outline-none ring-0 transition placeholder:text-white/35 focus:border-violet-400"
           autoComplete="current-password"
           id="password"
          onChange={(event) => setPassword(event.target.value)}
          placeholder="pass"
          required
          type="password"
          value={password}
        />
      </div>

      {error ? <p aria-live="assertive" className="text-sm text-rose-300" role="alert">{error}</p> : null}

      <button
        className="w-full rounded-2xl bg-violet-500 px-4 py-3 text-sm font-semibold text-white transition hover:bg-violet-400 disabled:cursor-not-allowed disabled:opacity-60"
        disabled={isSaving}
        type="submit"
      >
        {isSaving ? "Signing in..." : "Sign in"}
      </button>
    </form>
  );
}
