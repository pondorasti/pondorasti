import type { Marker } from "./labs"
import type { HealthRecord } from "./records"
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

const logos: Partial<Record<HealthRecord["source"], string>> = {
  function: "/logos/function.png",
  labcorp: "/logos/labcorp-mark.svg",
  quest: "/logos/quest.png",
  kaiser: "/logos/kaiser-mark.svg"
}

export function RecordIcon({
  report,
  compact = false
}: {
  report: HealthRecord
  compact?: boolean
}) {
  const source = report.source
  if (!logos[source] && "kind" in report) {
    const icon =
      report.kind === "echo" ? "heart" : report.kind === "document" ? "reports" : "imaging"
    return (
      <span className="lab-logo study-icon" data-color={icon}>
        <Icon name={icon} size={compact ? 15 : 19} />
      </span>
    )
  }
  return <img className="lab-logo" data-source={source} src={logos[source]} alt="" />
}
