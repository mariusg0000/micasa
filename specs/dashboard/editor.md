# Homepage Viewer and Editor

## Scope

Authenticated homepage as both dashboard viewer and editor. Starts in view mode, switches to client-only edit interactions, keeps modal drafts separate from the live dashboard draft, and saves layout or confirmed settings through one config request path. Covers section/tile editing, ordering, drag/drop, resize, modal lifecycle, rendering boundaries, and the favicon-save handoff. Excludes account authorization and persistence internals.

## Requirements

### [X] View/edit lifecycle and save-on-exit

The homepage initializes a normalized dashboard draft and starts with edit mode off. In view mode, sections and tiles render statically; tile cards are keyboard- and pointer-activatable links with no editing controls. Enabling edit mode exposes section and tile controls; dnd-kit bindings and resize behavior become interactive only after client mount, preventing SSR/hydration instability. `updateDraft` normalizes every local config update, and direct layout changes remain local while edit mode is active. Disabling edit mode closes all open modal drafts, persists the current draft, and exits edit mode only after a successful save; a failed save leaves edit mode enabled and does not discard the draft.

Sources: src/components/home/homepage.tsx (HomepageEditor, isInteractive, updateDraft, disableEditMode, persistConfig), src/lib/dashboard.ts (normalizeDashboardConfig)

### [X] Modal drafts and confirmed saves

App settings, section settings, tile settings, user creation, and admin-password forms use local modal state. Opening an existing section or tile clones it; opening a new one creates a client ID and defaults. Cancel or modal dismissal discards the local draft, and modal edits do not affect the dashboard until Save. Confirmed app, section, and tile saves merge the draft into a full dashboard config and persist through `persistConfig`; a failed save becomes the editor message and keeps the relevant modal open. Section deletion removes the section, reassigns its tiles to the first remaining section (or drops them when none remain), reindexes, normalizes, and persists; tile deletion removes the record, normalizes, and persists. Tile Save adds `resolveTileFaviconId=<tile id>` to the config request so favicon enrichment crosses into the authenticated save boundary; lookup and storage behavior are specified elsewhere.

Sources: src/components/home/homepage.tsx (openAppModal, openSectionModal, openTileModal, saveAppSettings, saveSection, saveTile, deleteSection, deleteTile, persistConfig)

### [X] Section movement

Section movement uses dnd-kit with collisions filtered to section IDs (`section:` prefix). A section drop reorders the order-sorted section list and rewrites section indexes in the local draft, persisted on confirmed save or edit-mode exit.

Sources: src/components/home/homepage.tsx (handleSectionDragEnd, getSectionSortableId, collisionDetection)

### [X] Direct tile placement and resize

Tile movement uses pointer-based direct grid placement, independently of the sortable context; occupied-cell rejection, bounded extension, and mobile restrictions are specified in [Homepage grid placement](grid-placement.md). The bottom-right resize handle stops propagation, reads the nearest section grid metrics, converts pointer deltas into column and row cells, rounds the result, and clamps spans to 2–12 columns and 1–8 rows. Resize updates only the local draft until a later confirmed save or edit-mode exit.

Sources: src/components/home/homepage.tsx (startGridTileDrag, startTileResize, SortableTileGrid), src/lib/grid-placement.ts (sectionBottom, canPlaceTile, placeTile)

### [X] Rendering boundaries and mobile behavior

Edit-mode tile cards have settings, move, and resize controls and never open their destination; edit-mode pointer interactions cannot navigate to a tile URL. Section drag identity is prefix-based and tile dragging does not apply sortable transforms. Tile layout renders from resolved grid starts/spans; on mobile, CSS collapses the grid and hides section/tile move and tile resize controls independently of desktop coordinates, while parameter editing remains available (see [Homepage grid placement](grid-placement.md)).

Sources: src/components/home/homepage.tsx (SortableTileCard, StaticTileCard, TileBody), src/app/globals.css (.section-grid, mobile media query)

## Constraints

- Any successful save replaces the local draft with the normalized server response and refreshes the router; any failed layout save prevents edit-mode shutdown.
- Modal edits have no dashboard effect until Save.
- Edit-mode exit persistence, modal-draft cancellation, and SSR/client mount gating are coupled with placement and resize commit timing: cancellation discards drafts, a failed exit save keeps edit mode and draft, and interactive bindings attach only after client mount (see [Dashboard model](model.md)).

Sources: src/components/home/homepage.tsx (persistConfig, disableEditMode)
