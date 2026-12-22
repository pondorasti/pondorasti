# Biomarkers

A React dashboard for exploring biomarker histories, lab panels, echocardiograms and imaging studies.

Run `bun install` at the repository root, then `bun run --cwd apps/biomarkers dev`. Open [localhost:5190](http://localhost:5190/).

Lab readings and panel metadata live in `src/data.ts`. `src/records.ts` combines panels with imaging and document records by date. The dashboard uses the repository’s Bun dependency catalog and requires no sibling app or backend.

**Privacy** — The repository and dashboard are public. The medical content, name and dates remain identifiable. Only add reviewed, redacted copies. Keep raw files, signed forms, intake sheets and DICOM files outside the repository. Check visible text, scanned pages, barcodes, image headers, hidden text and metadata before committing. Replacing files leaves earlier versions in Git history.

## Using the app

- Click Search or press ⌘K or Ctrl+K to open the command palette. Search biomarkers, categories, pages, providers, or dated records. Use arrow keys and Enter to navigate, or Escape to dismiss.
- Records groups lab panels, PDFs and images by year. Select a study to read the report or browse its images. Use the series menu and slider to switch views or step through MRI slices. When a panel has multiple PDFs, choose the document by name in the toolbar.
- Each row in All Recorded Data opens one result for that biomarker, lab, and date. Select the report under Data Source to see the full panel and open its PDF from the report toolbar.
- [Records](http://localhost:5190/reports) shows miniature distribution bars for lab panels. Hover over a bar for exact counts or open the report for the full breakdown. The [compact counts version](http://localhost:5190/reports?view=counts) shows result totals and highlights out-of-range counts in orange. Both views exclude separate allergy lists from the counts.
- The toolbar stays visible while scrolling. Chart periods and range shading are saved in the URL. Use Tab and Shift+Tab to move through individual toolbar controls, or use the left and right arrow keys within the toolbar.
- Latest Panel covers one collection. Out of Range uses the latest reading for each biomarker across all panels, regardless of age. Back in Range shows biomarkers whose latest test was in range within the past 12 months and whose immediately preceding test was out of range, even if that earlier test was older.
- Summary, All Results, category and search pages show sparklines for up to three comparable measurements, oldest to newest, evenly spaced. The larger dot is the displayed result. A single numeric reading shows only its status. Hover over a trend for dates, values, and reference ranges.
- Dated lab reports, All Recorded Data and individual result pages show a miniature range bar for each numeric reading. Green means in range and orange means outside that reading’s own reference range. A hollow dot marks a reported limit such as <1.
- Full charts use elapsed time, with periods ending at the last measurement. Each point shows the reported value, including any limit sign. A gray line connects the points, and the colors of the dots and values reflect each lab’s reference range. The green band and status use each result’s original reference range. Where limits differ, the shading switches halfway between the two measurements, at the same point as the hover selection. Measurements with incompatible units stay in the history and are omitted from the chart.

## Navigation and controls

TanStack Router handles pages, search URLs, and scroll restoration. Base UI provides the toolbar, sidebar menu, drawer, command palette, chart controls, and interactive points. The plots use SVG.

## Icons

Records and search use local provider marks from `public/logos`. Map each source in `providerLogos` in `src/icons.tsx`. The imaging and cardiology logos come from [MedLife](https://www.medlife.ro/favicon/android-chrome-192x192.png), [Sutter Health](https://www.sutterhealth.org/), [California Pacific Orthopaedics](https://calpacortho.com/wp-content/uploads/2025/08/cropped-cal-pac-ortho-fb-192x192.png) and [Elevate Podiatry](https://www.myprivia.com/sites/default/files/2024-07/elevate_logo_blue.jpg).

The dashboard uses the original SVGs in `src/icons` in development and production. Vite inlines them as CSS masks so they inherit the surrounding text color. To add an icon, map its key in `src/symbols.ts` and add a matching monochrome `<symbol-name>.svg` with a viewBox and `currentColor`. The tests check that the collection and the map agree.

On a Mac with Swift 6 and MuPDF (`brew install mupdf`), run `bun run --cwd apps/biomarkers icons:export` from the repository root. This renders the mapped SF Symbols at medium weight into `.sf-symbols/` for local reference. The folder is ignored by Git and excluded from the website. [Apple’s system image license, section 2.11](https://images.apple.com/legal/sla/docs/xcode.pdf#page=7), limits use to Apple-platform applications. Keep the web collection independent.

## Maintenance

Run these checks from the repository root.

```sh
bun run vp check apps/biomarkers
bun run --cwd apps/biomarkers test
bun run --cwd apps/biomarkers build
```

- `src/labs.ts` adapts the local records into marker histories and reports. Always identify a collection by provider and date. Use the same reading for the displayed value, status and reference range.
- `src/plot.ts` computes chart coordinates, shading and pointer selection. `src/charts.tsx` renders the full chart, sparklines, and range bars.
- `src/router.tsx` owns URL validation, lookups and scroll restoration. `src/layout.tsx` owns the sidebar, toolbar and command palette.
- Tests check the local dataset and PDF paths. When adding records, keep every reading linked to a report and check for changed unit conventions and reference ranges.

## Adding a lab panel

Register the collection in `REPORTS`, add the readings to `REC`, and save the reviewed PDF in `public/pdfs` as `YYYY-MM-DD - Lab - Title.pdf` using the collection date. Use `filename` for a shared document or `additional` for a second PDF from the same collection.

## Adding other records

Add the provider and dated study to `src/records.ts`. Save reviewed PDFs in `public/pdfs` using the study date, provider and title. Export each image as a metadata-free JPEG under `public/images`. Check the pixels for identifying text. The viewer uses one image per X-ray view and an ordered set of slices per MRI series. These previews are for browsing. Keep the full diagnostic studies separately.

## Production

`bun run --cwd apps/biomarkers preview` serves the built dashboard locally. Cloudflare Workers serves `dist` as static assets with a single-page fallback for deep links. The Worker name and custom domain are in `wrangler.jsonc`.

The existing Workers Builds integration tracks `main` for changes to this app and `bun.lock`. The manual deployment command is `bun run --cwd apps/biomarkers deploy`.
