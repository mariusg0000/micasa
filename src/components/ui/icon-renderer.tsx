/*
WHAT:    Tile icon renderer supporting curated Lucide icons and target favicons.
WHY:     MiCasa tiles need consistent visual identity even when external favicon retrieval fails.
HOW:     Choose between a library icon, a favicon URL, or a text fallback derived from the tile title.
PARAMS:  none
RETURNS: JSX.Element - rendered icon content for a tile.
*/
import Image from "next/image";
import type { ReactElement } from "react";

import { iconMap } from "@/lib/icons";
import { type IconType } from "@/lib/types";

type IconRendererProps = {
  iconType: IconType;
  iconValue: string;
  faviconUrl?: string;
  title: string;
  accentColor: string;
};

/**
 * WHAT:    Render an icon for a dashboard tile.
 * WHY:     Tiles need a consistent icon area regardless of icon source.
 * HOW:     Render a Lucide icon, a favicon image, or a title-based fallback glyph.
 * PARAMS:  props: IconRendererProps - icon settings plus tile metadata.
 * RETURNS: JSX.Element - icon surface sized for the compact dashboard button layout.
 */
export function IconRenderer({ iconType, iconValue, faviconUrl, title, accentColor }: IconRendererProps): ReactElement {
  const fallbackLabel = title.slice(0, 1).toUpperCase() || "M";

  if (iconType === "library") {
    const Icon = iconMap[iconValue] ?? iconMap.house;
    return <Icon aria-hidden="true" className="h-8 w-8" style={{ color: accentColor }} />;
  }

  if (iconType === "favicon" && faviconUrl) {
    return (
      <span className="relative block h-10 w-10 overflow-hidden rounded-md p-1">
        <Image alt="" fill sizes="40px" src={faviconUrl} unoptimized />
      </span>
    );
  }

  return (
    <span
      aria-hidden="true"
      className="flex h-10 w-10 items-center justify-center rounded-lg text-2xl font-semibold"
      style={{ color: accentColor }}
    >
      {fallbackLabel}
    </span>
  );
}
