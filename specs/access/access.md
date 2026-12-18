# Authentication, Authorization, and Account Access

## Scope

Local username/password authentication, signed session cookies, role checks, protected page and API access, login/logout behavior, and admin account provisioning and password changes. Dashboard persistence is covered only at the access boundary: the authenticated username determines which dashboard the caller may read or write.

## Requirements

### [X] Login credential check

The login page is the unauthenticated entry point; its form posts JSON credentials to the login endpoint and navigates to the homepage on success. The endpoint trims the submitted username but not the password. A missing username or password returns `400` with `Username and password are required.`; failed verification against the persisted user with the exact username returns `401` with `Invalid credentials.`

Sources: `src/lib/auth.ts` (`verifyCredentials`), `src/app/api/auth/login/route.ts` (`POST`), `src/components/admin/login-form.tsx` (`LoginForm`, `handleSubmit`)

### [X] Session cookie issuance

Successful verification creates the `micasa_session` cookie with value `username|expiresAt|signature`, where the signature is an HMAC-SHA256 hex digest over `username|expiresAt` and expiry is seven days after creation. The cookie is `httpOnly`, `sameSite=lax`, path `/`, with a seven-day `maxAge`.

Sources: `src/lib/auth.ts` (`createSession`, `createSessionValue`), `src/app/api/auth/login/route.ts` (`POST`)

### [X] SESSION_SECRET required in production

`SESSION_SECRET` must be non-blank in production: session signing throws `SESSION_SECRET must be set in production.` when it is missing, and the production prestart validator rejects startup when it is missing or blank. Outside production, signing falls back to a built-in local development secret when `SESSION_SECRET` is absent or blank.

Sources: `src/lib/auth.ts` (`getSessionSecret`), `scripts/validate-production-env.mjs`

### [X] Secure cookie flag and prestart validation

In production the cookie `Secure` attribute is on by default. An exact trimmed, case-insensitive `SESSION_COOKIE_SECURE=false` disables it; `true` retains it; absent or blank keeps the production default. Any other non-empty production value is rejected at prestart. Outside production the cookie is not secure.

Sources: `src/lib/auth.ts` (`shouldUseSecureSessionCookie`, `createSession`), `scripts/validate-production-env.mjs`

### [X] Session validation fails closed

On each request the cookie is split, its signature is checked with a timing-safe comparison, and its expiry is checked. Malformed, invalid, expired, or exceptional cookie values resolve to no session. A valid username is then resolved against current persisted users; if the account no longer exists, no account is returned.

Sources: `src/lib/auth.ts` (`getSessionUser`, `getSessionAccount`, `readSessionValue`)

### [X] Logout

Logout is a `POST` operation usable without an existing session; it deletes the session cookie and returns `{ ok: true }`.

Sources: `src/app/api/auth/logout/route.ts` (`POST`), `src/lib/auth.ts` (`clearSession`)

### [X] Page access and role handoff

Roles are exactly `admin` and `user`. The homepage requires a session account and redirects to `/login` when absent or stale; when authenticated it reads the dashboard for the account username and passes only the role-derived admin capability to the homepage. The login page redirects visitors with any valid session to `/`. The legacy `/admin` route unconditionally redirects to `/`.

Sources: `src/lib/auth.ts` (`requireSessionAccount`), `src/app/page.tsx` (`HomePage`), `src/app/login/page.tsx` (`LoginPage`), `src/app/admin/page.tsx` (`AdminPage`), `src/lib/types.ts` (`UserRole`)

### [X] Dashboard config API authorization boundary

Both `GET` and `POST` on the dashboard config API require a session account, returning `401` with `Unauthorized.` when absent. Reads and writes always use the session account's username, never a client-supplied owner.

Sources: `src/app/api/config/route.ts` (`requireApiAuth`, `GET`, `POST`), `src/lib/auth.ts` (`getSessionAccount`)

### [X] Admin-only account APIs

The admin APIs return `401` `Unauthorized.` without a session account and `403` `Forbidden.` for non-admin accounts. `POST /api/admin/users` delegates validation and creation to storage, returns `201` with only `createdAt`, `role`, and `username` on success, maps storage validation failures to `400` with the storage error message, and always creates role `user` accounts. `POST /api/admin/password` returns `{ ok: true }` after updating admin password hashes through storage; empty passwords and storage failures return `400`. No separate current-password check is required beyond the admin session check.

Sources: `src/app/api/admin/users/route.ts` (`POST`), `src/app/api/admin/password/route.ts` (`POST`), `src/lib/auth.ts` (`getSessionAccount`)

### [X] Password storage and account records

Passwords are persisted only as synchronous scrypt hashes with a fixed local salt; raw passwords are not part of a user record. A user record carries `id`, `username`, `passwordHash`, `role`, and `createdAt`.

Sources: `src/lib/storage.ts` (`hashPassword`), `src/lib/types.ts` (`UserRecord`, `UserRole`)

### [X] User creation and admin password invariants

User creation trims the username, rejects an empty username or password, and rejects case-insensitive username duplicates; it creates a UUID, ISO `createdAt`, role `user`, and an empty dashboard keyed by the trimmed username. Admin password updates reject an empty replacement and replace the hash for every persisted record whose role is `admin`.

Sources: `src/lib/storage.ts` (`createUser`, `updateAdminPassword`)

## Constraints

- Authentication is local and file-backed: no external identity provider, database, or public dashboard access path.
- Server-rendered page protection redirects to login; API protection returns JSON status errors. Both fail closed when session validation fails.
- Disabling the cookie `Secure` attribute via `SESSION_COOKIE_SECURE=false` is an explicit opt-out for non-TLS transport; it must be removed or set `true` when TLS is introduced.
- The built-in admin is a regular dashboard owner; user-management operations are restricted to the `admin` role, preserving a single homepage experience.
- Session signing, cookie expiry, credential verification, and role checks must remain enforced consistently across server-rendered pages and API routes; new or changed routes must not bypass session-account or admin-role checks.
