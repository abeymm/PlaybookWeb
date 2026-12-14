import { describe, expect, it } from "vitest";
import sitemap from "@/app/sitemap";
import robots from "@/app/robots";
import {
  HIDDEN_ROUTES,
  hiddenDisallowPaths,
  hiddenRedirects,
  isHidden,
  withoutHidden,
} from "./hiddenRoutes";

describe("hiddenRoutes", () => {
  it("hides the three public pages and the old dashboard pages", () => {
    for (const p of ["/compare", "/print", "/partners", "/dashboard", "/dashboard/overview", "/dashboard/settings"]) {
      expect(isHidden(p)).toBe(true);
    }
  });

  it("does not hide live pages", () => {
    for (const p of ["/", "/book", "/get", "/for-courses", "/for-tournaments", "/support", "/privacy", "/terms", "/printer", "/compare-me"]) {
      expect(isHidden(p)).toBe(false);
    }
  });

  it("ignores a trailing slash, query and hash", () => {
    expect(isHidden("/compare/")).toBe(true);
    expect(isHidden("/print?x=1")).toBe(true);
    expect(isHidden("/partners#top")).toBe(true);
  });

  it("covers all 8 dashboard sub pages that exist on disk", () => {
    const subs = ["overview", "playbook", "on-course-offers", "off-course-offers", "qr-codes", "reports", "print-orders", "settings"];
    for (const s of subs) expect(isHidden(`/dashboard/${s}`)).toBe(true);
  });

  it("makes 307 redirects with no loop", () => {
    const redirects = hiddenRedirects();
    expect(redirects).toHaveLength(HIDDEN_ROUTES.length);
    for (const r of redirects) {
      expect(r.permanent).toBe(false);
      expect(isHidden(r.destination)).toBe(false);
    }
  });

  it("filters hidden items out of a list", () => {
    expect(withoutHidden([{ path: "/book" }, { path: "/print" }]).map((i) => i.path)).toEqual(["/book"]);
  });

  it("keeps every hidden path out of the sitemap", () => {
    const urls = sitemap().map((s) => new URL(s.url).pathname);
    for (const r of HIDDEN_ROUTES) expect(urls).not.toContain(r.path);
    expect(urls).toContain("/book");
  });

  it("disallows every hidden path in robots.txt", () => {
    const rule = robots().rules;
    const disallow = ([] as Array<{ disallow?: string | string[] }>).concat(rule as never).flatMap((r) => r.disallow ?? []);
    for (const p of hiddenDisallowPaths()) expect(disallow).toContain(p);
  });
});
