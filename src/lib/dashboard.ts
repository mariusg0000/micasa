/*
WHAT:    Dashboard normalization and view helpers for MiCasa sections and tiles.
WHY:     The homepage editor needs stable defaults, inheritance, and sorted groupings across old and new saved configs.
HOW:     Normalize persisted records, resolve effective tile values from section defaults, and return ordered section groups.
PARAMS:  none
RETURNS: none
*/
import {
  type DashboardConfig,
  type IconType,
  type OpenBehavior,
  type ResolvedTileRecord,
  type SectionRecord,
  type SettingsRecord,
  type TileRecord,
  type TileFontSize,
  type TileSize,
  type TileVariant
} from "@/lib/types";
import { normalizeSearchBarEnabled, normalizeSearchEngineId, searchEngineIds } from "@/lib/search";

export type NormalizedDashboardSection = SectionRecord & {
  tiles: ResolvedTileRecord[];
};

const sizeSpanMap: Record<TileSize, { columnSpan: number; rowSpan: number }> = {
  hero: { columnSpan: 8, rowSpan: 4 },
  medium: { columnSpan: 4, rowSpan: 3 },
  small: { columnSpan: 3, rowSpan: 2 },
  tall: { columnSpan: 4, rowSpan: 4 },
  wide: { columnSpan: 6, rowSpan: 3 }
};

const MIN_COLUMN_SPAN = 2;
const MAX_COLUMN_SPAN = 12;
const MIN_ROW_SPAN = 1;
const MAX_ROW_SPAN = 8;
const MIN_COLUMN_START = 1;
const MIN_ROW_START = 1;

const themeModes = ["midnight", "aurora", "sunset"] as const;
const openBehaviors = ["same-tab", "new-tab"] as const;
const iconTypes = ["library", "favicon", "none"] as const;
const tileSizes = ["small", "medium", "wide", "tall", "hero"] as const;
const tileVariants = ["glass", "solid", "outline"] as const;
const tileFontSizes = ["xs", "sm", "base", "lg", "xl"] as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isEnumValue<T extends string>(value: unknown, values: readonly T[]): value is T {
  return typeof value === "string" && values.includes(value as T);
}

function isSettingsRecord(value: unknown): value is SettingsRecord {
  if (!isRecord(value)) {
    return false;
  }

  return (
    typeof value.appTitle === "string" &&
    typeof value.tagline === "string" &&
    isEnumValue(value.themeMode, themeModes) &&
    typeof value.accentColor === "string" &&
    isFiniteNumber(value.panelOpacity) &&
    typeof value.searchBarEnabled === "boolean" &&
    isEnumValue(value.searchEngine, searchEngineIds)
  );
}

function isSectionRecord(value: unknown): value is SectionRecord {
  if (!isRecord(value)) {
    return false;
  }

  return (
    typeof value.id === "string" &&
    typeof value.title === "string" &&
    typeof value.description === "string" &&
    isFiniteNumber(value.order) &&
    typeof value.showTitle === "boolean" &&
    typeof value.showDescription === "boolean" &&
    isEnumValue(value.defaultOpenBehavior, openBehaviors) &&
    isEnumValue(value.defaultIconType, iconTypes) &&
    typeof value.defaultIconValue === "string" &&
    isEnumValue(value.defaultSize, tileSizes) &&
    isEnumValue(value.defaultVariant, tileVariants) &&
    typeof value.defaultBackground === "string" &&
    typeof value.defaultTextColor === "string" &&
    typeof value.defaultAccentColor === "string" &&
    isEnumValue(value.defaultTitleFontSize, tileFontSizes) &&
    isEnumValue(value.defaultDescriptionFontSize, tileFontSizes)
  );
}

function isOptionalValue(value: unknown, validator: (value: unknown) => boolean): boolean {
  return value === undefined || validator(value);
}

