import { Tooltip } from "@base-ui/react/tooltip"
import type { ReactNode } from "react"
import type { ResultCounts } from "./distribution"

export default function DistributionTooltip({
  counts,
  total,
  children
}: {
  counts: ResultCounts
  total: string
  children: ReactNode
}) {
  return (
    <Tooltip.Root>
      <Tooltip.Trigger
        render={<span />}
        role="img"
        className="mini-distribution"
        delay={0}
        aria-label={[total, ...counts.map(({ label, count }) => `${count} ${label}`)].join(", ")}
      >
        {children}
      </Tooltip.Trigger>
      <Tooltip.Portal>
        <Tooltip.Positioner className="distribution-positioner" side="left" sideOffset={12}>
          <Tooltip.Popup className="distribution-tooltip">
            <strong>{total}</strong>
            {counts.map(({ label, count, color }) => (
              <span key={label}>
                <i style={{ backgroundColor: color }} />
                {label}
                <b>{count}</b>
              </span>
            ))}
          </Tooltip.Popup>
        </Tooltip.Positioner>
      </Tooltip.Portal>
    </Tooltip.Root>
  )
}
