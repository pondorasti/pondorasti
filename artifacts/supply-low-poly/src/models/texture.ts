/** Read a bounded texture on the same thread that builds the model. */
export function texture(image: HTMLImageElement | ImageBitmap) {
  const w = "naturalWidth" in image ? image.naturalWidth : image.width
  const h = "naturalHeight" in image ? image.naturalHeight : image.height
  const scale = Math.min(1, 480 / Math.max(w, h))
  const width = Math.round(w * scale)
  const height = Math.round(h * scale)
  const canvas =
    typeof document === "undefined"
      ? new OffscreenCanvas(width, height)
      : document.createElement("canvas")
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext("2d", { willReadFrequently: true })!
  context.drawImage(image, 0, 0, width, height)
  return context.getImageData(0, 0, width, height)
}