function isTileRecord(value: unknown): value is TileRecord {
  if (!isRecord(value)) {
    return false;
  }

  return (
    typeof value.id === "string" &&
    typeof value.sectionId === "string" &&
    typeof value.title === "string" &&
    typeof value.description === "string" &&
    typeof value.url === "string" &&
    isFiniteNumber(value.order) &&
    isOptionalValue(value.openInNewTab, (field) => typeof field === "boolean") &&
    isOptionalValue(value.iconType, (field) => isEnumValue(field, iconTypes)) &&
    isOptionalValue(value.iconValue, (field) => typeof field === "string") &&
    isOptionalValue(value.faviconUrl, (field) => typeof field === "string") &&
    isOptionalValue(value.columnStart, isFiniteNumber) &&
    isOptionalValue(value.rowStart, isFiniteNumber) &&
    isOptionalValue(value.columnSpan, isFiniteNumber) &&
    isOptionalValue(value.rowSpan, isFiniteNumber) &&
    isOptionalValue(value.size, (field) => isEnumValue(field, tileSizes)) &&
    isOptionalValue(value.variant, (field) => isEnumValue(field, tileVariants)) &&
    isOptionalValue(value.background, (field) => typeof field === "string") &&
    isOptionalValue(value.textColor, (field) => typeof field === "string") &&
    isOptionalValue(value.accentColor, (field) => typeof field === "string") &&
    isOptionalValue(value.titleFontSize, (field) => isEnumValue(field, tileFontSizes)) &&
    isOptionalValue(value.descriptionFontSize, (field) => isEnumValue(field, tileFontSizes))
  );
}

/**
 * WHAT:    Check whether an unknown value is a complete dashboard configuration.
 * HOW:     Validate the required record, collection, field, enum, and finite-number shapes while ignoring extra fields.
 * PARAMS:  value: unknown - parsed or persisted dashboard data.
 * RETURNS: value is DashboardConfig - true only for a configuration matching the declared runtime contract.
 */
export function isDashboardConfig(value: unknown): value is DashboardConfig {
  if (!isRecord(value) || !isSettingsRecord(value.settings) || !Array.isArray(value.sections) || !Array.isArray(value.tiles)) {
    return false;
  }

  return value.sections.every(isSectionRecord) && value.tiles.every(isTileRecord);
}

const sectionDefaultTemplate = {
  defaultAccentColor: "#7c3aed",
  defaultBackground: "#10192f",
  defaultIconType: "library" as IconType,
  defaultIconValue: "house",
  defaultDescriptionFontSize: "xs" as TileFontSize,
  defaultOpenBehavior: "same-tab" as OpenBehavior,
  defaultSize: "medium" as TileSize,
  defaultTextColor: "#f8fafc",
  defaultTitleFontSize: "sm" as TileFontSize,
  defaultVariant: "glass" as TileVariant,
  showDescription: true,
  showTitle: true
};

/**
 * WHAT:    Normalize a section record from persisted data.
 * WHY:     Older saved configs do not contain section defaults or visibility flags.
 * HOW:     Merge persisted values onto the current section defaults template.
 * PARAMS:  section: Partial<SectionRecord> - saved section-like data.
 *          index: number - fallback order for the section.
 * RETURNS: SectionRecord - normalized section record.
 */
function normalizeSection(section: Partial<SectionRecord>, index: number): SectionRecord {
  return {
    id: section.id ?? `section-${index}`,
    title: section.title ?? `Section ${index + 1}`,
    description: section.description ?? "",
    order: typeof section.order === "number" ? section.order : index,
    ...sectionDefaultTemplate,
    ...section
  };
}

/**
 * WHAT:    Normalize a tile record from persisted data.
 * WHY:     Older saved configs stored all visual values directly on the tile.
 * HOW:     Preserve existing values as overrides while filling required structural fields.
 * PARAMS:  tile: Partial<TileRecord> - saved tile-like data.
 *          sectionId: string - fallback parent section id.
 *          index: number - fallback order for the tile.
 * RETURNS: TileRecord - normalized tile record with optional override fields.
 */
