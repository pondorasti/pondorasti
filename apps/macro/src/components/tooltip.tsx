import { Tooltip } from "@base-ui/react/tooltip"
import { type ReactElement, useState } from "react"

/** What a chart shows on hover: a heading, then labeled values with an optional color key. */
export interface Tip {
  title: string
  /** `swatch` is the classes of a small color key (size is set here). */
  rows: { label: string; value: string; swatch?: string }[]
  note?: string
}

export type TipHandle = Tooltip.Handle<Tip>

/** One tooltip per chart, shared by all its marks, so it slides between them as you move. */
export const useTip = (): TipHandle => useState(() => Tooltip.createHandle<Tip>())[0]

/** A chart mark that shows `tip` on hover or focus. `render` is the mark's own element. */
export function TipTrigger({
  handle,
  tip,
  render
}: {
  handle: TipHandle
  tip: Tip
  render: ReactElement
}) {
  return <Tooltip.Trigger handle={handle} payload={tip} delay={0} render={render} />
}

/**
 * The chart's tooltip. With `follow`, it sits by the pointer instead of the hovered mark, for
 * bars whose column is the hover target but whose bar can be short.
 */
export function ChartTip({ handle, follow = false }: { handle: TipHandle; follow?: boolean }) {
  return (
    <Tooltip.Root handle={handle} disableHoverablePopup trackCursorAxis={follow ? "both" : "none"}>
      {({ payload }) =>
        payload && (
          <Tooltip.Portal>
            <Tooltip.Positioner
              side="top"
              sideOffset={12}
              collisionPadding={8}
              className={`z-50 ${
                follow
                  ? ""
                  : "transition-[top,left,right,bottom,transform] duration-150 ease-out data-instant:transition-none"
              }`}
            >
              <Tooltip.Popup className="min-w-36 rounded-xl bg-surface px-3 py-2.5 text-xs shadow-lg ring-1 ring-line transition-opacity duration-100 data-ending-style:opacity-0 data-starting-style:opacity-0">
                <p className="font-medium text-ink">{payload.title}</p>
                <dl className="mt-1.5 space-y-1 empty:hidden">
                  {payload.rows.map((row) => (
                    <div key={row.label} className="flex items-center justify-between gap-4">
                      <dt className="inline-flex items-center gap-1.5 text-muted">
                        {row.swatch && <span className={`size-2 ${row.swatch}`} />}
                        {row.label}
                      </dt>
                      <dd className="text-ink tabular-nums">{row.value}</dd>
                    </div>
                  ))}
                </dl>
                {payload.note && <p className="mt-1.5 text-muted">{payload.note}</p>}
              </Tooltip.Popup>
            </Tooltip.Positioner>
          </Tooltip.Portal>
        )
      }
    </Tooltip.Root>
  )
}
