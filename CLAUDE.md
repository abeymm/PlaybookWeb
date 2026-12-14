# Web Landing Page & Platform

Next.js web application for Golf Playbook - landing page, printing platform, and user dashboard.

## Technology Stack

| Technology | Purpose |
|------------|---------|
| Next.js 16 | React framework (App Router) |
| TypeScript | Type-safe development |
| Tailwind CSS v4 | Styling |
| shadcn/ui | Component library |
| Magic UI | Premium animations |
| Amplify Hosting | Deployment |
| maplibre-gl | Map rendering (`/admin` courseData viewer) |
| terra-draw (+ maplibre adapter) | Polygon/vertex editing (`/admin` editor) |

## Architecture

This is a **separate project** from the Backend. It connects to the shared Backend via `amplify_outputs.json`.

```
Backend/                    ← Shared backend (auth, API, storage)
   └── amplify_outputs.json

Web/                        ← This project
   └── (copy amplify_outputs.json when needed)
```

## Project Structure

```
Web/
├── src/
│   ├── app/                # Next.js App Router pages
│   │   ├── layout.tsx      # Root layout
│   │   ├── page.tsx        # Landing page
│   │   └── globals.css     # Global styles + theme
│   ├── components/
│   │   └── ui/             # shadcn + Magic UI components
│   └── lib/
│       └── utils.ts        # Utility functions
├── amplify.yml             # Amplify Hosting build config
├── tailwind.config.ts      # Tailwind configuration
└── package.json
```

## Theme

Colors match the iOS app:
- **Primary**: `#FFBF00` (golden amber)
- **Background (dark)**: `#08401B` (dark green)

Defined in `src/app/globals.css` using OKLCH color space.

## Development

```bash
# Install dependencies
npm install

# Start dev server
npm run dev          # http://localhost:3000

# Build for production
npm run build

# Run linter
npm run lint
```

## Deployment

### Amplify Hosting (via AWS Console)
1. Go to AWS Amplify Console → "Create new app" → "Host web app"
2. Connect Git repository
3. Select `Web/` as app root
4. Amplify auto-detects `amplify.yml`
5. Deploy

### Custom Domains
- Production: `playbook.golf` → main branch
- Sandbox: `sandbox.playbook.golf` → sandbox branch

## Using Backend Features

To add auth, API calls, or storage:

1. Copy `amplify_outputs.json` from Backend:
   ```bash
   cp ../Backend/amplify_outputs.json .
   ```

2. Configure Amplify in a client component:
   ```typescript
   'use client';
   import { Amplify } from 'aws-amplify';
   import outputs from '../amplify_outputs.json';

   Amplify.configure(outputs);
   ```

3. Use Amplify libraries for auth, data, storage.

**Existing auth precedent (reuse this pattern):** `src/app/dashboard/DashboardShell.tsx` wraps the
course-operator dashboard in `<Authenticator>` (from `@aws-amplify/ui-react`) after calling
`Amplify.configure(outputs)` at module scope. `/admin` follows the same pattern in a slimmer shell
(`src/app/admin/_components/AdminShell.tsx`) and additionally checks the Cognito `admin` group.

## NAIP basemap (all map pages)

Browser maps load NAIP through the datum-corrected `naip://` protocol (`NAIP_PROTOCOL_TILES`, see D24 below), which
fetches the same-origin proxy `/api/naip/tile/{z}/{x}/{y}` (`NAIP_TILES` in
`src/lib/imagery/naipTiles.ts`), never Planetary Computer directly. PC mosaic ids now expire (~24 h,
`pc1.<expiryEpoch>.<hash>`); the route registers the NAIP search on demand and caches the live id in memory
(`src/lib/imagery/naipMosaic.ts`), re-registering on expiry or a 404. Nothing to pin or refresh by hand.
Black basemap = check `curl localhost:3000/api/naip/tile/16/12398/26248` first.

## /admin — courseData Dashboard

Operational console for the model-generated courseData (`[OSMCourse]` JSON). Browse the
`AWSCourseIndex`, view/edit polygons on a NAIP-true map, triage a review queue, and publish
approved data to clients via reversible server-side flips. **Desktop-only** (min viewport
1440×900). All pages are `'use client'` (no `adapter-nextjs` SSR auth).

### Architecture

```
src/lib/coursedata/         ← shared logic (framework-free, unit-tested)
  types.ts        [OSMCourse]/OSMHole/OSMFeature + CourseIndexRow (SPEC shapes; ported from
                  Backend osm-proxy-function/types.ts, cited in-file)
  geo.ts          THE coordinate module: {lat,lng} ⇄ GeoJSON [lng,lat], boundary rings,
                  swap detection, courseKeyFor/osmIdFromKey. Every map/editor path imports this.
  featureTags.ts  FEATURE_TAGS (port of coursedata_common.py); `tree` greyed (no iOS case)
  validator.ts    client preflight — mirrors validate_coursedata.py findings/codes (save gate only;
                  server remains the authority)
  colors.ts       per-class map palette (port of iOS SurfaceTypeMapStyle.swift) + review chip palette
  edit.ts         PURE reducers: class change rewrites tags.golf; hole reassign keeps
                  featureIds/teeIds/greenIds/fairwayIds consistent; delete cleans ids
  queue.ts        review-queue ranking (demand → qc) + bulk-approve eligibility
  publish.ts      serving-flip audience wording + hazard checks
  autosave.ts     debounced localStorage draft + stale-vs-regenerated (R9)
  saveFlow.ts     preflight-gate + verdict classification (etag-conflict)
  api.ts          Amplify generateClient (raw GraphQL docs) + aws-amplify/storage helpers

src/app/admin/
  layout.tsx + _components/AdminShell.tsx   slim shell + admin-group gate
  _components/       ui.tsx, states.tsx, hooks.ts, PageHeader.tsx (dependency-free primitives)
  page.tsx           → redirect /admin/review
  review/            triage queue (J/K nav, A/X/F triage keys, save-and-advance, bulk-approve)
  courses/           AWSCourseIndex browser (filters, demand column, togglable columns)
  courses/[osmId]/   the core screen — QC strip + map (flex-1) + docked tabs; CourseMap +
                     CourseDetail + Panels (dynamic-imported, ssr:false)
  jobs/ storage/ metrics/   read-only ledger · prefix browser · coverage+hazard counters
```

### The admin gate is UX-only

`AdminShell` reads `cognito:groups` from the JWT and shows a 403 view for non-admins. This is **not**
a security boundary — the real authz is server-side: every write goes through AppSync mutations
gated by `allow.group('admin')` plus the editor Lambda's group re-check. A user who bypasses the
client gate still cannot mutate anything. No new read surface is exposed (`AWSCourseIndex` and
`public/*` are already guest-readable by design).

