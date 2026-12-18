/*
WHAT:    Authenticated homepage route for MiCasa.
WHY:     Every dashboard is private and belongs to the logged-in account.
HOW:     Require a session account, then load that user's persisted dashboard and role-aware homepage view.
PARAMS:  none
RETURNS: Promise<JSX.Element> - server-rendered homepage.
*/
import type { ReactElement } from "react";

import { Homepage } from "@/components/home/homepage";
import { requireSessionAccount } from "@/lib/auth";
import { readDashboardConfig } from "@/lib/storage";

export const dynamic = "force-dynamic";

/**
 * WHAT:    Render the signed-in MiCasa homepage.
 * WHY:     Logged-in users should land directly on their own dashboard.
 * HOW:     Resolve the active session account and read that account's dashboard before rendering.
 * PARAMS:  none
 * RETURNS: Promise<JSX.Element> - homepage route output.
 */
export default async function HomePage(): Promise<ReactElement> {
  const account = await requireSessionAccount();
  const config = await readDashboardConfig(account.username);
  return <Homepage config={config} isAdmin={account.role === "admin"} username={account.username} />;
}
