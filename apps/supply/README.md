# Supply

Alexandru's public, read-only collection, kept as markdown in `content/`.

[![Supply: things I currently own and use](og/collection.jpg)](https://supply.alexandru.so)

TanStack Start (Router, Query), React, Base UI and Tailwind on a Cloudflare Worker. There is no
database: `content/` is validated and bundled into the Worker at build time, so content ships by
deploying. Images are served at content-addressed `/images/<hash>.webp` URLs and cached for a year
(`public/_headers`).

## Items

```
content/<slug>/       the URL is /items/<slug>: lowercase words joined by hyphens
  index.md            front matter + notes
  image.webp          the item's image (required)
  original.webp       the photo it was cut from (optional; never shipped)
```

```md
---
name: "Apple Watch Series 10"
status: owned
tag: technology
link: "https://support.apple.com/en-ie/121202"
---

- Model: MX0M3LW/A
- Case: 42mm Slate Titanium
- Weight: 34.4 g
- Introduced: 2024

Gets the job done.

ALL notifications are turned off.
```

- `name` (required). Quote it if it contains a colon.
- `variant`: colour, size or edition, shown under the name on the item page. Keep it out of
  `name`.
- `status` (required): `owned`, `wishlist` or `retired`, i.e. the Collection, Wishlist and Archive
  views.
- `tag` (required): one id from `Tag` in `src/lib/product.ts`. A new tag also needs an icon in
  `src/components/controls.tsx`.
- `group`: one of the tag's groups in `TAG_GROUPS` (same file), e.g. `tag: bathroom`,
  `group: skin`.
- `order`: a whole number from 1 that moves the item up within its group, or its tag if it has no
  group. Ordered items come first, lowest first. The rest, and ties, are alphabetical by `name`.
  Search results stay alphabetical.
- `link`: an `http(s)` URL for the "Visit product" button.

The build, dev server and tests all validate `content/` and fail with the folder's name on a bad
folder name, an unknown key, tag, status or group, a bad `order` or `link`, a missing `image.webp`
or notes image, or a missing Open Graph card.

### Notes

Notes are markdown and public, and so is the repository's history. Only `http(s)` links render
(they open in a new tab), raw HTML shows as text, and images must be `.webp` files in the item's
folder.

Notes have two parts, in this order, separated by a blank line:

1. **Specs**: `- Label: value`, one fact per line, with plain sentence-case labels. Leave out
   anything `name` or `variant` already says, and lines with nothing useful to say.
2. **Remarks**: your own words, as paragraphs.

Labels, in this order:

- Books: Author, Publisher, Published, Edition, Format, Pages, ISBN
- Apparel and shoes: Size, Color, Material, Fit, Purchased
- Skin, oral and bathroom: Size, Type, Skin type or Hair type, SPF, Scent, Key ingredients,
  Purchased
- Everything else: Model, Color, then the specs that matter (Dimensions, Weight, Capacity,
  Material, Display, Connectivity, Battery, ...), then Purchased

Write `Color` (not Colour or Finish) and `Material` (not Fabric). `Model` is the part number when
it identifies the item (`34WN80C-B`), otherwise the full model name. `Purchased` is the first
purchase date, `March 3, 2024`, or `March 2024` if the day isn't known. Add `Quantity: 2` after it
when more than one is owned. Wishlist items can have `Price` (the listed price). Retired items can
end with `Retired: Too small; donated` or `Replaced by: <item name>`.

Keep these out of notes: prices paid, receipts, order numbers, retailer SKUs, ASINs, UPCs and EANs,
warranties, where the image came from, links that repeat `link`, and photos of labels or settings
screens (they show serial numbers; write the facts down instead).

## Adding an item

1. Create `content/<slug>/index.md`.
2. Drop the image in as `image.<ext>` (see [Images](#images)). JPEG, PNG and WebP work anywhere.
   HEIC, AVIF, TIFF and GIF need macOS or Windows codecs.
3. Run `bun run images`.
4. Check the image on the white and dark cards, run `bun run test`, and commit.

## Images

### `bun run images`

Run it after adding or replacing an image, or after renaming or recategorising an item. It's safe
to rerun, and it does the following:

- Every non-book `image.*` goes through `scripts/cutout.py`. If a background is removed, the
  photo is kept as `original.webp` (at most 3000px, metadata stripped). An image that is already
  transparent is only cropped, and no original is kept.
- Writes `image.webp` (at most 2000px) and deletes the dropped file. Book covers are converted
  whole and never cut.
- Draws the Open Graph cards that are missing and deletes the ones nothing uses.
- Runs `bun install --frozen-lockfile` first if sharp's native build isn't installed.

`bun run images --recut [slug...]` cuts items again from their `original.webp`, or every item that
has one if no slug is given. Use it after changing `cutout.py`.

### `scripts/cutout.py`

- Runs [BiRefNet](https://github.com/ZhengPeng7/BiRefNet) locally at 1024×1024: a few seconds per
  image on Apple silicon or CUDA, a minute or two on the CPU. It needs
  [uv](https://docs.astral.sh/uv/) (`brew install uv`). On first use `uv run --locked --script`
  installs the dependencies pinned in the script's header and `cutout.py.lock` (about 1 GB, in uv's
  cache) and downloads the model at its pinned revision (about 450 MB, in `~/.cache/huggingface`).
  Without uv, images are converted uncut and `--recut` fails. To update the dependencies, edit the
  header and run `uv lock --script scripts/cutout.py`.
- Edges: the soft mask is steepened back to the model's own edge width after upscaling. Edge
  colours come from pixels the model is sure are the subject (pymatting), so there's no fringe or
  halo on either card, even for a white item on white.
- Enclosed holes: on a plain, uniform backdrop, it clears enclosed patches of the backdrop's colour
  that sit behind a crisp rim (e.g. the Dyson HP10's loop). Highlights fading into a white item
  don't count.
- White pouches on pure white: a pale bag's bottom gusset can sit a level or two off a pure white
  backdrop, so the model's mask runs past it in places and bites into it in others (the Micro
  Ingredients bags). When the mask covers backdrop-coloured pixels along the bottom, the bottom is
  cut along a smooth curve through the lowest pixels that are surely the bag (its seam). No other
  item triggers it.
- If no subject is found, it falls back to clearing a near-white background.

### Getting a good source

Try these in order. Check every result on the white and dark cards, zoomed in on the edges.

Use the colour exactly as the source or the model gives it: never recolour, tint or colour-shift an
image afterwards. If a generated colour is off, improve the prompt or references and reroll. If it
still doesn't match, keep the current image and flag it.

1. **An official or retailer shot** of the exact item and colour, as large as possible, on a plain
   backdrop. For a book, a flat scan of the same edition's front cover. A transparent PNG works
   as is, but it keeps no original. To keep one, flatten it onto a plain backdrop that contrasts
   with the item before dropping it in.
2. **Generate a product shot from on-model photos with gpt-image-2**: the preferred route when
   the brand only shows the item on a model (the lululemon apparel), or only shows a colour on a
   model (the Banana Republic knitwear). The call goes through Workers AI's `ai/run` endpoint in the 851 account,
   billed to Cloudflare's Unified Billing, so no OpenAI key is needed. Authenticate with
   `npx wrangler auth token`, inline, and don't save the token anywhere. The body is
   `{"model":"openai/gpt-image-2","input":{"prompt":…,"images":[…],"quality":"high","size":…,"output_format":"png","background":"opaque"}}`.
   The response holds a download URL that works for 24 hours. A high-quality image takes about
   2 minutes and costs about $0.70 at 2880×2880, or $0.46 at about 5.3 MP, which is still more
   than `image.webp` keeps. Edges must be multiples of 16 and at most 3840, up to 8.29 MP. Use
   2304×2304 for tees and shorts, 2048×2560 for knitwear and long-sleeve shirts, and 1728×3072
   for trousers.
   - Pass 2–3 of the brand's angles in `images` as base64 JPEG data URLs: the front, a close-up of
     the waistband, collar or zip, and the side.
   - If the brand has only one photo of the colour, also pass its real flat of the same style in
     another colour, and say to take only the cut, ribs and label from it, and the colour and knit
     from the photo (the Banana Republic knitwear, with BR's Dark Brown merino and Heather Gray
     cashmere flats).
   - Ask for a ghost-mannequin front view on pure white, with no person (or a flat lay framed like
     the brand's own flat, as for the Banana Republic Luxury-Touch tees), and list every detail
     from the photos (fabric and colour, drawcords, zips, pockets, logo, collar, cuffs, hem). The
     prompt must say to keep the exact colour, texture, print, trims and proportions and to add
     nothing. Left alone, the model invents hem vents and pocket linings, drops drawcords, and
     brightens colours.
   - Compare the result with the brand's photos: colour (the median L\*a\*b\* of the fabric), every
     trim, and the length. Reroll anything with wrong or invented details, a wrong colour, or a
     print that's too light or soft, after tightening the prompt (name the shade, say how much
     darker or lighter it must be). Stop after about 3 rolls and keep the current image.
   - Give the colour as hex targets taken from the brand photo's fabric (median, lit areas and
     shadows), e.g. "average about #282e3b, lit about #2d3548": it fixed the Surge Warm Full Zip's
     too-blue roll (b\* −12.7 → −8.5) where words alone hadn't.
   - For a heathered or slubby fabric, also pass a close-up crop of it from the brand's photo, so
     the heather comes through instead of a plain colour (the Heather Oatmeal tee).
   - For a white item, ask for a light grey backdrop (about #D9D9D9) and soft shading in the folds
     and along the edges, so it still reads on the white card after the cut (the Optic White tee).
   - Smooth matte fabric often comes out with a suede-like mottling that rerolls don't fix (the
     Smooth Spacer Jogger, the ABC pant). Flatten it with a bilateral filter on the garment's
     L\*a\*b\* (σ colour about 4, σ space about 14 px, two passes), then add back the detail finer
     than 1.5 px, so the seams, stitching and grain stay. This doesn't change the colour.
   - Drop the PNG in as `image.png`, so it's kept as `original.webp`.
3. **Lift the garment off an on-model photo** with `scripts/lift.py`, when gpt-image-2 can't
   get the item right. Its first items (the Smooth Spacer Jogger, #228; the Soft Jersey and
   Organic Cotton tees, #288) have since moved to step 2. Write a recipe in `scripts/lifts/<slug>.json`
   naming the photo (lululemon's image server, `?scl=1&fmt=png`, has every region's colours), run
   `uv run --locked --script scripts/lift.py scripts/lifts/<slug>.json content/<slug>/image.png`,
   then `bun run images`. The script's docstring lists the recipe's steps.
   - A clothes parser (SegFormer `segformer_b2_clothes`) finds the garment, and BiRefNet the
     person.
   - Edges hidden by arms, hands or other clothes are rebuilt as lines and curves fitted to the
     visible edge. A hem the pose tilts is levelled by stretching its columns.
   - Hidden fabric is filled from the garment itself: a copy of nearby fabric, or LaMa.
   - A crew neck's opening gets the inside back and a back rib from the real front rib.
   - The outline is a smoothed contour drawn anti-aliased, with edge pixels taken from the fabric
     just inside, so it's clean on both cards.
   - Only do this when most of the outline is visible. A shirt covering the whole waistband means
     inventing it (#250).
4. **AI image edit**, as a last resort: FLUX.2 Klein on Hugging Face, through the 851 plugin's
   Hugging Face Spaces tool. Compare the colour, texture and details with official photos.
5. **Keep the current image** when nothing beats it, e.g. when the only bigger shots show another
   colour, label or version (#280, #281), or when no roll gets the colour right. If an
   `original.webp` holds a wrong shot, delete it so `--recut` can't bring it back (#283).

## Open Graph cards

Every item and view has a 1200×630 card at `/og/<hash>.jpg`:

- An item's card is its image on white with its category, name and the wordmark.
- A view's card is its headline over five items. `FEATURED` in `src/content/og.ts` picks them.

`bun run images` draws the cards into `og/` with `src/content/og-render.ts` (satori and sharp),
and they're committed; the build only copies them. The hash covers what a card shows and
`og-render.ts` itself, so any change to either needs a rerun, and the tests and build fail until
then. Never edit `og/` by hand. `og/collection.jpg` is a fixed-name copy of the collection card,
used in this README.

## Layout

- `content/`: one folder per item.
- `og/`: Open Graph cards.
- `src/content/`: the Vite plugin that loads and validates `content/`, renders notes, and serves
  images and cards (`virtual:supply-content`, server only).
- `src/lib/`: shared types, statuses, tags and filters.
- `src/read/`: server functions, query options, sitemap.
- `src/routes/`: pages and `sitemap.xml`.
- `scripts/`: `images.ts` and `cutout.py` (with `cutout.py.lock`), behind `bun run images`;
  `lift.py` (with `lift.py.lock`) and its recipes in `lifts/`.

## Development

```sh
bun install          # at the repository root
cd apps/supply
bun run dev          # reloads on content/ changes
bun run test         # colocated *.test.ts, including a load of every item
bun run typecheck
bun run build
```

At the root, `bun run check` (also the pre-commit hook) runs `vp check` (format, lint, types),
then every workspace's tests and builds. Format with `vp check --fix`.

## Deployment

The Worker is `alexandru-supply` in Cloudflare account `630f294bcb2c1e9b751d9fe0655a453a` (851),
served at `https://supply.alexandru.so` (`https://alexandru.supply` redirects to it).

Workers Builds deploys every push to `main` that touches `apps/supply/*` or `bun.lock`: it runs
`bun run typecheck && bun run test && bun run build`, then `npx wrangler deploy`. To deploy by
hand, run `bun run deploy`.

The custom domains are declared in `wrangler.jsonc`, with `workers_dev` and `preview_urls` off.
Run `bun run cf-typegen` after editing it.
