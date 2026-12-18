/*
WHAT:    Protected dashboard config API for MiCasa user dashboards.
WHY:     Signed-in users need to read and persist only their own dashboard configuration.
HOW:     Require an authenticated session account, then scope reads and writes by username.
PARAMS:  none
RETURNS: Promise<Response> - JSON responses for config reads and writes.
*/
import { NextResponse } from "next/server";

import { getSessionAccount } from "@/lib/auth";
import { isDashboardConfig } from "@/lib/dashboard";
import { readDashboardConfig, saveDashboardConfig } from "@/lib/storage";
import { type UserRecord } from "@/lib/types";

/**
 * WHAT:    Reject unauthenticated config API requests.
 * WHY:     Only signed-in users should be allowed to read or modify dashboard state.
 * HOW:     Check the current session account and return an unauthorized response when missing.
 * PARAMS:  none
 * RETURNS: Promise<NextResponse | UserRecord> - unauthorized response or authenticated account.
 */
async function requireApiAuth(): Promise<NextResponse | UserRecord> {
  const account = await getSessionAccount();
  if (!account) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  return account;
}

/**
 * WHAT:    Return the current dashboard configuration.
 * WHY:     The admin editor can be refreshed or extended to fetch the latest persisted state.
 * HOW:     Enforce auth, then load the current config from file storage.
 * PARAMS:  none
 * RETURNS: Promise<NextResponse> - JSON payload containing the dashboard config.
 */
export async function GET(): Promise<NextResponse> {
  const account = await requireApiAuth();
  if (account instanceof NextResponse) {
    return account;
  }

  const config = await readDashboardConfig(account.username);
  return NextResponse.json(config);
}

/**
 * WHAT:    Persist a full dashboard configuration update.
 * WHY:     The admin editor saves user-driven layout and visual changes in a single request.
 * HOW:     Enforce auth, parse the incoming payload, and write the normalized config to disk.
 * PARAMS:  request: Request - request containing the full dashboard config payload.
 * RETURNS: Promise<NextResponse> - saved config or an error response.
 */
export async function POST(request: Request): Promise<NextResponse> {
  const account = await requireApiAuth();
  if (account instanceof NextResponse) {
    return account;
  }

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid configuration." }, { status: 400 });
  }

  if (!isDashboardConfig(payload)) {
    return NextResponse.json({ error: "Invalid configuration." }, { status: 400 });
  }

  const requestUrl = new URL(request.url);
  const config = await saveDashboardConfig(account.username, payload, {
    resolveTileFaviconId: requestUrl.searchParams.get("resolveTileFaviconId")?.trim() || undefined
  });
  return NextResponse.json(config);
}
