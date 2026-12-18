/*
WHAT:    Admin password update API for MiCasa.
WHY:     The seeded admin password must be replaceable from the authenticated UI.
HOW:     Require an authenticated admin session and persist a new admin password hash.
PARAMS:  none
RETURNS: Promise<Response> - JSON result for password update requests.
*/
import { NextResponse } from "next/server";

import { getSessionAccount } from "@/lib/auth";
import { updateAdminPassword } from "@/lib/storage";

/**
 * WHAT:    Change the admin account password.
 * WHY:     The initial seeded credential should not remain permanent.
 * HOW:     Verify the current session role and update the stored admin password hash.
 * PARAMS:  request: Request - incoming password update payload.
 * RETURNS: Promise<NextResponse> - success or error JSON response.
 */
export async function POST(request: Request): Promise<NextResponse> {
  const account = await getSessionAccount();
  if (!account) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  if (account.role !== "admin") {
    return NextResponse.json({ error: "Forbidden." }, { status: 403 });
  }

  const body = (await request.json()) as { password?: string };

  try {
    await updateAdminPassword(body.password ?? "");
    return NextResponse.json({ ok: true });
  } catch (caughtError) {
    return NextResponse.json(
      { error: caughtError instanceof Error ? caughtError.message : "Password update failed." },
      { status: 400 }
    );
  }
}
