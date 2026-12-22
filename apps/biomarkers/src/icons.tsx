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

export const providerLogos: Record<HealthRecord["source"], string> = {
  function: "/logos/function.png",
  labcorp: "/logos/labcorp-mark.svg",
  quest: "/logos/quest.png",
  kaiser: "/logos/kaiser-mark.svg",
  medlife: "/logos/medlife.png",
  sutter: "/logos/sutter.png",
  elevate: "/logos/elevate.jpg",
  cpo: "/logos/cpo.png"
}

export function ProviderLogo({ source }: { source: HealthRecord["source"] }) {
  return <img className="provider-logo" data-source={source} src={providerLogos[source]} alt="" />
}
