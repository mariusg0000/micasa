/*
WHAT:    Authenticated homepage viewer and editor for personal MiCasa dashboards.
WHY:     Every signed-in user needs a private dashboard with explicit edit mode and scoped settings saves.
HOW:     Render the dashboard in view mode by default, enable layout editing behind a switch, and use modal-local drafts for app, section, tile, and admin actions.
PARAMS:  none
RETURNS: JSX.Element - authenticated homepage content.
*/
"use client";

import { useEffect, useMemo, useState, type CSSProperties, type FormEvent, type PointerEvent as ReactPointerEvent, type ReactElement } from "react";
import { useRouter } from "next/navigation";
import { DndContext, PointerSensor, closestCenter, useSensor, useSensors, type CollisionDetection, type DragEndEvent, type UniqueIdentifier } from "@dnd-kit/core";
import { SortableContext, arrayMove, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { GripVertical, LogOut, Plus, Save, Search, Settings2, UserPlus, UserRoundCog } from "lucide-react";

import { canPlaceTile, placeTile, sectionBottom, type GridPlacement } from "@/lib/grid-placement";

import { IconRenderer } from "@/components/ui/icon-renderer";
import { buildDashboardSections, normalizeDashboardConfig, resolveTile } from "@/lib/dashboard";
import { iconCatalog } from "@/lib/icons";
import { buildSearchUrl, resolveSearchEngine, searchEngineCatalog, type SearchEngineId } from "@/lib/search";
import { normalizeTileUrl } from "@/lib/url";
import {
  type DashboardConfig,
  type IconType,
  type OpenBehavior,
  type ResolvedTileRecord,
  type SectionRecord,
  type SettingsRecord,
  type ThemeMode,
  type TileRecord,
  type TileFontSize,
  type TileSize,
  type TileVariant
} from "@/lib/types";

type HomepageProps = {
  config: DashboardConfig;
  isAdmin: boolean;
  username: string;
};

type AppModalState = SettingsRecord | null;

type SectionModalState = {
  draft: SectionRecord;
  originalId: string | null;
} | null;

type TileModalState = {
  draft: TileRecord;
  originalId: string | null;
} | null;

type UserCreationState = {
  password: string;
  username: string;
} | null;

type AdminPasswordState = {
  confirmPassword: string;
  password: string;
} | null;

const variantOptions: TileVariant[] = ["glass", "solid", "outline"];
const themeOptions: ThemeMode[] = ["midnight", "aurora", "sunset"];
const openBehaviorOptions: OpenBehavior[] = ["same-tab", "new-tab"];
const fontSizeOptions: TileFontSize[] = ["xs", "sm", "base", "lg", "xl"];
const GRID_COLUMN_COUNT = 12;
const GRID_MIN_COLUMN_SPAN = 2;
const GRID_MAX_COLUMN_SPAN = 12;
const GRID_MIN_ROW_SPAN = 1;
const GRID_MAX_ROW_SPAN = 8;
const SECTION_SORTABLE_ID_PREFIX = "section:";

/**
 * WHAT:    Build the sortable id for a section drag item.
 * WHY:     Section drag ids must stay distinct from tile and drop-zone ids.
 * HOW:     Prefix the persisted section id with a stable section token.
 * PARAMS:  sectionId: string - persisted section id.
 * RETURNS: string - dnd-kit sortable id.
 */
function getSectionSortableId(sectionId: string): string {
  return `${SECTION_SORTABLE_ID_PREFIX}${sectionId}`;
}

/** WHAT: Recover a section id from a sortable id. HOW: Require the section prefix. */
function extractPrefixedId(id: UniqueIdentifier, prefix: string): string | null {
  const value = String(id);
  return value.startsWith(prefix) ? value.slice(prefix.length) : null;
}

/**
 * WHAT:    Check whether a drag/drop id belongs to the section-sortable layer.
 * WHY:     Shared drag context collision filtering must isolate section drags from tile targets.
 * HOW:     Match the known section sortable id prefix.
 * PARAMS:  id: UniqueIdentifier - dnd-kit drag/drop id.
 * RETURNS: boolean - true when the id represents a section item.
 */
function isSectionDragId(id: UniqueIdentifier): boolean {
  return String(id).startsWith(SECTION_SORTABLE_ID_PREFIX);
}
/**
 * WHAT:    Build the root theme class for the selected dashboard appearance.
 * WHY:     The dashboard background theme is configured per user.
 * HOW:     Prefix the stored theme mode with the matching CSS theme token.
 * PARAMS:  themeMode: ThemeMode - selected dashboard theme.
 * RETURNS: string - theme CSS class name.
 */
function getThemeClass(themeMode: ThemeMode): string {
  return `theme-${themeMode}`;
}

/**
 * WHAT:    Create a browser-safe unique id for client-side section and tile creation.
 * WHY:     `crypto.randomUUID()` is not guaranteed on insecure LAN HTTP origins.
 * HOW:     Prefer Web Crypto UUIDs when available and fall back to a timestamp/random string.
 * PARAMS:  none
 * RETURNS: string - unique client-generated identifier.
 */
function createClientId(): string {
  const webCrypto = globalThis.crypto;
  if (webCrypto && typeof webCrypto.randomUUID === "function") {
    return webCrypto.randomUUID();
  }

  return `micasa-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * WHAT:    Open a tile destination using the configured target behavior.
 * WHY:     Tiles are clickable launch surfaces and may open in the same or a new tab.
 * HOW:     Normalize the target URL, then use `window.open` for new-tab navigation and location assignment otherwise.
 * PARAMS:  tile: ResolvedTileRecord - tile to launch.
 * RETURNS: void
 */
function openTile(tile: ResolvedTileRecord): void {
  const targetUrl = normalizeTileUrl(tile.url);
  if (tile.openInNewTab) {
    window.open(targetUrl, "_blank", "noopener,noreferrer");
    return;
  }

  window.location.href = targetUrl;
}

/**
 * WHAT:    Create a fresh section with usable defaults.
 * WHY:     Edit mode should be able to start a new section before it is persisted.
 * HOW:     Generate a section id and populate inherited style defaults.
 * PARAMS:  sectionCount: number - number of current sections.
 * RETURNS: SectionRecord - new section record.
 */
function createSection(sectionCount: number): SectionRecord {
  return {
    id: createClientId(),
    title: `Section ${sectionCount + 1}`,
    description: "New section of links.",
    order: sectionCount,
    showTitle: true,
    showDescription: true,
    defaultOpenBehavior: "same-tab",
    defaultIconType: "library",
    defaultIconValue: "house",
    defaultSize: "medium",
    defaultVariant: "glass",
    defaultBackground: "#10192f",
    defaultTextColor: "#f8fafc",
    defaultAccentColor: "#7c3aed",
    defaultTitleFontSize: "sm",
    defaultDescriptionFontSize: "xs"
  };
}

/**
 * WHAT:    Create a fresh tile that initially inherits most section settings.
 * WHY:     New tiles should open in a settings modal before being persisted.
 * HOW:     Generate a tile id, parent section id, and minimal default content values.
 * PARAMS:  sectionId: string - destination section id.
 *          order: number - order within the section.
 * RETURNS: TileRecord - new tile record.
 */
function createTile(sectionId: string, order: number): TileRecord {
  return {
    id: createClientId(),
    sectionId,
    title: "New tile",
    description: "",
    url: "http://localhost",
    columnSpan: 4,
    rowSpan: 3,
    order
  };
}

/**
 * WHAT:    Clamp a numeric span into the supported tile grid range.
 * WHY:     Resize gestures and legacy data both need bounded spans.
 * HOW:     Round to an integer and clamp between the provided minimum and maximum.
 * PARAMS:  value: number - requested span.
 *          minimum: number - smallest allowed span.
 *          maximum: number - largest allowed span.
 * RETURNS: number - safe span value.
 */
function clampSpan(value: number, minimum: number, maximum: number): number {
  return Math.max(minimum, Math.min(maximum, Math.round(value)));
}

/**
 * WHAT:    Build CSS Grid placement styles for a tile.
 * WHY:     Tile sizing now depends on dynamic column and row spans rather than preset classes.
 * HOW:     Map the resolved span values onto non-conflicting grid longhand inline styles.
 * PARAMS:  tile: ResolvedTileRecord - tile with resolved layout spans.
 * RETURNS: React.CSSProperties - tile layout style.
 */
function getTileLayoutStyle(tile: ResolvedTileRecord): CSSProperties {
  return {
    gridColumnStart: tile.columnStart,
    gridColumnEnd: `span ${tile.columnSpan}`,
    gridRowStart: tile.rowStart,
    gridRowEnd: `span ${tile.rowSpan}`
  };
}

/**
 * WHAT:    Map a tile font-size preset to its text class.
 * WHY:     Tile title and description rendering both use stored preset values.
 * HOW:     Return the matching Tailwind text utility for the supplied preset.
 * PARAMS:  fontSize: TileFontSize - resolved tile text size preset.
 * RETURNS: string - Tailwind text size class.
 */
function getFontSizeClass(fontSize: TileFontSize): string {
  switch (fontSize) {
    case "xs":
      return "text-[0.65rem]";
    case "sm":
      return "text-xs";
    case "base":
      return "text-sm";
    case "lg":
      return "text-base";
    case "xl":
      return "text-lg";
  }
}

/**
 * WHAT:    Read the current section grid metrics.
 * WHY:     Tile drag and resize both need to translate pointer movement into grid cells.
 * HOW:     Inspect the grid element dimensions, gap values, and configured row unit.
 * PARAMS:  grid: HTMLElement - section grid element.
 * RETURNS: object - grid sizing values.
 */
function getGridMetrics(grid: HTMLElement): { columnGap: number; columnUnit: number; rowGap: number; rowUnit: number } {
  const computedStyle = window.getComputedStyle(grid);
  const columnGap = Number.parseFloat(computedStyle.columnGap || "0") || 0;
  const rowGap = Number.parseFloat(computedStyle.rowGap || computedStyle.gap || "0") || 0;
  const rowUnit = Number.parseFloat(computedStyle.getPropertyValue("--tile-row-height") || "0") * Number.parseFloat(window.getComputedStyle(document.documentElement).fontSize || "0") || 72;
  const usableWidth = grid.getBoundingClientRect().width - columnGap * (GRID_COLUMN_COUNT - 1);

  return {
    columnGap,
    columnUnit: usableWidth / GRID_COLUMN_COUNT,
    rowGap,
    rowUnit
  };
}

/**
 * WHAT:    Render a compact web-search bar for the dashboard header area.
 * WHY:     Users want a quick way to search the web without leaving the dashboard layout pattern.
 * HOW:     Keep a local query, submit through the configured engine's fixed URL, and navigate in the current tab.
 * PARAMS:  engineId: SearchEngineId - configured engine used for the submit target.
 * RETURNS: ReactElement - search form.
 */
function SearchBar({ engineId }: { engineId: SearchEngineId }): ReactElement {
  const [query, setQuery] = useState("");
  const engine = resolveSearchEngine(engineId);

  /**
   * WHAT:    Navigate to the configured engine for the current query.
   * WHY:     Enter or the submit button should run the search through a safely built URL.
   * HOW:     Clear blank submissions and assign the encoded engine URL to the current location.
   */
  function handleSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    const targetUrl = buildSearchUrl(engineId, query);
    if (!targetUrl) {
      return;
    }

    window.location.assign(targetUrl);
  }

  return (
    <form aria-label={`Search with ${engine.label}`} className="flex w-full max-w-xl items-center gap-2 self-start rounded-2xl border border-white/10 bg-white/5 px-3 py-1.5 shadow-panel backdrop-blur-xl" onSubmit={handleSubmit} role="search">
      <Search aria-hidden="true" className="h-4 w-4 shrink-0 text-slate-400" />
      <label className="sr-only" htmlFor="micasa-search-input">
        Search the web
      </label>
      <input
        autoComplete="off"
        className="min-w-0 flex-1 bg-transparent py-1.5 text-sm text-white placeholder:text-slate-500 focus:outline-none"
        id="micasa-search-input"
        onChange={(event) => setQuery(event.target.value)}
        placeholder={`Search with ${engine.label}`}
        type="search"
        value={query}
      />
      <button aria-label="Search" className="shrink-0 rounded-xl border border-white/10 bg-violet-500/90 p-1.5 text-white transition hover:bg-violet-500" type="submit">
        <Search className="h-4 w-4" />
      </button>
    </form>
  );
}

/**
 * WHAT:    Render a reusable modal shell without a close icon.
 * WHY:     Settings dialogs must close through explicit Save or Cancel actions.
 * HOW:     Render a fixed overlay with a centered panel and content area.
 * PARAMS:  title: string - modal title.
 *          children: React.ReactNode - modal content.
 * RETURNS: ReactElement - modal overlay.
 */
function ModalShell({ children, title }: { children: React.ReactNode; title: string }): ReactElement {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 px-4 py-8 backdrop-blur-sm">
      <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-[2rem] border border-white/10 bg-[#081120] p-6 shadow-panel">
        <div className="mb-5">
          <h2 className="text-2xl font-semibold tracking-tight">{title}</h2>
        </div>
        {children}
      </div>
    </div>
  );
}

/**
 * WHAT:    Render a sortable section wrapper.
 * WHY:     Sections must be movable directly in edit mode.
 * HOW:     Use dnd-kit sortable bindings on the section container.
 * PARAMS:  id: string - sortable section id.
 *          children: (sectionDragHandle: React.ReactNode) => ReactElement - section content render function.
 * RETURNS: ReactElement - draggable section wrapper.
 */
function SortableSection({ children, id }: { children: (sectionDragHandle: React.ReactNode) => ReactElement; id: string }): ReactElement {
  const { attributes, listeners, setNodeRef, transform, transition } = useSortable({
    id: getSectionSortableId(id),
    data: { sectionId: id, type: "section" }
  });
  const style = { transform: CSS.Transform.toString(transform), transition };
  const sectionDragHandle = (
    <button aria-label="Reorder section" className="rounded-xl border border-white/10 bg-black/35 p-2 text-white/85 cursor-move" type="button" {...attributes} {...listeners}>
      <GripVertical className="h-4 w-4" />
    </button>
  );

  return (
    <section ref={setNodeRef} className="space-y-2" style={style}>
      {children(sectionDragHandle)}
    </section>
  );
}

type GridDragPreview = {
  tileId: string;
  sectionId: string | null;
  placement: GridPlacement | null;
  valid: boolean;
  pointerX: number;
  pointerY: number;
  offsetX: number;
  offsetY: number;
  width: number;
  height: number;
  columnSpan: number;
  rowSpan: number;
  reservedRows: Record<string, number>;
};

function SortableTileGrid({ children, sectionId, bottom, preview }: { children: React.ReactNode; sectionId: string; bottom: number; preview: GridDragPreview | null }): ReactElement {
  const target = preview?.sectionId === sectionId ? preview : null;
  const rowCount = Math.max(1, bottom, target?.placement ? target.placement.rowStart + target.rowSpan - 1 : 0, target ? bottom + 1 : 0);
  return (
    <div className={`section-grid relative rounded-[1.35rem] ${bottom === 0 ? "min-h-24" : ""}`} data-tile-grid={sectionId}>
      {Array.from({ length: rowCount * GRID_COLUMN_COUNT }, (_, index) => (
        <div aria-hidden="true" className="tile-grid-cell pointer-events-none absolute inset-0 rounded-sm border border-white/10" key={`grid-${index}`} style={{ gridColumnStart: index % GRID_COLUMN_COUNT + 1, gridColumnEnd: "span 1", gridRowStart: Math.floor(index / GRID_COLUMN_COUNT) + 1, gridRowEnd: "span 1" }} />
      ))}
      {Math.max(preview?.reservedRows[sectionId] ?? 0, target ? bottom + 1 : 0) > 0 ? <div aria-hidden="true" className="pointer-events-none" style={{ gridColumn: "1 / 2", gridRow: `${Math.max(preview?.reservedRows[sectionId] ?? 0, target ? bottom + 1 : 0)} / span 1`, visibility: "hidden" }} /> : null}
      {target?.placement ? <div aria-hidden="true" className={`pointer-events-none z-10 rounded-xl border-2 ${target.valid ? "border-emerald-400 bg-emerald-400/20" : "border-red-400 bg-red-400/20"}`} style={{ gridColumn: `${target.placement.columnStart} / span ${target.columnSpan}`, gridRow: `${target.placement.rowStart} / span ${target.rowSpan}` }} /> : null}
      {children}
    </div>
  );
}

/**
 * WHAT:    Render the homepage/editor experience for one authenticated user.
 * WHY:     Users should browse privately by default and only expose editing controls while edit mode is enabled.
 * HOW:     Keep a persisted dashboard baseline, apply layout edits locally, and persist modal settings through explicit saves.
 * PARAMS:  props: HomepageProps - authenticated dashboard context.
 * RETURNS: ReactElement - homepage UI.
 */
function HomepageEditor({ config, isAdmin, username }: HomepageProps): ReactElement {
  const router = useRouter();
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 8 } }));
  const [draft, setDraft] = useState<DashboardConfig>(normalizeDashboardConfig(config));
  const [isMounted, setIsMounted] = useState(false);
  const [isEditMode, setIsEditMode] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [appModal, setAppModal] = useState<AppModalState>(null);
  const [sectionModal, setSectionModal] = useState<SectionModalState>(null);
  const [tileModal, setTileModal] = useState<TileModalState>(null);
  const [userCreationModal, setUserCreationModal] = useState<UserCreationState>(null);
  const [adminPasswordModal, setAdminPasswordModal] = useState<AdminPasswordState>(null);
  const [isUserMenuOpen, setIsUserMenuOpen] = useState(false);
  const [gridPreview, setGridPreview] = useState<GridDragPreview | null>(null);

  useEffect(() => {
    setIsMounted(true);
  }, []);

  const sections = useMemo(() => buildDashboardSections(draft), [draft]);
  const isInteractive = isEditMode && isMounted;

  /** WHAT: Limit section sorting collisions to section handles. HOW: Run closest-center only against section sortable containers. */
  const collisionDetection: CollisionDetection = (args) => closestCenter({
    ...args,
    droppableContainers: args.droppableContainers.filter((container) => isSectionDragId(container.id))
  });

  /**
   * WHAT:    Apply a config update locally without persisting it yet.
   * WHY:     Layout edits should remain draft-only until edit mode is turned off or a settings modal is saved.
   * HOW:     Normalize the updated config before storing it in draft state.
   * PARAMS:  updater: (current: DashboardConfig) => DashboardConfig - draft mutation callback.
   * RETURNS: void
   */
  function updateDraft(updater: (current: DashboardConfig) => DashboardConfig): void {
    setDraft((current) => normalizeDashboardConfig(updater(current)));
  }

  /**
   * WHAT:    Persist a dashboard config through the authenticated config API.
   * WHY:     Modal saves and edit-mode shutdown both need one shared persistence path.
   * HOW:     Post the supplied config, then replace both local baseline and local draft with the normalized server response.
   * PARAMS:  nextConfig: DashboardConfig - config to persist.
   *          successMessage: string - message shown after a successful save.
   * RETURNS: Promise<boolean> - true when the save succeeded.
   */
  async function persistConfig(nextConfig: DashboardConfig, successMessage: string, options?: { resolveTileFaviconId?: string }): Promise<boolean> {
    setIsSaving(true);
    setMessage(null);

    try {
      const requestUrl = options?.resolveTileFaviconId ? `/api/config?resolveTileFaviconId=${encodeURIComponent(options.resolveTileFaviconId)}` : "/api/config";
      const response = await fetch(requestUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(nextConfig)
      });

      if (!response.ok) {
        const payload = (await response.json()) as { error?: string };
        throw new Error(payload.error ?? "Save failed.");
      }

      const saved = normalizeDashboardConfig((await response.json()) as DashboardConfig);
      setDraft(saved);
      setMessage(successMessage);
      router.refresh();
      return true;
    } catch (caughtError) {
      setMessage(caughtError instanceof Error ? caughtError.message : "Save failed.");
      return false;
    } finally {
      setIsSaving(false);
    }
  }

  /**
   * WHAT:    Persist only the current layout draft when edit mode is disabled.
   * WHY:     Layout changes happen directly on the page and should be saved when the user exits edit mode.
   * HOW:     Discard any open modal drafts, then persist the current draft config.
   * PARAMS:  none
   * RETURNS: Promise<void>
   */
  async function disableEditMode(): Promise<void> {
    setAppModal(null);
    setSectionModal(null);
    setTileModal(null);
    setUserCreationModal(null);
    setAdminPasswordModal(null);

    const didSave = await persistConfig(draft, "Layout saved.");
    if (didSave) {
      setIsEditMode(false);
    }
  }

  /**
   * WHAT:    Sign out the current session.
   * WHY:     The login-only dashboard needs a direct logout path.
   * HOW:     Call the logout API, refresh server state, and return to the login route.
   * PARAMS:  none
   * RETURNS: Promise<void>
   */
  async function handleLogout(): Promise<void> {
    await fetch("/api/auth/logout", { method: "POST" });
    router.replace("/login");
    router.refresh();
  }

  /**
   * WHAT:    Run a user-menu action and close the popup first.
   * WHY:     Bottom-right account actions should dismiss the menu immediately after selection.
   * HOW:     Close the menu, then invoke the supplied callback.
   * PARAMS:  action: () => void - selected menu action.
   * RETURNS: void
   */
  function runUserMenuAction(action: () => void): void {
    setIsUserMenuOpen(false);
    action();
  }

  /**
   * WHAT:    Open the app settings modal using a local draft copy.
   * WHY:     App-level settings should only persist when the user presses Save inside the modal.
   * HOW:     Copy the current draft settings into modal-local state.
   * PARAMS:  none
   * RETURNS: void
   */
  function openAppModal(): void {
    setAppModal({ ...draft.settings });
  }

  /**
   * WHAT:    Open a section settings modal for a new or existing section.
   * WHY:     Section editing should be isolated until the modal is saved.
   * HOW:     Clone the target section or create a new one and store it as modal draft state.
   * PARAMS:  sectionId: string | null - existing section id or null for a new section.
   * RETURNS: void
   */
  function openSectionModal(sectionId: string | null): void {
    if (!sectionId) {
      setSectionModal({ draft: createSection(draft.sections.length), originalId: null });
      return;
    }

    const section = draft.sections.find((entry) => entry.id === sectionId);
    if (!section) {
      return;
    }

    setSectionModal({ draft: { ...section }, originalId: section.id });
  }

  /**
   * WHAT:    Open a tile settings modal for a new or existing tile.
   * WHY:     Tile field edits should stay discardable until the user presses Save.
   * HOW:     Clone the target tile or create a new one and store it as modal draft state.
   * PARAMS:  sectionId: string - parent section id for new or existing tiles.
   *          tileId: string | null - existing tile id or null for a new tile.
   * RETURNS: void
   */
  function openTileModal(sectionId: string, tileId: string | null): void {
    if (!tileId) {
      const order = draft.tiles.filter((tile) => tile.sectionId === sectionId).length;
      setTileModal({ draft: createTile(sectionId, order), originalId: null });
      return;
    }

    const tile = draft.tiles.find((entry) => entry.id === tileId);
    if (!tile) {
      return;
    }

    setTileModal({ draft: { ...tile }, originalId: tile.id });
  }

  /**
   * WHAT:    Save app settings from the modal-local draft.
   * WHY:     App-level changes should persist only from the app settings modal.
   * HOW:     Merge the modal settings into the draft config and persist the result.
   * PARAMS:  none
   * RETURNS: Promise<void>
   */
  async function saveAppSettings(): Promise<void> {
    if (!appModal) {
      return;
    }

    const nextConfig = normalizeDashboardConfig({ ...draft, settings: { ...appModal } });
    if (await persistConfig(nextConfig, "App settings saved.")) {
      setAppModal(null);
    }
  }

  /**
   * WHAT:    Save section settings from the modal-local draft.
   * WHY:     Section edits should not leak into the live dashboard until confirmed.
   * HOW:     Insert or replace the section in the draft config, then persist the full config.
   * PARAMS:  none
   * RETURNS: Promise<void>
   */
  async function saveSection(): Promise<void> {
    if (!sectionModal) {
      return;
    }

    const nextConfig = normalizeDashboardConfig({
      ...draft,
      sections: sectionModal.originalId
        ? draft.sections.map((section) => (section.id === sectionModal.originalId ? sectionModal.draft : section))
        : [...draft.sections, sectionModal.draft]
    });

    if (await persistConfig(nextConfig, "Section saved.")) {
      setSectionModal(null);
    }
  }

  /**
   * WHAT:    Delete the section currently being edited.
   * WHY:     Section settings must support destructive removal directly from the modal.
   * HOW:     Remove the section, reassign or drop its tiles, and persist the updated config.
   * PARAMS:  none
   * RETURNS: Promise<void>
   */
  async function deleteSection(): Promise<void> {
    if (!sectionModal?.originalId) {
      setSectionModal(null);
      return;
    }

    const nextSections = draft.sections
      .filter((section) => section.id !== sectionModal.originalId)
      .map((section, index) => ({ ...section, order: index }));
    const fallbackSectionId = nextSections[0]?.id;
    const nextTiles = fallbackSectionId
      ? draft.tiles
          .filter((tile) => tile.sectionId !== sectionModal.originalId || tile.sectionId === sectionModal.originalId)
          .map((tile) => (tile.sectionId === sectionModal.originalId ? { ...tile, sectionId: fallbackSectionId } : tile))
      : draft.tiles.filter((tile) => tile.sectionId !== sectionModal.originalId);

    const nextConfig = normalizeDashboardConfig({ ...draft, sections: nextSections, tiles: nextTiles });
    if (await persistConfig(nextConfig, "Section deleted.")) {
      setSectionModal(null);
    }
  }

  /**
   * WHAT:    Save tile settings from the modal-local draft.
   * WHY:     Tile edits should persist only when confirmed by the user.
   * HOW:     Insert or replace the tile in the draft config, then persist the full config.
   * PARAMS:  none
   * RETURNS: Promise<void>
   */
  async function saveTile(): Promise<void> {
    if (!tileModal) {
      return;
    }

    const tileDraft = tileModal.draft;

    const nextConfig = normalizeDashboardConfig({
      ...draft,
      tiles: tileModal.originalId
        ? draft.tiles.map((tile) => (tile.id === tileModal.originalId ? tileDraft : tile))
        : [...draft.tiles, tileDraft]
    });

    if (await persistConfig(nextConfig, "Tile saved.", { resolveTileFaviconId: tileDraft.id })) {
      setTileModal(null);
    }
  }

  /**
   * WHAT:    Delete the tile currently being edited.
   * WHY:     Tile settings must support destructive removal directly from the modal.
   * HOW:     Remove the tile from the draft config and persist the result.
   * PARAMS:  none
   * RETURNS: Promise<void>
   */
  async function deleteTile(): Promise<void> {
    if (!tileModal?.originalId) {
      setTileModal(null);
      return;
    }

    const nextConfig = normalizeDashboardConfig({
      ...draft,
      tiles: draft.tiles.filter((tile) => tile.id !== tileModal.originalId)
    });

    if (await persistConfig(nextConfig, "Tile deleted.")) {
      setTileModal(null);
    }
  }

  /**
   * WHAT:    Create a new normal user from the admin-only modal.
   * WHY:     User provisioning must be accessible without leaving the dashboard.
   * HOW:     Post the modal form values to the admin user API and close the modal on success.
   * PARAMS:  none
   * RETURNS: Promise<void>
   */
  async function createDashboardUser(): Promise<void> {
    if (!userCreationModal) {
      return;
    }

    setIsSaving(true);
    setMessage(null);

    try {
      const response = await fetch("/api/admin/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(userCreationModal)
      });

      if (!response.ok) {
        const payload = (await response.json()) as { error?: string };
        throw new Error(payload.error ?? "User creation failed.");
      }

      setUserCreationModal(null);
      setMessage("User created.");
    } catch (caughtError) {
      setMessage(caughtError instanceof Error ? caughtError.message : "User creation failed.");
    } finally {
      setIsSaving(false);
    }
  }

  /**
   * WHAT:    Change the admin password from the admin-only modal.
   * WHY:     The built-in admin account should not be stuck with its seeded password.
   * HOW:     Validate the two password fields locally, then post the new password to the admin password API.
   * PARAMS:  none
   * RETURNS: Promise<void>
   */
  async function saveAdminPassword(): Promise<void> {
    if (!adminPasswordModal) {
      return;
    }

    if (adminPasswordModal.password !== adminPasswordModal.confirmPassword) {
      setMessage("Passwords do not match.");
      return;
    }

    setIsSaving(true);
    setMessage(null);

    try {
      const response = await fetch("/api/admin/password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: adminPasswordModal.password })
      });

      if (!response.ok) {
        const payload = (await response.json()) as { error?: string };
        throw new Error(payload.error ?? "Password update failed.");
      }

      setAdminPasswordModal(null);
      setMessage("Admin password updated.");
    } catch (caughtError) {
      setMessage(caughtError instanceof Error ? caughtError.message : "Password update failed.");
    } finally {
      setIsSaving(false);
    }
  }

  /**
   * WHAT:    Reorder sections inside the draft config.
   * WHY:     Dragging sections in edit mode should change only the local draft until edit mode ends.
   * HOW:     Move the active section within the ordered section list and rewrite order indexes.
   * PARAMS:  event: DragEndEvent - finished section drag event.
   * RETURNS: void
   */
  function handleSectionDragEnd(event: DragEndEvent): void {
    const { active, over } = event;
    if (!over || active.id === over.id) {
      return;
    }

    const activeSectionId = extractPrefixedId(active.id, SECTION_SORTABLE_ID_PREFIX);
    const overSectionId = extractPrefixedId(over.id, SECTION_SORTABLE_ID_PREFIX);
    if (!activeSectionId || !overSectionId) {
      return;
    }

    updateDraft((current) => {
      const sorted = [...current.sections].sort((left, right) => left.order - right.order);
      const oldIndex = sorted.findIndex((section) => section.id === activeSectionId);
      const newIndex = sorted.findIndex((section) => section.id === overSectionId);
      if (oldIndex < 0 || newIndex < 0) {
        return current;
      }

      return {
        ...current,
        sections: arrayMove(sorted, oldIndex, newIndex).map((section, index) => ({ ...section, order: index }))
      };
    });
  }

/** WHAT: Drag one tile to a free grid rectangle. HOW: Freeze section extension limits at pointer-down and preview the exact validated placement until release. */
  function startGridTileDrag(tile: ResolvedTileRecord, event: ReactPointerEvent<HTMLButtonElement>): void {
    if (window.matchMedia("(max-width: 640px)").matches || event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    const card = event.currentTarget.closest("article");
    if (!(card instanceof HTMLElement)) return;
    const rect = card.getBoundingClientRect();
    const startX = event.clientX;
    const startY = event.clientY;
    const pointerId = event.pointerId;
    const handle = event.currentTarget;
    const offsetX = startX - rect.left;
    const offsetY = startY - rect.top;
    const initialTiles = draft.tiles;
    const bottoms = new Map(draft.sections.map((section) => [section.id, sectionBottom(initialTiles, section.id)]));
    let started = false;
    let last: GridDragPreview | null = null;
    const reservedRows: Record<string, number> = {};

    function update(move: PointerEvent): void {
      if (move.pointerId !== pointerId) return;
      if (!started && Math.hypot(move.clientX - startX, move.clientY - startY) < 8) return;
      started = true;
      const grids = Array.from(document.querySelectorAll<HTMLElement>("[data-tile-grid]"));
      const grid = grids.find((element) => {
        const bounds = element.getBoundingClientRect();
        return move.clientX >= bounds.left && move.clientX <= bounds.right && move.clientY >= bounds.top && move.clientY <= bounds.bottom;
      });
      const sectionId = grid?.dataset.tileGrid ?? null;
      if (last?.sectionId && last.sectionId !== sectionId) {
        const previousBottom = bottoms.get(last.sectionId) ?? 0;
        const previousEnd = last.placement ? last.placement.rowStart + last.rowSpan - 1 : previousBottom + 1;
        reservedRows[last.sectionId] = Math.max(reservedRows[last.sectionId] ?? 0, previousBottom + 1, previousEnd);
      }
      let placement: GridPlacement | null = null;
      let valid = false;
      if (grid && sectionId && bottoms.has(sectionId)) {
        const bounds = grid.getBoundingClientRect();
        const style = window.getComputedStyle(grid);
        const columnGap = Number.parseFloat(style.columnGap) || 0;
        const rowGap = Number.parseFloat(style.rowGap) || 0;
        const columnWidth = (bounds.width - columnGap * (GRID_COLUMN_COUNT - 1)) / GRID_COLUMN_COUNT;
        const rootSize = Number.parseFloat(window.getComputedStyle(document.documentElement).fontSize) || 16;
        const fallbackRow = (Number.parseFloat(style.getPropertyValue("--tile-row-height")) || 4.5) * rootSize;
        const rowHeights = style.gridTemplateRows.split(/\s+/).map(Number.parseFloat).filter(Number.isFinite);
        const x = move.clientX - offsetX - bounds.left;
        const y = move.clientY - offsetY - bounds.top;
        const columnStart = Math.max(1, Math.min(GRID_COLUMN_COUNT - tile.columnSpan + 1, Math.round(x / (columnWidth + columnGap)) + 1));
        const maxStart = (bottoms.get(sectionId) ?? 0) + 2;
        let top = 0;
        let rowStart = 1;
        let nearest = Infinity;
        for (let index = 0; index < maxStart; index += 1) {
          const distance = Math.abs(y - top);
          if (distance < nearest) { nearest = distance; rowStart = index + 1; }
          top += (rowHeights[index] ?? fallbackRow) + rowGap;
        }
        placement = { sectionId, columnStart, rowStart };
        valid = canPlaceTile(initialTiles, tile.id, placement, bottoms.get(sectionId) ?? 0);
      }
      last = { tileId: tile.id, sectionId, placement, valid, pointerX: move.clientX, pointerY: move.clientY, offsetX, offsetY, width: rect.width, height: rect.height, columnSpan: tile.columnSpan, rowSpan: tile.rowSpan, reservedRows: { ...reservedRows } };
      setGridPreview(last);
    }

    function cleanup(): void {
      if (handle.hasPointerCapture(pointerId)) handle.releasePointerCapture(pointerId);
      window.removeEventListener("pointermove", update);
      window.removeEventListener("pointerup", finish);
      window.removeEventListener("pointercancel", cancel);
      window.removeEventListener("keydown", keydown);
      setGridPreview(null);
    }
    function finish(up: PointerEvent): void {
      if (up.pointerId !== pointerId) return;
      update(up);
      const result = last;
      if (started && result?.valid && result.placement) {
        const destination = result.placement;
        const bottom = bottoms.get(destination.sectionId) ?? 0;
        updateDraft((current) => placeTile(current, tile.id, destination, bottom));
      }
      cleanup();
    }
    function cancel(cancelEvent: PointerEvent): void {
      if (cancelEvent.pointerId === pointerId) cleanup();
    }
    function keydown(keyEvent: KeyboardEvent): void {
      if (keyEvent.key === "Escape") cleanup();
    }
    handle.setPointerCapture(pointerId);
    window.addEventListener("pointermove", update);
    window.addEventListener("pointerup", finish);
    window.addEventListener("pointercancel", cancel);
    window.addEventListener("keydown", keydown);
  }

  /**
   * WHAT:    Resize a tile by dragging its bottom-right corner handle.
   * WHY:     Tile dimensions should be editable directly from the dashboard instead of a preset field.
   * HOW:     Track pointer movement against the section grid cell size and update tile spans in draft state.
   * PARAMS:  tileId: string - tile being resized.
   *          event: ReactPointerEvent<HTMLButtonElement> - resize handle pointer-down event.
   * RETURNS: void
   */
  function startTileResize(tileId: string, event: ReactPointerEvent<HTMLButtonElement>): void {
    event.preventDefault();
    event.stopPropagation();

    const tile = draft.tiles.find((entry) => entry.id === tileId);
    const grid = event.currentTarget.closest(".section-grid");
    if (!tile || !(grid instanceof HTMLElement)) {
      return;
    }

    const { columnGap, columnUnit, rowGap, rowUnit } = getGridMetrics(grid);
    const startX = event.clientX;
    const startY = event.clientY;
    const startColumnSpan = tile.columnSpan ?? 4;
    const startRowSpan = tile.rowSpan ?? 3;

    function handlePointerMove(moveEvent: PointerEvent): void {
      const deltaX = moveEvent.clientX - startX;
      const deltaY = moveEvent.clientY - startY;
      const nextColumnSpan = clampSpan(startColumnSpan + deltaX / (columnUnit + columnGap), GRID_MIN_COLUMN_SPAN, GRID_MAX_COLUMN_SPAN);
      const nextRowSpan = clampSpan(startRowSpan + deltaY / (rowUnit + rowGap), GRID_MIN_ROW_SPAN, GRID_MAX_ROW_SPAN);

      updateDraft((current) => ({
        ...current,
        tiles: current.tiles.map((entry) =>
          entry.id === tileId
            ? { ...entry, columnSpan: nextColumnSpan, rowSpan: nextRowSpan }
            : entry
        )
      }));
    }

    function handlePointerUp(): void {
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", handlePointerUp);
    }

    window.addEventListener("pointermove", handlePointerMove);
    window.addEventListener("pointerup", handlePointerUp, { once: true });
  }

  return (
    <main className={`min-h-screen ${getThemeClass(draft.settings.themeMode)} px-4 py-6 text-white sm:px-6 lg:px-8`}>
      <div className="mx-auto flex max-w-7xl flex-col gap-10">
        {message ? <p className="text-sm text-slate-200">{message}</p> : null}

        <div className="flex flex-col gap-6">
          {draft.settings.searchBarEnabled ? <SearchBar engineId={draft.settings.searchEngine} /> : null}

          {sections.length === 0 ? (
          <section className="grid-surface rounded-[2rem] border border-dashed border-white/15 p-10 text-center shadow-panel">
            <h2 className="text-2xl font-semibold tracking-tight">Your dashboard is empty</h2>
            <p className="mt-3 text-sm text-slate-300">Turn on Edit mode to add your first section and tiles.</p>
          </section>
        ) : isInteractive ? (
          <DndContext collisionDetection={collisionDetection} onDragEnd={handleSectionDragEnd} sensors={sensors}>
            <SortableContext items={sections.map((section) => getSectionSortableId(section.id))} strategy={verticalListSortingStrategy}>
              <div className="space-y-4">
                {sections.map((section) => (
                  <SortableSection id={section.id} key={section.id}>
                    {(sectionDragHandle) => (
                      <SectionContent
                        canConfigure={isEditMode}
                        onAddTile={() => openTileModal(section.id, null)}
                        onConfigure={() => openSectionModal(section.id)}
                        section={section}
                        sectionHandle={sectionDragHandle}
                      >
                      <SortableTileGrid bottom={sectionBottom(draft.tiles, section.id)} preview={gridPreview} sectionId={section.id}>
                        {section.tiles.map((tile) => (
                          <SortableTileCard
                            key={tile.id}
                            isGridDragging={gridPreview?.tileId === tile.id}
                            onConfigure={() => openTileModal(section.id, tile.id)}
                            onMoveStart={(event) => startGridTileDrag(tile, event)}
                            onResizeStart={(event) => startTileResize(tile.id, event)}
                            tile={tile}
                          />
                        ))}
                      </SortableTileGrid>
                      </SectionContent>
                    )}
                  </SortableSection>
                ))}
              </div>
            </SortableContext>
            {gridPreview ? (() => {
              const tile = sections.flatMap((section) => section.tiles).find((entry) => entry.id === gridPreview.tileId);
              return tile ? (
                <article aria-hidden="true" className="pointer-events-none fixed z-50 overflow-hidden rounded-[1.35rem] opacity-90 shadow-2xl" style={{ left: gridPreview.pointerX - gridPreview.offsetX, top: gridPreview.pointerY - gridPreview.offsetY, width: gridPreview.width, height: gridPreview.height, color: tile.textColor }}>
                  <TileBody tile={tile} />
                </article>
              ) : null;
            })() : null}
          </DndContext>
        ) : (
          <div className="space-y-4">
            {sections.map((section) => (
              <StaticSection key={section.id}>
                <SectionContent canConfigure={false} onAddTile={() => undefined} onConfigure={() => undefined} section={section} sectionHandle={null}>
                  <div className="section-grid">
                    {section.tiles.map((tile) => (
                      <StaticTileCard key={tile.id} onOpen={() => openTile(tile)} tile={tile} />
                    ))}
                  </div>
                </SectionContent>
              </StaticSection>
            ))}
          </div>
        )}
        </div>
      </div>

      <div className="fixed bottom-6 right-6 z-40 flex items-end gap-3">
        <div className="relative">
          {isUserMenuOpen ? (
            <div className="absolute bottom-full right-0 mb-3 min-w-56 overflow-hidden rounded-[1.35rem] border border-white/10 bg-[#081120]/95 p-2 shadow-panel backdrop-blur-xl">
              <button className="flex w-full items-center gap-2 rounded-2xl px-3 py-3 text-left text-sm text-white transition hover:bg-white/10" onClick={() => runUserMenuAction(openAppModal)} type="button">
                <Settings2 className="h-4 w-4" />
                App settings
              </button>
              <button className="flex w-full items-center gap-2 rounded-2xl px-3 py-3 text-left text-sm text-white transition hover:bg-white/10" onClick={() => runUserMenuAction(() => openSectionModal(null))} type="button">
                <Plus className="h-4 w-4" />
                Add section
              </button>
              {isAdmin ? (
                <>
                  <button className="flex w-full items-center gap-2 rounded-2xl px-3 py-3 text-left text-sm text-white transition hover:bg-white/10" onClick={() => runUserMenuAction(() => setUserCreationModal({ password: "", username: "" }))} type="button">
                    <UserPlus className="h-4 w-4" />
                    Create user
                  </button>
                  <button className="flex w-full items-center gap-2 rounded-2xl px-3 py-3 text-left text-sm text-white transition hover:bg-white/10" onClick={() => runUserMenuAction(() => setAdminPasswordModal({ confirmPassword: "", password: "" }))} type="button">
                    <UserRoundCog className="h-4 w-4" />
                    Admin password
                  </button>
                </>
              ) : null}
              <button className="flex w-full items-center gap-2 rounded-2xl px-3 py-3 text-left text-sm text-white transition hover:bg-white/10" onClick={() => runUserMenuAction(() => void handleLogout())} type="button">
                <LogOut className="h-4 w-4" />
                Logout
              </button>
            </div>
          ) : null}

          <button className="rounded-full border border-white/10 bg-[#081120]/90 px-4 py-3 text-sm font-medium text-white shadow-panel backdrop-blur-xl transition hover:bg-[#10192f]" onClick={() => setIsUserMenuOpen((current) => !current)} type="button">
            {username}
          </button>
        </div>

        <div className="flex items-center gap-3 rounded-full border border-white/10 bg-[#081120]/90 px-4 py-3 shadow-panel backdrop-blur-xl">
          <span className="text-sm font-medium text-white">Edit</span>
          <button
            aria-pressed={isEditMode}
            className={`relative h-7 w-12 rounded-full transition ${isEditMode ? "bg-violet-500" : "bg-white/15"}`}
            disabled={isSaving}
            onClick={() => {
              setIsUserMenuOpen(false);
              if (isEditMode) {
                void disableEditMode();
                return;
              }

              setIsEditMode(true);
            }}
            type="button"
          >
            <span className={`absolute top-1 h-5 w-5 rounded-full bg-white transition ${isEditMode ? "left-6" : "left-1"}`} />
          </button>
        </div>
      </div>

      {appModal ? (
        <ModalShell title="App settings">
          <div className="grid gap-4 md:grid-cols-2">
            <label className="space-y-2 text-sm text-slate-300">
              <span>Title</span>
              <input className="w-full rounded-2xl border border-white/10 bg-white/5 px-3 py-2 text-white" onChange={(event) => setAppModal((current) => (current ? { ...current, appTitle: event.target.value } : current))} value={appModal.appTitle} />
            </label>
            <label className="space-y-2 text-sm text-slate-300">
              <span>Theme</span>
              <select className="w-full rounded-2xl border border-white/10 bg-slate-950 px-3 py-2 text-white" onChange={(event) => setAppModal((current) => (current ? { ...current, themeMode: event.target.value as ThemeMode } : current))} value={appModal.themeMode}>
                {themeOptions.map((theme) => (
                  <option key={theme} value={theme}>
                    {theme}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-2 text-sm text-slate-300 md:col-span-2">
              <span>Tagline</span>
              <input className="w-full rounded-2xl border border-white/10 bg-white/5 px-3 py-2 text-white" onChange={(event) => setAppModal((current) => (current ? { ...current, tagline: event.target.value } : current))} value={appModal.tagline} />
            </label>
            <ColorField label="Accent color" onChange={(value) => setAppModal((current) => (current ? { ...current, accentColor: value } : current))} value={appModal.accentColor} />
            <label className="space-y-2 text-sm text-slate-300">
              <span>Panel opacity</span>
              <input className="w-full rounded-2xl border border-white/10 bg-white/5 px-3 py-2 text-white" max={100} min={10} onChange={(event) => setAppModal((current) => (current ? { ...current, panelOpacity: Number(event.target.value) } : current))} type="range" value={appModal.panelOpacity} />
            </label>
            <label className="flex items-center gap-3 rounded-2xl border border-white/10 bg-white/5 px-3 py-3 text-sm text-slate-300">
              <input checked={appModal.searchBarEnabled} className="h-4 w-4" onChange={(event) => setAppModal((current) => (current ? { ...current, searchBarEnabled: event.target.checked } : current))} type="checkbox" />
              Show search bar
            </label>
            <label className="space-y-2 text-sm text-slate-300">
              <span>Search engine</span>
              <select className="w-full rounded-2xl border border-white/10 bg-slate-950 px-3 py-2 text-white" onChange={(event) => setAppModal((current) => (current ? { ...current, searchEngine: event.target.value as SearchEngineId } : current))} value={appModal.searchEngine}>
                {searchEngineCatalog.map((engine) => (
                  <option key={engine.id} value={engine.id}>
                    {engine.label}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="mt-6 flex justify-end gap-3">
            <button className="rounded-2xl border border-white/10 bg-white/5 px-4 py-3 text-sm text-white" onClick={() => setAppModal(null)} type="button">
              Cancel
            </button>
            <button className="inline-flex items-center gap-2 rounded-2xl border border-white/10 bg-violet-500 px-4 py-3 text-sm font-semibold text-white disabled:opacity-60" disabled={isSaving} onClick={() => void saveAppSettings()} type="button">
              <Save className="h-4 w-4" />
              {isSaving ? "Saving..." : "Save"}
            </button>
          </div>
        </ModalShell>
      ) : null}

      {sectionModal ? (
        <ModalShell title={`Section settings: ${sectionModal.draft.title || "Untitled"}`}>
          <div className="grid gap-4 md:grid-cols-2">
            <label className="space-y-2 text-sm text-slate-300">
              <span>Title</span>
              <input className="w-full rounded-2xl border border-white/10 bg-white/5 px-3 py-2 text-white" onChange={(event) => setSectionModal((current) => (current ? { ...current, draft: { ...current.draft, title: event.target.value } } : current))} value={sectionModal.draft.title} />
            </label>
            <label className="space-y-2 text-sm text-slate-300">
              <span>Description</span>
              <input className="w-full rounded-2xl border border-white/10 bg-white/5 px-3 py-2 text-white" onChange={(event) => setSectionModal((current) => (current ? { ...current, draft: { ...current.draft, description: event.target.value } } : current))} value={sectionModal.draft.description} />
            </label>
            <label className="flex items-center gap-3 rounded-2xl border border-white/10 bg-white/5 px-3 py-3 text-sm text-slate-300">
              <input checked={sectionModal.draft.showTitle} className="h-4 w-4" onChange={(event) => setSectionModal((current) => (current ? { ...current, draft: { ...current.draft, showTitle: event.target.checked } } : current))} type="checkbox" />
              Show title
            </label>
            <label className="flex items-center gap-3 rounded-2xl border border-white/10 bg-white/5 px-3 py-3 text-sm text-slate-300">
              <input checked={sectionModal.draft.showDescription} className="h-4 w-4" onChange={(event) => setSectionModal((current) => (current ? { ...current, draft: { ...current.draft, showDescription: event.target.checked } } : current))} type="checkbox" />
              Show description
            </label>
            <label className="space-y-2 text-sm text-slate-300">
              <span>Default open behavior</span>
              <select className="w-full rounded-2xl border border-white/10 bg-slate-950 px-3 py-2 text-white" onChange={(event) => setSectionModal((current) => (current ? { ...current, draft: { ...current.draft, defaultOpenBehavior: event.target.value as OpenBehavior } } : current))} value={sectionModal.draft.defaultOpenBehavior}>
                {openBehaviorOptions.map((behavior) => (
                  <option key={behavior} value={behavior}>
                    {behavior}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-2 text-sm text-slate-300">
              <span>Default size</span>
              <select className="w-full rounded-2xl border border-white/10 bg-slate-950 px-3 py-2 text-white" onChange={(event) => setSectionModal((current) => (current ? { ...current, draft: { ...current.draft, defaultSize: event.target.value as TileSize } } : current))} value={sectionModal.draft.defaultSize}>
                <option value="small">small</option>
                <option value="medium">medium</option>
                <option value="wide">wide</option>
                <option value="tall">tall</option>
                <option value="hero">hero</option>
              </select>
            </label>
            <label className="space-y-2 text-sm text-slate-300">
              <span>Default variant</span>
              <select className="w-full rounded-2xl border border-white/10 bg-slate-950 px-3 py-2 text-white" onChange={(event) => setSectionModal((current) => (current ? { ...current, draft: { ...current.draft, defaultVariant: event.target.value as TileVariant } } : current))} value={sectionModal.draft.defaultVariant}>
                {variantOptions.map((variant) => (
                  <option key={variant} value={variant}>
                    {variant}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-2 text-sm text-slate-300">
              <span>Default icon source</span>
              <select className="w-full rounded-2xl border border-white/10 bg-slate-950 px-3 py-2 text-white" onChange={(event) => setSectionModal((current) => (current ? { ...current, draft: { ...current.draft, defaultIconType: event.target.value as IconType } } : current))} value={sectionModal.draft.defaultIconType}>
                <option value="library">Library</option>
                <option value="favicon">Favicon URL</option>
                <option value="none">No icon</option>
              </select>
            </label>
            <label className="space-y-2 text-sm text-slate-300">
              <span>Default library icon</span>
              <select className="w-full rounded-2xl border border-white/10 bg-slate-950 px-3 py-2 text-white" onChange={(event) => setSectionModal((current) => (current ? { ...current, draft: { ...current.draft, defaultIconValue: event.target.value } } : current))} value={sectionModal.draft.defaultIconValue}>
                {iconCatalog.map((icon) => (
                  <option key={icon.value} value={icon.value}>
                    {icon.label}
                  </option>
                ))}
              </select>
            </label>
            <ColorField label="Default background" onChange={(value) => setSectionModal((current) => (current ? { ...current, draft: { ...current.draft, defaultBackground: value } } : current))} value={sectionModal.draft.defaultBackground} />
            <ColorField label="Default text color" onChange={(value) => setSectionModal((current) => (current ? { ...current, draft: { ...current.draft, defaultTextColor: value } } : current))} value={sectionModal.draft.defaultTextColor} />
            <ColorField label="Default accent color" onChange={(value) => setSectionModal((current) => (current ? { ...current, draft: { ...current.draft, defaultAccentColor: value } } : current))} value={sectionModal.draft.defaultAccentColor} />
            <label className="space-y-2 text-sm text-slate-300">
              <span>Default title font size</span>
              <select className="w-full rounded-2xl border border-white/10 bg-slate-950 px-3 py-2 text-white" onChange={(event) => setSectionModal((current) => (current ? { ...current, draft: { ...current.draft, defaultTitleFontSize: event.target.value as TileFontSize } } : current))} value={sectionModal.draft.defaultTitleFontSize}>
                {fontSizeOptions.map((fontSize) => (
                  <option key={fontSize} value={fontSize}>
                    {fontSize}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-2 text-sm text-slate-300">
              <span>Default description font size</span>
              <select className="w-full rounded-2xl border border-white/10 bg-slate-950 px-3 py-2 text-white" onChange={(event) => setSectionModal((current) => (current ? { ...current, draft: { ...current.draft, defaultDescriptionFontSize: event.target.value as TileFontSize } } : current))} value={sectionModal.draft.defaultDescriptionFontSize}>
                {fontSizeOptions.map((fontSize) => (
                  <option key={fontSize} value={fontSize}>
                    {fontSize}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="mt-6 flex justify-between gap-3">
            <button className="rounded-2xl border border-rose-400/20 bg-rose-400/10 px-4 py-3 text-sm text-rose-100" onClick={() => void deleteSection()} type="button">
              Delete
            </button>
            <div className="flex gap-3">
              <button className="rounded-2xl border border-white/10 bg-white/5 px-4 py-3 text-sm text-white" onClick={() => setSectionModal(null)} type="button">
                Cancel
              </button>
              <button className="inline-flex items-center gap-2 rounded-2xl border border-white/10 bg-violet-500 px-4 py-3 text-sm font-semibold text-white disabled:opacity-60" disabled={isSaving} onClick={() => void saveSection()} type="button">
                <Save className="h-4 w-4" />
                {isSaving ? "Saving..." : "Save"}
              </button>
            </div>
          </div>
        </ModalShell>
      ) : null}

      {tileModal ? (
        <ModalShell title={`Tile settings: ${tileModal.draft.title || "Untitled"}`}>
          <div className="grid gap-4 md:grid-cols-2">
            <label className="space-y-2 text-sm text-slate-300">
              <span>Title</span>
              <input className="w-full rounded-2xl border border-white/10 bg-white/5 px-3 py-2 text-white" onChange={(event) => setTileModal((current) => (current ? { ...current, draft: { ...current.draft, title: event.target.value } } : current))} value={tileModal.draft.title} />
            </label>
            <label className="space-y-2 text-sm text-slate-300">
              <span>URL</span>
              <input className="w-full rounded-2xl border border-white/10 bg-white/5 px-3 py-2 text-white" onChange={(event) => setTileModal((current) => (current ? { ...current, draft: { ...current.draft, url: event.target.value } } : current))} value={tileModal.draft.url} />
            </label>
            <label className="space-y-2 text-sm text-slate-300 md:col-span-2">
              <span>Description</span>
              <input className="w-full rounded-2xl border border-white/10 bg-white/5 px-3 py-2 text-white" onChange={(event) => setTileModal((current) => (current ? { ...current, draft: { ...current.draft, description: event.target.value } } : current))} value={tileModal.draft.description} />
            </label>
            <label className="space-y-2 text-sm text-slate-300">
              <span>Section</span>
              <select className="w-full rounded-2xl border border-white/10 bg-slate-950 px-3 py-2 text-white" onChange={(event) => setTileModal((current) => (current ? { ...current, draft: { ...current.draft, sectionId: event.target.value } } : current))} value={tileModal.draft.sectionId}>
                {draft.sections.map((section) => (
                  <option key={section.id} value={section.id}>
                    {section.title}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-2 text-sm text-slate-300">
              <span>Open behavior</span>
              <select className="w-full rounded-2xl border border-white/10 bg-slate-950 px-3 py-2 text-white" onChange={(event) => setTileModal((current) => (current ? { ...current, draft: { ...current.draft, openInNewTab: event.target.value === "inherit" ? undefined : event.target.value === "new-tab" } } : current))} value={typeof tileModal.draft.openInNewTab === "boolean" ? (tileModal.draft.openInNewTab ? "new-tab" : "same-tab") : "inherit"}>
                <option value="inherit">Inherit from section</option>
                {openBehaviorOptions.map((behavior) => (
                  <option key={behavior} value={behavior}>
                    {behavior}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-2 text-sm text-slate-300">
              <span>Variant</span>
              <select className="w-full rounded-2xl border border-white/10 bg-slate-950 px-3 py-2 text-white" onChange={(event) => setTileModal((current) => (current ? { ...current, draft: { ...current.draft, variant: event.target.value === "inherit" ? undefined : (event.target.value as TileVariant) } } : current))} value={tileModal.draft.variant ?? "inherit"}>
                <option value="inherit">Inherit from section</option>
                {variantOptions.map((variant) => (
                  <option key={variant} value={variant}>
                    {variant}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-2 text-sm text-slate-300">
              <span>Icon source</span>
              <select className="w-full rounded-2xl border border-white/10 bg-slate-950 px-3 py-2 text-white" onChange={(event) => setTileModal((current) => (current ? { ...current, draft: { ...current.draft, iconType: event.target.value === "inherit" ? undefined : (event.target.value as IconType) } } : current))} value={tileModal.draft.iconType ?? "inherit"}>
                <option value="inherit">Inherit from section</option>
                <option value="library">Library</option>
                <option value="favicon">Favicon URL</option>
                <option value="none">No icon</option>
              </select>
            </label>
            <label className="space-y-2 text-sm text-slate-300">
              <span>Library icon</span>
              <select className="w-full rounded-2xl border border-white/10 bg-slate-950 px-3 py-2 text-white" onChange={(event) => setTileModal((current) => (current ? { ...current, draft: { ...current.draft, iconValue: event.target.value === "inherit" ? undefined : event.target.value } } : current))} value={tileModal.draft.iconValue ?? "inherit"}>
                <option value="inherit">Inherit from section</option>
                {iconCatalog.map((icon) => (
                  <option key={icon.value} value={icon.value}>
                    {icon.label}
                  </option>
                ))}
              </select>
            </label>
            <ColorOverrideField effectiveValue={resolveTile(draft.sections.find((section) => section.id === tileModal.draft.sectionId) ?? draft.sections[0], tileModal.draft).background} label="Background" onChange={(value) => setTileModal((current) => (current ? { ...current, draft: { ...current.draft, background: value } } : current))} onReset={() => setTileModal((current) => (current ? { ...current, draft: { ...current.draft, background: undefined } } : current))} value={tileModal.draft.background} />
            <ColorOverrideField effectiveValue={resolveTile(draft.sections.find((section) => section.id === tileModal.draft.sectionId) ?? draft.sections[0], tileModal.draft).textColor} label="Text color" onChange={(value) => setTileModal((current) => (current ? { ...current, draft: { ...current.draft, textColor: value } } : current))} onReset={() => setTileModal((current) => (current ? { ...current, draft: { ...current.draft, textColor: undefined } } : current))} value={tileModal.draft.textColor} />
            <ColorOverrideField effectiveValue={resolveTile(draft.sections.find((section) => section.id === tileModal.draft.sectionId) ?? draft.sections[0], tileModal.draft).accentColor} label="Accent color" onChange={(value) => setTileModal((current) => (current ? { ...current, draft: { ...current.draft, accentColor: value } } : current))} onReset={() => setTileModal((current) => (current ? { ...current, draft: { ...current.draft, accentColor: undefined } } : current))} value={tileModal.draft.accentColor} />
            <label className="space-y-2 text-sm text-slate-300">
              <span>Title font size</span>
              <select className="w-full rounded-2xl border border-white/10 bg-slate-950 px-3 py-2 text-white" onChange={(event) => setTileModal((current) => (current ? { ...current, draft: { ...current.draft, titleFontSize: event.target.value === "inherit" ? undefined : (event.target.value as TileFontSize) } } : current))} value={tileModal.draft.titleFontSize ?? "inherit"}>
                <option value="inherit">Inherit from section</option>
                {fontSizeOptions.map((fontSize) => (
                  <option key={fontSize} value={fontSize}>
                    {fontSize}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-2 text-sm text-slate-300">
              <span>Description font size</span>
              <select className="w-full rounded-2xl border border-white/10 bg-slate-950 px-3 py-2 text-white" onChange={(event) => setTileModal((current) => (current ? { ...current, draft: { ...current.draft, descriptionFontSize: event.target.value === "inherit" ? undefined : (event.target.value as TileFontSize) } } : current))} value={tileModal.draft.descriptionFontSize ?? "inherit"}>
                <option value="inherit">Inherit from section</option>
                {fontSizeOptions.map((fontSize) => (
                  <option key={fontSize} value={fontSize}>
                    {fontSize}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="mt-6 flex justify-between gap-3">
            <button className="rounded-2xl border border-rose-400/20 bg-rose-400/10 px-4 py-3 text-sm text-rose-100" onClick={() => void deleteTile()} type="button">
              Delete
            </button>
            <div className="flex gap-3">
              <button className="rounded-2xl border border-white/10 bg-white/5 px-4 py-3 text-sm text-white" onClick={() => setTileModal(null)} type="button">
                Cancel
              </button>
              <button className="inline-flex items-center gap-2 rounded-2xl border border-white/10 bg-violet-500 px-4 py-3 text-sm font-semibold text-white disabled:opacity-60" disabled={isSaving} onClick={() => void saveTile()} type="button">
                <Save className="h-4 w-4" />
                {isSaving ? "Saving..." : "Save"}
              </button>
            </div>
          </div>
        </ModalShell>
      ) : null}

      {userCreationModal ? (
        <ModalShell title="Create user">
          <div className="grid gap-4">
            <label className="space-y-2 text-sm text-slate-300">
              <span>Username</span>
              <input className="w-full rounded-2xl border border-white/10 bg-white/5 px-3 py-2 text-white" onChange={(event) => setUserCreationModal((current) => (current ? { ...current, username: event.target.value } : current))} value={userCreationModal.username} />
            </label>
            <label className="space-y-2 text-sm text-slate-300">
              <span>Password</span>
              <input className="w-full rounded-2xl border border-white/10 bg-white/5 px-3 py-2 text-white" onChange={(event) => setUserCreationModal((current) => (current ? { ...current, password: event.target.value } : current))} type="password" value={userCreationModal.password} />
            </label>
          </div>
          <div className="mt-6 flex justify-end gap-3">
            <button className="rounded-2xl border border-white/10 bg-white/5 px-4 py-3 text-sm text-white" onClick={() => setUserCreationModal(null)} type="button">
              Cancel
            </button>
            <button className="inline-flex items-center gap-2 rounded-2xl border border-white/10 bg-violet-500 px-4 py-3 text-sm font-semibold text-white disabled:opacity-60" disabled={isSaving} onClick={() => void createDashboardUser()} type="button">
              <Save className="h-4 w-4" />
              {isSaving ? "Saving..." : "Save"}
            </button>
          </div>
        </ModalShell>
      ) : null}

      {adminPasswordModal ? (
        <ModalShell title="Change admin password">
          <div className="grid gap-4">
            <label className="space-y-2 text-sm text-slate-300">
              <span>New password</span>
              <input className="w-full rounded-2xl border border-white/10 bg-white/5 px-3 py-2 text-white" onChange={(event) => setAdminPasswordModal((current) => (current ? { ...current, password: event.target.value } : current))} type="password" value={adminPasswordModal.password} />
            </label>
            <label className="space-y-2 text-sm text-slate-300">
              <span>Confirm password</span>
              <input className="w-full rounded-2xl border border-white/10 bg-white/5 px-3 py-2 text-white" onChange={(event) => setAdminPasswordModal((current) => (current ? { ...current, confirmPassword: event.target.value } : current))} type="password" value={adminPasswordModal.confirmPassword} />
            </label>
          </div>
          <div className="mt-6 flex justify-end gap-3">
            <button className="rounded-2xl border border-white/10 bg-white/5 px-4 py-3 text-sm text-white" onClick={() => setAdminPasswordModal(null)} type="button">
              Cancel
            </button>
            <button className="inline-flex items-center gap-2 rounded-2xl border border-white/10 bg-violet-500 px-4 py-3 text-sm font-semibold text-white disabled:opacity-60" disabled={isSaving} onClick={() => void saveAdminPassword()} type="button">
              <Save className="h-4 w-4" />
              {isSaving ? "Saving..." : "Save"}
            </button>
          </div>
        </ModalShell>
      ) : null}
    </main>
  );
}

/**
 * WHAT:    Render the shared non-draggable section shell.
 * WHY:     The server and initial client render need a stable section wrapper before sortable bindings attach.
 * HOW:     Render the section container without drag bindings.
 * PARAMS:  children: React.ReactNode - section content.
 * RETURNS: ReactElement - static section wrapper.
 */
function StaticSection({ children }: { children: React.ReactNode }): ReactElement {
  return <section className="space-y-2">{children}</section>;
}

/**
 * WHAT:    Render section chrome and optional edit actions.
 * WHY:     Both static and sortable section layouts share the same visible content.
 * HOW:     Render titles, descriptions, optional edit buttons, and a shared highlighted shell around caller-provided tile content.
 * PARAMS:  section: Resolved section with tiles.
 *          canConfigure: boolean - whether edit controls should appear.
 *          onAddTile: () => void - add tile action.
 *          onConfigure: () => void - open section settings.
 *          sectionHandle: React.ReactNode - sortable section handle shown in edit mode.
 *          children: React.ReactNode - tile grid content.
 * RETURNS: ReactElement - section content shell.
 */
function SectionContent({ canConfigure, children, onAddTile, onConfigure, section, sectionHandle }: { canConfigure: boolean; children: React.ReactNode; onAddTile: () => void; onConfigure: () => void; section: ReturnType<typeof buildDashboardSections>[number]; sectionHandle: React.ReactNode }): ReactElement {
  return (
    <div className="section-shell">
      <div className="flex flex-col gap-1.5 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-0.5">
          {section.showTitle ? <h2 className="text-xl font-semibold tracking-tight">{section.title}</h2> : null}
          {section.showDescription ? <p className="text-sm text-slate-300">{section.description}</p> : null}
        </div>
        {canConfigure ? (
          <div className="flex items-center gap-2 self-start">
            {sectionHandle}
            <button aria-label="Add tile" className="rounded-2xl border border-white/10 bg-white/5 p-2" onClick={onAddTile} type="button">
              <Plus className="h-4 w-4" />
            </button>
            <button aria-label="Configure section" className="rounded-2xl border border-white/10 bg-white/5 p-2" onClick={onConfigure} type="button">
              <Settings2 className="h-4 w-4" />
            </button>
          </div>
        ) : null}
      </div>
      {children}
    </div>
  );
}

/** WHAT: Render editable tile controls in the tile grid without sortable transforms. HOW: Route the drag handle to direct grid placement while preserving settings and resize actions. */
function SortableTileCard({ isGridDragging, onConfigure, onMoveStart, onResizeStart, tile }: { isGridDragging: boolean; onConfigure: () => void; onMoveStart: (event: ReactPointerEvent<HTMLButtonElement>) => void; onResizeStart: (event: ReactPointerEvent<HTMLButtonElement>) => void; tile: ResolvedTileRecord }): ReactElement {
  const style = {
    ...getTileLayoutStyle(tile),
    "--tile-glow-color": `${tile.accentColor}66`,
    color: tile.textColor
  } as CSSProperties;

  return (
    <article className={`group relative overflow-hidden rounded-[1.35rem] transition duration-200 hover:shadow-glow has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-violet-400/80 active:brightness-95 motion-reduce:transition-none ${isGridDragging ? "opacity-20" : ""}`} style={style}>
      <div aria-hidden="true" className="absolute inset-x-0 top-0 h-24 opacity-70 blur-2xl transition-opacity duration-200 group-hover:opacity-100 motion-reduce:transition-none" style={{ background: `linear-gradient(90deg, ${tile.accentColor}88, transparent)` }} />
      <div className="absolute left-3 top-3 z-10 flex items-center gap-2 opacity-0 transition group-hover:opacity-100 focus-within:opacity-100">
        <button aria-label="Configure tile" className="rounded-xl border border-white/10 bg-black/35 p-2 text-white/85" onClick={(event) => {
          event.stopPropagation();
          onConfigure();
        }} type="button">
          <Settings2 className="h-4 w-4" />
        </button>
        <button aria-label="Reorder tile" className="cursor-move rounded-xl border border-white/10 bg-black/35 p-2 text-white/85" onClick={(event) => event.stopPropagation()} onPointerDown={onMoveStart} type="button">
          <GripVertical className="h-4 w-4" />
        </button>
      </div>
      <button
        aria-label="Resize tile"
        className="absolute bottom-3 right-3 z-10 h-6 w-6 cursor-se-resize rounded-lg border border-white/10 bg-black/35 text-white/70 opacity-0 transition group-hover:opacity-100 focus-visible:opacity-100"
        onClick={(event) => event.stopPropagation()}
        onPointerDown={onResizeStart}
        tabIndex={-1}
        type="button"
      >
        <span className="pointer-events-none absolute bottom-1.5 right-1.5 h-2.5 w-2.5 border-b border-r border-white/80" />
      </button>
      <TileBody tile={tile} />
    </article>
  );
}

/**
 * WHAT:    Render a static tile card used outside edit mode.
 * WHY:     View mode should not show any editing affordances or drag behavior.
 * HOW:     Reuse the same tile visuals without drag or settings bindings.
 * PARAMS:  tile: ResolvedTileRecord - tile data.
 *          onOpen: () => void - launch the tile URL.
 * RETURNS: ReactElement - non-editable tile card.
 */
function StaticTileCard({ onOpen, tile }: { onOpen: () => void; tile: ResolvedTileRecord }): ReactElement {
  const style = {
    ...getTileLayoutStyle(tile),
    "--tile-glow-color": `${tile.accentColor}66`,
    color: tile.textColor
  } as CSSProperties;

  return (
    <article className="group relative cursor-pointer overflow-hidden rounded-[1.35rem] transition duration-200 hover:shadow-glow focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-400/80 active:brightness-95 motion-reduce:transition-none" onClick={onOpen} onKeyDown={(event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        onOpen();
      }
    }} role="link" style={style} tabIndex={0}>
      <div aria-hidden="true" className="absolute inset-x-0 top-0 h-24 opacity-70 blur-2xl transition-opacity duration-200 group-hover:opacity-100 motion-reduce:transition-none" style={{ background: `linear-gradient(90deg, ${tile.accentColor}88, transparent)` }} />
      <TileBody tile={tile} />
    </article>
  );
}

/**
 * WHAT:    Render the shared visual body of a tile.
 * WHY:     Static and editable tiles should display identical content.
 * HOW:     Render a horizontal tile layout with a full-height icon panel locked to one grid unit, a divided text area, and optional description text only when the tile is taller than one row.
 * PARAMS:  tile: ResolvedTileRecord - tile data.
 * RETURNS: ReactElement - tile content body.
 */
function TileBody({ tile }: { tile: ResolvedTileRecord }): ReactElement {
  const showDescription = tile.rowSpan > 1 && Boolean(tile.description);
  const surfaceStyle = {
    background: tile.variant === "solid" ? tile.background : undefined
  };
  const titleFontSizeClass = getFontSizeClass(tile.titleFontSize);
  const descriptionFontSizeClass = getFontSizeClass(tile.descriptionFontSize);

  return (
    <div className="relative flex h-full min-h-0 overflow-hidden rounded-[1.35rem] border border-white/10 bg-black/6 shadow-panel transition-colors duration-200 group-hover:border-white/20 motion-reduce:transition-none" style={surfaceStyle}>
      <div className="flex w-[var(--tile-row-height)] shrink-0 items-center justify-center bg-black/20">
        <IconRenderer accentColor={tile.accentColor} faviconUrl={tile.faviconUrl} iconType={tile.iconType} iconValue={tile.iconValue} title={tile.title} />
      </div>
      <div className="flex min-w-0 flex-1 flex-col justify-center border-l border-white/10 bg-black/6 px-4 py-3">
        <h3 className={`line-clamp-2 min-w-0 overflow-hidden text-left font-semibold uppercase tracking-[0.08em] text-white/96 ${titleFontSizeClass}`}>{tile.title}</h3>
        {showDescription ? <p className={`mt-2 line-clamp-2 max-w-xl text-left leading-relaxed text-white/70 ${descriptionFontSizeClass}`}>{tile.description}</p> : null}
      </div>
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 bg-white/0 transition-colors duration-200 group-hover:bg-white/[0.05] motion-reduce:transition-none" />
    </div>
  );
}

/**
 * WHAT:    Render a color input field.
 * WHY:     Section and app settings both need a compact reusable color picker.
 * HOW:     Render a labeled `<input type="color">` control.
 * PARAMS:  label: string - field label.
 *          value: string - selected color.
 *          onChange: (value: string) => void - change callback.
 * RETURNS: ReactElement - color field.
 */
function ColorField({ label, onChange, value }: { label: string; onChange: (value: string) => void; value: string }): ReactElement {
  return (
    <label className="space-y-2 text-sm text-slate-300">
      <span>{label}</span>
      <input className="h-11 w-full rounded-2xl border border-white/10 bg-transparent px-2 py-2" onChange={(event) => onChange(event.target.value)} type="color" value={value} />
    </label>
  );
}

/**
 * WHAT:    Render an override-aware color field for tiles.
 * WHY:     Tile settings may inherit colors from their parent section.
 * HOW:     Show the effective color and provide a reset button that clears the override.
 * PARAMS:  label: string - field label.
 *          value: string | undefined - current override.
 *          effectiveValue: string - inherited fallback color.
 *          onChange: (value: string) => void - override change handler.
 *          onReset: () => void - clear override handler.
 * RETURNS: ReactElement - tile color override field.
 */
function ColorOverrideField({ effectiveValue, label, onChange, onReset, value }: { effectiveValue: string; label: string; onChange: (value: string) => void; onReset: () => void; value: string | undefined }): ReactElement {
  return (
    <div className="space-y-2">
      <ColorField label={label} onChange={onChange} value={value ?? effectiveValue} />
      <button className="rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-xs text-slate-200" onClick={onReset} type="button">
        Use section default
      </button>
    </div>
  );
}

export function Homepage(props: HomepageProps): ReactElement {
  return <HomepageEditor {...props} />;
}
