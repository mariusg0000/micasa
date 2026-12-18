# Dashboard Search

## Scope

Compact top-of-dashboard web-search control submitting user queries to a fixed catalog of predefined HTTPS search engines. Covers the engine catalog and defaults, search-setting normalization and legacy defaulting, provisioning-journal recovery defaulting, safe query-to-URL construction, the Settings visibility toggle and engine selector, persistence through the app-settings save path, and accessibility. Excludes tile destination navigation, favicon resolution, and general dashboard persistence mechanics.

## Requirements

### [X] Fixed engine catalog and defaults

`searchEngineCatalog` is the fixed, ordered list of selectable engines, each an absolute HTTPS URL: Google Romania (`google-ro`, `https://www.google.ro/search`, parameter `q`), Google (`google`, `https://www.google.com/search`, `q`), DuckDuckGo (`duckduckgo`, `https://duckduckgo.com/`, `q`), Bing (`bing`, `https://www.bing.com/search`, `q`), Brave Search (`brave`, `https://search.brave.com/search`, `q`), and Startpage (`startpage`, `https://www.startpage.com/sp/search`, `query`). `DEFAULT_SEARCH_ENGINE_ID` is `google-ro` and `DEFAULT_SEARCH_BAR_ENABLED` is `true`. The catalog is the only source of navigation targets, so settings cannot introduce arbitrary engines.

Sources: src/lib/search.ts (searchEngineCatalog, DEFAULT_SEARCH_ENGINE_ID, DEFAULT_SEARCH_BAR_ENABLED), src/lib/search.test.ts

### [X] Search settings normalization and strict validation

`SettingsRecord` carries required `searchBarEnabled: boolean` and `searchEngine: SearchEngineId` fields. `normalizeSearchEngineId` returns the stored id when it is a catalog id and otherwise the default; `normalizeSearchBarEnabled` preserves booleans and defaults any other value to enabled. `normalizeDashboardConfig` applies these normalizers, filling `searchBarEnabled=true` and `searchEngine=google-ro` for configs that omit them. `isSettingsRecord` strictly requires a boolean and a valid catalog id, so malformed present values retained by journal-recovery defaulting are rejected rather than silently repaired. Both seeded dashboards include the two fields.

Sources: src/lib/search.ts (isSearchEngineId, normalizeSearchEngineId, normalizeSearchBarEnabled), src/lib/dashboard.ts (isSettingsRecord, normalizeDashboardConfig), src/lib/types.ts (SettingsRecord), src/lib/storage.ts (createDefaultAdminDashboard, createEmptyDashboard)

### [X] Provisioning-journal recovery defaulting

`withSearchSettingsDefaults` shallow-copies a dashboard-like object and merges the two search defaults beneath its existing `settings`, so stored values win and remain subject to strict validation; it does not mutate its input. Non-object inputs and inputs without an object `settings` pass through unchanged. `recoverUserProvisioningUnlocked` applies this helper to a journal dashboard, then runs the unchanged `isDashboardConfig` check and persists `normalizeDashboardConfig` of the accepted candidate. Journals with malformed settings or other invalid fields remain rejected.

Sources: src/lib/search.ts (withSearchSettingsDefaults), src/lib/storage.ts (recoverUserProvisioningUnlocked)

### [X] Safe query URL construction and submit navigation

`buildSearchUrl(engineId, query)` trims the query, returns `null` for a blank result, and otherwise resolves the stored or defaulted engine and sets its query parameter on the engine's fixed URL through `URLSearchParams`. The engine host and path stay fixed while the query is percent-encoded, so a query cannot change the destination host or inject a scheme. On submit, `SearchBar` prevents the default form action, ignores a `null` URL, and assigns the built URL to `window.location.assign`: a valid search navigates in the current tab and a blank submission does nothing.

Sources: src/lib/search.ts (buildSearchUrl, resolveSearchEngine), src/components/home/homepage.tsx (SearchBar), src/lib/search.test.ts

### [X] Settings visibility toggle, engine selector, and persistence

The app-settings modal holds a local draft of `SettingsRecord`. `saveAppSettings` merges it into the dashboard and posts the full config through the authenticated `/api/config` save path, which normalizes and returns the persisted settings. The search bar renders only when `searchBarEnabled` is true, so disabling the setting removes the bar from the UI. Settings use standard labeled checkbox and select controls.

Sources: src/components/home/homepage.tsx (saveAppSettings, SearchBar), src/lib/types.ts (SettingsRecord)

### [X] Accessibility and layout

`SearchBar` renders a `role="search"` form with an `aria-label` naming the active engine, an associated screen-reader-only label for the search input, and a labeled submit button. The bar is a compact, single-row, full-width element capped at `max-w-xl` near the top of the dashboard. Surrounding section layout and mobile grid collapse are unchanged.

Sources: src/components/home/homepage.tsx (SearchBar)

## Constraints

- Navigation targets originate only from the fixed HTTPS catalog; queries travel as encoded search parameters, never as host or path components. A blank query never navigates.
- Settings persist only through the existing app-settings save path.
- Verification limits: no browser/DOM integration test of the rendered bar or the save round trip, and no automated deployment test.
- Test counts are code-derived from the test files run by `npm test` (Node built-in test runner, per `package.json`): 16 tests total — 13 in `src/lib/search.test.ts` plus 3 in `src/lib/grid-placement.test.ts`.

Sources: package.json (test script), src/lib/search.test.ts, src/lib/grid-placement.test.ts