### Staging save flow (never sends multi-MB JSON through AppSync)

1. `validator.ts` preflight — any error-level finding blocks the upload (warnings never block).
2. `uploadStaging()` puts the edited JSON to `public/osm-cache-mlgen/staging/{courseKey}.{uuid}.json`.
3. `saveCourseData(courseKey, 'mlgen', stagingKey, baseETag)` — the Lambda reads staging, re-validates
   (the gate), conditional-writes the canonical object (`If-Match: baseETag`), and updates the index.
4. The coded verdict is surfaced verbatim; on `version-conflict`/`etag-conflict` a recovery dialog
   offers reload-and-reapply.

`baseETag` comes from `listCourseDataVersions()`. Boundary is view-only (E11).

### Run against a sandbox

```bash
# Deploy Backend schema first (adds the mlgen/review fields + editor mutations):
cd ../Backend && npx ampx sandbox

# Sync amplify_outputs.json into Web (prefer the existing script over a manual cp):
cd ../Web && ./Scripts/switch-amplify-env.sh    # or: cp ../Backend/amplify_outputs.json .

npm run dev        # http://localhost:3000/admin  (sign in as an admin-group user)
npx vitest run     # coursedata lib unit tests
```

The dashboard codes against the SPEC contract with raw GraphQL document strings, so it expects the
Backend schema (new `AWSCourseIndex` mlgen/review/batch fields + `saveCourseData` /
`listCourseDataVersions` / `restoreCourseDataVersion` / `deleteCourseArtifact` mutations +
`osmResolveCourse(contentVersion)`) to be deployed. If a field/mutation name in the deployed schema
differs, the generated GraphQL field names are centralized in `src/lib/coursedata/api.ts` (`GQL`).

### NAIP imagery and the datum shift (D24)

Every browser map uses NAIP from the Microsoft Planetary Computer mosaic tiler (`src/lib/imagery/naipTiles.ts`
is the one URL definition; `NAIP_TILES` is the raw tile template). Those tiles are georeferenced in **null-datum
NAD83(2011)**: a feature is drawn 0.8 m (Augusta) to 1.3 m (Harding) away from its true WGS84 position, while our
polygons are true WGS84. So map sources use `NAIP_PROTOCOL_TILES` (`naip://{z}/{x}/{y}`), never `NAIP_TILES`:

```
src/lib/imagery/
  naipTiles.ts           raw PC URL, zoom range, attribution, NAIP_PROTOCOL_TILES
  naipDatumShift.json    SHARED table (+ .sha256): byte-identical copy of Training/data/datum/naip_datum_shift_conus_1deg.json
                         (1-degree grid, east/north metres; shift = null-datum position - true WGS84 position)
  naipDatumShift.ts      pure: bilinear lookup naipDatumShift(lat,lng), tile math, planShiftedTile() draw plan
  naipProtocol.ts        MapLibre custom protocol: fetch tile via the NAIP_TILES proxy (+ neighbours the shift exposes), redraw offset, re-encode
```

- Applies at z >= 16 only (below that the shift is under half a pixel); outside CONUS the table returns null and the
  plain tile is served (one `console.info`).
- The tiler has no bbox endpoint, so each shifted tile costs up to 4 PC requests; neighbours are best-effort.
- A failing MAIN tile rejects exactly like a failing raster tile, so the existing `map.on("error")` OSM fallback in
  `SeedMap` / `CourseMap` is unchanged. A missing neighbour is not an error.
- Do not edit `naipDatumShift.json` here: regenerate in Training and copy it; a test pins the hash to the manifest.
- Register the scheme with `registerNaipProtocol(maplibregl)` before constructing any `Map` that uses it.

## /local — the all-on-this-Mac courseData flow

A separate route from `/admin` (which is bound to the sandbox). Nothing under `/local` touches
Amplify, S3, or a Lambda: the page talks only to its own route handlers under `/local/api`, which
run on the dev server and read/spawn against the sibling repos. Hosted builds return 404 for every
handler (`isLocalFlowEnabled()` is true only under `next dev` (`NODE_ENV=development`); no runtime switch). The dev server binds 127.0.0.1 (`npm run dev` = `next dev -H 127.0.0.1`) and every
`/local/api` handler also refuses a `Host` other than localhost/127.0.0.1 and any cross-site `Origin` with 403.

