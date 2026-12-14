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

## Section guides (loaded on demand)

Detailed notes live next to the code. Read the guide before editing that area.

| Area | Guide | Also covers |
|---|---|---|
| `/admin` courseData dashboard | `src/app/admin/CLAUDE.md` | `src/lib/coursedata/` |
| `/local` all-on-this-Mac flow (pipeline console, review queue, print book, strategy) | `src/app/local/CLAUDE.md` | `src/lib/localflow/` |
| `/book` sales page and `/scottsdale` | `src/app/book/CLAUDE.md` | `src/lib/book/`, `src/app/scottsdale/`, `src/app/api/book/` |

Always true, even without the guides:
- The `/admin` client gate is UX-only. Real authorization is server-side (`allow.group('admin')` plus the editor Lambda's group re-check).
- Nothing under `/local` touches Amplify, S3, or a Lambda; hosted builds return 404 for every `/local/api` handler.
- Under `/local`, vendor ids and the id secret never leave the server: never in argv, logs or responses.
- `/book` copy rules: never name a data source or method, no competitor names, no score promises, no course counts.
- Hidden pages live in one list, `src/lib/hiddenRoutes.ts` (exact paths): each redirects to `/` (`next.config.ts`), leaves the sitemap and is disallowed in robots. The page files stay; un-hide by removing the line.
- `src/lib/publicCopy.test.ts` scans public copy (`src/app`, `src/content`, not `admin`, `local`, `api`, `dashboard`) and fails on the word "AI" and similar wording.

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
