/**
 * THE switch for hidden pages. Every path listed here is hidden from visitors:
 * it redirects (307, temporary) to `to`, and it is left out of the sitemap, the
 * links, and the dashboard menu, and it is disallowed in robots.txt.
 *
 * The page files stay on disk. To UN-HIDE a page, delete its one line below.
 * Hidden on 2026-11-20 by the owner (hide, do not delete yet).
 */
export interface HiddenRoute {
  readonly path: string;
  readonly to: string;
}

export const HIDDEN_ROUTES: readonly HiddenRoute[] = [
  // Public pages
  { path: "/compare", to: "/" },
  { path: "/print", to: "/" },
  { path: "/partners", to: "/" },
  // Old dashboard pages. The dashboard root only redirects to /dashboard/overview,
  // so it is hidden too (otherwise the two would redirect to each other).
  { path: "/dashboard", to: "/" },
  { path: "/dashboard/overview", to: "/" },
  { path: "/dashboard/playbook", to: "/" },
  { path: "/dashboard/on-course-offers", to: "/" },
  { path: "/dashboard/off-course-offers", to: "/" },
  { path: "/dashboard/qr-codes", to: "/" },
  { path: "/dashboard/reports", to: "/" },
  { path: "/dashboard/print-orders", to: "/" },
  { path: "/dashboard/settings", to: "/" },
];

function normalize(path: string): string {
  const clean = path.split(/[?#]/)[0].replace(/\/+$/, "");
  return clean === "" ? "/" : clean;
}

/** True when `path` is hidden (exact match, ignoring a trailing slash, query and hash). */
export function isHidden(path: string): boolean {
  const p = normalize(path);
  return HIDDEN_ROUTES.some((r) => r.path === p);
}

/** Keeps only the items whose path is not hidden. */
export function withoutHidden<T extends { path: string }>(items: readonly T[]): T[] {
  return items.filter((i) => !isHidden(i.path));
}

/** Robots disallow entries. Dashboard paths are already covered by "/dashboard/" in robots.ts. */
export function hiddenDisallowPaths(): string[] {
  return HIDDEN_ROUTES.map((r) => r.path);
}

/** Shape expected by `redirects()` in next.config.ts. permanent: false is a 307. */
export function hiddenRedirects(): Array<{
  source: string;
  destination: string;
  permanent: false;
}> {
  return HIDDEN_ROUTES.map((r) => ({
    source: r.path,
    destination: r.to,
    permanent: false as const,
  }));
}
