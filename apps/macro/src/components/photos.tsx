import { Dialog } from "@base-ui/react/dialog"
import { ChevronLeft, ChevronRight, X } from "lucide-react"
import { useState } from "react"
import { label } from "../lib/format"
import type { Photo } from "../lib/nutrition"

/** What a thumbnail opens: the photos taken at one time, starting at `index`. */
interface Shown {
  photos: Photo[]
  index: number
}

export type PhotoViewerHandle = Dialog.Handle<Shown>

export const createPhotoViewer = (): PhotoViewerHandle => Dialog.createHandle<Shown>()

const describe = (photo: Photo) => `${label(photo.meal)} at ${photo.time}`

/**
 * The photos taken at one time as a small square thumbnail of the first. More than one shows
 * as a stack with a count; it opens the first full size, and the viewer steps through the rest.
 */
export function PhotoThumb({ photos, viewer }: { photos: Photo[]; viewer: PhotoViewerHandle }) {
  const [first] = photos
  const many = photos.length > 1
  return (
    <Dialog.Trigger
      handle={viewer}
      payload={{ photos, index: 0 }}
      aria-label={
        many
          ? `${photos.length} photos of ${describe(first).toLowerCase()}`
          : `Photo of ${describe(first).toLowerCase()}`
      }
      className="group relative block size-9 rounded-md sm:size-10"
    >
      {many && (
        <span
          aria-hidden="true"
          className="absolute inset-0 translate-x-[3px] -translate-y-[3px] rounded-md bg-muted/35"
        />
      )}
      <img
        src={first.src}
        alt=""
        width={first.width}
        height={first.height}
        loading="lazy"
        decoding="async"
        className="relative size-full rounded-md bg-track object-cover transition-opacity group-hover:opacity-80"
      />
      {many && (
        <span
          aria-hidden="true"
          className="absolute -right-1.5 -bottom-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-ink px-1 text-[10px] leading-none font-medium text-surface ring-2 ring-surface"
        >
          {photos.length}
        </span>
      )}
    </Dialog.Trigger>
  )
}

/** One dialog per table: shows a thumbnail's photos full size over the page. */
export function PhotoViewer({ viewer }: { viewer: PhotoViewerHandle }) {
  return (
    <Dialog.Root handle={viewer}>
      {({ payload }) => (
        <Dialog.Portal>
          <Dialog.Backdrop className="fixed inset-0 bg-black/85 transition-opacity duration-150 data-ending-style:opacity-0 data-starting-style:opacity-0" />
          {payload && <Viewer key={payload.photos[0].src} {...payload} />}
        </Dialog.Portal>
      )}
    </Dialog.Root>
  )
}

function Viewer({ photos, index: start }: Shown) {
  const [index, setIndex] = useState(start)
  const photo = photos[index]
  const many = photos.length > 1
  const step = (by: number) => setIndex((index + by + photos.length) % photos.length)
  const button =
    "inline-flex size-9 items-center justify-center rounded-full bg-white/10 text-white transition-colors hover:bg-white/20"
  return (
    <Dialog.Popup
      onKeyDown={(event) => {
        if (!many) return
        if (event.key === "ArrowLeft") step(-1)
        else if (event.key === "ArrowRight") step(1)
      }}
      className="fixed top-1/2 left-1/2 flex -translate-x-1/2 -translate-y-1/2 flex-col items-center gap-3 outline-none transition-opacity duration-150 data-ending-style:opacity-0 data-starting-style:opacity-0"
    >
      <img
        src={photo.src}
        alt={`Photo of ${describe(photo).toLowerCase()}`}
        width={photo.width}
        height={photo.height}
        className="h-auto max-h-[calc(100dvh-6rem)] w-auto max-w-[calc(100vw-2rem)] rounded-2xl object-contain"
      />
      <div className="flex items-center gap-3 text-sm text-white/80 tabular-nums">
        {many && (
          <button
            type="button"
            aria-label="Previous photo"
            onClick={() => step(-1)}
            className={button}
          >
            <ChevronLeft size={16} />
          </button>
        )}
        <Dialog.Title className="font-normal">
          {label(photo.meal)} · {photo.time}
          {many && ` · ${index + 1} of ${photos.length}`}
        </Dialog.Title>
        {many && (
          <button type="button" aria-label="Next photo" onClick={() => step(1)} className={button}>
            <ChevronRight size={16} />
          </button>
        )}
        <Dialog.Close aria-label="Close photo" className={button}>
          <X size={16} />
        </Dialog.Close>
      </div>
    </Dialog.Popup>
  )
}