```
src/lib/localflow/
  config.ts   SERVER-ONLY paths (PLAYBOOK_ROOT defaults to Web's parent) + the dev gate + course-key guard
  cohort.ts   pure: parse Scripts/regions/us/osm_cohort.json + name search (unit-tested)
  book.ts     pure: print_book argv/env builder, run listing + summaries, review.csv round-trip, served-file allowlist (unit-tested); bookTypes.ts client-safe shapes; bookServer.ts SERVER-ONLY secret + GolfAPI-id lookup
  strategy.ts pure: per-hole note chains (tee<layup<approach<green, then shotOrder), client rechain, haversine yd, add/delete layup, unsaved-edit diff, newest-archive pick, strategy_edit.py argv, path containment (unit-tested; client-safe); strategyServer.ts SERVER-ONLY: run payload loader + PUT runner with an injected exec (unit-tested with a fake)
  jobs.ts     pure: one-job-per-(kind,key) registry over an injected spawner (unit-tested)
  server.ts   SERVER-ONLY: cohort loader, the real spawner (logs to file), fs helpers
  types.ts    response shapes shared with the page (safe for client imports)
src/app/local/
  api/search            GET ?q=            search the local cohort (centerline-ready courses rank first)
  api/status/[key]      GET                cache/generated/report/playbook facts + both jobs + log tails
  api/course/[key]      GET ?source=…, PUT read the generated (or cache) JSON; save corrections (strict-validated)
  api/generate/[key]    POST, GET          generate_course.py (router: US→GolfAPI, else make_coursedata.py --backend local) → $LOCAL_FLOW_OUT_ROOT/coursedata_<key>/ (runbook layout)
  api/export/[key]      POST, GET          iOS PlaybookArchiveExportTool → $LOCAL_FLOW_OUT_ROOT/coursedata_<key>/playbook/
  api/export/[key]/file GET ?name=         download the .playbook
  api/book/[key]        POST, GET          Print book: core/print_book.py --course-json <generated JSON> --out <runDir>/print/<runId>/ (id secret from env PLAYBOOK_ID_SECRET, else Keychain `playbook-id-secret`; env-only, never argv/log/response; optional `playbook` as an absolute archive path and `inputsDir` → `--inputs-dir`, both must resolve inside the course's print dir); GET = job + log tail (id secret scrubbed) + runs list with summaries
  api/book/[key]/runs/[runId]/file     GET ?name=   allowlisted run files only (book.pdf, contact-sheet.png, report.json, review.csv, greens-contact.png, review-final.md, tee-check.md, run.json, book.log (id secret scrubbed), release/*)
  api/book/[key]/runs/[runId]/review   GET, PUT     parsed review/review.csv; PUT {marks:{hole:yes|no|''}} rewrites owner_ok (other columns kept)
  api/book/[key]/runs/[runId]/strategy GET, PUT    GET = newest strategy/edited archive else strategy/final + review, changes, edit log, tees; PUT {baseArchiveId, notes} writes strategy/edited/edited-notes.json and runs core/strategy_edit.py synchronously (120 s; 422 = script rejected the notes, 504 = timeout, 409 = stale base id or build running); secret env-only
  api/book/[key]/runs/[runId]/release  POST         print_book.py --release --out <runDir> (the CLI is the review gate; 409 with its message when blocked; the child's env has no PLAYBOOK_ID_SECRET and its output is scrubbed)
  api/scorecard/search  GET ?q=&lat=&lng=  OpenGolfAPI course search (proximity-ranked near the course centre)
  api/scorecard/course/[id] GET            normalized scorecard preview (par/handicap/yards per hole, tees, rating/slope)
  api/scorecard/apply/[key] POST {id}      merge into runDir/input/<key>.json (Generate prefers it) AND the generated JSON
  api/review/queue                         GET   review-pack list, ordered MAJOR courses first, then MINOR, then more open items (review queue; all four review routes take an optional `?run=<run id>`, a run the console lists under $LOCAL_PIPELINE_RUNS_ROOT, else read $LOCAL_REVIEW_RUN_ROOT)
  api/review/course/[key]                  GET   review.json + qc summary + course data (no elevation) + current overrides
  api/review/course/[key]/layer/[name]     GET   only files named in review.json `layers` (aerial | aerial_<year> | hillshade | osm; alt years come from `layers.aerialAlt`, max 4, files exactly aerial_<year>.jpg), content type by extension, no symlink escape
  api/review/course/[key]/overrides        PUT   {decisions, courseApproved}; strict validation (400), keeps `<key>.prev.json`; the ONLY file the review queue writes
  review, review/[key]  pages: queue (J/K/Enter) and one-item-at-a-time review (1-9 choose, D redraw, A accept, X reject, J/K or arrows next/prev, H hillshade, O OSM, T aerial, Y / Shift+Y aerial year, B basemap, Enter approve the course)
  _components/review/   ReviewQueue · ReviewApp (reuses admin CourseMap, extended with optional `overlays` image sources and `outlinesFC`)
  (lib)  review/        pure + unit-tested: types, paths (root containment, key + layer-file guards), parse (review.json + override validators), queue, reducer, mapdata; server.ts SERVER-ONLY fs
  api/pipeline/runs                        GET   run folders under $LOCAL_PIPELINE_RUNS_ROOT (live first, then newest change)
  api/pipeline/board                       GET ?run=<id>   the run board: counts, eta, Pending / Current / Completed lanes, and `courses` (one row per course of the run, one state each: running, pending, done, failed, cutOff, skipped, other, notInThisStart; built by `courseRows.ts` from the lanes plus work list keys in no lane) (400 bad id shape, 404 id not listed)
  api/pipeline/log                         GET ?run=<id>&key=<key>   last 12 KB of the attempt log, vendor ids hidden (withheld when the id to hide is unknown)
  api/pipeline/hole  GET ?run=<id>&key=<key>&n=<hole>  one hole's shapes from the hole file (raw model output), [lng, lat] order, picked fields only (404 "hole not ready")
  api/pipeline/merged  GET ?run=<id>&key=<key>  the merged shapes from course_nosam.json, [lng, lat] order, picked fields only (404 "merged shapes not ready")
  api/pipeline/final   GET ?run=<id>&key=<key>  the final course (cache/<key>.json): shapes, per-class counts, unowned, cleanup; picked fields only, no ids (404 "final course not ready")
  api/pipeline/course  GET ?run=<id>&key=<key>  one course in a run: attempts, stage times, hole files, quality-check findings (picked fields, vendor ids hidden)
  api/pipeline/control                     POST {run, action: stop|pause|resume|plan|start|rerunPlan|rerun, sha (start/rerun only), keys + from (rerunPlan/rerun only)}  Stop writes `state/control/stop.json`, Pause writes `state/control/pause.json` (driver code with `control.version` >= 2: it finishes the running courses, starts no new one, kills nothing, then exits); Resume restarts a stopped run from its recorded start; plan answers `PlanResponse` (what a start would run, no write) and start runs the driver with a possibly changed work list only when `sha` (64 lower hex, required for start and rejected for every other action with 400) is the hash the plan showed. Write guard (`writeGate`: POST only, Origin present and equal to Host, `application/json`; else 405 / 403 / 415) plus the /local gate; body needs `content-length` and is capped at 1 KB (400 bad body or missing length, 413 over the cap, 404 run not listed, 409 refused, 500 write or start failed, 503 runs root not set); 200 `{ok, action, phase, note}`
  api/pipeline/worklist                    POST {run, action: "search", query, state?} or {run, action: "add", keys} (1-10 course keys): searches the course database by name / adds courses to the run's work list, by running the Python tool `worklist_tool.py` (see below); same write guard, 1 KB body cap and error shapes as the control route; unknown fields or wrong types 400; 409 refused or one add at a time per list
  api/pipeline/newrun                      POST {action: "plan"|"create", template, name, folder, workers, upload? and removeLocal? (booleans, default false; anything else 400; removeLocal needs upload, else 400), token (create only)}: "New run…" copies the validated recorded start of a listed run (the template: `canCopy` in the runs answer) with a new `--out-root` (`<real root>/[folder/]name`), `--worklist` (`<real root>/[folder/]private/worklist-<name>.csv`, made by `worklist_tool.py create`) and `--workers`, without `--limit`/`--shards`; plan writes nothing and answers validated values only (token = SHA-256 over template id, its `startedAt`, its start, new id, workers, upload, removeLocal: a check made with one upload choice cannot create a run with another); create re-checks the token, makes `state/control` and starts the driver like Start; same write guard and 1 KB cap; 400 name/folder/workers rule, 404 template not listed, 409 refused (the runs root must be in real form, no link; the template must also pass the Add courses facts: `--db-dir`, no own column flags; a failed create leaves at most a leftover `state/` folder that a retry accepts, never while a driver log is under 2 minutes old or the lock is held; a slow start answers ok with a `note`); files `pipeline/newRun.ts` (pure), `newRunServer.ts`, `newRunText.ts`
  pipeline      page /local/pipeline: run board (run picker, ONE "Courses" table of every course with a status filter (counts per state; "In the list, not in this start" = in the work list but not in this start's list), then live cards for running courses (stage strip, hole grid, a map of the newest hole (raw model output; hole cells pick a hole, "Follow latest") and log tail); a run control bar in the header: phase chip, Stop (opens a warning dialog first), Resume and "Run the list…" (opens StartDialog: plan, then Start)); the board opts out of the /local 1280 px minimum width with `data-fluid` (the page stacks: the Courses table first, its body at most 24rem high with its own scroll and a sticky header, then the live cards); files `src/app/local/pipeline/page.tsx` and `src/app/local/_components/pipeline/`
  pipeline/course/[key]   page /local/pipeline/course/<key>?run=<id>&hole=<n>: one course in a run, any state (stage strip, hole grid + hole map, arrow keys or J/K, per-hole facts, quality-check findings that jump to their hole, attempts, log tail); linked from Current cards and Courses table rows. A course cut off by a stop reads Paused when the console can start the run again, Stopped when it cannot. The maps reuse the admin `CourseMap` unchanged (empty collections, no-op callbacks)
  (lib)  pipeline/  types (the contract with the page, no vendor ids) · paths (root from env, run-id guard, containment) · ledger (ledger.jsonl parser; ids split out) · runfile (run.json + running marker parsers) · stages (timing.json picker + stage strip) · holes (hole files done/kept) · holefile (hole-file reader) · worklist (CSV -> state + id) · redact (hide vendor ids in log text) · lanes (the board rules) · coursedetail (drill-down assembly + qc picker) · holemap (hole response -> map data, which hole to show, fetch/retry key) · control (Stop/Resume rules and the exact allow-lists for the recorded start) · controlFacts (the facts those rules read from disk, caches) · format (display helpers, phase and Paused/Stopped labels) — all pure + unit-tested; server.ts SERVER-ONLY fs/process reads with caches; controlServer.ts SERVER-ONLY the only writer (stop request, resume spawn)
  course/[key]/strategy/[runId]   page: strategy review/edit (holes | NAIP map with draggable shot targets | shot list, flags, rule changes); Save → PUT strategy, then "Rebuild book with this plan" → POST book with playbook + inputsDir; linked from BookPanel's run cards ("Review strategy", "edited plan" chip)
  _components/strategy/ StrategyApp · StrategyMap · HoleList · ShotPanel
  _components/          CoursePicker · RunPanel · ScorecardPanel · LocalCourseView (reuses admin CourseMap/mapdata/Panels + edit.ts)
  (lib)  opengolfapi.ts SERVER-ONLY cache-first client (raw cache: Scripts/regions/us/cache_opengolfapi/raw, gitignored)
         scorecard.ts   pure: OpenGolfAPI → OSMHole.par/handicap/length + course parsMen/indexesMen/tees/rating/slope (unit-tested)
```

