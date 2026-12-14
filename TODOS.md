# Web — TODOS

Deferred work with context. Format: what / why / state / trigger.

## 1. Decide what to do with the branch `feature/SEO`
- **What:** Check the two commits on `feature/SEO` (2026-05-13: "full SEO + AEO pass", and the Twitter handle plus `MobileApplication` rating) against `develop`. Keep anything `develop` still lacks, then retire the branch (keep it, do not merge it whole).
- **Why:** The same work was redone on `develop` in another commit (`0410d23`, 2026-05-12), so the branch was left behind. Of its 22 files, 14 are identical on `develop`. The other 8 conflict with newer pages: `.gitignore`, `src/app/layout.tsx`, `src/app/page.tsx`, `src/app/for-tournaments/layout.tsx`, `src/app/privacy/page.tsx`, `src/app/terms/page.tsx`, `src/app/sitemap.ts`, `src/lib/seo.ts`. A whole merge would risk putting old privacy, terms and home page content back.
- **State:** Not merged into `develop` or `main`. Pushed as `origin/feature/SEO`. No worktree. Found in the branch check of 2026-12-14; "looks obsolete" is a reading of the file comparison, not a confirmed fact.
- **Trigger:** Owner, 2026-12-14: check this later.

## 2. Settle the held content review items before `develop` goes to `main`
- **What:** Before the next release of `develop` to `main`, decide the items that `docs/site-content-review-2026-11-20.md` marks HELD or "owner to confirm": privacy and terms wording (PV5 to PV7, TM1; the files are dated 2026-11-20), the Founding Courses box (FC6), the other held `/for-courses` and `/for-tournaments` rows (FC3 to FC10, FT4 to FT8), the share image `public/og-default.png` (X2), the rating count 18 (X4, from a store lookup on 2026-11-20, not checked since), and the Apple Watch item on `/book` (B5: removed; the note says to restore it if the released app has the Watch app).
- **Why:** The content review branch was merged into `develop` on 2026-12-14 (`78c2eb0`). From then on a release of `develop` changes public pages: new privacy and terms text, new home page copy, and twelve hidden pages (`src/lib/hiddenRoutes.ts`: compare, print, partners, the old dashboard) that redirect to the home page.
- **State:** Merged into `develop` only. Checked on 2026-12-14: types, tests, build, and the redirects on the dev server. Not checked: the redirects on the hosted site, and the pages `/for-courses`, `/for-tournaments`, `/get`, `/support`, `/login`, `/terms` and the share image were not opened.
- **Trigger:** The owner's decision to release `develop` to `main`.
