# Favicon external boundary

## Scope

Server-side favicon resolver for a tile's external icon URL, and its authenticated HTTP boundary. Covers candidate construction, fetch-target validation, bounded fetching and redirects, HTML icon selection, fallback and failure semantics, and API response contract. Excludes homepage tile-save orchestration and dashboard persistence mechanics.

## Requirements

### [X] Candidate construction
Description: Resolver trims supplied value. Empty values and local or relative forms beginning with `/`, `#`, `?`, or `//` produce no candidates and result `null`. Values with a URI scheme are normalized and tried once. Bare hostnames are tried as HTTPS first and HTTP second.
Acceptance: Local or relative forms produce no fetch and `null`. Scheme values produce one normalized candidate. Bare hostnames produce HTTPS candidate before HTTP candidate.
Sources: src/lib/favicon.ts (buildPageCandidates, resolveFaviconUrl); src/lib/url.ts (normalizeTileUrl)

### [X] Fetch-target validation (SSRF protection)
Description: Before fetching a candidate or redirect target, resolver requires http or https scheme, rejects empty hostname and `localhost` or `*.localhost`, resolves hostname with DNS lookup for all addresses, and requires every resolved address to be public. Non-public addresses blocked in code include private, loopback, link-local, unspecified, carrier-grade NAT, benchmarking, documentation, multicast and other reserved ranges for IPv4, and unspecified, loopback, IPv4-mapped, unique-local, link-local, multicast and documentation ranges for IPv6. Invalid targets, DNS failures, and any non-public resolved address make target invalid.
Acceptance: Non-http(s) target, localhost form, unresolvable hostname, or hostname resolving to any non-public address is not fetched; resolver moves to next candidate.
Sources: src/lib/favicon.ts (isValidFetchTarget, isNonPublicAddress)

### [X] Manual redirect handling, maximum 5
Description: Fetch uses manual redirect handling. Responses with status 301, 302, 303, 307, or 308 are followed only when a `location` header is present, at most 5 redirects per candidate. Each redirect target is revalidated as a fetch target before following. Missing location, invalid redirect target, or exceeding maximum ends current candidate without root-favicon fallback.
Acceptance: Automatic redirect following never occurs. A 6th redirect is not followed. Redirect to invalid or non-public target is not followed.
Sources: src/lib/favicon.ts (resolveFaviconUrl)

### [X] Timeout 4000 ms per candidate
Description: Each candidate fetch sequence uses one 4000 ms abort timeout, created per candidate and shared across its redirect hops. Timeout aborts candidate.
Acceptance: Fetch sequence for a candidate does not run beyond 4000 ms timeout signal; timed-out candidate falls through to next candidate handling. Requests send `Accept: text/html,application/xhtml+xml` and user-agent `MiCasa/1.0 favicon resolver`.
Sources: src/lib/favicon.ts (resolveFaviconUrl)

### [X] HTML payload cap 1 MiB returns null
Description: For successful `text/html` responses, HTML payload is capped at 1 MiB (1048576 bytes). Declared content-length above cap returns `null` immediately. Streamed body exceeding cap during read also returns `null` immediately. Oversize does not try next candidate and does not return root-favicon fallback.
Acceptance: HTML response over 1 MiB by header or by streamed bytes yields `null` result.
Sources: src/lib/favicon.ts (resolveFaviconUrl, readBoundedHtml)

### [X] Declared icon selection and priority
Description: Successful HTML is parsed for `<link>` tags with icon-like `rel`. Exact relations `icon`, `shortcut icon`, `mask-icon`, and `apple-touch-icon` take priority in that order; other relations containing `icon` token rank after exact relations. Relative and entity-encoded `href` values are resolved against final response URL, deduplicated, document order preserved within equal priority. First ranked icon URL returned.
Acceptance: Highest-priority declared icon URL is returned. Relative href resolves against final URL after redirects. Duplicate icon URLs returned once.
Sources: src/lib/favicon.ts (extractIconUrls, isIconRelation, getRelationPriority)

### [X] Fallback and failure semantics
Description: Non-HTML response, unsuccessful response, or HTML with no usable icon link returns final origin `/favicon.ico` URL immediately, with final URL being current URL after any followed redirects. Invalid fetch target moves to next candidate. Fetch or parsing exception is swallowed and next candidate tried. All candidates failing, or no candidates, returns `null`. Remote fetch errors are not exposed to API caller.
Acceptance: Reachable target without usable declared icon yields origin `/favicon.ico`. Unreachable or invalid targets yield next candidate, then `null` when none succeed.
Sources: src/lib/favicon.ts (resolveFaviconUrl)

### [X] Authenticated API contract and cache
Description: `GET /api/favicon?url=<target>` requires session account. Unauthenticated request returns `{ "error": "Unauthorized." }` with status 401. Missing or blank `url` returns `{ "error": "Missing url." }` with status 400. Otherwise returns `{ "faviconUrl": string | null }` with status 200 and `Cache-Control: private, max-age=3600`.
Acceptance: Unauthenticated caller cannot use endpoint as resolver. Blank url returns 400. Successful lookup response carries private cache header with max-age 3600.
Sources: src/app/api/favicon/route.ts (GET)

## Constraints

- Resolver is best-effort and server-side only; lookup is not performed merely because dashboard page renders.
- Fetch-target validation resolves hostname before fetch. Code does not pin fetch to validated address.
