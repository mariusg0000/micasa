/*
WHAT:    Legacy admin route redirect for MiCasa.
WHY:     Editing now happens directly on the homepage, so the old admin path should forward there.
HOW:     Redirect authenticated or unauthenticated visits to the homepage.
PARAMS:  none
RETURNS: Promise<JSX.Element> - redirect response.
*/
import type { ReactElement } from "react";
import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

/**
 * WHAT:    Render the protected MiCasa admin dashboard.
 * WHY:     The visual editor should only be accessible to authenticated users.
 * HOW:     Validate the session, then render the editor with the current config.
 * PARAMS:  none
 * RETURNS: Promise<JSX.Element> - admin editor page.
 */
export default async function AdminPage(): Promise<ReactElement> {
  redirect("/");
}
