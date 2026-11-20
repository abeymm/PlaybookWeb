import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

const root = path.resolve(__dirname, "..", "..");

/** Folders that are not public pages (admin tools, local Mac flow, API routes, tests). */
const SKIP_DIRS = new Set(["admin", "local", "api", "dashboard", "__tests__", "node_modules"]);

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) {
      if (!SKIP_DIRS.has(name)) walk(full, out);
    } else if (/\.(tsx?|md)$/.test(name) && !/\.test\.tsx?$/.test(name)) {
      out.push(full);
    }
  }
  return out;
}

/** Public copy: every page, layout and component under src/app, plus seo, structured data and legal text. */
const files = [
  ...walk(path.join(root, "src/app")),
  ...walk(path.join(root, "src/content")),
  path.join(root, "src/lib/seo.ts"),
  path.join(root, "src/lib/structuredData.ts"),
];

// No file needs an exception today. Add a path here ONLY for a technical identifier.
const ALLOWED_FILES: string[] = [];

describe("public copy", () => {
  it("scans a real set of files", () => {
    expect(files.length).toBeGreaterThan(20);
  });

  it('never has the standalone word "AI" (case-sensitive)', () => {
    const hits: string[] = [];
    for (const f of files) {
      const rel = path.relative(root, f);
      if (ALLOWED_FILES.includes(rel)) continue;
      readFileSync(f, "utf8")
        .split("\n")
        .forEach((line, i) => {
          if (/\bAI\b/.test(line)) hits.push(`${rel}:${i + 1}`);
        });
    }
    expect(hits).toEqual([]);
  });

  it("never claims artificial intelligence, machine learning or Apple Intelligence", () => {
    const hits: string[] = [];
    for (const f of files) {
      const rel = path.relative(root, f);
      readFileSync(f, "utf8")
        .split("\n")
        .forEach((line, i) => {
          if (/artificial intelligence|machine learning|Apple Intelligence/i.test(line)) hits.push(`${rel}:${i + 1}`);
        });
    }
    expect(hits).toEqual([]);
  });
});