**Scorecards come from OpenGolfAPI** (opengolfapi.org, ODbL — attribution is written into
`tags["scorecard:attribution"]`), never from OSM `par` tags alone: OSM hole ways are often par-less
(Meadows at Sunriver has `par: 0` on all 18 and fails strict validation). Reads are keyless; set
`OPENGOLFAPI_KEY` for the `X-OpenGolf-Token` header (higher limits). The merge writes the pipeline's
passthrough keys (`build_coursedata_nosam._COURSE_PASSTHROUGH`), so applying BEFORE Generate feeds
real pars and per-tee lengths into generation; applying after only updates the app-facing fields.

**The scorecard merge is a cross-check, not a source of truth.** It fills values that are missing
or invalid, never overwrites an existing value, and writes everything that needs a human or tool
decision into the course's `checks` section (`OSMCourse.checks`, a pipeline passthrough key):

```
"checks": { "version": 1, "items": [ {
  "id": "par-disagreement:holes[4].par", "kind": "par-disagreement", "path": "holes[4].par",
  "severity": "warning", "status": "open",
  "msg": "hole 5: course par 3, scorecard par 4",
  "current": 3, "candidates": [{ "source": "opengolfapi", "id": "…", "value": 4 }],
  "evidence": ["scorecard:course-website", "distance:centerline-vs-par"],
  "createdAt": "…", "createdBy": "scorecard-merge" } ] }
```

Kinds today (`src/lib/localflow/checks.ts`, unit-tested): `par-disagreement`, `par-filled` (a
missing par taken from the card — verify), `par-placeholder-card` (flat card, not compared),
`handicap-missing`, `handicap-disagreement`, `hole-count-mismatch`, `total-par-mismatch`,
`yardage-vs-centerline` (card yardage vs the drawn centerline length, >15% and >25 yd: a shorter card
suggests a wrong hole/orientation, a longer one a dogleg or another tee), `identity-disagreement`
(name/phone/website). Ids are stable per (kind, path): re-running a producer refreshes its open
items and keeps `resolved`/`dismissed` ones. The course view's **Checks** tab lists them (open
first, jump to the hole); resolving them with other evidence is the following step.

