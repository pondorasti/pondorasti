# Supply in Low Poly

An interactive, standalone version of [Supply](https://github.com/pondorasti/pondorasti/tree/main/apps/supply) with 200 items from Alexandru’s collection. Browse by dragging, swiping, scrolling or using the arrow keys. Select an item to rotate it, zoom in or compare it with the original photo.

## Run locally

Run these commands from this directory with Bun installed.

```sh
bun install --frozen-lockfile
bun run dev
```

## Verify and build

```sh
bun run typecheck
bun run test
bun run build
bun run preview
```

Serve `dist/` at the root of a static host. The build creates an entry page for each item so shared links work on reload. No backend or environment variables are required.

## Source

- `src/collection.json` contains a snapshot of the owned items, including the rendered notes from Supply. Use trusted, sanitized HTML for notes.
- `public/images/` holds the corresponding WebP files. These are also the textures used by the 3D models.
- `src/models/` builds a low-poly mesh for each item and renders it with a software depth buffer. The models approximate details and surfaces hidden in the original photos.
- `src/components/explore.tsx` controls the carousel. Nearby models stay mounted while a worker prepares the destination for long jumps. Browsers without OffscreenCanvas use the same renderer on the main thread.
- `src/lib/display.ts` controls the opening order and the colors of the detail view.

The snapshot is independent of the main Supply app. Changes to that app do not automatically update this project.