function normalizeTile(tile: Partial<TileRecord>, sectionId: string, index: number): TileRecord {
  const fallbackSpans = sizeSpanMap[tile.size ?? "medium"];

  return {
    id: tile.id ?? `tile-${sectionId}-${index}`,
    sectionId: tile.sectionId ?? sectionId,
    title: tile.title ?? "New tile",
    description: tile.description ?? "",
    url: tile.url ?? "http://localhost",
    openInNewTab: tile.openInNewTab,
    iconType: tile.iconType,
    iconValue: tile.iconValue,
    faviconUrl: tile.faviconUrl,
    columnStart: typeof tile.columnStart === "number" ? Math.max(MIN_COLUMN_START, Math.round(tile.columnStart)) : undefined,
    rowStart: typeof tile.rowStart === "number" ? Math.max(MIN_ROW_START, Math.round(tile.rowStart)) : undefined,
    columnSpan: clampSpan(tile.columnSpan, fallbackSpans.columnSpan, MIN_COLUMN_SPAN, MAX_COLUMN_SPAN),
    rowSpan: clampSpan(tile.rowSpan, fallbackSpans.rowSpan, MIN_ROW_SPAN, MAX_ROW_SPAN),
    size: tile.size,
    variant: tile.variant,
    background: tile.background,
    textColor: tile.textColor,
    accentColor: tile.accentColor,
    titleFontSize: tile.titleFontSize,
    descriptionFontSize: tile.descriptionFontSize,
    order: typeof tile.order === "number" ? tile.order : index
  };
}

/**
 * WHAT:    Normalize a tile span value.
 * WHY:     Saved dashboards may omit spans or contain out-of-range values.
 * HOW:     Fall back to a default span and clamp the final numeric value into supported grid limits.
 * PARAMS:  value: number | undefined - persisted span value.
 *          fallback: number - default span when missing or invalid.
 *          minimum: number - smallest allowed span.
 *          maximum: number - largest allowed span.
 * RETURNS: number - normalized span value.
 */
function clampSpan(value: number | undefined, fallback: number, minimum: number, maximum: number): number {
  if (typeof value !== "number" || Number.isNaN(value)) {
    return fallback;
  }

  return Math.max(minimum, Math.min(maximum, Math.round(value)));
}

/**
 * WHAT:    Normalize a full dashboard config.
 * WHY:     Saved JSON may come from older schema versions and still needs to render and save safely.
 * HOW:     Normalize sections first, then keep only tiles attached to known sections and normalize them.
 * PARAMS:  config: DashboardConfig - saved dashboard configuration.
 * RETURNS: DashboardConfig - normalized configuration matching the current schema.
 */
export function normalizeDashboardConfig(config: DashboardConfig): DashboardConfig {
  const rawConfig: Record<string, unknown> = isRecord(config) ? config : {};
  const rawSettings = isRecord(rawConfig.settings) ? rawConfig.settings : {};
  const settings: SettingsRecord = {
    appTitle: typeof rawSettings.appTitle === "string" ? rawSettings.appTitle : "MiCasa",
    tagline: typeof rawSettings.tagline === "string" ? rawSettings.tagline : "Your self-hosted launchpad.",
    themeMode: isEnumValue(rawSettings.themeMode, themeModes) ? rawSettings.themeMode : "midnight",
    accentColor: typeof rawSettings.accentColor === "string" ? rawSettings.accentColor : "#7c3aed",
    panelOpacity: isFiniteNumber(rawSettings.panelOpacity)
      ? Math.max(10, Math.min(100, Math.round(rawSettings.panelOpacity)))
      : 82,
    searchBarEnabled: normalizeSearchBarEnabled(rawSettings.searchBarEnabled),
    searchEngine: normalizeSearchEngineId(rawSettings.searchEngine)
  };
  const rawSections = Array.isArray(rawConfig.sections) ? rawConfig.sections.filter(isRecord) : [];
  const sections = rawSections.map((section, index) => normalizeSection(section as Partial<SectionRecord>, index));
  const sectionIds = new Set(sections.map((section) => section.id));
  const fallbackSectionId = sections[0]?.id ?? "default-section";
  const rawTiles = Array.isArray(rawConfig.tiles) ? rawConfig.tiles.filter(isRecord) : [];
  const tiles = packTilesBySection(
    rawTiles
      .filter((tile) => sectionIds.has((tile.sectionId as string | undefined) ?? fallbackSectionId))
      .map((tile, index) => normalizeTile(tile as Partial<TileRecord>, (tile.sectionId as string | undefined) ?? fallbackSectionId, index))
  );

  return {
    settings,
    sections,
    tiles
  };
}

