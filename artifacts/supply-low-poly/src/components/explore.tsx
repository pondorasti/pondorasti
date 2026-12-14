import { Link, useNavigate } from "@tanstack/react-router"
import { ArrowLeft, ArrowRight, Box, Dices } from "lucide-react"
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties
} from "react"
import { type CatalogFilters } from "../lib/filters"
import { byline, fullName, type ProductSummary } from "../lib/product"
import { texture } from "../models/texture"
import type { Pose, SceneMessage } from "../models/scenery"
import "./explore.css"

function createPainter() {
  if (
    typeof createImageBitmap !== "function" ||
    typeof Worker === "undefined" ||
    typeof HTMLCanvasElement.prototype.transferControlToOffscreen !== "function"
  )
    return
  const worker = new Worker(new URL("../models/scenery.worker.ts", import.meta.url), {
    type: "module"
  })
  let sequence = 0
  const loading = new Map<number, (failed: boolean) => void>()
  worker.onmessage = ({ data }: MessageEvent<{ id: number; failed: boolean }>) => {
    loading.get(data.id)?.(data.failed)
    loading.delete(data.id)
  }
  return {
    load(
      message: Omit<Extract<SceneMessage, { type: "load" }>, "id">,
      done: (failed: boolean) => void
    ) {
      const id = ++sequence
      loading.set(id, done)
      worker.postMessage({ ...message, id }, [message.object, message.bitmap])
      return () => loading.delete(id)
    },
    post(message: Exclude<SceneMessage, { type: "load" }>) {
      worker.postMessage(message)
    },
    dispose() {
      worker.terminate()
    }
  }
}

const wrap = (n: number, length: number) => ((n % length) + length) % length
const clamp = (n: number, limit: number) => Math.max(-limit, Math.min(limit, n))

/** Keep a continuous camera position across the seam between the last and first item. */
function distance(index: number, position: number, total: number) {
  return wrap(index - position + total / 2, total) - total / 2
}

function neighbors(index: number, total: number, radius: number) {
  const count = Math.min(2 * radius + 1, total)
  return Array.from({ length: count }, (_, i) => wrap(index + i - Math.floor(count / 2), total))
}

interface Projection {
  hidden: boolean
  markReady: (slug: string, ready: boolean) => void
  offset: number
  selected: boolean
  product: ProductSummary
  go: () => void
  painter: React.RefObject<ReturnType<typeof createPainter>>
}

