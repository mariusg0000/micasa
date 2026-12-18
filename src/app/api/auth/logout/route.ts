/*
WHAT:    Logout API route for MiCasa admin sessions.
WHY:     The admin editor needs an explicit way to clear the current login session.
HOW:     Delete the session cookie and return a simple success response.
PARAMS:  none
RETURNS: Promise<Response> - JSON response confirming logout.
*/
import { NextResponse } from "next/server";

import { clearSession } from "@/lib/auth";

/**
 * WHAT:    Clear the current admin session.
 * WHY:     Logging out should remove any future access to protected routes.
 * HOW:     Delete the auth cookie and return a success payload.
 * PARAMS:  none
 * RETURNS: Promise<NextResponse> - logout success response.
 */
export async function POST(): Promise<NextResponse> {
  await clearSession();
  return NextResponse.json({ ok: true });
}
