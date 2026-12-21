import type { Marker, Report } from "./labs"
import { symbols } from "./symbols"

const icons = import.meta.glob<string>("./icons/*.svg", {
  eager: true,
  query: "?inline",
  import: "default"
})

export type SymbolName = keyof typeof symbols

export function markerIcon(marker: Marker): SymbolName {
  return marker.id === "homocysteine" ? "molecule" : marker.cat
}

export function Icon({ name, size = 20 }: { name: SymbolName; size?: number }) {
  const symbol = symbols[name]
  const url = icons[`./icons/${symbol}.svg`]
  return (
    <span
      className="symbol"
      aria-hidden
      data-symbol={symbol}
      style={{ width: size, height: size, maskImage: `url("${url}")` }}
    />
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
