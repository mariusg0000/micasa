/*
WHAT:    File-backed persistence for MiCasa users and per-user dashboard configuration.
WHY:     The project must persist local auth and a separate dashboard for each account without SQL.
HOW:     Store JSON files in a hidden data directory, migrate legacy shared config data, and expose focused read/write helpers.
PARAMS:  none
RETURNS: none
*/
import { createHmac, randomUUID, scryptSync } from "node:crypto";
import { mkdir, readFile, rename, unlink, writeFile } from "node:fs/promises";
import path from "node:path";

import { isDashboardConfig, normalizeDashboardConfig, packTilesBySection } from "@/lib/dashboard";
import { resolveFaviconUrl } from "@/lib/favicon";
import { withSearchSettingsDefaults } from "@/lib/search";
import { type DashboardConfig, type PersistedState, type SaveConfigPayload, type UserRecord, type UserRole } from "@/lib/types";

const DATA_DIR = path.join(process.cwd(), ".micasa-data");
const USERS_FILE = path.join(DATA_DIR, "users.json");
const LEGACY_CONFIG_FILE = path.join(DATA_DIR, "config.json");
const DASHBOARDS_FILE = path.join(DATA_DIR, "dashboards.json");
const USER_PROVISIONING_FILE = path.join(DATA_DIR, "user-provisioning.json");
const HASH_SALT = "micasa-local-auth";
let storageQueue: Promise<void> = Promise.resolve();

type SaveDashboardOptions = {
  resolveTileFaviconId?: string;
};

type UserProvisioningTransaction = {
  user: UserRecord;
  dashboard: DashboardConfig;
};

/**
 * WHAT:    Serialize file-backed storage operations.
 * HOW:     Chain each operation after the prior tail and replace the tail with a settled promise after either outcome.
 */
function withStorageQueue<T>(operation: () => Promise<T>): Promise<T> {
  const queuedOperation = storageQueue.then(operation, operation);
  storageQueue = queuedOperation.then(
    () => undefined,
    () => undefined
  );
  return queuedOperation;
}

/**
 * WHAT:    Hash a password for file-backed user authentication.
 * WHY:     Stored credentials must not remain in plain text after initial seeding.
 * HOW:     Use Node's synchronous scrypt implementation with a fixed local salt.
 * PARAMS:  password: string - raw password provided during login or seeding.
 * RETURNS: string - deterministic password hash for local verification.
 */
export function hashPassword(password: string): string {
  return scryptSync(password, HASH_SALT, 64).toString("hex");
}

/**
 * WHAT:    Return the hidden persistence directory path.
 * WHY:     Other modules need a single shared location for app-managed JSON files.
 * HOW:     Resolve the directory from the current project root.
 * PARAMS:  none
 * RETURNS: string - absolute path to the MiCasa data directory.
 */
export function getDataDirectory(): string {
  return DATA_DIR;
}

/**
 * WHAT:    Create the default dashboard sections and tiles for first launch.
 * WHY:     A seeded layout gives the user an immediate working homepage and editor state.
 * HOW:     Build a small, modern sample config with two sections and a few representative tiles.
 * PARAMS:  none
 * RETURNS: DashboardConfig - initial app configuration.
 */
