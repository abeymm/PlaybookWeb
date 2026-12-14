/**
 * Centralized SEO constants and helpers for playbook.golf.
 * Pages should import these instead of hardcoding strings.
 */

export const SITE_URL = "https://playbook.golf";
export const SITE_NAME = "Golf Playbook";
export const APP_NAME = "Golf Playbook: Strategy GPS";
export const APP_STORE_ID = "1557162395";
export const APP_STORE_URL = `https://apps.apple.com/us/app/golf-playbook/id${APP_STORE_ID}`;
export const TWITTER_HANDLE = "@GolfPlaybookApp";
export const OG_IMAGE = "/og-default.png";
/** Real pixel size of OG_IMAGE (public/og-default.png, made by Scripts/make-og-image.py). Update both together. */
export const OG_IMAGE_WIDTH = 1200;
export const OG_IMAGE_HEIGHT = 630;
export const OG_IMAGE_ALT = "Golf Playbook, the strategy GPS app for golfers";
export const DEFAULT_LOCALE = "en_US";

export const PRIMARY_DESCRIPTION =
  "Golf Playbook shows where to aim and where to miss on every hole. Plan before the round with color-coded risk zones and caddie advice. Print a pocket yardage book, and play with the same plan on your phone.";

export const PRIMARY_KEYWORDS = [
  "golf playbook",
  "golf strategy app",
  "golf GPS app",
  "golf course management app",
  "golf caddie app",
  "golf yardage book app",
  "pre-round planning",
  "golf shot dispersion",
  "course strategy",
  "golf shot planner",
];

/**
 * Build an absolute URL from a relative path.
 */
export function absoluteUrl(path: string = "/"): string {
  if (path.startsWith("http")) return path;
  const normalized = path.startsWith("/") ? path : `/${path}`;
  return `${SITE_URL}${normalized}`;
}

/**
 * Build canonical metadata.alternates for a given path.
 */
export function canonical(path: string = "/") {
  return { canonical: absoluteUrl(path) };
}
