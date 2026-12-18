/*
WHAT:    Server-side favicon resolution helpers for external dashboard tiles.
WHY:     Many sites declare their real tab icon in HTML metadata instead of exposing it at `/favicon.ico`.
HOW:     Build candidate page URLs, fetch remote HTML, parse icon link tags, and fall back to the origin favicon path.
PARAMS:  none
RETURNS: none
*/

import { promises as dns } from "node:dns";
import { isIP } from "node:net";

import { normalizeTileUrl } from "@/lib/url";

const ICON_REL_PRIORITY = ["icon", "shortcut icon", "mask-icon", "apple-touch-icon"];
const MAX_REDIRECTS = 5;
const MAX_HTML_PAYLOAD_BYTES = 1_048_576;

/**
 * WHAT:    Read a quoted HTML attribute value from a tag string.
 * WHY:     Favicon link tags need lightweight parsing without adding a dependency.
 * HOW:     Match `name="..."` or `name='...'` patterns case-insensitively.
 * PARAMS:  tag: string - full HTML tag string.
 *          attributeName: string - attribute to extract.
 * RETURNS: string | null - decoded attribute value or null when absent.
 */
function getAttributeValue(tag: string, attributeName: string): string | null {
  const escapedName = attributeName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = tag.match(new RegExp(`${escapedName}\\s*=\\s*(["'])(.*?)\\1`, "i"));
  return match?.[2]?.trim() || null;
}

/**
 * WHAT:    Decode a small subset of HTML entities used in icon href values.
 * WHY:     HTML icon links may encode ampersands or quotes inside the URL.
 * HOW:     Replace the common named entities and numeric character references.
 * PARAMS:  value: string - raw HTML attribute value.
 * RETURNS: string - decoded attribute value.
 */
function decodeHtmlEntities(value: string): string {
  return value
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCharCode(Number(code)))
    .replace(/&#x([\da-f]+);/gi, (_, code: string) => String.fromCharCode(Number.parseInt(code, 16)));
}

/**
 * WHAT:    Determine whether a link relation describes an icon candidate.
 * WHY:     Pages may declare several link tags and only icon-like relations matter here.
 * HOW:     Normalize whitespace/case and compare against the allowed icon relation set.
 * PARAMS:  relValue: string - raw `rel` attribute value.
 * RETURNS: boolean - true when the relation should be considered for favicon use.
 */
function isIconRelation(relValue: string): boolean {
  const normalized = relValue.trim().toLowerCase().replace(/\s+/g, " ");
  return ICON_REL_PRIORITY.includes(normalized) || normalized.split(" ").includes("icon");
}

/**
 * WHAT:    Sort parsed icon links by preferred browser favicon relevance.
 * WHY:     Standard icon relations should win over broader or platform-specific fallbacks.
 * HOW:     Rank known relation values and keep document order for ties.
 * PARAMS:  relValue: string - normalized icon relation.
 * RETURNS: number - lower scores are preferred.
 */
function getRelationPriority(relValue: string): number {
  const normalized = relValue.trim().toLowerCase().replace(/\s+/g, " ");
  const exactIndex = ICON_REL_PRIORITY.indexOf(normalized);
  if (exactIndex >= 0) {
    return exactIndex;
  }

  return normalized.split(" ").includes("icon") ? ICON_REL_PRIORITY.length : ICON_REL_PRIORITY.length + 1;
}

/**
 * WHAT:    Parse HTML for declared favicon link URLs.
 * WHY:     Browser tabs often use icon metadata instead of the root favicon path.
 * HOW:     Scan `<link>` tags, keep icon-like `rel` values, and resolve their `href` attributes against the page URL.
 * PARAMS:  html: string - fetched page HTML.
 *          pageUrl: string - final page URL used as the base for relative icon links.
 * RETURNS: string[] - ordered absolute icon URLs.
 */