function createDefaultAdminDashboard(): DashboardConfig {
  const coreId = randomUUID();
  const mediaId = randomUUID();

  return {
    settings: {
      appTitle: "MiCasa",
      tagline: "Your self-hosted launchpad.",
      themeMode: "midnight",
      accentColor: "#7c3aed",
      panelOpacity: 82,
      searchBarEnabled: true,
      searchEngine: "google-ro"
    },
    sections: [
      {
        id: coreId,
        title: "Core Services",
        description: "Local apps, dashboards, and essential routes.",
        order: 0,
        showTitle: true,
        showDescription: true,
        defaultOpenBehavior: "same-tab",
        defaultIconType: "library",
        defaultIconValue: "server",
        defaultSize: "medium",
        defaultVariant: "glass",
        defaultBackground: "#10192f",
        defaultTextColor: "#f8fafc",
        defaultAccentColor: "#38bdf8",
        defaultTitleFontSize: "sm",
        defaultDescriptionFontSize: "xs"
      },
      {
        id: mediaId,
        title: "Explore",
        description: "External links and everyday destinations.",
        order: 1,
        showTitle: true,
        showDescription: true,
        defaultOpenBehavior: "new-tab",
        defaultIconType: "favicon",
        defaultIconValue: "globe",
        defaultSize: "small",
        defaultVariant: "outline",
        defaultBackground: "#111827",
        defaultTextColor: "#f8fafc",
        defaultAccentColor: "#f59e0b",
        defaultTitleFontSize: "sm",
        defaultDescriptionFontSize: "xs"
      }
    ],
    tiles: [
      {
        id: randomUUID(),
        sectionId: coreId,
        title: "Router",
        description: "Jump to the network console.",
        url: "https://example.com/",
        iconType: "library",
        iconValue: "router",
        size: "medium",
        variant: "glass",
        background: "#10192f",
        textColor: "#f8fafc",
        accentColor: "#38bdf8",
        order: 0
      },
      {
        id: randomUUID(),
        sectionId: coreId,
        title: "NAS",
        description: "Storage and backup management.",
        url: "http://nas.local",
        iconType: "library",
        iconValue: "storage",
        size: "wide",
        variant: "solid",
        background: "#16213a",
        textColor: "#f8fafc",
        accentColor: "#22c55e",
        order: 1
      },
      {
        id: randomUUID(),
        sectionId: mediaId,
        title: "GitHub",
        description: "External workspace and repos.",
        url: "https://github.com",
        iconType: "favicon",
        iconValue: "",
        size: "small",
        variant: "outline",
        background: "#111827",
        textColor: "#f8fafc",
        accentColor: "#f59e0b",
        order: 0
      }
    ]
  };
}

/**
 * WHAT:    Create an empty dashboard for newly created users.
 * WHY:     New accounts should start clean instead of inheriting the admin sample layout.
 * HOW:     Seed app-level defaults with no sections or tiles.
 * PARAMS:  username: string - owning username used in the default title.
 * RETURNS: DashboardConfig - empty user dashboard.
 */
function createEmptyDashboard(username: string): DashboardConfig {
  return {
    settings: {
      appTitle: `${username}'s MiCasa`,
      tagline: "Your personal dashboard.",
      themeMode: "midnight",
      accentColor: "#7c3aed",
      panelOpacity: 82,
      searchBarEnabled: true,
      searchEngine: "google-ro"
    },
    sections: [],
    tiles: []
  };
}

/**
 * WHAT:    Create the default admin user for first launch.
 * WHY:     The admin editor requires a known credential set before any UI setup exists.
 * HOW:     Seed a single user record using the configured default username and hashed password.
 * PARAMS:  none
 * RETURNS: UserRecord[] - initial user collection.
 */
function createDefaultUsers(): UserRecord[] {
  return [
    {
      id: randomUUID(),
      username: "admin",
      passwordHash: hashPassword("pass"),
      role: "admin",
      createdAt: new Date().toISOString()
    }
  ];
}

/**
 * WHAT:    Normalize a persisted user record across schema versions.
 * WHY:     Older seeded users do not include roles.
 * HOW:     Preserve persisted identity and infer admin role for the admin username.
 * PARAMS:  user: Partial<UserRecord> - saved user-like record.
 *          index: number - fallback ordering index.
 * RETURNS: UserRecord - normalized user record.
 */
function normalizeUser(user: Partial<UserRecord>, index: number): UserRecord {
  const username = user.username?.trim() || `user-${index + 1}`;
  const role: UserRole = user.role === "admin" || username === "admin" ? "admin" : "user";

  return {
    id: user.id ?? randomUUID(),
    username,
    passwordHash: user.passwordHash ?? hashPassword("pass"),
    role,
    createdAt: user.createdAt ?? new Date().toISOString()
  };
}

/**
 * WHAT:    Write JSON data atomically to disk.
 * WHY:     Atomic replacement reduces the risk of partial writes corrupting the active config.
 * HOW:     Persist to a temporary file in the same directory and rename it into place.
 * PARAMS:  filePath: string - destination JSON file path.
 *          value: unknown - serializable content to store.
 * RETURNS: Promise<void> - resolves when the new file is safely in place.
 */
async function writeJsonAtomic(filePath: string, value: unknown): Promise<void> {
  const temporaryPath = `${filePath}.${createHmac("sha1", filePath).update(Date.now().toString()).digest("hex")}.tmp`;
  await writeFile(temporaryPath, `${JSON.stringify(value, null, 2)}\n`, "utf8");
  await rename(temporaryPath, filePath);
}

