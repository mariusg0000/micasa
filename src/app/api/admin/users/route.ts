/*
WHAT:    Admin-only user management API for MiCasa.
WHY:     The built-in admin account must be able to provision new dashboard users.
HOW:     Require an authenticated admin session, validate the payload, and create a new normal user.
PARAMS:  none
RETURNS: Promise<Response> - JSON result for user creation requests.
*/
import { NextResponse } from "next/server";

import { getSessionAccount } from "@/lib/auth";
import { createUser } from "@/lib/storage";

/**
 * WHAT:    Create a new normal dashboard user.
 * WHY:     User provisioning should only be available to the admin account.
 * HOW:     Validate the current session and forward the submitted username and password to storage.
 * PARAMS:  request: Request - incoming create-user request body.
 * RETURNS: Promise<NextResponse> - created user summary or an error response.
 */
export async function POST(request: Request): Promise<NextResponse> {
  const account = await getSessionAccount();
  if (!account) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  if (account.role !== "admin") {
    return NextResponse.json({ error: "Forbidden." }, { status: 403 });
  }

  const body = (await request.json()) as { password?: string; username?: string };

  try {
    const user = await createUser(body.username ?? "", body.password ?? "");
    return NextResponse.json({ createdAt: user.createdAt, role: user.role, username: user.username }, { status: 201 });
  } catch (caughtError) {
    return NextResponse.json(
      { error: caughtError instanceof Error ? caughtError.message : "User creation failed." },
      { status: 400 }
    );
  }
}