function extractIconUrls(html: string, pageUrl: string): string[] {
  const page = new URL(pageUrl);
  const matches = Array.from(html.matchAll(/<link\b[^>]*>/gi));
  const candidates = matches
    .map((match, index) => ({ index, tag: match[0] }))
    .map(({ index, tag }) => {
      const rel = getAttributeValue(tag, "rel");
      const href = getAttributeValue(tag, "href");
      if (!rel || !href || !isIconRelation(rel)) {
        return null;
      }

      try {
        return {
          index,
          priority: getRelationPriority(rel),
          url: new URL(decodeHtmlEntities(href), page).toString()
        };
      } catch {
        return null;
      }
    })
    .filter((candidate): candidate is { index: number; priority: number; url: string } => candidate !== null)
    .sort((left, right) => left.priority - right.priority || left.index - right.index);

  return Array.from(new Set(candidates.map((candidate) => candidate.url)));
}

/**
 * WHAT:    Build fetchable page candidates for a user-entered tile URL.
 * WHY:     Bare hostnames should prefer HTTPS while still retaining HTTP as a fallback.
 * HOW:     Preserve absolute URLs, reject local relative URLs, and expand bare hostnames into HTTPS then HTTP candidates.
 * PARAMS:  rawUrl: string - tile URL from the dashboard config.
 * RETURNS: string[] - candidate page URLs to inspect.
 */
function buildPageCandidates(rawUrl: string): string[] {
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.startsWith("/") || trimmed.startsWith("#") || trimmed.startsWith("?") || trimmed.startsWith("//")) {
    return [];
  }

  if (/^[a-zA-Z][a-zA-Z\d+\-.]*:/.test(trimmed)) {
    return [normalizeTileUrl(trimmed)];
  }

  return [`https://${trimmed}`, `http://${trimmed}`];
}

function parseIpv4Address(address: string): number[] | null {
  const parts = address.split(".");
  if (parts.length !== 4) {
    return null;
  }

  const octets = parts.map((part) => Number(part));
  return octets.every((octet, index) => parts[index] !== "" && Number.isInteger(octet) && octet >= 0 && octet <= 255)
    ? octets
    : null;
}

function parseIpv6Section(section: string): number[] | null {
  if (!section) {
    return [];
  }

  const groups = section.split(":");
  const values: number[] = [];
  for (const [index, group] of groups.entries()) {
    if (group.includes(".")) {
      if (index !== groups.length - 1) {
        return null;
      }

      const octets = parseIpv4Address(group);
      if (!octets) {
        return null;
      }

      values.push(octets[0] * 256 + octets[1], octets[2] * 256 + octets[3]);
      continue;
    }

    if (!/^[\da-f]{1,4}$/i.test(group)) {
      return null;
    }

    values.push(Number.parseInt(group, 16));
  }

  return values;
}

function parseIpv6Address(address: string): number[] | null {
  const sections = address.toLowerCase().split("::");
  if (sections.length > 2) {
    return null;
  }

  const left = parseIpv6Section(sections[0]);
  const right = sections.length === 2 ? parseIpv6Section(sections[1]) : [];
  if (!left || !right) {
    return null;
  }

  if (sections.length === 1) {
    return left.length === 8 ? left : null;
  }

  const missingGroups = 8 - left.length - right.length;
  return missingGroups > 0 ? [...left, ...Array.from({ length: missingGroups }, () => 0), ...right] : null;
}

function isNonPublicAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 4) {
    const octets = parseIpv4Address(address);
    if (!octets) {
      return true;
    }

    const [first, second, third] = octets;
    return (
      first === 0 ||
      first === 10 ||
      (first === 100 && second >= 64 && second <= 127) ||
      first === 127 ||
      (first === 169 && second === 254) ||
      (first === 172 && second >= 16 && second <= 31) ||
      (first === 192 && second === 0 && third === 0) ||
      (first === 192 && second === 0 && third === 2) ||
      (first === 192 && second === 168) ||
      (first === 198 && second >= 18 && second <= 19) ||
      (first === 198 && second === 51 && third === 100) ||
      (first === 203 && second === 0 && third === 113) ||
      first >= 224
    );
  }

  if (family === 6) {
    const groups = parseIpv6Address(address);
    if (!groups) {
      return true;
    }

    const isMapped = groups.slice(0, 5).every((group) => group === 0) && groups[5] === 0xffff;
    return (
      groups.every((group) => group === 0) ||
      (groups.slice(0, 7).every((group) => group === 0) && groups[7] === 1) ||
      isMapped ||
      (groups[0] & 0xfe00) === 0xfc00 ||
      (groups[0] & 0xffc0) === 0xfe80 ||
      (groups[0] & 0xff00) === 0xff00 ||
      (groups[0] === 0x2001 && groups[1] === 0x0db8)
    );
  }

  return true;
}