/**
 * WHAT:    Read and parse a JSON file.
 * WHY:     The storage layer needs a single safe parser path for persisted records.
 * HOW:     Load the file contents as UTF-8 and parse the JSON string.
 * PARAMS:  filePath: string - location of the persisted file.
 * RETURNS: Promise<T> - typed JSON content.
 */
async function readJson<T>(filePath: string): Promise<T> {
  const content = await readFile(filePath, "utf8");
  return JSON.parse(content) as T;
}

/**
 * WHAT:    Complete an interrupted normal-user provisioning transaction.
 * HOW:     Merge the journal record into primary files without replacing existing records, then remove the journal.
 */
async function recoverUserProvisioningUnlocked(): Promise<void> {
  let rawTransaction: unknown;
  try {
    rawTransaction = await readJson<unknown>(USER_PROVISIONING_FILE);
  } catch (error) {
    if (isEnoentError(error)) {
      return;
    }
    throw error;
  }

  if (rawTransaction === null || typeof rawTransaction !== "object" || Array.isArray(rawTransaction)) {
    throw new Error("Invalid user provisioning journal.");
  }

  const transactionRecord = rawTransaction as Record<string, unknown>;
  const rawUser = transactionRecord.user;
  const candidateDashboard = withSearchSettingsDefaults(transactionRecord.dashboard);
  if (
    rawUser === null ||
    typeof rawUser !== "object" ||
    Array.isArray(rawUser) ||
    typeof (rawUser as Record<string, unknown>).username !== "string" ||
    !(rawUser as Record<string, unknown>).username ||
    !isDashboardConfig(candidateDashboard)
  ) {
    throw new Error("Invalid user provisioning journal.");
  }

  const transaction = {
    user: rawUser as UserRecord,
    dashboard: normalizeDashboardConfig(candidateDashboard)
  } as UserProvisioningTransaction;
  const users = await readJson<UserRecord[]>(USERS_FILE);
  const dashboards = await readJson<Record<string, DashboardConfig>>(DASHBOARDS_FILE);
  const hasUser = users.some((user) => user.username.toLowerCase() === transaction.user.username.toLowerCase());
  const hasDashboard = Object.prototype.hasOwnProperty.call(dashboards, transaction.user.username);

  if (!hasDashboard) {
    await writeJsonAtomic(DASHBOARDS_FILE, { ...dashboards, [transaction.user.username]: transaction.dashboard });
  }

  if (!hasUser) {
    await writeJsonAtomic(USERS_FILE, [...users, transaction.user]);
  }

  await unlink(USER_PROVISIONING_FILE);
}

/**
 * WHAT:    Ensure the hidden storage files exist before the app reads them.
 * WHY:     Routes and pages should be able to assume a usable persisted state exists.
 * HOW:     Create the data directory and seed missing user/config files on first run.
 * PARAMS:  none
 * RETURNS: Promise<void> - resolves after the storage layout is initialized.
 */
async function ensureSeedDataUnlocked(): Promise<void> {
  await mkdir(DATA_DIR, { recursive: true });
  await recoverUserProvisioningUnlocked();

  let users = createDefaultUsers();
  let shouldWriteUsers = false;

  try {
    users = (await readJson<Partial<UserRecord>[]>(USERS_FILE)).map((user, index) => normalizeUser(user, index));
    shouldWriteUsers = users.some((user) => user.role !== ((user.username === "admin" ? "admin" : "user") as UserRole));
  } catch (error) {
    if (!isEnoentError(error)) {
      throw error;
    }
    shouldWriteUsers = true;
  }

  if (!users.some((user) => user.role === "admin")) {
    users = [normalizeUser({ username: "admin", passwordHash: hashPassword("pass"), role: "admin" }, 0), ...users];
    shouldWriteUsers = true;
  }

  if (shouldWriteUsers) {
    await writeJsonAtomic(USERS_FILE, users);
  }

  let dashboards: Record<string, DashboardConfig> | null = null;
  try {
    const rawDashboards = await readJson<Record<string, DashboardConfig>>(DASHBOARDS_FILE);
    dashboards = Object.fromEntries(
      Object.entries(rawDashboards).map(([username, dashboard]) => [username, normalizeDashboardConfig(dashboard)])
    );
  } catch (error) {
    if (!isEnoentError(error)) {
      throw error;
    }
    dashboards = null;
  }

  if (!dashboards) {
    let adminDashboard = createDefaultAdminDashboard();

    try {
      adminDashboard = normalizeDashboardConfig(await readJson<DashboardConfig>(LEGACY_CONFIG_FILE));
    } catch (error) {
      if (!isEnoentError(error)) {
        throw error;
      }
      adminDashboard = createDefaultAdminDashboard();
    }

    dashboards = { admin: adminDashboard };
  }

  let shouldWriteDashboards = false;
  for (const user of users) {
    if (!dashboards[user.username]) {
      dashboards[user.username] = user.role === "admin" ? createDefaultAdminDashboard() : createEmptyDashboard(user.username);
      shouldWriteDashboards = true;
    }
  }

  const normalizedDashboards = Object.fromEntries(
    Object.entries(dashboards).map(([username, dashboard]) => [username, normalizeDashboardConfig(dashboard)])
  );

  if (shouldWriteDashboards || !(await fileExists(DASHBOARDS_FILE))) {
    await writeJsonAtomic(DASHBOARDS_FILE, normalizedDashboards);
  }
}

