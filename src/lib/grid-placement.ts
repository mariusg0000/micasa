/*
WHAT: Calculate bounded, collision-free dashboard grid placements.
HOW: Compare grid rectangles against the drag-start section extent; change only the active tile on a valid drop.
*/
import type { DashboardConfig, TileRecord } from "./types.ts";

export type GridPlacement = { sectionId: string; columnStart: number; rowStart: number };

/** WHAT: Return the occupied bottom row in a section at drag start. HOW: Include all tiles so the limit does not shift during the drag. */
export function sectionBottom(tiles: TileRecord[], sectionId: string): number {
  return tiles.filter((tile) => tile.sectionId === sectionId).reduce((bottom, tile) => Math.max(bottom, (tile.rowStart ?? 1) + (tile.rowSpan ?? 3) - 1), 0);
}

/** WHAT: Check a proposed grid placement. HOW: Allow one empty row beyond the frozen section bottom and reject occupied cells or horizontal overflow. */
export function canPlaceTile(tiles: TileRecord[], activeId: string, placement: GridPlacement, frozenBottom: number): boolean {
  const active = tiles.find((tile) => tile.id === activeId);
  if (!active || !Number.isInteger(placement.columnStart) || !Number.isInteger(placement.rowStart)) return false;
  const width = active.columnSpan ?? 4;
  const height = active.rowSpan ?? 3;
  const { columnStart: column, rowStart: row, sectionId } = placement;
  if (column < 1 || column + width > 13 || row < 1 || row > frozenBottom + 2) return false;
  return tiles.every((tile) => {
    if (tile.id === activeId || tile.sectionId !== sectionId) return true;
    const otherColumn = tile.columnStart ?? 1;
    const otherRow = tile.rowStart ?? 1;
    const otherWidth = tile.columnSpan ?? 4;
    const otherHeight = tile.rowSpan ?? 3;
    return column + width <= otherColumn || otherColumn + otherWidth <= column || row + height <= otherRow || otherRow + otherHeight <= row;
  });
}

/** WHAT: Place only the active tile at validated coordinates. HOW: Reject unknown sections and invalid rectangles before modifying the config. */
export function placeTile(config: DashboardConfig, activeId: string, placement: GridPlacement, frozenBottom: number): DashboardConfig {
  if (!config.sections.some((section) => section.id === placement.sectionId) || !canPlaceTile(config.tiles, activeId, placement, frozenBottom)) return config;
  return { ...config, tiles: config.tiles.map((tile) => tile.id === activeId ? { ...tile, ...placement } : tile) };
}