function FloatingItem({ offset, selected, product, go, painter, hidden, markReady }: Projection) {
  const object = useRef<HTMLCanvasElement>(null)
  const redraw = useRef<((pose: Pose) => void) | null>(null)
  const pose = useRef({ offset, turn: 0 })
  const [failed, setFailed] = useState(false)
  useLayoutEffect(() => {
    pose.current.offset = offset
    if (Math.abs(offset) < 2.65) redraw.current?.(pose.current)
  }, [offset])
  useEffect(() => {
    let disposed = false
    const worker = painter.current
    const { slug } = product
    let cancel: (() => void) | undefined
    function done(failed: boolean) {
      if (disposed) return
      if (failed) setFailed(true)
      markReady(slug, true)
    }
    const controller = new AbortController()
    async function load() {
      if (worker) {
        const response = await fetch(product.image, { signal: controller.signal })
        if (!response.ok) throw new Error("Could not load product texture")
        const bitmap = await createImageBitmap(await response.blob())
        if (disposed) {
          bitmap.close()
          return
        }
        cancel = worker.load(
          {
            type: "load",
            pose: pose.current,
            product,
            bitmap,
            object: object.current!.transferControlToOffscreen()
          },
          done
        )
        redraw.current = (pose) => worker.post({ type: "draw", slug, pose })
      } else {
        const image = new Image()
        image.src = product.image
        const [{ scenery }] = await Promise.all([import("../models/scenery"), image.decode()])
        if (disposed) return
        redraw.current = scenery(product, texture(image), object.current!.getContext("2d")!)
        redraw.current(pose.current)
        done(false)
      }
    }
    void load().catch(() => done(true))
    return () => {
      disposed = true
      controller.abort()
      cancel?.()
      markReady(slug, false)
      redraw.current = null
      worker?.post({ type: "remove", slug })
    }
  }, [product, painter, markReady])
  const d = Math.abs(offset)
  const scale = 1 / (1 + 0.52 * d + 0.103 * d * d)
  const style = {
    "--travel": offset / (1 + 0.24 * d),
    "--depth": 1 - scale,
    "--scale": scale,
    "--phase": -(product.slug.length % 7) * 0.7 + "s",
    zIndex: Math.round(100 * scale),
    opacity: Math.max(0, Math.min(1, (2.65 - d) * 2)),
    pointerEvents: d > 2.25 ? "none" : "auto"
  } as CSSProperties
  function turn(value: number) {
    pose.current.turn = value
    redraw.current?.(pose.current)
  }
  return (
    <button
      type="button"
      className="floating-item"
      hidden={hidden}
      tabIndex={selected ? 0 : -1}
      style={style}
      aria-label={selected ? "Inspect " + fullName(product) : "Select " + fullName(product)}
      aria-current={selected ? "true" : undefined}
      onPointerMove={(event) => {
        if (
          event.buttons ||
          event.pointerType !== "mouse" ||
          !selected ||
          window.matchMedia("(prefers-reduced-motion: reduce)").matches
        )
          return
        const rect = event.currentTarget.getBoundingClientRect()
        turn((event.clientX - rect.left) / rect.width - 0.5)
      }}
      onPointerLeave={() => turn(0)}
      onClick={go}
    >
      <div className="floating-model">
        {selected && (
          <span className="sparkles" aria-hidden="true">
            {Array.from({ length: 10 }, (_, i) => (
              <i
                key={i}
                style={{ "--a": i * 36 + "deg", "--delay": (i % 3) * 0.07 + "s" } as CSSProperties}
              />
            ))}
          </span>
        )}
        <canvas ref={object} width="320" height="320" />
        {failed && <img src={product.image} alt="" />}
        {selected && (
          <svg className="marker" viewBox="0 0 22 14" aria-hidden="true">
            <path fill="#873e44" d="M1 2h20v5h-3v2h-3v2h-2v2H9v-2H7V9H4V7H1Z" />
            <path fill="#ffcc5c" d="M1 0h20v4h-3v2h-3v2h-2v2H9V8H7V6H4V4H1Z" />
            <path fill="#fff2b3" d="M1 0h20v2H1z" />
          </svg>
        )}
      </div>
      {!selected && <span className="floating-label">{product.name}</span>}
    </button>
  )
}

interface Drag {
  x: number
  last: number
  time: number
  position: number
  velocity: number
  moved: boolean
}

