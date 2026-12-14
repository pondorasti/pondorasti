import { useEffect, useRef, useState } from "react"
import { Box, Camera, Minus, Pause, Play, Plus, RotateCcw } from "lucide-react"
import { fullName, type ProductSummary } from "../lib/product"
import { stageColor } from "../lib/display"
import { IconButton } from "./controls"
import { texture } from "../models/texture"

interface Control {
  rotate: (x: number, y: number) => void
  scale: (step: number) => void
  reset: () => void
  play: (active: boolean) => void
}

export function Viewer({ product }: { product: ProductSummary }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const controls = useRef<Control | null>(null)
  const drag = useRef<{ x: number; y: number } | null>(null)
  const [photo, setPhoto] = useState(false)
  const [playing, setPlaying] = useState(false)
  const [failed, setFailed] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const name = fullName(product)
  useEffect(() => {
    const canvas = ref.current!
    let disposed = false
    let visible = true
    let animation = 0
    function setup(image: HTMLImageElement, { model, renderer }: typeof import("../models")) {
      const ctx = canvas.getContext("2d")!
      const mesh = model(product, texture(image))
      if (!mesh.triangles.length) {
        setFailed(true)
        return
      }
      const frame = ctx.createImageData(canvas.width, canvas.height)
      const render = renderer(mesh, frame)
      let yaw = mesh.yaw,
        pitch = mesh.pitch,
        zoom = 1,
        last = 0
      function draw() {
        render(yaw, pitch, zoom)
        ctx.putImageData(frame, 0, 0)
      }
      function tick(time: number) {
        if (!visible) return
        if (time - last >= 32) {
          yaw += Math.min(50, time - last) * 0.00066
          last = time
          draw()
        }
        animation = requestAnimationFrame(tick)
      }
      function play(active: boolean) {
        cancelAnimationFrame(animation)
        if (active && visible) {
          last = performance.now()
          animation = requestAnimationFrame(tick)
        }
        setPlaying(active && visible)
      }
      function reset() {
        play(false)
        yaw = mesh.yaw
        pitch = mesh.pitch
        zoom = 1
        draw()
      }
      controls.current = {
        play,
        reset,
        rotate(x, y) {
          play(false)
          yaw += x
          pitch = Math.min(1.5, Math.max(-1.5, pitch + y))
          draw()
        },
        scale(step) {
          zoom = Math.max(0.65, Math.min(2, zoom + step))
          draw()
        }
      }
      draw()
      setLoaded(true)
    }
    async function load() {
      const image = new Image()
      image.src = product.image
      try {
        const [engine] = await Promise.all([import("../models"), image.decode()])
        if (!disposed) setup(image, engine)
      } catch {
        if (!disposed) setFailed(true)
      }
    }
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting
      if (!visible) controls.current?.play(false)
    })
    observer.observe(canvas)
    void load()
    return () => {
      disposed = true
      controls.current = null
      observer.disconnect()
      cancelAnimationFrame(animation)
    }
  }, [product])
  const showPhoto = photo || failed
  return (
    <div
      className={`product-stage inspector ${showPhoto ? "photo" : ""}`}
      style={stageColor(product.slug)}
    >
      <div className="model">
        {!showPhoto && loaded && <div className="floor-shadow" />}
        <canvas
          ref={ref}
          width={520}
          height={520}
          aria-label={`3D model of ${name}. Drag or use arrow keys to rotate.`}
          aria-hidden={showPhoto}
          role="img"
          tabIndex={!showPhoto ? 0 : undefined}
          className={showPhoto ? "invisible" : undefined}
          onKeyDown={(e) => {
            const x = Number(e.key === "ArrowRight") - Number(e.key === "ArrowLeft")
            const y = Number(e.key === "ArrowDown") - Number(e.key === "ArrowUp")
            if (x || y) {
              e.preventDefault()
              controls.current?.rotate(x * 0.23, y * 0.16)
            }
          }}
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId)
            drag.current = { x: e.clientX, y: e.clientY }
            controls.current?.play(false)
          }}
          onLostPointerCapture={() => {
            drag.current = null
          }}
          onPointerMove={(e) => {
            if (!drag.current || !e.currentTarget.hasPointerCapture(e.pointerId)) return
            controls.current?.rotate(
              (e.clientX - drag.current.x) * 0.013,
              (e.clientY - drag.current.y) * 0.01
            )
            drag.current = { x: e.clientX, y: e.clientY }
          }}
        />
        {showPhoto && <img src={product.image} alt={name} />}
      </div>
      <noscript>
        <img
          className="absolute inset-[10%] size-4/5 object-contain"
          src={product.image}
          alt={name}
          loading="lazy"
        />
      </noscript>
      {!failed && loaded && (
        <>
          <button
            type="button"
            className="switch-mode"
            onClick={() => {
              controls.current?.play(false)
              setPhoto(!photo)
            }}
          >
            {photo ? (
              <>
                <Box size={16} />
                3D model
              </>
            ) : (
              <>
                <Camera size={16} />
                Photo
              </>
            )}
          </button>
          {!photo && (
            <div className="viewer-tools">
              <IconButton
                label={playing ? "Pause" : "Spin"}
                onClick={() => controls.current?.play(!playing)}
              >
                {playing ? <Pause size={16} /> : <Play size={16} />}
              </IconButton>
              <IconButton label="Zoom out" onClick={() => controls.current?.scale(-0.2)}>
                <Minus size={17} />
              </IconButton>
              <IconButton label="Zoom in" onClick={() => controls.current?.scale(0.2)}>
                <Plus size={17} />
              </IconButton>
              <IconButton label="Reset view" onClick={() => controls.current?.reset()}>
                <RotateCcw size={16} />
              </IconButton>
            </div>
          )}
        </>
      )}
    </div>
  )
}
