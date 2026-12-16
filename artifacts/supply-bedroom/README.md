# Supply Bedroom

[Walk through the room](https://supply-bedroom.alexandru.so/) in a WebGL 2 browser. Drag to look around, use WASD to walk, and click an object to inspect it. Press B to browse the inventory, L to change the lighting, or 1–5 to visit the room, desk, shelf, bed and notes. Press Escape to close a panel.

## Build and test

Run these commands from this directory with Bun and Node.js installed.

```sh
bun install --frozen-lockfile
bun run build
```

Open `dist/index.html` directly. The file includes the scene, models, textures, fonts and baked lighting. Item links open the separate [Supply catalog](https://supply-low-poly.alexandru.so/).

```sh
bunx playwright install chromium
bun run test
```

The Chromium test exercises walking, inspection, search, navigation, lighting and a mobile viewport. Set `CHROMIUM_PATH` to use an existing Chromium executable. To test the live site, run `SITE_URL=https://supply-bedroom.alexandru.so/ node qa.mjs`.

## Update lighting

The vertex colors in `lighting.bin` follow the mesh order in `scene.ts`. After changing geometry or placement, rebake the file with Bun and uv before rebuilding.

```sh
bun bake.ts
uv run --no-project --python 3.12 --with numpy==2.5.5 --with embreex==4.4.0.post1 python bake.py
uv run --no-project --python 3.12 --with numpy==2.5.5 python light.py
bun run build
```

## Publish

Run `bun run deploy` with Wrangler authenticated to the configured Cloudflare account. This builds the page and uploads only `dist/` to the `alexandru-supply-bedroom` Worker on its own custom domain.
