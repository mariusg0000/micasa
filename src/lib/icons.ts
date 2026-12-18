/*
WHAT:    Curated icon catalog used by the MiCasa tile editor and renderer.
WHY:     The dashboard needs a stable set of library icons without exposing the full icon package API.
HOW:     Export icon metadata and a lookup table mapping stored keys to Lucide components.
PARAMS:  none
RETURNS: none
*/
import {
  BookOpen,
  Briefcase,
  Cloud,
  Cpu,
  Database,
  Folder,
  Globe,
  HardDrive,
  House,
  Monitor,
  Router,
  Search,
  Server,
  Shield,
  Tv,
  Zap,
  type LucideIcon
} from "lucide-react";

export const iconCatalog = [
  { label: "House", value: "house" },
  { label: "Server", value: "server" },
  { label: "Monitor", value: "monitor" },
  { label: "Folder", value: "folder" },
  { label: "Globe", value: "globe" },
  { label: "Database", value: "database" },
  { label: "Cloud", value: "cloud" },
  { label: "Router", value: "router" },
  { label: "CPU", value: "cpu" },
  { label: "Shield", value: "shield" },
  { label: "Search", value: "search" },
  { label: "TV", value: "tv" },
  { label: "Storage", value: "storage" },
  { label: "Work", value: "work" },
  { label: "Read", value: "read" },
  { label: "Flash", value: "flash" }
] as const;

export const iconMap: Record<string, LucideIcon> = {
  book: BookOpen,
  cloud: Cloud,
  cpu: Cpu,
  database: Database,
  flash: Zap,
  folder: Folder,
  globe: Globe,
  house: House,
  monitor: Monitor,
  read: BookOpen,
  router: Router,
  search: Search,
  server: Server,
  shield: Shield,
  storage: HardDrive,
  tv: Tv,
  work: Briefcase
};
