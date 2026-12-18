/*
WHAT:    Login API route for MiCasa admin authentication.
WHY:     The client login form needs a server endpoint that verifies credentials and starts a session.
HOW:     Validate the submitted JSON payload, compare credentials, and set a signed cookie on success.
PARAMS:  none
RETURNS: Promise<Response> - JSON response indicating success or failure.
*/
import { NextResponse } from "next/server";

import { createSession, verifyCredentials } from "@/lib/auth";

/**
 * WHAT:    Authenticate a submitted username and password.
 * WHY:     Admin access must only be granted after server-side credential verification.
 * HOW:     Parse the request body, validate the credential pair, and create a session cookie if valid.
 * PARAMS:  request: Request - incoming HTTP request containing credentials.
 * RETURNS: Promise<NextResponse> - success or error JSON response.
 */
export async function POST(request: Request): Promise<NextResponse> {
  const body = (await request.json()) as { password?: string; username?: string };
  const username = body.username?.trim() ?? "";
  const password = body.password ?? "";

  if (!username || !password) {
    return NextResponse.json({ error: "Username and password are required." }, { status: 400 });
  }

  const isValid = await verifyCredentials(username, password);
  if (!isValid) {
    return NextResponse.json({ error: "Invalid credentials." }, { status: 401 });
  }

  await createSession(username);
  return NextResponse.json({ ok: true });
}
