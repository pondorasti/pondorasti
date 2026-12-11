# Macro

Alexandru's nutrition dashboard: daily calories, protein and fiber against targets, the
meals behind them and their photos, the morning-weight trend, the energy balance of
eating against burning, and daily steps. The food log lives in this repository as CSV files
and a folder of photos, and it's public, as is this repository's history. Weigh-ins, energy
burned and steps come from Apple Health through the health server ([`apps/mcp`](../mcp)),
read when a page is served; the weigh-in and energy CSVs here are frozen history.

## Stack

TanStack Start, Router and Query; React; Tailwind CSS with system light/dark mode; a
Cloudflare Worker. No database of its own: `content/` is validated at build time and
bundled into the Worker, and the photos are shipped as static assets. Pages are
server-rendered on each request; changes to the CSVs reach the site by deploying, while
Apple Health data is read live (see [Apple Health](#apple-health)). Photos are served at
content-addressed `/images/<hash>.webp` URLs and cached by browsers for a year
(`public/_headers`), as in `apps/supply`.

## Data

All four files are UTF-8 CSV with the exact header shown, one row per line, appended in any
order (rows are sorted by date and time when loaded). `date` is `YYYY-MM-DD` and `time`
is 24-hour `HH:MM`, both America/Los_Angeles wall-clock time. Numbers are plain
non-negative decimals with a `.` and no units or thousands separators. Quote a field
with `"` if it contains a comma, a quote (doubled, `""`) or a newline; `&` and `'` need
no quoting.

### `content/meals.csv`

One row per food item.

```csv
date,time,meal,item,kcal,protein_g,carbs_g,fat_g,fiber_g
2026-10-08,10:04,breakfast,Strawberries 180g,58,1.2,13.8,0.5,3.6
2026-10-08,13:55,lunch,CookUnity Pink Sauce Rigatoni with Chicken 422g,870,61,60,40,
2026-10-10,12:30,lunch,Half CookUnity Mom's Sunday Sauce Rigatoni w/ fennel sausage & meatballs (211g),395,22.5,34,17.5,2
2026-10-13,11:07,snack,"Strawberries, raspberries",30,0.6,7,0.3,2
```

- `meal` is one of `breakfast`, `lunch`, `dinner`, `dessert`, `snack`, `post-workout`.
  Consecutive rows of the same meal show as one card. The last example row shows the
  quoting a comma needs.
- `fiber_g` may be left blank when unknown. It counts as 0 in the day's total, and the
  page notes how many items had none logged. Every other column is required.

### `content/weigh-ins.csv` and `content/energy.csv`: frozen history

These two files held every weigh-in and energy day until 2026-12-11, synced in from Apple
Health each day. Nothing is synced into them anymore: the dashboard reads both from the
health server (see [Apple Health](#apple-health)) and merges in these files, where a date
in the file wins over the server's numbers for that day. They're kept because:

- the server has no weigh-ins for 2026-12-01 to 12-04 (a Fitdays sync bug kept them out of
  Apple Health; they were logged from the scale's screenshots), and
- the published numbers stay exactly as they were: the server's resting energy runs 10 to
  20 kcal lower through 2026-11-10, and its weights differ by up to 0.03 kg on a few days.

To fill a day the server can't have, add a row by hand as before; it replaces whatever the
server has for that date. To drop a bad reading, delete the sample on the server instead
(see `apps/mcp`'s README, Apple Health).

#### `content/weigh-ins.csv`

One row per morning reading, in kilograms.

```csv
date,time,kg
2026-10-07,08:54,53.43
2026-10-08,09:07,53.25
```

Only the morning reading is logged, taken after a shower and before breakfast, at the
time the scale recorded it. It comes from the Fitdays scale through Apple Health. The
first reading before 12:00 is the day's morning weight, the one charted and averaged;
afternoon and evening readings aren't logged. A row added by hand is the day's morning
weight, whatever the server has.

#### `content/energy.csv`

One row per finished day: the energy Apple Watch reports to Apple Health as burned, in
kilocalories, rounded to whole numbers. `resting_kcal` is resting (basal) energy and
`active_kcal` is active energy; the day's burn is their sum.

```csv
date,resting_kcal,active_kcal
2026-10-13,1570,716
2026-10-14,1576,593
```

A date appears at most once. A day still in progress isn't logged; the server doesn't
return one either, so today shows no balance until tomorrow.

### `content/photos.csv` and `content/photos/`

One row per photo sent while logging a meal: the dish, a nutrition label, a receipt or
order screen, the table.

```csv
date,time,meal,file
2026-10-27,13:22,lunch,photo-2026-10-27-at-13-22-03.webp
2026-10-31,15:27,lunch,photo-2026-10-31-at-15-27-52.webp
2026-10-31,15:27,lunch,photo-2026-10-31-at-15-27-52-2.webp
```

- `date`, `time` and `meal` name the meal the photo belongs to: they must match a row of
  `meals.csv` exactly, so `time` is the meal's logged time, not when the photo was taken.
  A day's photos show as a row of small thumbnails in the meal table's total row, in time
  order (file order within a meal). Clicking one opens it full size, with arrows and a strip
  of the day's photos to step through them.
- `file` is the photo's name in `content/photos/`: a `.webp` named with letters, digits,
  `-` and `_`. Every file in the folder must be listed once, and nothing else may be in it.

To add a photo:

1. Drop it into `content/photos/` as it came off the phone: JPEG, PNG, HEIC or any common
   format, any name.
2. Run `bun run images` from this directory. It saves every photo that isn't already clean
   as WebP at most 1600px on its long side (quality 75, about 125 KB for a phone photo),
   rotated upright, with its metadata (EXIF and XMP, including the location a phone records)
   stripped. It names the file in lowercase letters, digits and hyphens and prints the new
   name. It uses Bun's built-in `Bun.Image`, like `apps/supply`'s `bun run images`: JPEG, PNG
   and WebP work anywhere, while HEIC, AVIF, TIFF and GIF rely on the OS codecs of macOS or
   Windows. Photos that are already clean are left alone, so it's safe to rerun.
3. Add its row to `photos.csv`, then run `bun run test` to validate.

### Validation

`src/content/` parses every file whenever the site builds, the dev server loads them, or
the tests run, and exposes the rows as `virtual:macro-content` (server only). A wrong
header, a malformed or impossible date, an unknown meal, a missing or non-numeric
amount, a wrong number of fields, or a date logged twice in `energy.csv` fails with every
problem listed as
`content/<file>:<line>: <column>: <problem>`, so a broken log never deploys. So does a
photo row with no matching meal, a missing or repeated file, or a file that's over 1600px,
carries metadata or isn't WebP, and a file in `content/photos/` that `photos.csv` doesn't
list.

### Apple Health

`src/read/health.ts` calls the health server's `MacroHealth` entrypoint through the
`HEALTH` service binding in `wrangler.jsonc`. The entrypoint lives in the `alexandru-mcp`
Worker (`apps/mcp/src/connectors/health/macro.ts`), has no public URL, and returns only what
this site shows, for the `HEALTH_DAYS` ending today:

- each day's morning weight: the first reading before 12:00, with a re-weigh within five
  minutes replacing the reading before it;
- resting and active kcal for each finished day: one that's over, with at least 1,500 kcal
  resting and 100 kcal active (less means the watch was off), so today never shows;
- steps per day, summed from Apple Health's merged iPhone and Watch count, today's so far
  included.

Those rules are the server's (`apps/mcp/src/connectors/health/rules.ts`), shared with its
`health_weights` and `health_daily_energy` tools. A read is reused for
`HEALTH_FRESH_SECONDS` (five minutes) from the data center's cache, since summing months of
per-minute energy samples takes the server a few hundred milliseconds. If the server can't
be read, the error is logged and the page renders from the CSVs alone, without the Steps
chart.

## Targets and settings

`src/config.ts` holds the targets (2,500 kcal, 110 g protein, 20 g fiber and 10,000 steps
a day; change `TARGETS.steps` for a different step goal), the
weight goals (125 lb by the end of 2026, 145 lb by the end of 2027), the time zone, the
morning cutoff, the rolling-average window (7 calendar days), the estimate window (28
days), and how many days and weeks the dashboard shows.

- The rolling average for a morning is the mean of the morning readings in the 7
  calendar days ending on it, so a missed weigh-in shortens the window instead of
  reaching further back.
- The Steps chart shows the `RECENT_DAYS` ending today, today's partial count included,
  with days at or over the target in green.
- Weekly averages run Monday to Sunday. Food averages are over the days with anything
  logged; a day with nothing logged is treated as missing, not as zero.
- The energy balance is eaten minus burned for each day with both logged: positive is a
  surplus, negative a deficit. Its averages, and the weekly Burned and Balance columns,
  cover only the days with the numbers they need.
- The weight trend is the least-squares slope of the morning readings over the 28 days
  ending on the last day with energy logged. Maintenance over the same days is the mean
  intake less the energy the weight change stored, at 7,700 kcal per kg; the watch's mean
  burn is shown beside it as a check.
- Each goal's date is when the latest rolling average reaches it at the current trend.
  The next goal due within 120 days is drawn on the weight chart: a dotted line from the
  rolling average to its due date, and the goal as a level line.
- The dashboard opens on the latest logged day, labeled Today or Yesterday when it is one
  in Los Angeles and by its date otherwise. The arrows beside it step through the logged
  days in place, leaving the charts below as they are, and a past day's address is
  `/?day=YYYY-MM-DD`; the old `/days/YYYY-MM-DD` pages redirect there.

## Layout

- `content/`: the meal and photo logs, the frozen weigh-in and energy history, and
  `photos/`.
- `scripts/images.ts`: `bun run images`, which prepares photos.
- `src/config.ts`: targets and dashboard settings.
- `src/content/`: the CSV parser, row validation, the WebP header reader that checks
  photos, and the Vite plugin behind `virtual:macro-content` and `/images/`.
- `src/lib/`: daily totals, meal grouping, morning weights, energy balance, rolling and
  weekly averages, and formatting, shared by server and browser.
- `src/read/`: the server functions and query options, and `health.ts`, the read from the
  health server.
- `src/components/` and `src/routes/`: the dashboard (`/`, and `/?day=<date>` for a past
  day) and the redirect from the old day pages (`/days/<date>`).

## Local Development

From the repository root:

```sh
bun install
cd apps/macro
bun run dev
```

The dev server reloads when anything under `content/` changes. On its own it can't reach the
health server, so it shows the CSV history and no steps. To use live data, run the
`alexandru-mcp` Worker locally too (`bun run dev` in `apps/mcp`): the two dev servers find
each other, and macro's `HEALTH` binding calls it. Its `HEALTH_DB` is then a local, empty
database unless the binding is marked `"remote": true` in a local copy of its config.

## Cloudflare Deployment

Resources in account `630f294bcb2c1e9b751d9fe0655a453a` (851):

- Worker name: `alexandru-macro`
- Public origin: `https://macro.alexandru.so`

Pushing to `main` deploys automatically once the Worker is connected to this repository
through Cloudflare Workers Builds, which runs
`bun run typecheck && bun run test && bun run build` and then `npx wrangler deploy` from
`apps/macro` when a push touches `apps/macro/*` or `bun.lock`. `bun run deploy`
deploys manually through an authorized Wrangler login.

The Workers Custom Domain is declared in `wrangler.jsonc`; deploying configures its DNS
record and TLS certificate through Cloudflare. Both `workers_dev` and `preview_urls`
remain disabled. Regenerate Worker types with `bun run cf-typegen` after changing
`wrangler.jsonc`.

## Checks

`bun run test` in this directory runs the unit tests, colocated as `*.test.ts`: CSV
parsing, row validation, photo checks, daily totals, meal grouping, morning weights,
energy balance, rolling and weekly averages, and a load of every file in `content/`. `bun run check` at the
repository root runs formatting, lint and type checks, then every workspace's tests and
builds.
