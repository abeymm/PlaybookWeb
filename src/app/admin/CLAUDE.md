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

