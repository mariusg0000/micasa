/* WHAT: Verify direct grid collision, bounds, and single-tile placement. HOW: Use fixed normalized rectangles and assert exact coordinates and identity. */
import test from "node:test";
import assert from "node:assert/strict";
import { canPlaceTile, placeTile, sectionBottom } from "./grid-placement.ts";
import { normalizeDashboardConfig } from "./dashboard.ts";
import type { DashboardConfig, TileRecord } from "./types.ts";

const tile = (id: string, sectionId: string, columnStart: number, rowStart: number, columnSpan = 4, rowSpan = 3): TileRecord => ({ id, sectionId, columnStart, rowStart, columnSpan, rowSpan, title: id, description: "", url: "http://localhost", order: 0 });

test("grid placement checks overlap, bounds, and one blank row", () => {
  const tiles = [tile("a", "one", 1, 1), tile("b", "one", 5, 1), tile("c", "two", 1, 1, 6, 2)];
  assert.equal(sectionBottom(tiles, "one"), 3);
  assert.equal(canPlaceTile(tiles, "a", { sectionId: "one", columnStart: 5, rowStart: 1 }, 3), false);
  assert.equal(canPlaceTile(tiles, "a", { sectionId: "one", columnStart: 9, rowStart: 1 }, 3), true);
  assert.equal(canPlaceTile(tiles, "a", { sectionId: "one", columnStart: 10, rowStart: 1 }, 3), false);
  assert.equal(canPlaceTile(tiles, "a", { sectionId: "one", columnStart: 1, rowStart: 5 }, 3), true);
  assert.equal(canPlaceTile(tiles, "a", { sectionId: "one", columnStart: 1, rowStart: 6 }, 3), false);
  assert.equal(canPlaceTile(tiles, "a", { sectionId: "two", columnStart: 1, rowStart: 1 }, 2), false);
  assert.equal(canPlaceTile(tiles, "a", { sectionId: "two", columnStart: 7, rowStart: 1 }, 2), true);
});

test("valid placement changes only the active tile and invalid placement is a no-op", () => {
  const tiles = [tile("a", "one", 1, 1), tile("b", "one", 5, 1)];
  const config = { sections: [{ id: "one" }, { id: "two" }], tiles } as DashboardConfig;
  const moved = placeTile(config, "a", { sectionId: "two", columnStart: 2, rowStart: 1 }, 0);
  assert.deepEqual(moved.tiles[0], { ...tiles[0], sectionId: "two", columnStart: 2, rowStart: 1 });
  assert.equal(moved.tiles[1], tiles[1]);
  assert.equal(placeTile(config, "a", { sectionId: "one", columnStart: 5, rowStart: 1 }, 3), config);
  assert.equal(placeTile(config, "a", { sectionId: "missing", columnStart: 1, rowStart: 1 }, 0), config);
});

test("normalization preserves the exact placement and every other tile's coordinates", () => {
  const input = { settings: {}, sections: [{ id: "one" }, { id: "two" }], tiles: [tile("a", "one", 1, 1), tile("b", "one", 9, 1), tile("c", "two", 5, 4)] } as unknown as DashboardConfig;
  const config = normalizeDashboardConfig(input);
  const moved = placeTile(config, "a", { sectionId: "two", columnStart: 1, rowStart: 4 }, sectionBottom(config.tiles, "two"));
  const normalized = normalizeDashboardConfig(moved);
  const coordinates = (id: string) => { const entry = normalized.tiles.find((value) => value.id === id); return [entry?.sectionId, entry?.columnStart, entry?.rowStart]; };
  assert.deepEqual(coordinates("a"), ["two", 1, 4]);
  assert.deepEqual(coordinates("b"), ["one", 9, 1]);
  assert.deepEqual(coordinates("c"), ["two", 5, 4]);
});