/**
 * WHAT:    Resolve the effective open behavior for a tile.
 * WHY:     Tiles can inherit section defaults instead of storing duplicated settings.
 * HOW:     Use tile override first, then the section default behavior.
 * PARAMS:  section: SectionRecord - parent section defaults.
 *          tile: TileRecord - tile override values.
 * RETURNS: boolean - true when the tile should open in a new tab.
 */
function resolveOpenInNewTab(section: SectionRecord, tile: TileRecord): boolean {
  if (typeof tile.openInNewTab === "boolean") {
    return tile.openInNewTab;
  }

  return section.defaultOpenBehavior === "new-tab";
}

/**
 * WHAT:    Resolve the effective visual and behavior values for a tile.
 * WHY:     Rendering should not care whether a value came from a tile override or a section default.
 * HOW:     Merge tile overrides over the section defaults and coerce the full resolved tile shape.
 * PARAMS:  section: SectionRecord - parent section defaults.
 *          tile: TileRecord - tile override values.
 * RETURNS: ResolvedTileRecord - render-ready tile.
 */
export function resolveTile(section: SectionRecord, tile: TileRecord): ResolvedTileRecord {
  const fallbackLayout = sizeSpanMap[tile.size ?? section.defaultSize];

  return {
    ...tile,
    openInNewTab: resolveOpenInNewTab(section, tile),
    iconType: tile.iconType ?? section.defaultIconType,
    iconValue: tile.iconValue ?? section.defaultIconValue,
    columnStart: typeof tile.columnStart === "number" ? Math.max(MIN_COLUMN_START, Math.round(tile.columnStart)) : MIN_COLUMN_START,
    rowStart: typeof tile.rowStart === "number" ? Math.max(MIN_ROW_START, Math.round(tile.rowStart)) : MIN_ROW_START,
    columnSpan: clampSpan(tile.columnSpan, fallbackLayout.columnSpan, MIN_COLUMN_SPAN, MAX_COLUMN_SPAN),
    rowSpan: clampSpan(tile.rowSpan, fallbackLayout.rowSpan, MIN_ROW_SPAN, MAX_ROW_SPAN),
    size: tile.size ?? section.defaultSize,
    variant: tile.variant ?? section.defaultVariant,
    background: tile.background ?? section.defaultBackground,
    textColor: tile.textColor ?? section.defaultTextColor,
    accentColor: tile.accentColor ?? section.defaultAccentColor,
    titleFontSize: tile.titleFontSize ?? section.defaultTitleFontSize,
    descriptionFontSize: tile.descriptionFontSize ?? section.defaultDescriptionFontSize
  };
}

/**
 * WHAT:    Build ordered sections with resolved tiles.
 * WHY:     The homepage editor renders section-first layouts using inherited tile values.
 * HOW:     Sort sections and tiles by order, then resolve each tile against its parent section.
 * PARAMS:  config: DashboardConfig - normalized dashboard config.
 * RETURNS: NormalizedDashboardSection[] - ordered sections with render-ready tile arrays.
 */
