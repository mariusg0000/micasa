/*
WHAT:    Node test-runner coverage for search-engine settings and URL construction.
WHY:     The search bar depends on default selection, blank-query handling, and injection-safe encoding.
HOW:     Exercise the pure search module with `node:test`, asserting catalog integrity, normalization defaults, and encoded navigation targets.
PARAMS:  none
RETURNS: none
*/
import test from "node:test";
import assert from "node:assert/strict";

import {
  DEFAULT_SEARCH_BAR_ENABLED,
  DEFAULT_SEARCH_ENGINE_ID,
  buildSearchUrl,
  isSearchEngineId,
  normalizeSearchBarEnabled,
  normalizeSearchEngineId,
  resolveSearchEngine,
  searchEngineCatalog,
  searchEngineIds,
  withSearchSettingsDefaults
} from "./search.ts";

test("default engine is Google Romania with a google.ro search URL", () => {
  assert.equal(DEFAULT_SEARCH_ENGINE_ID, "google-ro");
  assert.equal(resolveSearchEngine(undefined).id, "google-ro");
  assert.equal(resolveSearchEngine(undefined).searchUrl, "https://www.google.ro/search");
});

test("catalog is non-empty, unique, HTTPS, and contains the default", () => {
  assert.ok(searchEngineCatalog.length > 0);
  assert.equal(new Set(searchEngineIds).size, searchEngineIds.length);
  assert.ok(searchEngineIds.includes(DEFAULT_SEARCH_ENGINE_ID));

  for (const engine of searchEngineCatalog) {
    assert.equal(new URL(engine.searchUrl).protocol, "https:");
    assert.ok(engine.label.length > 0);
    assert.ok(engine.queryParam.length > 0);
  }
});

test("known engine ids are recognized and preserved", () => {
  for (const engineId of searchEngineIds) {
    assert.equal(isSearchEngineId(engineId), true);
    assert.equal(normalizeSearchEngineId(engineId), engineId);
  }
});

test("unknown or unsafe engine ids fall back to the default", () => {
  for (const value of ["", "unknown", "javascript:alert(1)", "https://evil.example", 42, null, undefined, {}]) {
    assert.equal(normalizeSearchEngineId(value), DEFAULT_SEARCH_ENGINE_ID);
  }
});

test("blank queries produce no navigation target", () => {
  assert.equal(buildSearchUrl("google-ro", ""), null);
  assert.equal(buildSearchUrl("google-ro", "   "), null);
});

test("queries are encoded and kept on the selected engine host", () => {
  const url = buildSearchUrl("google-ro", "hello world & ?=#");
  assert.ok(url);
  const parsed = new URL(url);
  assert.equal(parsed.protocol, "https:");
  assert.equal(parsed.host, "www.google.ro");
  assert.equal(parsed.pathname, "/search");
  assert.equal(parsed.searchParams.get("q"), "hello world & ?=#");
});

test("hostile query input cannot escape the engine host", () => {
  const url = buildSearchUrl("google-ro", "x&q=evil https://evil.example/");
  assert.ok(url);
  const parsed = new URL(url);
  assert.equal(parsed.host, "www.google.ro");
  assert.equal(parsed.searchParams.get("q"), "x&q=evil https://evil.example/");
});

test("each engine uses its own query parameter", () => {
  assert.equal(new URL(buildSearchUrl("startpage", "mi casa") as string).searchParams.get("query"), "mi casa");
  assert.equal(new URL(buildSearchUrl("duckduckgo", "mi casa") as string).searchParams.get("q"), "mi casa");
});

test("search-bar visibility defaults to enabled and preserves booleans", () => {
  assert.equal(normalizeSearchBarEnabled(undefined), true);
  assert.equal(normalizeSearchBarEnabled("yes"), true);
  assert.equal(normalizeSearchBarEnabled(true), true);
  assert.equal(normalizeSearchBarEnabled(false), false);
});

test("legacy dashboard settings gain native search defaults without losing other fields", () => {
  const legacy = {
    settings: { appTitle: "Old", tagline: "Legacy", themeMode: "midnight", accentColor: "#000000", panelOpacity: 50 },
    sections: [],
    tiles: []
  };

  const patched = withSearchSettingsDefaults(legacy) as { settings: Record<string, unknown> };
  assert.equal(patched.settings.searchBarEnabled, DEFAULT_SEARCH_BAR_ENABLED);
  assert.equal(patched.settings.searchEngine, DEFAULT_SEARCH_ENGINE_ID);
  assert.equal(patched.settings.appTitle, "Old");
  assert.equal(patched.settings.panelOpacity, 50);
});

test("stored search settings win over defaults", () => {
  const stored = {
    settings: { appTitle: "New", searchBarEnabled: false, searchEngine: "bing" },
    sections: [],
    tiles: []
  };

  const patched = withSearchSettingsDefaults(stored) as { settings: Record<string, unknown> };
  assert.equal(patched.settings.searchBarEnabled, false);
  assert.equal(patched.settings.searchEngine, "bing");
});

test("invalid stored search values are preserved for strict validation to reject", () => {
  const invalid = {
    settings: { searchBarEnabled: "yes", searchEngine: "javascript:alert(1)" },
    sections: [],
    tiles: []
  };

  const patched = withSearchSettingsDefaults(invalid) as { settings: Record<string, unknown> };
  assert.equal(patched.settings.searchBarEnabled, "yes");
  assert.equal(patched.settings.searchEngine, "javascript:alert(1)");
});

test("withSearchSettingsDefaults passes through values without settings and does not mutate input", () => {
  assert.equal(withSearchSettingsDefaults(null), null);
  assert.equal(withSearchSettingsDefaults("not-a-dashboard"), "not-a-dashboard");
  assert.deepEqual(withSearchSettingsDefaults({ sections: [], tiles: [] }), { sections: [], tiles: [] });

  const original = { settings: { appTitle: "Keep" } };
  withSearchSettingsDefaults(original);
  assert.deepEqual(original, { settings: { appTitle: "Keep" } });
});
