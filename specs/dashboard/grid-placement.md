# Homepage Grid Placement

## Scope

Position dashboard tiles directly on section grids during desktop editing, with a bounded temporary extension per drag and mobile editing restrictions. Preserves the existing dashboard data format, tile settings, normalizer, and persistence path. Excludes section/tile settings editing, section reordering mechanics, production data migration, and deployment.

## Requirements

### [X] Direct pointer placement on the section grid

Desktop edit mode displays section grids. Dragging a tile shows a floating tile and a snapped destination with its validity; only the dragged tile moves visually, and no other tile is transformed during the drag. A valid drop assigns the displayed section and start coordinates to the active tile only, in the same or another section, preserving existing tile dimensions and all other tiles' coordinates. Occupied, outside-grid, and canceled drops (including pointer cancellation and Escape) are no-ops that preserve the entire layout. Placement is validated against integer coordinates, the 12-column width, and occupied cells in the target section; normalization preserves exact valid placements.

Rationale: Explicit grid coordinates with overlap rejected keep the displayed target identical to the saved position without moving other tiles. Sortable rectangle previews scaled and displaced tiles of differing sizes, and order-based repacking could place a dropped tile away from the indicated destination.

Sources: src/lib/grid-placement.ts (canPlaceTile, placeTile), src/components/home/homepage.tsx (startGridTileDrag, SortableTileGrid), src/lib/grid-placement.test.ts

### [X] Bounded temporary extension per drag

The target section's bottom occupied row is frozen at drag start. A tile may begin at most two rows below that frozen bottom — one empty row beyond the occupied content plus the dragged tile's height — and placements beyond that limit are rejected. A valid drop within the limit commits the tile position, and the next drag uses the updated layout as its new baseline, permitting further extension. When the pointer leaves a section, its visible extension guides disappear; invisible reserved space may remain in the preview until drag end, then disappears.

Rationale: Limiting each drag to one empty row beyond the prior occupied bottom, plus the tile's height, while allowing further extension in a subsequent operation, bounds temporary growth without forbidding it. Keeping invisible temporary space after leaving an expanded section until drag end avoids moving another section under the pointer.

Sources: src/lib/grid-placement.ts (sectionBottom, canPlaceTile), src/components/home/homepage.tsx (startGridTileDrag, SortableTileGrid)

### [X] Mobile editing restrictions

At viewport widths of 640px or less, parameter editing remains available, but section movement, tile movement, and tile resizing are disabled: the move and resize controls are hidden and tile drag does not start. Desktop retains section movement, direct tile placement, and tile resizing. The mobile grid itself collapses independently of desktop coordinates.

Rationale: Keep parameter editing but disable movement and resize at 640px or less to avoid a separate mobile rearrangement model.

Sources: src/components/home/homepage.tsx (startGridTileDrag, SortableTileCard), src/app/globals.css (mobile media query)

## Constraints

- Grid placement introduces no new persistent format and does not directly modify production data; commits go through the existing draft normalization and save path (edit-mode exit or confirmed save, see [Homepage viewer and editor](editor.md)).
- Extension space is temporary per-drag preview state, not persisted reserved rows.
- Section movement retains dnd-kit; tile movement uses pointer events and section-grid geometry, independently of the sortable context.

Sources: src/lib/grid-placement.ts (placeTile), src/components/home/homepage.tsx (startGridTileDrag)