export function buildDashboardSections(config: DashboardConfig): NormalizedDashboardSection[] {
  const normalized = normalizeDashboardConfig(config);
  const orderedSections = [...normalized.sections].sort((left, right) => left.order - right.order);

  return orderedSections.map((section) => ({
    ...section,
    tiles: normalized.tiles
      .filter((tile) => tile.sectionId === section.id)
      .sort((left, right) => left.order - right.order)
      .map((tile) => resolveTile(section, tile))
  }));
}

/**
 * WHAT:    Pack tiles into stable non-overlapping grid coordinates per section.
 * WHY:     Legacy dashboards and edited layouts both need safe saved positions.
 * HOW:     Place positioned tiles first, then fill any remaining tiles into the next available grid slots.
 * PARAMS:  tiles: TileRecord[] - normalized tiles across all sections.
 * RETURNS: TileRecord[] - tiles with concrete grid coordinates and stable order.
 */
export function packTilesBySection(tiles: TileRecord[]): TileRecord[] {
  const sectionIds = [...new Set(tiles.map((tile) => tile.sectionId))];

  return sectionIds.flatMap((sectionId) => {
    const scopedTiles = tiles
      .filter((tile) => tile.sectionId === sectionId)
      .sort((left, right) => left.order - right.order);

    return packSectionTiles(scopedTiles)
      .sort((left, right) => {
        const rowDelta = (left.rowStart ?? MIN_ROW_START) - (right.rowStart ?? MIN_ROW_START);
        if (rowDelta !== 0) {
          return rowDelta;
        }

        const columnDelta = (left.columnStart ?? MIN_COLUMN_START) - (right.columnStart ?? MIN_COLUMN_START);
        if (columnDelta !== 0) {
          return columnDelta;
        }

        return left.order - right.order;
      })
      .map((tile, index) => ({ ...tile, order: index }));
  });
}

/**
 * WHAT:    Pack one section's tiles into stable grid cells.
 * WHY:     Section-local editing must avoid tile overlap after move or resize operations.
 * HOW:     Reserve valid explicit positions first, then scan rows left-to-right for unplaced tiles.
 * PARAMS:  tiles: TileRecord[] - section tiles.
 * RETURNS: TileRecord[] - packed section tiles.
 */
function packSectionTiles(tiles: TileRecord[]): TileRecord[] {
  const occupancy = new Set<string>();
  const placed = new Map<string, TileRecord>();

  for (const tile of tiles) {
    if (typeof tile.columnStart !== "number" || typeof tile.rowStart !== "number") {
      continue;
    }

    const clampedColumnSpan = clampSpan(tile.columnSpan, sizeSpanMap[tile.size ?? "medium"].columnSpan, MIN_COLUMN_SPAN, MAX_COLUMN_SPAN);
    const clampedRowSpan = clampSpan(tile.rowSpan, sizeSpanMap[tile.size ?? "medium"].rowSpan, MIN_ROW_SPAN, MAX_ROW_SPAN);
    const clampedColumnStart = clampStart(tile.columnStart, clampedColumnSpan);
    const clampedRowStart = Math.max(MIN_ROW_START, Math.round(tile.rowStart));
    if (!canPlaceTile(occupancy, clampedColumnStart, clampedRowStart, clampedColumnSpan, clampedRowSpan)) {
      continue;
    }

    markTileArea(occupancy, clampedColumnStart, clampedRowStart, clampedColumnSpan, clampedRowSpan);
    placed.set(tile.id, { ...tile, columnStart: clampedColumnStart, rowStart: clampedRowStart, columnSpan: clampedColumnSpan, rowSpan: clampedRowSpan });
  }

  for (const tile of tiles) {
    if (placed.has(tile.id)) {
      continue;
    }

    const columnSpan = clampSpan(tile.columnSpan, sizeSpanMap[tile.size ?? "medium"].columnSpan, MIN_COLUMN_SPAN, MAX_COLUMN_SPAN);
    const rowSpan = clampSpan(tile.rowSpan, sizeSpanMap[tile.size ?? "medium"].rowSpan, MIN_ROW_SPAN, MAX_ROW_SPAN);
    const slot = findNextSlot(occupancy, columnSpan, rowSpan);
    markTileArea(occupancy, slot.columnStart, slot.rowStart, columnSpan, rowSpan);
    placed.set(tile.id, { ...tile, columnStart: slot.columnStart, rowStart: slot.rowStart, columnSpan, rowSpan });
  }

  return tiles.map((tile) => placed.get(tile.id) ?? tile);
}