export async function ensureSeedData(): Promise<void> {
  await withStorageQueue(() => ensureSeedDataUnlocked());
}

/**
 * WHAT:    Check whether a file exists.
 * WHY:     Seed logic needs to know whether to write migrated dashboard state.
 * HOW:     Attempt to read the file metadata via a normal file read path.
 * PARAMS:  filePath: string - file to test.
 * RETURNS: Promise<boolean> - true when the file exists.
 */
async function fileExists(filePath: string): Promise<boolean> {
  try {
    await readFile(filePath, "utf8");
    return true;
  } catch (error) {
    if (!isEnoentError(error)) {
      throw error;
    }
    return false;
  }
}

function isEnoentError(error: unknown): error is NodeJS.ErrnoException {
  return error instanceof Error && (error as NodeJS.ErrnoException).code === "ENOENT";
}

/**
 * WHAT:    Load the complete persisted application state.
 * WHY:     Server pages and API routes often need both users and dashboard config together.
 * HOW:     Ensure seed files exist, then read each JSON file and package the result.
 * PARAMS:  none
 * RETURNS: Promise<PersistedState> - the current persisted users and dashboard config.
 */
async function readPersistedStateUnlocked(): Promise<PersistedState> {
  await ensureSeedDataUnlocked();
  const [users, dashboards] = await Promise.all([
    readJson<UserRecord[]>(USERS_FILE),
    readJson<Record<string, DashboardConfig>>(DASHBOARDS_FILE)
  ]);

  return {
    users: users.map((user, index) => normalizeUser(user, index)),
    dashboards: Object.fromEntries(
      Object.entries(dashboards).map(([username, dashboard]) => [username, normalizeDashboardConfig(dashboard)])
    )
  };
}

export async function readPersistedState(): Promise<PersistedState> {
  return withStorageQueue(() => readPersistedStateUnlocked());
}

/**
 * WHAT:    Return the current dashboard configuration only.
 * WHY:     Most rendering code needs dashboard settings without user records.
 * HOW:     Read the persisted state and select the config section.
 * PARAMS:  none
 * RETURNS: Promise<DashboardConfig> - active dashboard configuration.
 */
export async function readDashboardConfig(username: string): Promise<DashboardConfig> {
  const { dashboards, users } = await readPersistedState();
  return dashboards[username] ?? createEmptyDashboard(users.find((user) => user.username === username)?.username ?? username);
}

/**
 * WHAT:    Save a new dashboard configuration to disk.
 * WHY:     The admin editor must persist user-driven dashboard changes.
 * HOW:     Normalize section and tile order indexes before atomically writing the config file.
 * PARAMS:  payload: SaveConfigPayload - full dashboard configuration from the editor.
 *          options: SaveDashboardOptions | undefined - optional save-time enrichments.
 * RETURNS: Promise<DashboardConfig> - the normalized persisted configuration.
 */
export async function saveDashboardConfig(username: string, payload: SaveConfigPayload, options?: SaveDashboardOptions): Promise<DashboardConfig> {
  return withStorageQueue(async () => {
    const state = await readPersistedStateUnlocked();
    const normalized = normalizeAndOrderDashboard(payload);
    const enriched = options?.resolveTileFaviconId ? await enrichTileFavicon(normalized, options.resolveTileFaviconId) : normalized;
    const dashboards = { ...state.dashboards, [username]: enriched };

    await writeJsonAtomic(DASHBOARDS_FILE, dashboards);
    return enriched;
  });
}

