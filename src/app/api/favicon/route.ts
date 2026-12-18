/*
WHAT:    Authenticated favicon resolver API for dashboard tiles.
WHY:     Tile saves need a server-side path to discover remote favicons without cross-origin browser HTML fetching.
HOW:     Require a signed-in user, resolve the best external favicon server-side, and return the URL as JSON for persistence.
PARAMS:  none
RETURNS: Promise<Response> - JSON response containing a resolved favicon URL or an error response.
*/

import { NextResponse } from "next/server";

import { getSessionAccount } from "@/lib/auth";
import { resolveFaviconUrl } from "@/lib/favicon";

/**
 * WHAT:    Resolve and return a tile favicon URL.
 * WHY:     Tile saves should persist a favicon URL instead of resolving favicons during page render.
 * HOW:     Enforce authentication, resolve the favicon URL from the remote page, and return it in JSON.
 * PARAMS:  request: Request - current request containing the tile URL search parameter.
 * RETURNS: Promise<NextResponse> - JSON payload containing the favicon URL, plus auth or input errors.
 */
export async function GET(request: Request): Promise<NextResponse> {
  const account = await getSessionAccount();
  if (!account) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  const requestUrl = new URL(request.url);
  const targetUrl = requestUrl.searchParams.get("url")?.trim();
  if (!targetUrl) {
    return NextResponse.json({ error: "Missing url." }, { status: 400 });
  }

  const faviconUrl = await resolveFaviconUrl(targetUrl);
  return NextResponse.json({ faviconUrl }, {
    headers: {
      "Cache-Control": "private, max-age=3600"
    }
  });
}
