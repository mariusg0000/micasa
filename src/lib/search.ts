/*
WHAT:    Predefined search-engine catalog and safe search-URL construction for the dashboard search bar.
WHY:     User settings may only target vetted engines, and queries must never be able to inject arbitrary navigation targets.
HOW:     Declare a fixed engine-id union with a small catalog of HTTPS search endpoints, normalize unknown ids to the default, and encode queries through `URLSearchParams`.
PARAMS:  none
RETURNS: none
*/

export type SearchEngineId =
  | "google-ro"
  | "google"
  | "duckduckgo"
  | "bing"
  | "brave"
  | "startpage";

export type SearchEngineDefinition = {
  id: SearchEngineId;
  label: string;
  queryParam: string;
  searchUrl: string;
};

/**
 * Fixed, mainstream engines offered by the Settings selector. The order is the UI order and the first entry is the default.
 */
export const searchEngineCatalog: readonly SearchEngineDefinition[] = [
  { id: "google-ro", label: "Google Romania", queryParam: "q", searchUrl: "https://www.google.ro/search" },
  { id: "google", label: "Google", queryParam: "q", searchUrl: "https://www.google.com/search" },
  { id: "duckduckgo", label: "DuckDuckGo", queryParam: "q", searchUrl: "https://duckduckgo.com/" },
  { id: "bing", label: "Bing", queryParam: "q", searchUrl: "https://www.bing.com/search" },
  { id: "brave", label: "Brave Search", queryParam: "q", searchUrl: "https://search.brave.com/search" },
  { id: "startpage", label: "Startpage", queryParam: "query", searchUrl: "https://www.startpage.com/sp/search" }
];

export const DEFAULT_SEARCH_ENGINE_ID: SearchEngineId = "google-ro";

export const DEFAULT_SEARCH_BAR_ENABLED = true;

export const searchEngineIds: readonly SearchEngineId[] = searchEngineCatalog.map((engine) => engine.id);

/**
 * WHAT:    Test whether a value names a supported search engine.
 * HOW:     Match the value against the catalog's stable engine ids.
 */
export function isSearchEngineId(value: unknown): value is SearchEngineId {
  return typeof value === "string" && searchEngineIds.includes(value as SearchEngineId);
}

/**
 * WHAT:    Coerce persisted engine settings into a supported engine id.
 * WHY:     Older or hand-edited settings must not be able to select an unknown or unsafe target.
 * HOW:     Return the stored id when supported, otherwise the default engine.
 */
export function normalizeSearchEngineId(value: unknown): SearchEngineId {
  return isSearchEngineId(value) ? value : DEFAULT_SEARCH_ENGINE_ID;
}

/**
 * WHAT:    Resolve a stored engine id to its catalog definition.
 * HOW:     Look up the normalized id and fall back to the default definition.
 */
export function resolveSearchEngine(value: unknown): SearchEngineDefinition {
  const engineId = normalizeSearchEngineId(value);
  return searchEngineCatalog.find((engine) => engine.id === engineId) ?? searchEngineCatalog[0];
}

/**
 * WHAT:    Coerce persisted search-bar visibility into a boolean.
 * WHY:     Existing dashboards have no such setting and should show the bar by default.
 * HOW:     Preserve boolean settings and default anything else to enabled.
 */
export function normalizeSearchBarEnabled(value: unknown): boolean {
  return typeof value === "boolean" ? value : DEFAULT_SEARCH_BAR_ENABLED;
}

/**
 * WHAT:    Fill missing search settings on a dashboard-shaped value without altering any other field.
 * WHY:     Dashboards and provisioning journals written before the search bar existed lack the two search settings and must still pass strict validation after upgrade.
 * HOW:     Shallow-copy the input and merge search defaults beneath its existing settings, so stored values win and stay subject to validation.
 * PARAMS:  dashboard: unknown - parsed dashboard-like value.
 * RETURNS: unknown - copy with defaulted search settings, or the input when it is not a settings-bearing object.
 */
export function withSearchSettingsDefaults(dashboard: unknown): unknown {
  if (typeof dashboard !== "object" || dashboard === null || Array.isArray(dashboard)) {
    return dashboard;
  }

  const settings = (dashboard as { settings?: unknown }).settings;
  if (typeof settings !== "object" || settings === null || Array.isArray(settings)) {
    return dashboard;
  }

  return {
    ...(dashboard as Record<string, unknown>),
    settings: {
      searchBarEnabled: DEFAULT_SEARCH_BAR_ENABLED,
      searchEngine: DEFAULT_SEARCH_ENGINE_ID,
      ...(settings as Record<string, unknown>)
    }
  };
}

/**
 * WHAT:    Build the destination URL for a search query.
 * WHY:     Submitting the bar must navigate only to the selected engine with a safely encoded query.
 * HOW:     Resolve the engine, reject blank queries, then set the engine's query parameter through `URLSearchParams` so the host and path stay fixed.
 * PARAMS:  engineId: string - stored engine id, normalized internally.
 *          query: string - raw user query.
 * RETURNS: string | null - absolute search URL, or null for a blank query.
 */
export function buildSearchUrl(engineId: string, query: string): string | null {
  const trimmedQuery = query.trim();
  if (!trimmedQuery) {
    return null;
  }

  const engine = resolveSearchEngine(engineId);
  const url = new URL(engine.searchUrl);
  url.searchParams.set(engine.queryParam, trimmedQuery);
  return url.toString();
}