/**
 * WHAT:    Resolve and persist favicon metadata for one saved tile.
 * WHY:     Tile saves should update the stored favicon URL without requiring a second persistence request.
 * HOW:     Find the target tile, compute its effective icon mode from section defaults, and best-effort resolve a favicon URL.
 * PARAMS:  config: DashboardConfig - normalized dashboard config about to be persisted.
 *          tileId: string - tile being saved from the modal.
 * RETURNS: Promise<DashboardConfig> - config with the tile favicon field updated when applicable.
 */
async function enrichTileFavicon(config: DashboardConfig, tileId: string): Promise<DashboardConfig> {
  const tile = config.tiles.find((candidate) => candidate.id === tileId);
  if (!tile) {
    return config;
  }

  const section = config.sections.find((candidate) => candidate.id === tile.sectionId);
  const effectiveIconType = tile.iconType ?? section?.defaultIconType ?? "library";
  let faviconUrl: string | undefined;

  if (effectiveIconType === "favicon") {
    try {
      faviconUrl = (await resolveFaviconUrl(tile.url)) ?? undefined;
    } catch {
      faviconUrl = undefined;
    }
  }

  return {
    ...config,
    tiles: config.tiles.map((candidate) => (candidate.id === tileId ? { ...candidate, faviconUrl } : candidate))
  };
}

/**
 * WHAT:    Create a new normal user and seed an empty dashboard.
 * WHY:     Admin users need a way to provision dashboard accounts from the UI.
 * HOW:     Validate uniqueness, append the new user, and create a dashboard entry keyed by username.
 * PARAMS:  username: string - desired login name.
 *          password: string - initial raw password.
 * RETURNS: Promise<UserRecord> - created user record.
 */
export async function createUser(username: string, password: string): Promise<UserRecord> {
  return withStorageQueue(async () => {
    const normalizedUsername = username.trim();
    if (!normalizedUsername) {
      throw new Error("Username is required.");
    }

    if (!password) {
      throw new Error("Password is required.");
    }

    const state = await readPersistedStateUnlocked();
    if (state.users.some((user) => user.username.toLowerCase() === normalizedUsername.toLowerCase())) {
      throw new Error("Username already exists.");
    }

    const user: UserRecord = {
      id: randomUUID(),
      username: normalizedUsername,
      passwordHash: hashPassword(password),
      role: "user",
      createdAt: new Date().toISOString()
    };

    const dashboard = createEmptyDashboard(user.username);
    await writeJsonAtomic(USER_PROVISIONING_FILE, { user, dashboard });
    await recoverUserProvisioningUnlocked();
    return user;
  });
}

/**
 * WHAT:    Change the admin account password.
 * WHY:     The seeded admin password should be replaceable from the application UI.
 * HOW:     Locate the admin user and update its stored password hash.
 * PARAMS:  nextPassword: string - replacement raw password.
 * RETURNS: Promise<void> - resolves after persisting the updated admin user.
 */
export async function updateAdminPassword(nextPassword: string): Promise<void> {
  return withStorageQueue(async () => {
    if (!nextPassword) {
      throw new Error("Password is required.");
    }

    const state = await readPersistedStateUnlocked();
    const nextUsers = state.users.map((user) =>
      user.role === "admin" ? { ...user, passwordHash: hashPassword(nextPassword) } : user
    );

    await writeJsonAtomic(USERS_FILE, nextUsers);
  });
}

/**
 * WHAT:    Normalize and reorder a full dashboard payload before persistence.
 * WHY:     Saved per-user dashboards still need stable section and tile ordering.
 * HOW:     Normalize the config, then rewrite order indexes according to section grouping.
 * PARAMS:  payload: SaveConfigPayload - dashboard payload to persist.
 * RETURNS: DashboardConfig - normalized and ordered dashboard.
 */
function normalizeAndOrderDashboard(payload: SaveConfigPayload): DashboardConfig {
  const source = normalizeDashboardConfig(payload);
  const normalizedSections = source.sections.map((section, index) => ({ ...section, order: index }));
  const normalizedTiles = packTilesBySection(
    normalizedSections.flatMap((section) =>
      source.tiles
        .filter((tile) => tile.sectionId === section.id)
        .sort((left, right) => left.order - right.order)
        .map((tile, index) => ({ ...tile, sectionId: section.id, order: index }))
    )
  );

  return {
    settings: source.settings,
    sections: normalizedSections,
    tiles: normalizedTiles
  };
}