Flow: search by name → pick → attach the OpenGolfAPI scorecard → Generate (≈4 min per 18 holes on Apple silicon; log tail streams) →
the map shows the result; edits use the same reducers as `/admin` and "Save to disk" writes back
(previous file kept as `<key>.prev.json`) → Export builds the `.playbook` with the app's own
import + export code (`iOS/PlaybookTests/Helpers/PlaybookArchiveExportTool.swift`; needs a booted
simulator) → download → AirDrop to a phone. The **Print book** panel (below Export) builds the 40-page book from the generated JSON (GolfAPI id prefilled from the JSON's `apiCourseId`), shows the contact sheet, lets you mark `owner_ok` per review row and release the PDF. Env overrides: `PLAYBOOK_ROOT`, `LOCAL_FLOW_OUT_ROOT` (`LOCAL_FLOW_OUT_ROOT` defaults to `~/playbook-local`).

**Review queue** (`/local/review`) checks flagged holes from a batch's review packs: pick the right green outline among the
candidates (or redraw it), approve, next. Folder: the pages and the four `api/review` routes take an optional `?run=<run id>` (a run the console lists under
`LOCAL_PIPELINE_RUNS_ROOT`; API: runs root unset 503 first (even for a bad id), bad shape 400, not listed 404; the PAGES answer 404 (`notFound()`) for a bad shape; `review/runRoot.ts` `resolveReviewRoot`, which after the cached list also checks again, uncached, that each id folder is a real folder and a run folder, so a link swapped in within the 5 s list cache is 404; the
browser never sends a folder path); without it they read `LOCAL_REVIEW_RUN_ROOT` = absolute path of a batch out-root (no default;
the API answers 503 until set). Every review URL is built in `review/urls.ts`, except the header "Review queue" link in `local/layout.tsx`: it carries no run and opens the fixed folder's queue, and the page says so ("Run: none chosen. This page reads the fixed review folder."). Console links always carry the run id. Layout under it: `runs/<key>/cache/<key>.json`, `runs/<key>/qc.json`, `runs/<key>/review/review.json`
(+ the image/GeoJSON files it names) are READ ONLY; decisions go to `overrides/<key>.json` beside `runs/`, never into a run
folder. Private course data: nothing here touches `/admin`, S3 or Amplify. A small fixture root for tests and manual checks is in
`src/lib/localflow/review/__tests__/fixtures/root` (copy it first; the tool writes `overrides/` next to `runs/`).

**Pipeline console** (`/local/pipeline`) shows a batch run while it works. Setting: `LOCAL_PIPELINE_RUNS_ROOT` = absolute path of the
data folder that holds the batch run folders one or two levels down (no default; the API answers 503 until set). Mostly read only: it reads
`state/run.json`, `state/ledger.jsonl`, `state/running/`, `logs/`, `runs/<key>/timing.json`, `runs/<key>/qc.json` and the NAMES of `runs/<key>/holes/`, plus the content of ONE hole
file per request for the hole map (`api/pipeline/hole`: picked fields only, points swapped to [lng, lat] in `lib/coursedata/geo.ts`), and `runs/<key>/course_nosam.json` for the merged view (`api/pipeline/merged`: picked fields only, parsed once and cached by mtime and size, at most 4 files; the course page's "Merged (course)" toggle draws the merged shapes of all holes with the current hole's centerline, `merge` in the course route feeds the "Merge across holes" table, and `stale` means the file is older than the newest attempt), and `runs/<key>/cache/<key>.json` for the final view (`api/pipeline/final`: the final course file, picked fields only, never an id; shares the merged file's read cache, at most 8 files together; outer rings only, since the file stores no inner rings; counts per class, `unowned` = features no hole lists, and `cleanup` from `generator.relevance`, null for older builds; the "Final (course)" toggle draws those shapes with the current hole's centerline, refetching when the file's write time changes (`stale` as for merged), and `final` in the course route feeds the "Final course" table), and writes nothing except through the control route below (and the work list tool, see `api/pipeline/worklist`). Vendor ids (ledger `golfapiId`, timing `golfapiLongId`, work list `golfapi_id`) never leave the
server: the types carry none, and log text is redacted (withheld when this course's id is unknown). A run whose `state` folder is a link is not listed. Main pass only for now; reprocess
passes are ignored. Runs made before `state/run.json` existed show only courses from the ledger and running markers (no pending, no not-in-this-start rows, no stage strip).
Stop, Pause and Resume (`api/pipeline/control`) are its only writes by the console itself, and only inside `state/control/` of a run folder: the request files `stop.json` and `pause.json` and the start log `driver.<time>.log` of a driver the console started (a `state` or `control` folder that is a link is refused). Stop and Pause are request files the driver polls; the console never signals a process. A stop request wins over a pause request, Stop stays offered while pausing, and a leftover request file with a dead driver blocks nothing. Resume rebuilds the command itself from the start recorded in `run.json` (treated as hostile data) after exact allow-list checks, and refuses otherwise. Main refusals: older driver code with no recorded start, upload settings given in the terminal (see "Upload runs" below) or reprocess flags, a work list that changed since the start, uploads not switched off (`CD_UPLOAD` not `none`), and a path outside the Playbook folder. Resume also waits (`resumeWait`) while a course process of the dead driver, found by the `pid` in a `state/running/` marker, is still alive; the board clears it within one poll after that process ends. The console checks the process group by id only, while the driver also checks the command line and is the authority (a start from the terminal still works after a reused id). The id secret goes to the child's environment only, and is scrubbed from any driver output the console shows.
Plan and Start (`api/pipeline/control`, "Run the list…") add courses to the work list and run them. Plan runs the checked Python directly (not caffeinate) as the recorded start plus `--plan` (placed before any `--` tail), synchronously, 30 s timeout, 4 MB output cap, its environment is the clean child environment (no id secret, no GolfAPI key, no secret-looking name, no `AWS_*` value) plus `PYTHONDONTWRITEBYTECODE=1`, and the Python gets `-B`; one preview per run at a time (409 "A preview for this run is already being read."); the driver writes nothing, takes no lock and prints ONE JSON line (`plan.ts` parses it strictly: `plan` 1, sha, counts, at most 50,000 `toRun` entries with valid course keys, names cleaned and cut to 120 characters; anything else is a failure). Older driver code answers "unrecognized arguments" and the console says it has no list preview yet. The answer shows the first 200 courses and labels each new, failed before or cut off from the ledger and markers. Start applies the same checks as Resume (`startBlocker` = `resumeBlocker` minus the work list hash comparison; the list must still exist, lie inside the Playbook folder and be small enough) and accepts a changed list only when its SHA-256 (always recomputed, never from the size and write time cache) now equals the `sha` the owner confirmed in the plan AND the run's recorded `startedAt` still equals the plan's `startedAt` (body `{run, action: "start", sha, startedAt}`; a run started again after the preview is refused with "This run was started again after the preview. Open the preview again."), else "The work list changed after the preview. Open the preview again." Resume itself is unchanged and still refuses a changed list. **Add courses** (`api/pipeline/worklist`, the "Add courses…" button, `AddDialog`): the owner finds courses by name and adds them to the run's work list. The Web never reads the vendor database and never derives course keys or writes the list: it runs `worklist_tool.py` (fixed name, in the folder of the checked `batch_us.py`, must be a regular file) with the checked Python: `-B -u <tool> search|add --db-dir <real db dir> --worklist <real work list> ...`, asynchronously, no shell (search: query as ONE argument, `--limit 50`, 20 s; add: `--only-runnable --key K ...`, at most 10 keys, 90 s), 1 MB output cap, child killed on timeout. The recorded start must pass the same launch and path checks as Start (same sentences; a run with no `--db-dir` is refused); a live driver does NOT block it (the driver read the list at its start). The tool child receives the clean child environment (no `AWS_*`, no secret-looking name, no GolfAPI key) plus `PLAYBOOK_ID_SECRET` (loaded like Resume/Start) and `PYTHONDONTWRITEBYTECODE=1`; it needs no AWS values. Only the Python tool writes the work list (atomically). One add at a time per work list file (409 "Courses are already being added to this list."). Start/Resume and add exclude each other per work list file (real path, `listLocks.ts`): a start or resume is refused while an add runs ("Courses are being added to this list. Try again when the add has finished."), an add while a start runs ("A start is in progress for this list. Try again in a moment."). Add is also refused when the recorded start has `--id-col`, `--key-col`, `--class-col` or `--shard-col`, or the work list path does not end in `.csv`. At most 2 searches run at once (a third: 409 "A search is already running. Try again in a moment."). Every action (plan, start, resume, search, add) reads `run.json` and checks it fresh at call time; only the board's read uses the 5 s blocker cache, which holds the resume and start blockers as one pair tied to the run file's content. Tool output is hostile data parsed strictly in `worklistTool.ts`; a refusal (exit 2, stderr line `worklist_tool refused: ...`) maps known reasons to fixed sentences and never passes the tool's text on. No answer carries a path, an id, a hash or the secret. `control.addBlocked` is null when the button is offered (launch and path checks only). After a successful add the board is refetched once; Resume then refuses the changed list until the run is started with Run the list… (plan, then Start).

**Names file** (`listNames.ts`): `worklist_tool.py add` writes `<work list path>.names.json` (`{"names":1,"courses":{"<key>":{name,city,state}}}`; the name is the pipeline's own `compose_course_name`, so it does not change when the course runs). The board reads it (`server.ts` `readListNames`: regular file, not a link, 1 MB cap, cached by size and write time) ONLY as a fallback for a course whose name the run does not give (`timing.json` `info.seed.tags.name`); a run name always wins. It is hostile data: exact shape or an empty map; a key must pass `isValidCourseKey` and be a key of the work list; each name goes through `cleanName` and then `hide(...)`; `city` and `state` are ignored; a failure leaves names null, never an error.
The board's `control.startBlocked` is null when "Run the list…" may be offered (not running, no earlier course process, no lock, start checks pass).

"Run again…" (course page `/local/pipeline/course/<key>`, `RerunButton`/`RerunDialog`) runs one finished or failed course again from a chosen step. Two more control actions: `{run, action:"rerunPlan", keys, from}` (the driver's `--plan --only-keys K --rerun-from STAGE`, writes nothing; answers the plan plus `rerun:{from,stages}`, `pendingRerun`, per-course `rerunFrom`) and `{run, action:"rerunPlan"...}` also returns `token` = SHA-256 over (fresh list hash, run `startedAt`, sorted keys, `from`); `{run, action:"rerun", keys, from, token}` (starts the recorded command with `--only-keys K --rerun-from STAGE` put before the `--`; the server recomputes the token from the request and the fresh list and run file, so a token for other keys or another step is refused). Both bodies take exactly their own fields (an extra field is a 400); keys are 1 to 10 different valid course keys, each a course of the run (a ledger row or a work list key); `from` is one of `rerunStagesFor(run)` (the recorded `--stages` or default steps, plus cutout with `--cutout`, kept to `RERUN_START_STAGES`, never seed or prefetch). Same gate, locks, environment rules and 1 KB body cap as Run the list (10 course keys fit). A driver refusal (`batch_us refused: <reason>`) is mapped to a fixed page text, never passed on. **A recorded launch that contains `--only-keys` or `--rerun-from` (either form) is refused like a recorded `--plan`: not a normal start.** The course response carries `rerun: {stages, reason?} | null` (non-null only when the run allows a start from the page and the newest result is finished or failed, not cut off, or is an upload failure that waits in the pending lane; with the local folder gone, removed or missing, it is `{stages: [], reason}` instead and the page shows the reason); the board's course rows carry `rerunFrom` (ledger `rerunFrom` of the newest row) and note "run again from <step>"; the "Run the list" dialog shows "Run again pending: n" when the plan has `pendingRerun`.

**Upload runs** (`control.ts`, `newRun.ts`, `controlServer.ts`): a recorded start may carry a BARE `--push-root` (the next token is absent or starts with `--`; the driver reads the archive root from the environment and records the bare token) and the full `--delete-local-after-push`; both parse into `upload: {on, removeLocal}` (`uploadOf`). Refused with "This run uploads with settings given in the terminal (<flag>). Resume it from the terminal.": `--push-root` followed by a value (also `<redacted>`, checked BEFORE the hidden-value sentence), `--push-root=...`, `--push-profile`, `--push-region`, `--push-storage-class`, `--push-dry-run` and any abbreviation of the upload flags; `--delete-local-after-push` without `--push-root` is refused ("This start removes local files without an upload."). The console never holds the archive root in a recorded start: it comes from the console's OWN environment (`PLAYBOOK_PUSH_ROOT`, non-empty = "upload is set up"; only the boolean `uploadReady` of the runs answer leaves the server). With no root the start blocker says "This run uploads finished courses, and upload is not set up on this console. Set PLAYBOOK_PUSH_ROOT where the console is started." (so plan, start, resume, run again and a new run with upload are all 409). Child environment: a start, resume or run again whose argv has upload on gets `PLAYBOOK_PUSH_ROOT` and, only when it is `STANDARD`, `STANDARD_IA` or `GLACIER_IR`, `PLAYBOOK_PUSH_STORAGE_CLASS`, both from the console's environment (AWS_* as before); every other child (no upload, and every work list tool child) has both cleared. The plan child of an upload start gets the root and the storage class but still no `AWS_*` value. Any driver text shown (`detail`) also hides the console's root, its bucket, the whole prefix after the bucket, `AWS_PROFILE` and `AWS_DEFAULT_PROFILE` at any length (a value of 1 to 3 characters only as a whole token, `redactValues`) and path pieces of 4+ characters. The Run the list and Run again confirm tokens (`startToken`, `rerunToken`) also cover the parsed upload choice, so a `run.json` rewritten after the preview with the same `startedAt` and other upload flags is refused with the stale-check answer; the start body now needs `token` (the plan answer's). A run that uploads shows one line in the control bar, and Resume of it asks first (`ResumeDialog`; a run without upload resumes in one click). The resume body carries `upload: {on, removeLocal}` (what the page showed; `resumeRequest` in `format.ts`, and the button stays disabled while the run's upload fact is unknown); `resumeRun` refuses with 409 "This run's upload setting changed. Look at the run again, then resume." when it differs from `uploadOf` of the recorded start, and a missing field passes only for a run without upload. A driver refusal of `--push-root` with a fetch-only pass (`batch_us refused: --push-root is not possible with a fetch-only pass`, matched on its start) shows as `FETCH_ONLY_REASON` wherever a plan or start answer is shown. New run: the template check ignores the "not set up" blocker (the form decides the upload), so an upload run can be copied without upload. The plan answer gains `upload: {on, removeLocal, doneNotUploaded}` (on and removeLocal from the recorded argv, `doneNotUploaded` from the driver's optional `upload` object, 0 when absent or malformed; plus `uploadOnly` when it is a whole number; nothing else of that object is read) and the Run the list dialog prints it (`uploadLines`, with "N failed uploads will be retried. Their steps are not run again." when the driver's `uploadOnly` is above 0); the Run again dialog prints its own line (`rerunUploadLine`). A run again also needs the course folder: `rerunBlocked` does one `lstat` of `runs/<key>` per named key and answers `REMOVED_REASON` or `MISSING_REASON` (`archive.ts`); the driver's own `batch_us refused: the local files of N course(s) are not on this machine (...): <keys>` line (matched on its start only; the key list and the rest are never shown) maps to `MISSING_REASON` ("The course files are not on this Mac.", also true for a folder with no result file and no hole file). New run: two checkboxes in `NewRunDialog` (upload; then remove local files, with a warning); `composeLaunch` drops whatever upload flags the template had and writes exactly the form's choice before the `--`; the runs answer gives each run its `upload` and the top-level `uploadReady`. **Upload-only attempts** (driver change): a resume or retry of a course whose newest row is `failed` / `push-failed` goes straight to the upload only when its files are unchanged since the failed upload (the driver compares a fingerprint; `push.folderSha256` is never read by the console), no step failed, no newer owner decisions exist, the folder is present and the run was not forced; otherwise it runs the course normally. A `push-refused` row is always run normally. A `push.result` of `folder-changed` (the files changed during an upload retry; counted as a failed upload, shown with the note "The course's files changed during the upload retry. The next resume runs the course again.") also runs normally on the next resume, so it gets no retry note beside Run again. A `push.result` of `exists-different` (the archive key only adds files and reads: when files of the course are already there with other bytes, nothing is replaced; failed upload, `push-failed`) parses `different` (whole number, else absent) and `differentFiles` (at most 20; an entry that is not a string, is empty or over 300 characters, starts with `/`, has a `..` segment, a control character or 10+ digits is dropped, where the row's own course key is ignored for the digit check only; `folderSha256` is never read) in `ledgerArchive.ts`, reaches the page (only while that row is also the newest row of the course) as `archive.existsDifferent` / `different` / `differentFiles` (`deriveArchive`, `pickArchive`) and `existsDifferentText` (`archiveText.ts`) fills the box in `UploadLine`: the count sentence, the names with "and K more", "Delete these files in the archive, then resume. The resume retries only the upload while the course's files and your decisions are unchanged." and the archive folder named after the course key (the one `CourseHeader` shows; never a root, bucket or path). It gets no retry note beside Run again either; a resume retries only the upload, so the resume confirm sentence stays true. The driver writes `uploadOnly: true` into the running marker (with `pid: null`; `parseMarker` keeps exactly `true`, else absent) and into the ledger row (with `exitCode`, `peakMemMB` null and empty `stageSeconds`, none of which the console reads), and `push.alreadyThere` (files not sent again) into the row's push object; all are strict number/true checks (else absent). They reach the course response through `deriveArchive` and `pickArchive` (a field is copied there by name), and `uploadNotes` in `archiveText.ts` shows one line each on the course page; the attempts list labels the row "Upload only". While such an attempt runs, and after it ends, its steps show as "kept" instead of the first one running or all waiting (`stageCells` `uploadOnly`, fed by the marker flag, then the row flag); a normal retry is never shown as kept. A marker with `pid: null` is still a live attempt (the board treats a marker as running while the driver lives; only `earlierProcessAlive` reads a marker `pid`, and it skips null). The page does not read run-again records (`state/rerun/`), so it shows nothing for their `stepsDone`. The resume confirm of an upload run adds one uncounted line when the board's `archiveTotals.failed` is above 0 ("Courses whose upload failed are uploaded again. Their steps are not run again unless their files changed."; the count comes from the ledger `push.result`, not the failure class). "Run again…" is also offered (completed or pending lane, folder present) for a course whose newest raw row is `push-failed` or `push-refused`; for `push-failed` of a run with upload on, `rerun.uploadRetry` adds the note "A resume retries only the upload when the files have not changed. Use Run again to run the steps again first."

**Held for review** (driver change): a ledger row with `status: "ok"` and `push.result: "held-for-review"` (`push.why` is exactly `needs-review` or `no-review-result`, else dropped) means the steps finished but nothing was uploaded: no receipt, no done mark, folder kept; it is not a failed upload. `deriveArchive` gives `upload: "held"` and `archive.held: {why, ready}` only while that row is the newest row of the course. `ready` = `heldReady(started, mtimeMs)` in `archive.ts`, the twin of `review_hold` in `batch_us.py`: the owner's decisions file `<out-root>/overrides/<key>.json` (path from `review/paths.ts` `overridePath`, only its modification time is read, `archiveServer.ts`) is modified later than the held row's `started`; unreadable `started` with a file = ready; no file = waiting. A ready held course counts as unfinished for the resume button (`readyHeld` in `buildBoard` sets `retryOnResume`, dead driver only); a waiting one does not. The plan line gets `heldForReview` (non-negative integer, else 0) and the start dialog says how many courses wait. Texts: `heldHeading`, `heldLines` in `archiveText.ts`. Old rows with `push.keptForReview` still show "Uploaded · kept for review". The chips and heading read "Upload held · …" because an earlier upload may exist (`held.earlierUpload`, from an ok push row or a receipt; the page then adds a line saying it is not replaced). The held box on the course page links to the review page, with the run id (`?run=<run id>`) so the decisions land in that run's `overrides/`, only when the reason is `needs-review`. Twin differences from Python `review_hold`: the Web accepts only a plain file and reads milliseconds; Python follows links and reads finer time.

**Upload and removal facts** (types in `archiveTypes.ts`; read only; `archive.ts`, `archiveServer.ts`, `archiveText.ts`, `ledgerArchive.ts`): the batch driver can upload a finished course folder to a private archive and then remove `runs/<key>/`. A ledger row may carry `summary` (name, holes, verdict, per-tier and per-code counts, sources, cleanup record `relevance`, feature counts, folder size) and `push` (`result`, files, bytes, storage class, `keptForReview`, `removeLocal`); both are bounded and typed in `ledgerArchive.ts` (an unknown `push.result` drops the push object; the driver's `push.error` text is NEVER read). The receipt `state/push/<key>.json` (plain file in a real `state/push` folder, at most 2 MB, cached by size and write time) is read for FIVE fields only: `attempt`, `pushedAt`, `storageClass`, `files`, `bytes`; its `manifest` (names can hold vendor ids), hashes and `courseKey` never reach a response (a receipt for another key is refused). `deriveArchive` decides `upload` (none, trial, uploaded, changed, failed, held; a failed push stays failed until a later ok push or a receipt for a newer attempt, rows without a push do not clear it; a receipt counts only when the row of its attempt has an ok push; totals count `uploaded` as uploaded or changed, the same set as the bytes; saved summary names are hidden then cut, cached on the ledger's size and write time in `summaryNames.ts`, and withheld for a course whose own id is unknown) and `local` (present, removed, missing) from the rows, the receipt and ONE `lstat` of `runs/<key>`; "removed" is never assumed from `removeLocal`. The board reads archive facts only for courses with a push row or a receipt (one `readdir` of `state/push`, no walk of `runs/`) and adds `archive` to those course rows, `archiveTotals` to the response, and the summary's name for a course whose timing file is gone. The course response adds `archive`, `summary`, and for a removed or missing folder `rerun: {stages: [], reason}`. Hole, merged and final answer 404 "local files were removed after upload" for a removed course. The page shows chips, one totals line, and for a removed course a panel with the saved facts (no hole map, no Run again).

## /book — the course book sales page

Landing page for the printed per-course strategy book (launch collection: top US golf destinations;
purchases go through a Shopify link). Mobile first, its own palette and type (Barlow / Barlow
Condensed via `next/font`, `book-*` tokens in `globals.css`), no shared site header.

```
src/lib/book/
  catalog.ts   OWNER-EDITED: launch courses (tee, level, optional per-course buyUrl/price); the buy
               URL from NEXT_PUBLIC_BOOK_BUY_URL (a .example placeholder until set); BOOK_PRICING
               (single "$49", env override NEXT_PUBLIC_BOOK_PRICE; packs enabled: "$89" for two and
               "$39 each" from three; free shipping from "$100"; no
               public group price, no discount-code field); book facts (edition year, pages, size, smallest type)
  forms.ts     pure validation for the course-request form (unit-tested)
  delivery.ts  the provider seam behind BOOK_FORMS_DELIVERY: "log" (default outside production;
               writes the submission to the server log), "appsync" (default in production: one email
               per submission to support@playbook.golf through the Backend `submitForm` mutation as
               a guest, see submitForm.ts) or unconfigured (an unknown value; 503). The variable is
               only an override: the live site needs no hosting setting.
  submitForm.ts  maps a submission to the mutation's arguments and calls it (aws-amplify, guest/identity pool).
               A pre-order also carries `confirmSig` when BOOK_CONFIRM_SECRET is set (see confirmSig.ts).
  confirmSig.ts  SERVER ONLY. HMAC-SHA256 (hex) of `scottsdale-preorder\n<email>\n<receivedAt>` keyed by the
               server-only env var BOOK_CONFIRM_SECRET (never NEXT_PUBLIC; amplify.yml writes it to the
               git-ignored .env.production so the runtime can read it). The Backend mailer checks it
               before emailing the golfer a confirmation. receivedAt is set by the server in
               handleFormPost, never by the browser. Without the secret the site still works: the order
               is sent unsigned and reaches support, the golfer just gets no confirmation. The log
               provider never prints the signature. Only the pre-order is signed, not the course request.
  preorder.ts, scottsdale.ts  the /scottsdale pre-order validation (name + email only) and the event
               facts (prices, pickup day, the two app Playbook links, sign-in links only)
src/app/book/
  layout.tsx          fonts, metadata, OG image, JSON-LD (FAQ entries with owner placeholders excluded)
  page.tsx            section order: Header · Hero (course selector, buy, price, packs line, hole-13 spread) ·
                      Stakes · Results (three plain sentences + the play-later paragraph) · WhyABook (empathy,
                      three bullets, specs line, cover) · WhyThisBook · CompanionApp · SampleSection (public PDF link) ·
                      Faq · FinalCta (price, packs line, buy) · RequestBand (the "Don't see your course?" form) · Footer ·
                      StickyBuyBar (phones)
  _components/copy.ts ALL page copy, in page order (source: Marketing/Shopify/book-how-it-works-2026-10-27.md;
                      structure per Marketing/Shopify/book-page-review-2026-10-27.md;
                      wording per Marketing/Shopify/book-page-storybrand-2026-10-27.md)
  _images.ts          generated manifest of public/book/*.webp (hole 13 = book pages 28–29, how-to = page 2);
                      app-hole-map.webp is cropped from iOS/Docs/Plans/Book-Look-In-App-2026-10-27/app/app-hole-map.png;
                      competition.webp is the green page's legend strip from crops-2026-10-27/green-contours.png
src/app/scottsdale/   the TPC Scottsdale event page for US Am Tour players (noindex, not in the sitemap):
                      sample PDF (public/scottsdale/), prices, pickup, pre-order form, two app Playbook link
                      slots (placeholders until the owner pastes the /protected links in src/lib/book/scottsdale.ts)
src/app/api/book/
  preorder/route.ts   POST {name, email, website?} → 200 | 400 fields | 413 | 503 (no other data is accepted)
  request/route.ts    POST {email, course, groupSize?, website?} → 200 | 400 fields | 413 | 503 unconfigured;
                      `website` is the honeypot;
                      `groupSize` (1–999) serves tournaments and groups (the FAQ and the request band point there)
```

Rules the page keeps: never name a data source or method, no competitor names, no score promises,
no course counts; the app has one section (the companion-app band after the why-this-book grid; "the only" appears there once, in the eyebrow, owner-confirmed 2026-10-27). Eyebrow labels appear only on the three feature rows and the app band; the hero eyebrow is the collection and edition. The sample PDF is the public file
public/book/sample-tpc-stadium.pdf (owner approved 2026-10-27); no email capture at the top of the
page. Images are regenerated from the book PDF and
`Marketing/Shopify/crops-2026-10-27` (cwebp, q82), never edited by hand.

## Components

### shadcn/ui (Base)
- Button, Card, Badge, Separator

### Magic UI (Animations)
- AnimatedShinyText - Shimmering text effect
- ShimmerButton - Animated CTA button
- BlurFade - Fade-in with blur
- BentoGrid - Feature grid layout
- Marquee - Scrolling testimonials
- WordRotate - Rotating text
- Particles - Background particles

### Adding Components

```bash
# shadcn components
npx shadcn@latest add [component]

# Magic UI components
npx shadcn@latest add "https://magicui.design/r/[component]"
```

## Troubleshooting

| Issue | Solution |
|-------|----------|
| Build fails | Check Node.js version (requires 18+) |
| Import errors | Magic UI uses named exports: `{ Component }` |
| Theme not applying | Check globals.css OKLCH values |
| Backend features not working | Ensure amplify_outputs.json is present |

## gstack (recommended)

This project uses [gstack](https://github.com/garrytan/gstack) for AI-assisted workflows.
Install it for the best experience:

```bash
git clone --depth 1 https://github.com/garrytan/gstack.git ~/.claude/skills/gstack
cd ~/.claude/skills/gstack && ./setup --team
```

Skills like /qa, /ship, /review, /investigate, and /browse become available after install.
Use /browse for all web browsing. Use ~/.claude/skills/gstack/... for gstack file paths.
