/*
WHAT:    Shared domain types for MiCasa dashboard state and admin editing.
WHY:     A single type module keeps storage, APIs, and UI components aligned.
HOW:     Define explicit TypeScript types for users, settings, sections, tiles, and payloads.
PARAMS:  none
RETURNS: none
*/
import type { SearchEngineId } from "@/lib/search";

export type ThemeMode = "midnight" | "aurora" | "sunset";

export type TileSize = "small" | "medium" | "wide" | "tall" | "hero";

export type TileVariant = "glass" | "solid" | "outline";

export type TileFontSize = "xs" | "sm" | "base" | "lg" | "xl";

export type IconType = "library" | "favicon" | "none";

export type OpenBehavior = "same-tab" | "new-tab";

export type UserRole = "admin" | "user";

export type UserRecord = {
  id: string;
  username: string;
  passwordHash: string;
  role: UserRole;
  createdAt: string;
};

export type SettingsRecord = {
  appTitle: string;
  tagline: string;
  themeMode: ThemeMode;
  accentColor: string;
  panelOpacity: number;
  searchBarEnabled: boolean;
  searchEngine: SearchEngineId;
};

export type SectionRecord = {
  id: string;
  title: string;
  description: string;
  order: number;
  showTitle: boolean;
  showDescription: boolean;
  defaultOpenBehavior: OpenBehavior;
  defaultIconType: IconType;
  defaultIconValue: string;
  defaultSize: TileSize;
  defaultVariant: TileVariant;
  defaultBackground: string;
  defaultTextColor: string;
  defaultAccentColor: string;
  defaultTitleFontSize: TileFontSize;
  defaultDescriptionFontSize: TileFontSize;
};

export type TileRecord = {
  id: string;
  sectionId: string;
  title: string;
  description: string;
  url: string;
  openInNewTab?: boolean;
  iconType?: IconType;
  iconValue?: string;
  faviconUrl?: string;
  columnStart?: number;
  rowStart?: number;
  columnSpan?: number;
  rowSpan?: number;
  size?: TileSize;
  variant?: TileVariant;
  background?: string;
  textColor?: string;
  accentColor?: string;
  titleFontSize?: TileFontSize;
  descriptionFontSize?: TileFontSize;
  order: number;
};

export type ResolvedTileRecord = Omit<TileRecord, "openInNewTab" | "iconType" | "iconValue" | "columnStart" | "rowStart" | "columnSpan" | "rowSpan" | "size" | "variant" | "background" | "textColor" | "accentColor"> & {
  openInNewTab: boolean;
  iconType: IconType;
  iconValue: string;
  columnStart: number;
  rowStart: number;
  columnSpan: number;
  rowSpan: number;
  size: TileSize;
  variant: TileVariant;
  background: string;
  textColor: string;
  accentColor: string;
  titleFontSize: TileFontSize;
  descriptionFontSize: TileFontSize;
};

export type DashboardConfig = {
  settings: SettingsRecord;
  sections: SectionRecord[];
  tiles: TileRecord[];
};

export type PersistedState = {
  users: UserRecord[];
  dashboards: Record<string, DashboardConfig>;
};

export type SaveConfigPayload = DashboardConfig;