export function Explore({
  items,
  filters,
  onSelect
}: {
  items: ProductSummary[]
  filters: CatalogFilters
  onSelect: (slug: string) => void
}) {
  const painter = useRef<ReturnType<typeof createPainter>>(undefined)
  useLayoutEffect(() => {
    painter.current = createPainter()
    return () => painter.current?.dispose()
  }, [])
  const total = items.length
  const index = Math.max(
    0,
    items.findIndex((p) => p.slug === filters.focus)
  )
  const [active, setActive] = useState(index)
  const current = items[active]
  const activeFilters = index === active ? filters : { ...filters, focus: current.slug }
  const [ready, setReady] = useState<Set<string>>(() => new Set())
  const markReady = useCallback((slug: string, loaded: boolean) => {
    setReady((prev) => {
      if (prev.has(slug) === loaded) return prev
      const next = new Set(prev)
      if (loaded) next.add(slug)
      else next.delete(slug)
      return next
    })
  }, [])
  const destination = neighbors(index, total, 2)
  const prepared = destination.every((i) => ready.has(items[i].slug))
  const [jump, setJump] = useState<{
    from: number
    to: number
    shift: number
    progress: number
  } | null>(null)
  const [preview, setPreview] = useState<number | null>(null)
  const scrub = useRef<number | undefined>(undefined)
  useEffect(() => () => window.clearTimeout(scrub.current), [])
  const navigate = useNavigate()
  const scene = useRef<HTMLDivElement>(null)
  const drag = useRef<Drag | null>(null)
  const [position, setPosition] = useState(index)
  const [dragging, setDragging] = useState(false)
  const [snap, setSnap] = useState(0)
  const camera = useRef(index)
  const skipClick = useRef(false)
  const reduced = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches
  const select = (n: number) => {
    window.clearTimeout(scrub.current)
    setPreview(null)
    const next = wrap(n, total)
    if (next === index) setSnap((v) => v + 1)
    else onSelect(items[next].slug)
  }
  const inspect = () =>
    void navigate({ to: "/items/$slug", params: { slug: current.slug }, search: activeFilters })
  useLayoutEffect(() => {
    if (dragging) return
    // Keep the old canvases mounted until the destination has painted its first frames.
    if (!prepared) return
    const start = performance.now()
    const origin = camera.current
    const from = Math.round(origin)
    const delta = distance(index, origin, total)
    const skip = Math.abs(distance(index, from, total)) > 5
    const span = skip ? Math.sign(distance(index, from, total)) * 5 + from - origin : delta
    const duration =
      reduced() || Math.abs(span) < 0.001 ? 0 : Math.min(490, 220 + Math.abs(span) * 180)
    let frame = 0
    function step(time: number) {
      const t = duration ? Math.min(1, Math.max(0, (time - start) / duration)) : 1
      const progress = skip ? t * t * (3 - 2 * t) : 1 - (1 - t) ** 3
      const shift = origin - from + span * progress
      // Join the two neighborhoods for a long jump. Travel five places regardless
      // of how many items were skipped, without fetching the intervening models.
      setJump(skip && t < 1 ? { from, to: index, shift, progress } : null)
      camera.current = skip && progress < 0.5 ? from + shift : index - span * (1 - progress)
      setPosition(camera.current)
      if (t < 1) frame = requestAnimationFrame(step)
    }
    frame = requestAnimationFrame((time) => {
      setActive(index)
      step(time)
    })
    return () => cancelAnimationFrame(frame)
  }, [index, dragging, total, snap, prepared])
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (total < 2 && e.key !== "Enter") return
      if (
        e.metaKey ||
        e.altKey ||
        e.ctrlKey ||
        e.defaultPrevented ||
        (e.target instanceof HTMLElement &&
          e.target.closest("input, textarea, [contenteditable], .categories"))
      )
        return
      if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
        e.preventDefault()
        select(index + (e.key === "ArrowRight" ? 1 : -1))
      }
      if (e.key === "Enter" && e.target === document.body) inspect()
    }
    window.addEventListener("keydown", key)
    return () => window.removeEventListener("keydown", key)
  })
  const wheel = useRef({ time: 0, sum: 0, lastStep: -Infinity })
  useEffect(() => {
    const el = scene.current!
    function scroll(event: WheelEvent) {
      if (event.ctrlKey || total < 2 || drag.current) return
      event.preventDefault()
      const state = wheel.current
      const delta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY
      if (event.timeStamp - state.time > 140) {
        state.lastStep = -Infinity
        state.sum = 0
      }
      state.time = event.timeStamp
      if (event.timeStamp - state.lastStep < 340) return
      state.sum += delta * (event.deltaMode ? 18 : 1)
      if (Math.abs(state.sum) > 36) {
        state.lastStep = event.timeStamp
        select(index + Math.sign(state.sum))
        state.sum = 0
      }
    }
    el.addEventListener("wheel", scroll, { passive: false })
    return () => el.removeEventListener("wheel", scroll)
  })
  const finish = () => {
    const state = drag.current
    drag.current = null
    if (!state?.moved) return
    const velocity = performance.now() - state.time < 100 ? state.velocity : 0
    setDragging(false)
    select(Math.round(camera.current - clamp(velocity * 170, 1.6)))
  }
  const nearby = new Map<number, number>()
  if (jump) {
    const direction = Math.sign(distance(jump.to, jump.from, total))
    for (const i of neighbors(jump.from, total, 2))
      nearby.set(i, distance(i, jump.from, total) - jump.shift)
    for (const i of neighbors(jump.to, total, 2))
      nearby.set(i, distance(i, jump.to, total) + direction * 5 - jump.shift)
  } else {
    for (const i of neighbors(Math.round(position), total, 3))
      nearby.set(i, distance(i, position, total))
  }
  const visible = new Set(nearby.keys())
  if (!dragging)
    for (const i of destination) if (!nearby.has(i)) nearby.set(i, distance(i, index, total))
  const sky = (n: number) => Math.sin((n * Math.PI * 2 * Math.ceil(total / 14)) / total) * 2.8
  const parallax = jump
    ? sky(jump.from) * (1 - jump.progress) + sky(jump.to) * jump.progress
    : sky(position)
  const progress = preview ?? index
  return (
    <div className="explore" aria-label="Explore collection" role="region">
      <div className="explore-sky" style={{ transform: `translateX(${parallax}%)` }} />
      <div className="fireflies" aria-hidden="true">
        {Array.from({ length: 44 }, (_, i) => (
          <i
            key={i}
            style={{
              left: ((i * 53) % 100) + "%",
              top: 14 + ((i * 31) % 78) + "%",
              animationDelay: -i * 0.38 + "s"
            }}
          />
        ))}
      </div>
      <div
        className="explore-scene"
        ref={scene}
        data-dragging={dragging}
        onPointerDown={(event) => {
          if (event.button !== 0 || !event.isPrimary || total < 2) return
          skipClick.current = false
          drag.current = {
            x: event.clientX,
            last: event.clientX,
            time: performance.now(),
            position: camera.current,
            velocity: 0,
            moved: false
          }
        }}
        onPointerMove={(event) => {
          const state = drag.current
          if (!state || !event.isPrimary) return
          const dx = event.clientX - state.x
          if (!state.moved && Math.abs(dx) < 6) return
          if (!state.moved) {
            state.moved = true
            event.currentTarget.setPointerCapture(event.pointerId)
            setDragging(true)
            setJump(null)
            skipClick.current = true
          }
          const stride = Math.max(146, event.currentTarget.clientWidth * 0.24)
          const time = performance.now()
          state.velocity = (event.clientX - state.last) / stride / Math.max(time - state.time, 8)
          state.time = time
          state.last = event.clientX
          camera.current = state.position - dx / stride
          setPosition(camera.current)
        }}
        onPointerLeave={(event) => {
          if (!event.currentTarget.hasPointerCapture(event.pointerId)) finish()
        }}
        onPointerUp={finish}
        onLostPointerCapture={(event) => {
          if (event.target === event.currentTarget) finish()
        }}
        onPointerCancel={finish}
        onClickCapture={(event) => {
          if (skipClick.current && event.detail) {
            event.stopPropagation()
            skipClick.current = false
          }
        }}
      >
        {Array.from(nearby, ([i, offset]) => (
          <FloatingItem
            painter={painter}
            key={items[i].slug}
            product={items[i]}
            offset={offset}
            hidden={!visible.has(i)}
            markReady={markReady}
            selected={i === active}
            go={() => (i === active ? inspect() : select(i))}
          />
        ))}
      </div>
      <div className="explore-info">
        {total > 1 && (
          <button
            type="button"
            className="step-item prev"
            aria-label="Previous item"
            onClick={() => select(index - 1)}
          >
            <ArrowLeft />
          </button>
        )}
        <div className="explore-title" aria-live="polite" aria-atomic="true">
          <p>{byline(current)}</p>
          <h1 key={current.slug} title={current.name} data-long={current.name.length > 26}>
            {current.name}
          </h1>
        </div>
        {total > 1 && (
          <button
            type="button"
            className="step-item next"
            aria-label="Next item"
            onClick={() => select(index + 1)}
          >
            <ArrowRight />
          </button>
        )}
        <div className="explore-actions">
          <Link
            to="/items/$slug"
            params={{ slug: current.slug }}
            search={activeFilters}
            className="inspect-item"
          >
            <Box size={17} />
            Inspect item
          </Link>
          {total > 1 && (
            <button
              type="button"
              title="Random item"
              aria-label="Random item"
              onClick={() => select(index + 1 + Math.floor(Math.random() * (total - 1)))}
            >
              <Dices size={20} />
            </button>
          )}
        </div>
      </div>
      {total > 1 && (
        <div className="explore-progress">
          <span>{String(progress + 1).padStart(3, "0")}</span>
          <input
            type="range"
            aria-label="Item number"
            min="1"
            max={total}
            value={progress + 1}
            onChange={(event) => {
              // Move the thumb immediately, but skip superseded model requests while scrubbing.
              const next = Number(event.currentTarget.value) - 1
              setPreview(next)
              window.clearTimeout(scrub.current)
              scrub.current = window.setTimeout(() => select(next), 70)
            }}
            onPointerUp={() => {
              if (preview !== null) select(preview)
            }}
            style={{ "--fill": (progress / (total - 1)) * 100 + "%" } as CSSProperties}
          />
          {total}
        </div>
      )}
    </div>
  )
}
