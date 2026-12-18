# File Persistence and Config API

## Scope

File-backed users and per-username dashboards, first-run seeding and legacy dashboard migration, serialized and journaled writes, normalization before persistence, administrative provisioning, and the authenticated `/api/config` read/write contract. Favicon enrichment is included only where it is part of a config save. Authentication/session mechanics, editor interaction details, and deployment storage mounting are specified elsewhere.

## Requirements

### [X] File-backed state model

State is stored as JSON files in an ignored runtime data directory under the project root: a users file, a dashboards file keyed by exact persisted username, a legacy shared-config file read only as a migration source, and a user-provisioning journal file. The directory is created on demand. A user record carries identity, username, password hash, `admin`/`user` role, and creation timestamp; a dashboard config contains settings, ordered sections, and tiles.

Sources: `src/lib/storage.ts` (`DATA_DIR`, `USERS_FILE`, `LEGACY_CONFIG_FILE`, `DASHBOARDS_FILE`, `USER_PROVISIONING_FILE`), `src/lib/types.ts` (`UserRecord`, `DashboardConfig`, `PersistedState`)

### [X] Serialized storage queue

All storage operations are serialized through a single in-process queue: each operation runs after the prior one settles, and a failed operation does not block later queued operations.

Sources: `src/lib/storage.ts` (`withStorageQueue`)

### [X] Atomic single-file replacement

Each JSON write goes to a temporary file in the same directory and is renamed over the destination, so an individual file replacement never leaves a partially written destination.

Sources: `src/lib/storage.ts` (`writeJsonAtomic`)

### [X] User-provisioning journal and recovery

User creation first writes a provisioning journal containing the new user record and that user's empty dashboard, then runs recovery. Recovery merges the journal into the users and dashboards files without overwriting existing records (dashboard entry keyed by the journal username; user matched case-insensitively) and then removes the journal. Recovery also runs at the start of every seed/initialization pass, completing any interrupted provisioning before other initialization. A journal that is not a valid user-plus-dashboard record, and any non-missing-file read error on the journal, throws instead of being discarded.

Sources: `src/lib/storage.ts` (`createUser`, `recoverUserProvisioningUnlocked`, `UserProvisioningTransaction`, `ensureSeedDataUnlocked`)

### [X] Initialization and seed fallback only on missing files

Initialization creates the runtime data directory if necessary, then loads the users file. Seed defaults apply only when the users file is missing: a built-in admin account is seeded and written. Any other error, including a JSON parse error, is thrown rather than replaced by seed data. The same rule applies to dashboards: the dashboards file is used when present; only when it is missing is the legacy shared config normalized as the admin dashboard if present, otherwise a default admin dashboard is created. A missing admin role causes an admin record to be prepended and written. User normalization trims usernames, supplies missing identity, credential, and timestamp values, and treats the `admin` username as an admin role. Every user lacking a dashboard receives one (default sample dashboard for admins, empty dashboard for normal users), and the dashboards file is written when entries were added or the file did not exist. The legacy shared configuration becomes only the admin account's dashboard; it is never copied to normal users.

Sources: `src/lib/storage.ts` (`ensureSeedData`, `ensureSeedDataUnlocked`, `createDefaultUsers`, `createDefaultAdminDashboard`, `createEmptyDashboard`, `normalizeUser`)

### [X] Seeded default admin dashboard

When seeding creates the default admin dashboard, it contains sample sections and representative tiles for typical self-hosted destinations (essential local services and external links). Seed content is sample layout data only; no deployment-specific addresses are part of this specification.

Sources: `src/lib/storage.ts` (`createDefaultAdminDashboard`)

### [X] Normalized reads and per-user selection

Reads return normalized users and dashboards. Reading one user's dashboard selects that username's map entry, or constructs an empty dashboard titled for the known username when no entry exists.

Sources: `src/lib/storage.ts` (`readPersistedState`, `readDashboardConfig`), `src/lib/dashboard.ts` (`normalizeDashboardConfig`)

### [X] Save normalization, ordering, and packing

Before a config is written, storage normalizes the payload, rewrites section order from array order, groups tiles by section, rewrites tile order from section-local order, and packs tiles into non-overlapping grid coordinates. Normalization supplies defensive defaults, discards tiles whose `sectionId` is not a known section, clamps coordinate and span values to supported grid limits, and uses deterministic placement for conflicting or unpositioned tiles.

Sources: `src/lib/storage.ts` (`saveDashboardConfig`, `normalizeAndOrderDashboard`), `src/lib/dashboard.ts` (`normalizeDashboardConfig`, `packTilesBySection`)

### [X] Config API contract

`GET /api/config` requires a session account; without one it returns `{ "error": "Unauthorized." }` with status `401`, and with one it returns only that account's dashboard. `POST /api/config` has the same boundary, accepts a full dashboard payload scoped to the session account's username, optionally reads the `resolveTileFaviconId` query parameter for save-time favicon enrichment (it never selects the dashboard owner), persists the normalized username-keyed map, and returns the normalized saved dashboard rather than the raw request payload.

Sources: `src/app/api/config/route.ts` (`GET`, `POST`, `requireApiAuth`), `src/lib/storage.ts` (`saveDashboardConfig`), `src/lib/types.ts` (`SaveConfigPayload`)

### [X] Save preserves other users' dashboards

A save replaces the complete dashboards object loaded immediately before the write, changing only the target username's entry; other username entries are preserved. Saving for a username without an existing dashboard adds only that entry.

Sources: `src/lib/storage.ts` (`saveDashboardConfig`)

### [X] Account provisioning persistence

`createUser` trims the username, rejects an empty username or password, and checks uniqueness case-insensitively; the new normal-role user (with hashed password) and its separate empty dashboard are persisted through the provisioning journal flow. `updateAdminPassword` rejects an empty password and replaces the password hash for every persisted admin record without changing dashboard state. Both operations read normalized state first and use atomic replacement for each file they update.

Sources: `src/lib/storage.ts` (`createUser`, `updateAdminPassword`, `hashPassword`)

### [X] Favicon save enrichment

When a config save supplies a tile ID, storage finds that tile after normalization and resolves the effective icon type from the tile override or its section default. Only effective `favicon` tiles invoke the server-side resolver. The resulting URL is persisted in the same dashboard write; a missing tile leaves the config unchanged. Resolver failure or no result sets the selected tile's `faviconUrl` to `undefined`, including replacing an older stored value, so discovery is best-effort and tied to the explicit tile save rather than dashboard rendering.

Sources: `src/lib/storage.ts` (`enrichTileFavicon`, `saveDashboardConfig`), `src/lib/favicon.ts` (`resolveFaviconUrl`)

## Constraints

- Persistence is file-backed JSON in the ignored runtime data directory; there is no database.
- Cross-file atomicity for user provisioning comes from the journal-and-recovery flow described above, on top of per-file atomic replacement; the storage queue serializes operations within the process and provides no cross-process lock.
- Password hashes and runtime data file contents are stored values only; this specification documents the storage contract, never stored values.
- Per-user dashboard scoping and legacy `config.json` migration must not overwrite another user's state or lose the admin dashboard.
- Dashboard writes remain scoped to the authenticated account's username, never a client-supplied owner.
- Preserve the compact file-backed persistence model unless a new requirement forces a different storage layer.
- Favicon discovery at config save is tied to an explicit tile Save, not dashboard rendering; resolver failure clears the selected tile's stored `faviconUrl`. Timeout, redirect, content-type, and fallback semantics are specified in [Favicon External Boundary](../favicon/external-boundary.md).
