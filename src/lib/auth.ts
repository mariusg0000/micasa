/*
WHAT:    Local username/password authentication and session cookie helpers for MiCasa.
WHY:     The admin editor must be protected without adding external auth services or databases.
HOW:     Verify credentials against file-backed users and sign short session cookies with HMAC.
PARAMS:  none
RETURNS: none
*/
import { createHmac, timingSafeEqual } from "node:crypto";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import { hashPassword, readPersistedState } from "@/lib/storage";
import { type UserRecord } from "@/lib/types";

const SESSION_COOKIE = "micasa_session";
const SESSION_DURATION_MS = 1000 * 60 * 60 * 24 * 7;

/**
 * WHAT:    Return the secret used to sign session cookies.
 * WHY:     Session integrity depends on a consistent server-side signing key.
 * HOW:     Prefer an environment override and fall back to a local development secret.
 * PARAMS:  none
 * RETURNS: string - session signing secret.
 */
function getSessionSecret(): string {
  const sessionSecret = process.env.SESSION_SECRET;
  if (sessionSecret?.trim()) {
    return sessionSecret;
  }

  if (process.env.NODE_ENV === "production") {
    throw new Error("SESSION_SECRET must be set in production.");
  }

  return "micasa-local-session-secret";
}

/**
 * WHAT:    Create the HMAC signature for a session payload.
 * WHY:     Signed cookies prevent tampering with the stored username and expiry time.
 * HOW:     Hash the payload with SHA-256 using the configured session secret.
 * PARAMS:  payload: string - serialized session fields before signing.
 * RETURNS: string - hex encoded signature.
 */
function signPayload(payload: string): string {
  return createHmac("sha256", getSessionSecret()).update(payload).digest("hex");
}

/**
 * WHAT:    Build a signed session cookie value for an authenticated user.
 * WHY:     The login route needs a transport format for future admin requests.
 * HOW:     Encode username and expiry, then append an HMAC signature.
 * PARAMS:  username: string - authenticated username.
 * RETURNS: string - signed session token.
 */
function createSessionValue(username: string): string {
  const expiresAt = Date.now() + SESSION_DURATION_MS;
  const payload = `${username}|${expiresAt}`;
  return `${payload}|${signPayload(payload)}`;
}

/**
 * WHAT:    Validate and decode a signed session cookie value.
 * WHY:     Protected routes need a safe way to recover the authenticated username.
 * HOW:     Split the token, compare HMAC signatures, and reject expired cookies.
 * PARAMS:  value: string - raw cookie value.
 * RETURNS: string | null - authenticated username or null when invalid.
 */
function readSessionValue(value: string): string | null {
  const [username, expiresAt, signature] = value.split("|");
  if (!username || !expiresAt || !signature) {
    return null;
  }

  const payload = `${username}|${expiresAt}`;
  const expected = signPayload(payload);

  if (!timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) {
    return null;
  }

  if (Number(expiresAt) < Date.now()) {
    return null;
  }

  return username;
}

/**
 * WHAT:    Verify a username and password against persisted users.
 * WHY:     The login API needs a dedicated auth check separate from cookie creation.
 * HOW:     Hash the provided password and compare it to the stored hash for the matching user.
 * PARAMS:  username: string - submitted username.
 *          password: string - submitted raw password.
 * RETURNS: Promise<boolean> - true when the credential pair is valid.
 */
export async function verifyCredentials(username: string, password: string): Promise<boolean> {
  const { users } = await readPersistedState();
  const account = users.find((user) => user.username === username);
  return account?.passwordHash === hashPassword(password);
}

/**
 * WHAT:    Return the authenticated user record for the current session.
 * WHY:     Routes and APIs need role-aware access control in addition to the username.
 * HOW:     Decode the session cookie and look up the matching persisted user.
 * PARAMS:  none
 * RETURNS: Promise<UserRecord | null> - authenticated account or null when absent.
 */
export async function getSessionAccount(): Promise<UserRecord | null> {
  const username = await getSessionUser();
  if (!username) {
    return null;
  }

  const { users } = await readPersistedState();
  return users.find((user) => user.username === username) ?? null;
}

/**
 * WHAT:    Decide whether the session cookie must carry the Secure attribute.
 * WHY:     Production is secure-by-default, but a TLS-less LAN deployment needs an explicit, narrowly scoped opt-out.
 * HOW:     Only the exact value "false" (trimmed, case-insensitive) disables Secure; absent or any other value keeps the NODE_ENV-based default.
 * PARAMS:  none
 * RETURNS: boolean - true when the session cookie must be marked Secure.
 */
function shouldUseSecureSessionCookie(): boolean {
  if (process.env.SESSION_COOKIE_SECURE?.trim().toLowerCase() === "false") {
    return false;
  }

  return process.env.NODE_ENV === "production";
}

/**
 * WHAT:    Store a new authenticated session cookie.
 * WHY:     Successful login needs to persist authentication for admin pages.
 * HOW:     Create a signed cookie and store it with secure defaults.
 * PARAMS:  username: string - authenticated username.
 * RETURNS: Promise<void> - resolves after the cookie has been written.
 */
export async function createSession(username: string): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE, createSessionValue(username), {
    httpOnly: true,
    sameSite: "lax",
    secure: shouldUseSecureSessionCookie(),
    path: "/",
    maxAge: SESSION_DURATION_MS / 1000
  });
}

/**
 * WHAT:    Remove the active session cookie.
 * WHY:     The admin area needs an explicit logout path.
 * HOW:     Delete the session cookie from the current cookie store.
 * PARAMS:  none
 * RETURNS: Promise<void> - resolves when the cookie is removed.
 */
export async function clearSession(): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.delete(SESSION_COOKIE);
}

/**
 * WHAT:    Return the authenticated username from the current request.
 * WHY:     Server-rendered pages and API routes need to know whether the user is logged in.
 * HOW:     Read the signed session cookie and verify it before returning the username.
 * PARAMS:  none
 * RETURNS: Promise<string | null> - current username or null if unauthenticated.
 */
export async function getSessionUser(): Promise<string | null> {
  const cookieStore = await cookies();
  const value = cookieStore.get(SESSION_COOKIE)?.value;
  if (!value) {
    return null;
  }

  try {
    return readSessionValue(value);
  } catch {
    return null;
  }
}

/**
 * WHAT:    Enforce authentication for server-rendered admin routes.
 * WHY:     Protected pages should redirect instead of rendering partial unauthorized content.
 * HOW:     Read the current session and redirect to the login screen when absent.
 * PARAMS:  none
 * RETURNS: Promise<string> - authenticated username when access is allowed.
 */
export async function requireSessionUser(): Promise<string> {
  const username = await getSessionUser();
  if (!username) {
    redirect("/login");
  }

  return username;
}

/**
 * WHAT:    Require an authenticated session account.
 * WHY:     Pages that depend on both identity and role should fail closed when the account is missing.
 * HOW:     Load the current session user record and redirect to login when absent.
 * PARAMS:  none
 * RETURNS: Promise<UserRecord> - authenticated account.
 */
export async function requireSessionAccount(): Promise<UserRecord> {
  const account = await getSessionAccount();
  if (!account) {
    redirect("/login");
  }

  return account;
}
