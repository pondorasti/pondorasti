import type { ProductSummary } from "../lib/product"
import { model, renderer } from "./index"

type Context = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D
export interface Pose {
  offset: number
  turn: number
}
export type SceneMessage =
  | {
      type: "load"
      product: ProductSummary
      bitmap: ImageBitmap
      object: OffscreenCanvas
      pose: Pose
      id: number
    }
  | { type: "draw"; slug: string; pose: Pose }
  | { type: "remove"; slug: string }

export function scenery(product: ProductSummary, texture: ImageData, item: Context) {
  const mesh = model(product, texture)
  const frame = item.createImageData(320, 320)
  const drawItem = renderer(mesh, frame)
  let prior = Infinity,
    rotation = Infinity
  return ({ offset, turn }: Pose) => {
    const steps = Math.abs(offset) > 1.2 ? 5 : 16
    const angle = Math.round(offset * steps) / steps
    if (prior === angle && rotation === turn) return
    drawItem(mesh.yaw - 0.26 * angle + turn, mesh.pitch - 0.038 * Math.abs(angle))
    item.putImageData(frame, 0, 0)
    prior = angle
    rotation = turn
  }
}
