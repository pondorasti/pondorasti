import { texture } from "./texture"
import { scenery, type Pose, type SceneMessage } from "./scenery"

const objects = new Map<string, ReturnType<typeof scenery>>()
const pending = new Map<string, Pose>()
// A fast drag may cross multiple items within one frame. Draw only
// the most recent pose for each visible item.
function paint() {
  for (const [id, pose] of pending) objects.get(id)?.(pose)
  pending.clear()
}
self.onmessage = ({ data }: MessageEvent<SceneMessage>) => {
  switch (data.type) {
    case "load": {
      try {
        const draw = scenery(data.product, texture(data.bitmap), data.object.getContext("2d")!)
        draw(data.pose)
        objects.set(data.product.slug, draw)
        self.postMessage({ id: data.id, failed: false })
      } catch {
        self.postMessage({ id: data.id, failed: true })
      } finally {
        data.bitmap.close()
      }
      break
    }
    case "draw":
      if (!pending.size) requestAnimationFrame(paint)
      pending.set(data.slug, data.pose)
      break
    case "remove":
      objects.delete(data.slug)
      pending.delete(data.slug)
      break
  }
}
