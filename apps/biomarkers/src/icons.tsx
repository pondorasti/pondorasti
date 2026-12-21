import type { Marker, Report } from "./labs"
import {
  Heart,
  List,
  FileText,
  Utensils,
  Search,
  PanelLeft,
  ChevronRight,
  ChevronLeft,
  ArrowUpRight,
  BriefcaseMedical,
  Droplets,
  Droplet,
  Flame,
  HeartPulse,
  Sun,
  Fish,
  Leaf,
  ShieldHalf,
  Bug,
  Asterisk,
  Pill
} from "lucide-react"
import { symbols } from "./symbols"

const fallback = {
  summary: Heart,
  results: List,
  reports: FileText,
  food: Utensils,
  search: Search,
  sidebar: PanelLeft,
  next: ChevronRight,
  back: ChevronLeft,
  external: ArrowUpRight,
  heart: Heart,
  liver: BriefcaseMedical,
  kidney: Droplets,
  blood: Droplet,
  metab: Flame,
  hormone: HeartPulse,
  vit: Sun,
  omega: Fish,
  gut: Leaf,
  immune: ShieldHalf,
  infect: Bug,
  cancer: Asterisk,
  molecule: Pill
}
export type SymbolName = keyof typeof symbols

export function markerIcon(marker: Marker): SymbolName {
  return marker.id === "homocysteine" ? "molecule" : marker.cat
}

export function Icon({ name, size = 20 }: { name: SymbolName; size?: number }) {
  const Fallback = fallback[name]
  return (
    <span
      className="symbol"
      aria-hidden
      data-symbol={symbols[name]}
      style={{ width: size, height: size }}
    >
      <Fallback size={size} />
    </span>
  )
}

const logos: Record<Report["source"], string> = {
  function: "/logos/function.png",
  labcorp: "/logos/labcorp-mark.svg",
  quest: "/logos/quest.png",
  kaiser: "/logos/kaiser-mark.svg"
}

export function LabLogo({ report }: { report: Report }) {
  return <img className="lab-logo" data-source={report.source} src={logos[report.source]} alt="" />
}
