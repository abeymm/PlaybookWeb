# GolfPlaybook conventions

GolfPlaybook is a golf caddie/course-strategy app (iOS-first). Its design language: **brand green `#08401B` + brand amber `#FFBF00`**, Apple system font stack, 12px default radius. Light theme = warm cream surfaces with green accents; dark theme = deep-green surfaces with amber accents (the app's primary "play mode" look).

## Setup & theming

No provider is required. Components style themselves from CSS variables in `styles.css`. The page body already gets `background: var(--background)` (cream `#FFF8E1`). For the dark green play-mode theme, add the `dark` class to a root element:

```jsx
<div className="dark bg-background text-foreground min-h-screen p-6">…</div>
```

## Contrast rules (non-negotiable brand rules)

- On GREEN backgrounds → WHITE or AMBER text.
- On AMBER backgrounds → GREEN or BLACK text — **never white**.
- Primary actions: amber fill + dark-green text (`<Button>` default = `bg-primary text-primary-foreground`).
- Secondary actions: green fill + white text (`<Button variant="secondary">`).

## Styling idiom

Tailwind utility classes over the shadcn token contract. Only classes compiled into `styles.css` exist — stay within this vocabulary (or use inline `style={{}}`):

- **Color**: `bg-/text-/border-` × `background, foreground, card, popover, primary, primary-foreground, secondary, secondary-foreground, muted, muted-foreground, accent, accent-foreground, destructive, border, input, ring` (+ `bg-{primary,secondary,muted,accent}/{10,20,30,50,80,90}` opacity steps).
- **Layout**: `flex`, `grid grid-cols-{1,2,3,4,6,12}`, `items-*`, `justify-*`, `gap-{0…6,8,10,12,16}`, `p/px/py/m/mx/my-{0…6,8,10,12,16}`, `space-x/y-{1…4,6,8}`, `w-full`, `max-w-{xs…4xl,full}`, `w/h-{4,5,6,8,10,12,16,20,24,32,40,48,64}`.
- **Type**: `text-xs…5xl`, `font-medium/semibold/bold`, `leading-*`, `tracking-*`, `tabular-nums`.
- **Shape**: `rounded-sm/md/lg/xl/2xl/3xl/full` (radius scale is anchored at 12px = `rounded-lg`), `border`, `shadow-sm/md/lg`.

**Golf-domain tokens** (use `var(--…)` or inline style): `--gp-brand-green`, `--gp-brand-yellow`, `--gp-success`, `--gp-warning`, `--gp-danger`, `--gp-info`, `--gp-wind`, `--gp-tier-gold`, `--gp-tier-silver`, `--gp-tier-unclassified`, `--gp-map-accent`, `--gp-map-text`, `--gp-map-shadow`, `--gp-yardage-primary`, `--gp-yardage-adjusted`, `--gp-yardage-min`, `--gp-yardage-unit`.

**Yardage numerals** (rounded SF-style, tabular): classes `gp-yardage-lg` (48px), `gp-yardage-md` (32px), `gp-yardage-sm` (24px), `gp-yardage-unit` (14px unit/suffix text).

Spacing rhythm follows the iOS scale: 4/8/12/16/20/24/32px → `gap-1/2/3/4/5/6/8`. Most card/row gaps are `gap-3` (12px); section separation `gap-5`/`gap-6`.

## Where the truth lives

Read `styles.css` (it `@import`s `_ds_bundle.css` with every compiled utility and token) before inventing styles. Each component ships `components/general/<Name>/<Name>.d.ts` (exact props) and `<Name>.prompt.md` (usage + examples).

## Idiomatic example

```jsx
import { Card, CardHeader, CardTitle, CardDescription, CardContent, Separator, Button } from "web";

<Card className="w-full max-w-sm">
  <CardHeader>
    <CardTitle>Hole 7 · Par 4</CardTitle>
    <CardDescription>Dogleg left, water short right of green</CardDescription>
  </CardHeader>
  <CardContent>
    <div className="flex items-baseline gap-2">
      <span className="gp-yardage-lg">156</span>
      <span className="gp-yardage-unit">yds adjusted</span>
    </div>
    <Separator className="my-3" />
    <div className="flex items-center justify-between text-sm">
      <span className="text-muted-foreground">Recommended club</span>
      <span className="font-semibold">7 Iron</span>
    </div>
    <Button className="w-full mt-3">Start round</Button>
  </CardContent>
</Card>
```
