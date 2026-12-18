/*
WHAT:    URL normalization helpers for MiCasa tiles and icon lookup.
WHY:     Dashboard links may be entered as bare hostnames, absolute URLs, or local app paths and must resolve consistently.
HOW:     Preserve relative app paths, keep protocol-bearing URLs intact, and add `http://` to bare hostnames.
PARAMS:  none
RETURNS: none
*/

/**
 * WHAT:    Normalize a user-entered tile URL for browser navigation.
 * WHY:     Bare hostnames like `fb.com` should open externally instead of as relative dashboard paths.
 * HOW:     Keep existing absolute or relative URLs unchanged except for bare hostnames, which get `http://`.
 * PARAMS:  url: string - raw URL entered in the editor.
 * RETURNS: string - browser-ready URL.
 */
export function normalizeTileUrl(url: string): string {
  const trimmed = url.trim();
  if (!trimmed) {
    return trimmed;
  }

  if (trimmed.startsWith("/") || trimmed.startsWith("#") || trimmed.startsWith("?") || trimmed.startsWith("//")) {
    return trimmed;
  }

  if (/^[a-zA-Z][a-zA-Z\d+\-.]*:/.test(trimmed)) {
    return trimmed;
  }

  return `http://${trimmed}`;
}
