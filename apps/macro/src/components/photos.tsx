import { Dialog } from "@base-ui/react/dialog"
import { ChevronLeft, ChevronRight, X } from "lucide-react"
import { type MouseEvent, useEffect, useRef, useState } from "react"
import { label } from "../lib/format"
import type { Photo } from "../lib/nutrition"

/** What a thumbnail opens: the day's photos, starting at `index`. */
interface Shown {
  photos: Photo[]
  index: number
}

export type PhotoViewerHandle = Dialog.Handle<Shown>

export const createPhotoViewer = (): PhotoViewerHandle => Dialog.createHandle<Shown>()

const describe = (photo: Photo) => `${label(photo.meal)} at ${photo.time}`
const caption = (photo: Photo) => `${label(photo.meal)} · ${photo.time}`

/** The day's photos as a wrapping row of small thumbnails; each opens the viewer at itself. */
export function DayPhotos({ photos, viewer }: { photos: Photo[]; viewer: PhotoViewerHandle }) {
  return (
    <ul className="flex flex-wrap gap-2" aria-label="Photos">
      {photos.map((photo, index) => (
        <li key={photo.src}>
          <Dialog.Trigger
            handle={viewer}
            payload={{ photos, index }}
            title={caption(photo)}
            aria-label={`Photo ${index + 1} of ${photos.length}, ${describe(photo).toLowerCase()}`}
            className="block size-10 overflow-hidden rounded-md border border-line bg-track transition-opacity hover:opacity-80"
          >
            <img
              src={photo.src}
              alt=""
              width={photo.width}
              height={photo.height}
              loading="lazy"
              decoding="async"
              className="size-full object-cover"
            />
          </Dialog.Trigger>
        </li>
      ))}
    </ul>
  )
}

/** One dialog per table: shows the day's photos full size over the page. */
export function PhotoViewer({ viewer }: { viewer: PhotoViewerHandle }) {
  return (
    <Dialog.Root handle={viewer}>
      {({ payload }) => (
        <Dialog.Portal>
          <Dialog.Backdrop className="fixed inset-0 bg-black/85 transition-opacity duration-150 data-ending-style:opacity-0 data-starting-style:opacity-0" />
          {payload && (
            <Viewer
              key={payload.photos[payload.index].src}
              {...payload}
              close={() => viewer.close()}
            />
          )}
        </Dialog.Portal>
      )}
    </Dialog.Root>
  )
}

/**
 * The photo fills the screen above a caption and a strip of every photo, the current one
 * highlighted. Arrows on the sides (and the arrow keys) step through them, wrapping around;
 * clicking the strip jumps. Clicking the dark space around the photo closes it, like Esc.
 */
function Viewer({ photos, index: start, close }: Shown & { close: () => void }) {
  const [index, setIndex] = useState(start)
  const strip = useRef<HTMLUListElement>(null)
  const photo = photos[index]
  const many = photos.length > 1
  const step = (by: number) => setIndex((index + by + photos.length) % photos.length)
  // Keep the current thumbnail in view when the strip scrolls.
  useEffect(() => {
    strip.current?.children[index]?.scrollIntoView({ block: "nearest", inline: "nearest" })
  }, [index])
  const outside = (event: MouseEvent) => {
    if (event.target === event.currentTarget) close()
  }
  const round =
    "inline-flex size-10 shrink-0 items-center justify-center rounded-full text-white transition-colors"
  return (
    <Dialog.Popup
      onKeyDown={(event) => {
        if (!many) return
        if (event.key === "ArrowLeft") step(-1)
        else if (event.key === "ArrowRight") step(1)
      }}
      onClick={outside}
      className="fixed inset-0 flex flex-col items-center gap-3 p-4 outline-none transition-opacity duration-150 data-ending-style:opacity-0 data-starting-style:opacity-0 sm:p-6"
    >
      <Dialog.Close
        aria-label="Close photos"
        className={`${round} absolute top-3 right-3 z-10 bg-white/10 hover:bg-white/20 sm:top-4 sm:right-4`}
      >
        <X size={18} />
      </Dialog.Close>
      <div
        onClick={outside}
        className="relative flex min-h-0 w-full flex-1 items-center justify-center pt-10 sm:px-16 sm:pt-0"
      >
        <img
          src={photo.src}
          alt={`Photo of ${describe(photo).toLowerCase()}`}
          width={photo.width}
          height={photo.height}
          className="h-auto max-h-full w-auto max-w-full rounded-2xl object-contain"
        />
        {many && (
          <>
            <button
              type="button"
              aria-label="Previous photo"
              onClick={() => step(-1)}
              className={`${round} absolute top-1/2 left-2 -translate-y-1/2 bg-black/50 hover:bg-black/70 sm:left-0 sm:bg-white/10 sm:hover:bg-white/20`}
            >
              <ChevronLeft size={20} />
            </button>
            <button
              type="button"
              aria-label="Next photo"
              onClick={() => step(1)}
              className={`${round} absolute top-1/2 right-2 -translate-y-1/2 bg-black/50 hover:bg-black/70 sm:right-0 sm:bg-white/10 sm:hover:bg-white/20`}
            >
              <ChevronRight size={20} />
            </button>
          </>
        )}
      </div>
      <Dialog.Title className="text-sm font-normal text-white/80 tabular-nums">
        {caption(photo)}
        {many && (
          <span className="text-white/50">
            {" "}
            · {index + 1} of {photos.length}
          </span>
        )}
      </Dialog.Title>
      {many && (
        <ul
          ref={strip}
          aria-label="All photos"
          className="flex max-w-full shrink-0 gap-2 overflow-x-auto p-1 [scrollbar-width:none]"
        >
          {photos.map((each, i) => (
            <li key={each.src} className="shrink-0">
              <button
                type="button"
                aria-label={`Photo ${i + 1} of ${photos.length}, ${describe(each).toLowerCase()}`}
                aria-current={i === index ? "true" : undefined}
                onClick={() => setIndex(i)}
                className={`block size-12 overflow-hidden rounded-md border transition-opacity ${
                  i === index
                    ? "border-transparent opacity-100 ring-2 ring-white ring-offset-2 ring-offset-black"
                    : "border-line opacity-45 hover:opacity-80"
                }`}
              >
                <img
                  src={each.src}
                  alt=""
                  width={each.width}
                  height={each.height}
                  decoding="async"
                  className="size-full object-cover"
                />
              </button>
            </li>
          ))}
        </ul>
      )}
    </Dialog.Popup>
  )
}