/**
 * WHAT:    Find the next free area for a tile.
 * WHY:     Unpositioned or conflicting tiles need deterministic fallback placement.
 * HOW:     Scan rows top-to-bottom and columns left-to-right until a valid area is found.
 * PARAMS:  occupancy: Set<string> - occupied grid cells.
 *          columnSpan: number - tile width in cells.
 *          rowSpan: number - tile height in cells.
 * RETURNS: object - next available start position.
 */
function findNextSlot(occupancy: Set<string>, columnSpan: number, rowSpan: number): { columnStart: number; rowStart: number } {
  let rowStart = MIN_ROW_START;
  while (true) {
    for (let columnStart = MIN_COLUMN_START; columnStart <= MAX_COLUMN_SPAN - columnSpan + 1; columnStart += 1) {
      if (canPlaceTile(occupancy, columnStart, rowStart, columnSpan, rowSpan)) {
        return { columnStart, rowStart };
      }
    }

    rowStart += 1;
  }
}

/**
 * WHAT:    Check whether a tile fits into a candidate grid area.
 * WHY:     Drag, resize, and packing all need overlap-free placement checks.
 * HOW:     Test every cell inside the requested span and reject cells outside the grid width or already occupied.
 * PARAMS:  occupancy: Set<string> - occupied grid cells.
 *          columnStart: number - candidate start column.
 *          rowStart: number - candidate start row.
 *          columnSpan: number - width in cells.
 *          rowSpan: number - height in cells.
 * RETURNS: boolean - true when the area is available.
 */
function canPlaceTile(occupancy: Set<string>, columnStart: number, rowStart: number, columnSpan: number, rowSpan: number): boolean {
  if (columnStart < MIN_COLUMN_START || columnStart + columnSpan - 1 > MAX_COLUMN_SPAN || rowStart < MIN_ROW_START) {
    return false;
  }

  for (let row = rowStart; row < rowStart + rowSpan; row += 1) {
    for (let column = columnStart; column < columnStart + columnSpan; column += 1) {
      if (occupancy.has(`${column}:${row}`)) {
        return false;
      }
    }
  }

  return true;
}

/**
 * WHAT:    Mark a tile's occupied cells.
 * WHY:     Subsequent placement checks need to know which grid cells are taken.
 * HOW:     Insert each cell covered by the tile span into the occupancy set.
 * PARAMS:  occupancy: Set<string> - occupied grid cells.
 *          columnStart: number - tile start column.
 *          rowStart: number - tile start row.
 *          columnSpan: number - tile width.
 *          rowSpan: number - tile height.
 * RETURNS: void
 */
function markTileArea(occupancy: Set<string>, columnStart: number, rowStart: number, columnSpan: number, rowSpan: number): void {
  for (let row = rowStart; row < rowStart + rowSpan; row += 1) {
    for (let column = columnStart; column < columnStart + columnSpan; column += 1) {
      occupancy.add(`${column}:${row}`);
    }
  }
}

/**
 * WHAT:    Clamp a tile start column so the tile stays within the grid width.
 * WHY:     Drag and resize can otherwise push the right edge outside the 12-column layout.
 * HOW:     Bound the start column between 1 and the last valid starting column for the span.
 * PARAMS:  columnStart: number - requested start column.
 *          columnSpan: number - tile width.
 * RETURNS: number - valid start column.
 */
function clampStart(columnStart: number, columnSpan: number): number {
  return Math.max(MIN_COLUMN_START, Math.min(MAX_COLUMN_SPAN - columnSpan + 1, Math.round(columnStart)));
}
