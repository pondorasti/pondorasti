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
brand: "Apple"
name: "Watch Series 10"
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

- `brand` (required, except for books): the maker, in its own casing (`lululemon`, `GATSBY`,
  `BLACK+DECKER`). It's shown smaller and muted above the name, and joined to it ("Apple Watch
  Series 10") in page titles, alt text and search. Books leave it out: their author, from the
  notes' `Author` spec, takes its place ("1984 by George Orwell" in titles, alt text and search),
  shortened to the main authors: "A", "A & B", or "A et al." for three or more, without
  translators, editors, illustrators, "with" co-writers, honorifics, post-nominals or
  romanizations in parentheses.
- `name` (required): the product's name without the brand, or a book's title. Quote it if it
  contains a colon.
- `variant`: colour, size or edition, shown under the name on the item page. Keep it out of
  `name`.
- `status` (required): `owned`, `wishlist` or `retired`, i.e. the Collection, Wishlist and Archive
  views.
- `tag` (required): one id from `Tag` in `src/lib/product.ts`. A new tag also needs an icon in
  `src/components/controls.tsx`.
- `group`: one of the tag's groups in `TAG_GROUPS` (same file), e.g. `tag: bathroom`,
  `group: skin`.
- `order`: a whole number from 1 that moves the item up within its group, or its tag if it has no
  group. Ordered items come first, lowest first. The rest, and ties, are alphabetical by
  `brand`, then `name`. Search results stay alphabetical.
- `link`: an `http(s)` URL for the "Visit product" button.

The build, dev server and tests all validate `content/` and fail with the folder's name on a bad
folder name, an unknown key, tag, status or group, a missing `brand` (or one on a book), a book
without an `Author` spec, a bad `order` or `link`, a missing `image.webp` or notes image, or a
missing Open Graph card.

### Notes

Notes are markdown and public, and so is the repository's history. Only `http(s)` links render
(they open in a new tab), raw HTML shows as text, and images must be `.webp` files in the item's
folder.

Notes have two parts, in this order, separated by a blank line:

1. **Specs**: `- Label: value`, one fact per line, with plain sentence-case labels. Leave out
   anything `brand`, `name` or `variant` already says, and lines with nothing useful to say.
2. **Remarks**: your own words, as paragraphs.

Labels, in this order:

- Books: Author (required; write it in full, e.g. `Fyodor Dostoevsky; translated by Richard
  Pevear and Larissa Volokhonsky`), Publisher, Published, Edition, Format, Pages, ISBN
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
2. **A gpt-image-2 product shot from on-model photos**, when the brand only shows the item, or
   only shows the colour, on a model (the lululemon apparel, the Banana Republic knitwear).
   - Call Workers AI's `ai/run` endpoint in the 851 account (Unified Billing, so no OpenAI key).
     Authenticate with `npx wrangler auth token`, inline; never save the token. The body is
     `{"model":"openai/gpt-image-2","input":{"prompt":…,"images":[…],"quality":"high","size":…,"output_format":"png","background":"opaque"}}`,
     and the response holds a download URL that works for 24 hours.
   - Size: 2304×2304 for tees and shorts, 2048×2560 for knitwear and long-sleeve shirts, 1728×3072
     for trousers. Edges must be multiples of 16 and at most 3840, up to 8.29 MP. A roll takes
     about 2 minutes and costs about $0.46 at these sizes.
   - References, as base64 JPEG data URLs in `images`: 2–3 of the brand's angles (the front, a
     close-up of the waistband, collar or zip, and the side). If the colour has only one photo,
     add the brand's real flat of the same style in another colour, and say to take only the cut,
     ribs and label from it and the colour and knit from the photo. For a heathered or slubby
     fabric, add a close-up crop of it so the heather comes through instead of a plain colour.
   - Prompt: a ghost-mannequin front view on pure white with no person (or a flat lay framed like
     the brand's own flat), listing every detail in the photos (fabric and colour, drawcords,
     zips, pockets, logo, collar, cuffs, hem). Insist on the exact colour, texture, print, trims
     and proportions, and on adding nothing: left alone, the model invents hem vents and pocket
     linings, drops drawcords and brightens colours.
   - Colour: give hex targets from the brand photo's fabric (median, lit areas and shadows), e.g.
     "average about #282e3b, lit about #2d3548". They fix a shade where words alone don't.
   - White items: ask for a light grey backdrop (about #D9D9D9) and soft shading in the folds and
     along the edges, so the item still reads on the white card after the cut.
   - Compare with the brand's photos: colour (the median L\*a\*b\* of the fabric), every trim,
     and the length. Reroll a wrong colour, a wrong or invented detail, or a print that's too
     light or soft, after tightening the prompt (name the shade, say how much darker or lighter).
     Stop after about 3 rolls and keep the current image.
   - Smooth matte fabric: ask for smooth, uniform matte fabric with no mottling, and reroll if it
     still mottles.
   - Drop the PNG in as `image.png`, so it's kept as `original.webp`.
3. **Keep the current image** when nothing beats it, e.g. when the only bigger shots show another
   colour, label or version, or when no roll gets the colour right. If an `original.webp` holds a
   wrong shot, delete it so `--recut` can't bring it back.

## Open Graph cards

Every item and view has a 1200×630 card at `/og/<hash>.jpg`:

- An item's card is its image on white with its category, brand (a book's author), name and the
  wordmark.
- A view's card is its headline over five items. `FEATURED` in `src/content/og.ts` picks them.

`bun run images` draws the cards into `og/` with `src/content/og-render.ts` (satori and sharp),
and they're committed; the build only copies them. The hash covers what a card shows and
`og-render.ts` itself, so any change to either needs a rerun, and the tests and build fail until
then. Never edit `og/` by hand. `og/collection.jpg` is a fixed-name copy of the collection card,
used in this README.

Cards are set in Geist. Cards with Japanese text also load Noto Sans JP (from
`@expo-google-fonts/noto-sans-jp`) for the glyphs Geist lacks; other scripts Geist lacks would
need a font of their own there.

## Layout

- `content/`: one folder per item.
- `og/`: Open Graph cards.
- `src/content/`: the Vite plugin that loads and validates `content/`, renders notes, and serves
  images and cards (`virtual:supply-content`, server only).
- `src/lib/`: shared types, statuses, tags and filters.
- `src/read/`: server functions, query options, sitemap.
- `src/routes/`: pages and `sitemap.xml`.
- `scripts/`: `images.ts` and `cutout.py` (with `cutout.py.lock`), behind `bun run images`.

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
