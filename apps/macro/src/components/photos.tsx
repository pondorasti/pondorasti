import { Dialog } from "@base-ui/react/dialog"
import { X } from "lucide-react"
import { useState } from "react"
import { label } from "../lib/format"
import type { Photo } from "../lib/nutrition"

const describe = (photo: Photo) => `${label(photo.meal)} at ${photo.time}`

/** A meal's photos as a row of thumbnails; each opens full size over the page. */
export function MealPhotos({ photos }: { photos: Photo[] }) {
  const [viewer] = useState(() => Dialog.createHandle<Photo>())
  return (
    <>
      <ul className="flex flex-wrap gap-2" aria-label="Photos">
        {photos.map((photo, index) => (
          <li key={photo.src}>
            <Dialog.Trigger
              handle={viewer}
              payload={photo}
              aria-label={`Photo ${index + 1} of ${photos.length}, ${describe(photo).toLowerCase()}`}
              className="block size-16 overflow-hidden rounded-lg bg-track transition-opacity hover:opacity-80 sm:size-20"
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
      <Dialog.Root handle={viewer}>
        {({ payload: photo }) => (
          <Dialog.Portal>
            <Dialog.Backdrop className="fixed inset-0 bg-black/85 transition-opacity duration-150 data-ending-style:opacity-0 data-starting-style:opacity-0" />
            <Dialog.Popup className="fixed top-1/2 left-1/2 flex -translate-x-1/2 -translate-y-1/2 flex-col items-center gap-3 outline-none transition-opacity duration-150 data-ending-style:opacity-0 data-starting-style:opacity-0">
              {photo && (
                <>
                  <img
                    src={photo.src}
                    alt={`Photo of ${describe(photo).toLowerCase()}`}
                    width={photo.width}
                    height={photo.height}
                    className="h-auto max-h-[calc(100dvh-6rem)] w-auto max-w-[calc(100vw-2rem)] rounded-2xl object-contain"
                  />
                  <div className="flex items-center gap-3 text-sm text-white/80">
                    <Dialog.Title className="font-normal">
                      {label(photo.meal)} · {photo.time}
                    </Dialog.Title>
                    <Dialog.Close
                      aria-label="Close photo"
                      className="inline-flex size-9 items-center justify-center rounded-full bg-white/10 text-white transition-colors hover:bg-white/20"
                    >
                      <X size={16} />
                    </Dialog.Close>
                  </div>
                </>
              )}
            </Dialog.Popup>
          </Dialog.Portal>
        )}
      </Dialog.Root>
    </>
  )
}