async function isValidFetchTarget(target: string): Promise<boolean> {
  let parsed: URL;
  try {
    parsed = new URL(target);
  } catch {
    return false;
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return false;
  }

  const hostname = parsed.hostname.startsWith("[") && parsed.hostname.endsWith("]")
    ? parsed.hostname.slice(1, -1)
    : parsed.hostname;
  const normalizedHostname = hostname.toLowerCase();
  if (!normalizedHostname || normalizedHostname === "localhost" || normalizedHostname.endsWith(".localhost")) {
    return false;
  }

  try {
    const addresses = await dns.lookup(hostname, { all: true });
    return addresses.length > 0 && addresses.every(({ address }) => !isNonPublicAddress(address));
  } catch {
    return false;
  }
}

async function readBoundedHtml(response: Response): Promise<string | null> {
  const body = response.body;
  if (!body) {
    return "";
  }

  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  try {
    while (true) {
      const result = await reader.read();
      if (result.done) {
        break;
      }

      totalBytes += result.value.byteLength;
      if (totalBytes > MAX_HTML_PAYLOAD_BYTES) {
        await reader.cancel();
        return null;
      }

      chunks.push(result.value);
    }
  } finally {
    reader.releaseLock();
  }

  const bytes = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }

  return new TextDecoder().decode(bytes);
}

/**
 * WHAT:    Resolve the best favicon URL for an external dashboard tile.
 * WHY:     Favicon rendering should follow declared site metadata when possible.
 * HOW:     Fetch candidate page URLs, parse icon links from HTML, and fall back to the origin root favicon path.
 * PARAMS:  rawUrl: string - tile URL entered by the user.
 * RETURNS: Promise<string | null> - resolved favicon URL or null when no external favicon should be attempted.
 */
export async function resolveFaviconUrl(rawUrl: string): Promise<string | null> {
  const candidates = buildPageCandidates(rawUrl);

  for (const candidate of candidates) {
    try {
      const signal = AbortSignal.timeout(4000);
      let currentUrl = candidate;
      let redirectCount = 0;

      if (!(await isValidFetchTarget(currentUrl))) {
        continue;
      }

      while (true) {
        const response = await fetch(currentUrl, {
          headers: {
            Accept: "text/html,application/xhtml+xml",
            "User-Agent": "MiCasa/1.0.0 favicon resolver"
          },
          signal,
          redirect: "manual"
        });

        if ([301, 302, 303, 307, 308].includes(response.status)) {
          await response.body?.cancel();
          if (redirectCount >= MAX_REDIRECTS) {
            break;
          }

          const location = response.headers.get("location");
          if (!location) {
            break;
          }

          let nextUrl: string;
          try {
            nextUrl = new URL(location, currentUrl).toString();
          } catch {
            break;
          }

          if (!(await isValidFetchTarget(nextUrl))) {
            break;
          }

          currentUrl = nextUrl;
          redirectCount += 1;
          continue;
        }

        const contentType = response.headers.get("content-type") || "";

        if (response.ok && contentType.toLowerCase().includes("text/html")) {
          const declaredLength = response.headers.get("content-length");
          const declaredBytes = declaredLength === null ? null : Number(declaredLength);
          if (declaredBytes !== null && Number.isFinite(declaredBytes) && declaredBytes > MAX_HTML_PAYLOAD_BYTES) {
            return null;
          }

          const html = await readBoundedHtml(response);
          if (html === null) {
            return null;
          }

          const iconUrls = extractIconUrls(html, currentUrl);
          if (iconUrls.length > 0) {
            return iconUrls[0];
          }
        }

        return new URL("/favicon.ico", currentUrl).toString();
      }
    } catch {
      continue;
    }
  }

  return null;
}
