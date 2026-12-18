# Dashboard Model, Resolution, and Tile Presentation

## Scope

Section-ordered, tile-based dashboard configuration. Sections carry defaults for visibility, opening, icon, size, variant, colors, and text sizes; tiles carry required content and optional overrides for those values, plus persisted favicon and grid coordinates. Covers normalization, inheritance/resolution, deterministic packing, URL normalization, icon presentation, and layout presentation. Excludes dashboard persistence and authenticated save mechanics, favicon discovery, and direct tile drag placement (see [Homepage grid placement](grid-placement.md)).

## Requirements

### [X] Configuration normalization and legacy defaults

`normalizeDashboardConfig` normalizes sections first, then tiles. Missing section values receive deterministic IDs, titles, descriptions, order, and current section defaults. Missing tile structural values receive generated IDs, section association, `New tile`, empty description, `http://localhost`, and size-derived spans. Tiles naming an unknown section are excluded, not attached implicitly to the first section; tiles omitting `sectionId` use the first section as fallback parent. Coordinates are rounded with starts bounded below at 1. Column spans are bounded to 2–12 and row spans to 1–8.

Sources: src/lib/dashboard.ts (normalizeDashboardConfig, normalizeSection, normalizeTile, clampSpan), src/lib/types.ts (SectionRecord, TileRecord, DashboardConfig)

### [X] Deterministic packing of positioned and unpositioned tiles

Explicit positions are retained only when they fit within the 12-column width and do not overlap. Remaining tiles are placed by scanning rows top-to-bottom and columns left-to-right. Packed tiles are ordered by row, column, then prior order, and order indexes are rewritten per section. Packing leaves no overlapping tiles and no tile outside the 12-column width.

Rationale: Valid explicit coordinates are preserved, while missing or conflicting legacy positions are repaired deterministically instead of dropped.

Sources: src/lib/dashboard.ts (packTilesBySection, packSectionTiles, findNextSlot)

### [X] Tile resolution against section defaults

`buildDashboardSections` normalizes again, sorts sections and their tiles by `order`, and resolves each tile against its parent section. `resolveTile` applies tile overrides before section defaults for open behavior, icon type/value, size, variant, colors, and title/description font sizes, and always returns concrete starts, spans, and effective values. Renderers consume resolved values rather than branching on missing section defaults. Size presets: `small` 3×2, `medium` 4×3, `wide` 6×3, `tall` 4×4, `hero` 8×4 (columns×rows).

Sources: src/lib/dashboard.ts (buildDashboardSections, resolveTile, sizeSpanMap), src/lib/types.ts (ResolvedTileRecord)

### [X] Direct tile placement in edit mode

Homepage tile movement uses pointer-based direct grid placement, not dnd-kit drop targets or section repacking on drop. A valid drop validates with `canPlaceTile` and commits through `placeTile`, changing only the active tile's section and start coordinates; occupied, outside-grid, and canceled drops are no-ops. Normalization preserves valid explicit coordinates. dnd-kit remains in use for section reordering only. Drag semantics are specified in [Homepage grid placement](grid-placement.md).

Rationale: The displayed snapped target must match the saved position without moving other tiles; order-based repacking could place a dropped tile away from the indicated destination.

Sources: src/lib/grid-placement.ts (canPlaceTile, placeTile), src/components/home/homepage.tsx (startGridTileDrag, SortableTileGrid)

### [X] Tile URL normalization and launch

Tile URLs are trimmed. Relative paths beginning `/`, `#`, `?`, or `//`, and strings with a protocol scheme, remain unchanged; a non-empty bare hostname receives `http://`. View-mode activation normalizes the URL, assigns `window.location.href` for same-tab behavior, and calls `window.open(url, "_blank", "noopener,noreferrer")` for new-tab behavior. Edit-mode cards do not launch destinations.

Sources: src/lib/url.ts (normalizeTileUrl), src/components/home/homepage.tsx (openTile)

### [X] Icon presentation and favicon fallback

`library` selects the stored key from `iconMap`, falling back to `house` for an unknown key. `favicon` uses the persisted `faviconUrl` as an unoptimized `next/image` only when present. Any other case, including `none` or a missing favicon, renders the uppercase first character of the title, or `M` for an empty title. Rendering performs no favicon discovery; the tile Save flow supplies the tile identifier to the authenticated config-save boundary, where persistence may resolve and store the favicon in the same write.

Sources: src/components/ui/icon-renderer.tsx (IconRenderer), src/lib/icons.ts (iconCatalog, iconMap)

### [X] Layout presentation

The renderer maps resolved starts and spans to CSS Grid placement. The section grid has twelve columns with automatic rows based on `--tile-row-height`; at widths up to 640px it collapses to one column and forces section tiles to span the full column and three rows. Title and description text sizes come from the resolved font-size values; a tile description renders only when the tile has a description and spans more than one row. Favicon absence or failure reaches the title-initial fallback and is not a render-time blocking dependency.

Sources: src/app/globals.css (.section-grid), src/components/home/homepage.tsx (SortableTileCard, StaticTileCard, TileBody)

## Constraints

- Tile placement, resize spans, normalization, and deterministic packing are coupled: a placement or span-limit change must preserve non-overlapping in-grid results and valid explicit coordinates (see [Homepage viewer and editor](editor.md); placement semantics in [Homepage grid placement](grid-placement.md)).
