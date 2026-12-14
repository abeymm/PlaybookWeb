# Web — TODOS

Deferred work with context. Format: what / why / state / trigger.

## 1. Decide what to do with the branch `feature/SEO`
- **What:** Check the two commits on `feature/SEO` (2026-05-13: "full SEO + AEO pass", and the Twitter handle plus `MobileApplication` rating) against `develop`. Keep anything `develop` still lacks, then retire the branch (keep it, do not merge it whole).
- **Why:** The same work was redone on `develop` in another commit (`0410d23`, 2026-05-12), so the branch was left behind. Of its 22 files, 14 are identical on `develop`. The other 8 conflict with newer pages: `.gitignore`, `src/app/layout.tsx`, `src/app/page.tsx`, `src/app/for-tournaments/layout.tsx`, `src/app/privacy/page.tsx`, `src/app/terms/page.tsx`, `src/app/sitemap.ts`, `src/lib/seo.ts`. A whole merge would risk putting old privacy, terms and home page content back.
- **State:** Not merged into `develop` or `main`. Pushed as `origin/feature/SEO`. No worktree. Found in the branch check of 2026-12-14; "looks obsolete" is a reading of the file comparison, not a confirmed fact.
- **Trigger:** Owner, 2026-12-14: check this later.
