# design-sync notes — GolfPlaybook (Playbook Web + iOS theme)

- This repo is a Next.js **app**, not a packaged library: no `dist/`, `private: true`. The converter runs in synth-entry mode from `src/components/ui` (`srcDir` in config). `pkg` is the package.json name `web`.
- **Theme source of truth is the iOS app**, per the user (2026-07-29): the design project is mainly for mobile-app designs. Tokens come from `iOS/Playbook/UI/Theme/ThemeColors.swift` (brand green `#08401B`, brand yellow `#FFBF00`; DarkGreen is the primary golf dark theme; Light is the cream `#FFF8E1` theme). The Web `src/app/globals.css` values (gray/black dark theme, Hanken/Fraunces fonts) were deliberately NOT shipped — `.design-sync/theme/golfplaybook.src.css` re-implements the shadcn variable contract with iOS values.
- iOS contrast rules (from ThemeColors.swift codegen note): on GREEN backgrounds use WHITE or YELLOW text; on YELLOW backgrounds use GREEN or BLACK text (never white). Primary buttons = yellow bg + green text; secondary buttons = green bg + white text. The `--primary`/`--secondary` variables encode this.
- **Fonts**: user chose the iOS system stack (SF Pro; `ui-rounded` for yardage numerals). No webfont files ship; `[FONT_MISSING]` should not fire for system families.
- **Tailwind 4**: components rely on utility classes; there is no prebuilt CSS. `buildCmd` compiles `.design-sync/theme/golfplaybook.src.css` with the Tailwind CLI installed in `.ds-sync/node_modules` (isolated from the repo lockfile). The source CSS carries an `@source inline(...)` safelist that defines the utility vocabulary available to the design agent — extend it there if the agent needs more classes.
- Older design doc `Design/GolfPlaybook_Theme_System.md` is a previous generation (gold `#F5C518`, black dark theme) — do NOT use it as token source; current truth is ThemeColors.swift.
- Reduced scope (user choice): core components only — Button, Badge, Card family, Checkbox, Input, Label, Select family, Separator, Textarea, ThemeToggle. Marketing/animation components excluded via `componentSrcMap` nulls.
- User cost preference: use Sonnet/Opus subagents for mechanical subtasks; reserve deep reasoning for design decisions.
- **Render check browser**: no playwright chromium cache on this Mac — run validate/capture with `DS_CHROMIUM_PATH="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"` (system Chrome).
- Converter invocation needs `--entry ./dist/index.js` (nonexistent path is fine — it makes the converter treat the repo root as the package and fall into synth-entry mode; omitting --entry errors on `node_modules/web`).
- Preview cards render on a white canvas (emit template inline `background:#fff`) — the cream `--background` intentionally does NOT show on cards; it does apply to real designs via the `styles.css` body rule.
- Tailwind source scan uses `source(none)` + explicit per-file `@source` list in `.design-sync/theme/golfplaybook.src.css` — add new core components there AND to the safelist if the agent needs more utility classes.

## Known render warns

- (none currently — RENDER_BLANK warns on Badge/Button/CardHeader/Checkbox/ThemeToggle floor renders were resolved by authored previews)

## Re-sync risks

- **Theme values are hand-copied from iOS** (`.design-sync/theme/golfplaybook.src.css` ← `iOS/Playbook/UI/Theme/ThemeColors.swift`). If the iOS theme changes, nothing here updates automatically — diff the Swift file against the CSS on each re-sync.
- **The compiled CSS is machine state** (`.design-sync/.cache/golfplaybook.compiled.css`, gitignored): always run `buildCmd` (Tailwind CLI from `.ds-sync/node_modules`) before the converter on a fresh clone, and `npm i` inside `.ds-sync/` first (it holds esbuild, ts-morph, @types/react, @tailwindcss/cli, tailwindcss, playwright).
- **`.design-sync/overrides/source-kit.mjs` fork**: diff against the bundled `lib/source-kit.mjs` on each re-sync and merge upstream changes; the fork's only delta is filtering `componentSrcMap` nulls out of the synth entry (plus repointed relative imports to `../../.ds-sync/lib/`). Fresh clone needs `ln -sfn ../.ds-sync/node_modules .design-sync/node_modules`.
- **Select open-state**: dropdown-open cells were deliberately not authored (Radix portals escape the card). If wanted later: `cfg.overrides.SelectContent = {"cardMode": "single", "viewport": "…"}` + a defaultOpen composition.
- **14 Select/Card subcomponents ship floor cards by design** (reduced scope). Authoring them on a later re-sync is the standing offer; parents (Card, Select) carry the full compositions.
- **Marketing components excluded** (`componentSrcMap` nulls). If ever included, `before-after-slider.tsx` imports `next/image` — the fork's entry pruning is what keeps the Next runtime (`process.env.*` crash) out of the bundle.
- Toolchain assumed: node 22, Tailwind v4.3 CLI, system Google Chrome via `DS_CHROMIUM_PATH` (no playwright-managed chromium installed).
