import type { LucideIcon } from "lucide-react";
import {
  Activity,
  Box,
  Compass,
  Cpu,
  Download,
  Globe,
  Info,
  LayoutDashboard,
  Server,
  Settings,
  Terminal,
} from "lucide-react";

export type NavRouteId =
  | "overview"
  | "discover"
  | "models"
  | "downloads"
  | "playground"
  | "hardware"
  | "benchmark"
  | "aiEngine"
  | "apiServer"
  | "lanWeb"
  | "settings"
  | "about";

export interface NavItem {
  id: NavRouteId;
  labelKey: string;
  section: "core" | "system";
  icon: LucideIcon;
  planned?: boolean;
}

export const NAV_ITEMS: readonly NavItem[] = [
  {
    id: "overview",
    labelKey: "nav.overview",
    section: "core",
    icon: LayoutDashboard,
  },
  {
    id: "discover",
    labelKey: "nav.discover",
    section: "core",
    icon: Compass,
  },
  {
    id: "models",
    labelKey: "nav.models",
    section: "core",
    icon: Box,
  },
  {
    id: "downloads",
    labelKey: "nav.downloads",
    section: "core",
    icon: Download,
  },
  {
    id: "playground",
    labelKey: "nav.playground",
    section: "core",
    icon: Terminal,
  },
  {
    id: "hardware",
    labelKey: "nav.hardware",
    section: "system",
    icon: Cpu,
  },
  {
    id: "benchmark",
    labelKey: "nav.benchmark",
    section: "system",
    icon: Activity,
  },
  {
    id: "aiEngine",
    labelKey: "nav.aiEngine",
    section: "system",
    icon: Cpu,
  },
  {
    id: "apiServer",
    labelKey: "nav.apiServer",
    section: "system",
    icon: Server,
  },
  {
    id: "lanWeb",
    labelKey: "nav.lanWeb",
    section: "system",
    icon: Globe,
  },
  {
    id: "settings",
    labelKey: "nav.settings",
    section: "system",
    icon: Settings,
  },
  {
    id: "about",
    labelKey: "nav.about",
    section: "system",
    icon: Info,
  },
] as const;
